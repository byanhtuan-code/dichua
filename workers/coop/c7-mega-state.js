// Private room state only. Entitlements are issued/revalidated by the authenticated server, never by peers.
import { bad, reply, readBody, validId } from './common.js';
import { MAX_TIME_S } from '../../server/plausible.js';
import { COOP_CONFIG } from '../../server/coop-config.js';
import { extraMegaForms } from '../../server/mega-extra-forms.js';
import { agreeRunVersion } from '../../server/coop-passives.js';
const uid = x => typeof x === 'string' && /^(google_[a-f0-9]{64}|tg_[1-9]\d{0,19}|pwd_[a-f0-9]{32})$/.test(x);
const integer = (x, min = 0) => Number.isSafeInteger(x) && x >= min;
const forms = new Map([[6,'6/f/0001'],[65,'65/f/0001'],[248,'248/f/0001'],[94,'94/f/0001'],[115,'115/f/0001'],[142,'142/f/0001'],[150,'150/f/0002']]);
export function megaFence(view, run, now = Date.now()) {
  const r = view?.run;
  if (!validId(view?.room) || !validId(run) || r?.id !== run || view.phase !== 'playing' || view.mode !== 'normal' ||
      !uid(view.host) || !integer(view.revision,1) || !integer(r.revision,1) || view.revision !== r.revision ||
      !integer(r.startedAt) || r.startedAt > now || !integer(view.expiresAt) || view.expiresAt <= now || view.expiresAt <= r.startedAt ||
      typeof r.key !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r.key) || r.configVersion !== COOP_CONFIG.version ||
      !Array.isArray(r.roster) || r.roster.length < 2 || r.roster.length > 4 || !Array.isArray(view.m) || view.m.length !== r.roster.length ||
      !Array.isArray(view.epochs) || view.epochs.length !== r.roster.length) bad('mega-run-stale',409);
  const roster = [...r.roster].sort();
  if (!roster.every(uid) || new Set(roster).size !== roster.length || !roster.includes(view.host) ||
      JSON.stringify(view.m.map(m=>m.uid).sort()) !== JSON.stringify(roster) || JSON.stringify(view.epochs.map(m=>m.uid).sort()) !== JSON.stringify(roster)) bad('mega-roster-stale',409);
  const members = roster.map(member => {
    const epoch = view.epochs.find(e=>e.uid===member)?.epoch;
    if (!integer(epoch)) bad('mega-epoch-stale',409);
    return {uid:member,epoch};
  });
  return {room:view.room,host:view.host,run:r.id,runKey:r.key,configVersion:r.configVersion,
    rosterRevision:r.revision,roomRevision:view.revision,startedAt:r.startedAt,expiresAt:view.expiresAt,members};
}
export function sameMegaFence(a,b) { return JSON.stringify(a) === JSON.stringify(b); }
const epoch = (f, member) => f.members.find(m=>m.uid===member)?.epoch;
function validPermit(p,f,now,env) {
  return p?.version===1 && p.room===f.room && p.run===f.run && p.runKey===f.runKey && p.configVersion===f.configVersion &&
    p.rosterRevision===f.rosterRevision && p.actor===f.host && p.actorEpoch===epoch(f,f.host) &&
    uid(p.member) && p.memberEpoch===epoch(f,p.member) && integer(p.created) && (forms.get(p.dex) || extraMegaForms(env).find(form=>form.dex===p.dex)?.key)===p.form &&
    p.startedAt===f.startedAt && p.expiresAt===f.expiresAt && integer(p.issuedAt) && p.issuedAt<=now && p.expiresAt>now &&
    /^[a-f0-9]{64}$/.test(p.revision||'') && /^[a-f0-9]{64}$/.test(p.actorRevision||'') && /^[a-f0-9]{32}$/.test(p.owner||'');
}
export async function megaRoomOperation(owner, request, directoryValue, now = Date.now()) {
  const path = new URL(request.url).pathname;
  if (!['/mega-state','/mega-commit','/mega-revoke','/mega-finish-stage'].includes(path)) return null;
  if (request.method!=='POST') bad('method',405);
  const b = await readBody(request);
  return owner.ctx.blockConcurrencyWhile(async () => {
    const view = await directoryValue(owner.env,'check',{room:b.room,uid:b.uid});
    const f = megaFence(view,b.run,now);
    if (!f.members.some(m=>m.uid===b.uid) || !sameMegaFence(f,b.fence)) bad('mega-binding-stale',409);
    if (path==='/mega-finish-stage') {
      if (b.uid!==f.host) bad('host-only',403);
      if (!validId(b.finishId)||!validId(b.admissionId)||!/^[a-f0-9]{64}$/.test(b.payloadHash||'')||
          b.claim?.account!==b.uid||!integer(b.claim.created)||!/^[a-f0-9]{64}$/.test(b.claim.lineage||'')) bad('coop-finish-schema');
      const key='mega-finish:'+f.run;
      const stable=JSON.stringify([b.finishId,b.admissionId,b.payloadHash,b.claim]);
      const previous=await owner.db.get(key);
      if (previous && previous.stable!==stable) bad('coop-finish-conflict',409);
      const after=megaFence(await directoryValue(owner.env,'check',{room:b.room,uid:b.uid}),b.run);
      if (!sameMegaFence(f,after)) bad('mega-binding-stale',409);
      await owner.db.put(key,{version:1,stable,fence:f});
      return reply(200,{staged:true}); // No accepted receipt or reward is created by private staging.
    }
    const key = 'mega:'+f.run;
    const old = await owner.db.get(key) || {version:1,room:f.room,run:f.run,runKey:f.runKey,rosterRevision:f.rosterRevision,seq:0,byMember:{}};
    if (old.runKey!==f.runKey || old.rosterRevision!==f.rosterRevision) bad('mega-state-stale',409);
    // Review A H2 / R2: one Mega admission version per run. The request must agree with BOTH the value this room stored and
    // the directory run, so a hidden disagreement is refused instead of silently trusting one side. A released v1 payload
    // presents nothing and resolves to the released identity.
    const storedVersion=agreeRunVersion(old.mv,b.mv), runVersion=agreeRunVersion(view.run?.mv ?? 'coop-mega/1',b.mv);
    if (!storedVersion.ok || !runVersion.ok) bad('mega-version-mismatch',409);
    const agreedVersion=storedVersion;
    if (path==='/mega-state') return reply(200,{state:old});
    if (b.uid!==f.host) bad('host-only',403);
    async function persist() {
      const after=megaFence(await directoryValue(owner.env,'check',{room:b.room,uid:b.uid}),b.run);
      if (!sameMegaFence(f,after)) bad('mega-binding-stale',409);
      await owner.db.put(key,old);
    }
    if (path==='/mega-revoke') {
      if (!uid(b.member) || !old.byMember[b.member]) bad('mega-record',409);
      if (old.byMember[b.member].status!=='revoked') {
        old.seq++;
        old.byMember[b.member].status='revoked';
        await persist();
      }
      return reply(200,{state:old});
    }
    const p=b.permit;
    if (!validPermit(p,f,now,owner.env) || !integer(b.hostTimeMs,900000) || b.hostTimeMs>MAX_TIME_S*1000) bad('mega-permit',409);
    const prior=old.byMember[p.member];
    if (prior) {
      if (prior.status!=='active' || prior.dex!==p.dex || prior.form!==p.form) bad('mega-already-used',409);
      // Refresh authority on the same stable once slot; never replace the original activation/time identity.
      prior.permit=p;
    } else {
      if (Object.keys(old.byMember).length>=4) bad('mega-limit',409);
      old.seq++;
      old.byMember[p.member]={member:p.member,dex:p.dex,form:p.form,status:'active',activationSeq:old.seq,hostTimeMs:b.hostTimeMs,permit:p};
    }
    if (old.mv===undefined && agreedVersion.version==='coop-mega/2') old.mv=agreedVersion.version;
    await persist();
    return reply(200,{state:old,repeat:!!prior});
  });
}
