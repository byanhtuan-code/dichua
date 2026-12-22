import { bad, reply, readBody, directoryValue, PROTOCOL, size } from '../workers/coop/common.js';
import { megaFence, sameMegaFence } from '../workers/coop/c7-mega-state.js';
import { COOP_CONFIG } from './coop-config.js';
import { MAX_TIME_S } from './plausible.js';
import { issueCoopMegaAuthority, validateCoopMegaAuthority } from './c8-mega-ledger.js';
import { COOP_PASSIVES_CONFIG, coopPassivesEnabled, validateCoopPassive, bindCoopPassive, carryPassive } from './coop-passives.js';
const MV='coop-mega/1', MV2='coop-mega/2';
const own=(b,keys)=>Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
const epoch=(f,u)=>f.members.find(m=>m.uid===u)?.epoch;
// Server-only admission input. Native participation is not an accepted defeat or a grant.
export async function captureCoopParticipation(request,env,{room,runId,cfg,identity}) {
  const me=await identity(request,env,cfg,{beta:true,permit:true});
  const f=megaFence(await directoryValue(env,'check',{room,uid:me.uid}),runId);
  if (!f.members.some(m=>m.uid===me.uid)) bad('mega-roster-stale',409);
  const current=await identity(request,env,cfg,{beta:true,permit:false});
  if (current.uid!==me.uid) bad('identity-changed',409);
  const after=megaFence(await directoryValue(env,'check',{room,uid:current.uid}),runId);
  if (!sameMegaFence(f,after)) bad('mega-binding-stale',409);
  return {...f,member:me.uid,memberEpoch:epoch(f,me.uid)};
}
export function nativeMegaLookup(env, baseline) {
  return async ({requester,room,run,member,purpose}) => {
    const view=await directoryValue(env,'check',{room,uid:requester});
    const f=megaFence(view,run);
    if (!sameMegaFence(baseline,f) || !f.members.some(m=>m.uid===member) || !f.members.some(m=>m.uid===requester) ||
        (purpose!=='snapshot'&&requester!==f.host)) bad('mega-binding-stale',409);
    return {requester,requesterEpoch:epoch(f,requester),requesterIsMember:true,actor:f.host,host:f.host,target:member,
      room:f.room,run:f.run,member,runKey:f.runKey,configVersion:f.configVersion,rosterRevision:f.rosterRevision,
      memberEpoch:epoch(f,member),actorEpoch:epoch(f,f.host),startedAt:f.startedAt,expiresAt:f.expiresAt,
      mode:view.mode,phase:view.phase,enabled:env.COOP_ENABLED==='true'};
  };
}
async function privateRoom(env,path,body,{receipt=false}={}) {
  const res=await env.COOP_ROOMS.get(env.COOP_ROOMS.idFromName(body.room)).fetch('https://service.invalid'+path,{method:'POST',body:JSON.stringify(body)});
  const value=await res.json(); if (!res.ok) bad(value.error||'mega-room-unavailable',res.status); return receipt?value:value.state;
}
export async function handleCoopMega(request,env,{room,me,cfg,identity,now=Date.now()}) {
  if (request.method!=='POST') bad('method',405);
  const b=await readBody(request);
  if (size(b)>4096) bad('mega-schema');
  const fields={prepare:['key','revision','configVersion'],'commit-run':['runId'],'cancel-run':['runId'],'finish-run':['runId'],snapshot:['runId'],activate:['runId','member','dex','hostTimeMs']};
  const extra=fields[b.op];
  const runMv=b.mv, v2=runMv===MV2;
  const passiveKeys=v2&&b.op==='activate'&&Object.hasOwn(b,'passive')?['passive']:[];
  if (!extra || (!v2 && runMv!==MV) || !own(b,['v','p','mv','op',...extra,...passiveKeys]) || b.v!==env.COOP_BUILD || b.p!==PROTOCOL) bad('mega-schema');
  const existingOnly=v2&&!coopPassivesEnabled(env);
  let view;
  if (existingOnly) {
    view=await directoryValue(env,'check',{room,uid:me.uid});
    const matches=b.op==='prepare'?view.run?.key===b.key:view.run?.id===b.runId;
    if (!matches || view.run?.mv!==MV2) bad('mega-schema');
  }
  if (passiveKeys.length) {
    const block=b.passive, checked=validateCoopPassive({formKey:block?.formKey,passiveId:block?.passiveId,revision:block?.revision,value:block?.value});
    if (!checked.ok) bad('coop-passive-'+checked.error,409);
  }
  view??=await directoryValue(env,'check',{room,uid:me.uid});
  if (b.op!=='snapshot'&&view.host!==me.uid) bad('host-only',403);
  async function finalIdentity() {
    const current=await identity(request,env,cfg,{beta:true,permit:false});
    if (current.uid!==me.uid) bad('identity-changed',409);
    return directoryValue(env,'check',{room,uid:current.uid});
  }
  if (b.op==='prepare') {
    if (b.configVersion!==COOP_CONFIG.version || !Number.isSafeInteger(b.revision) || b.revision<1 || typeof b.key!=='string' || !/^[A-Za-z0-9_-]{1,64}$/.test(b.key)) bad('mega-schema');
    const value=await directoryValue(env,'prepare-run',{room,uid:me.uid,key:b.key,revision:b.revision,configVersion:b.configVersion,
      ...(v2?{mv:runMv,existingOnly}:{})});
    const current=await finalIdentity();
    if (current.run?.id!==value.run?.id || current.host!==me.uid) bad('mega-run-stale',409);
    return reply(200,{mv:runMv,room:current.room,run:current.run});
  }
  if (!/^[a-f0-9]{32}$/.test(b.runId||'')) bad('mega-schema');
  if (view.run?.id!==b.runId) bad('mega-run-stale',409);
  if ((view.run.mv??MV)!==runMv) bad('run-version-mismatch',409);
  if (['commit-run','cancel-run','finish-run'].includes(b.op)) {
    if (b.op==='commit-run') {
      const startedAt=view.run.startedAt??Math.max(now,view.run.preparedAt);
      try { view=await directoryValue(env,b.op,{room,uid:me.uid,runId:b.runId,startedAt,...(v2?{mv:runMv}:{})}); }
      catch (e) {
        if (e.code!=='run-mismatch') throw e;
        view=await directoryValue(env,'check',{room,uid:me.uid});
        if (view.run?.id!==b.runId || !Number.isSafeInteger(view.run.startedAt)) throw e;
      }
    } else view=await directoryValue(env,b.op,{room,uid:me.uid,runId:b.runId,...(v2?{mv:runMv}:{})});
    const current=await finalIdentity();
    if (b.op==='commit-run') {
      const f=megaFence(current,b.runId,now);
      if (current.run.startedAt!==view.run.startedAt) bad('mega-run-stale',409);
      return reply(200,{mv:runMv,room,run:current.run,members:f.members,roomRevision:f.roomRevision});
    }
    return reply(200,{mv:runMv,room,phase:current.phase,run:current.run});
  }
  const f=megaFence(view,b.runId,now);
  const lookup=nativeMegaLookup(env,f);
  // Review A H2: only a v2 client presents a run version; a released v1 payload keeps exactly the released body.
  const body={room,uid:me.uid,run:b.runId,fence:f,...(v2?{mv:runMv}:{})};
  async function unchanged() {
    const after=megaFence(await finalIdentity(),b.runId);
    if (!sameMegaFence(f,after)) bad('mega-binding-stale',409);
  }
  let activationRepeat;
  if (b.op==='activate') {
    if (!Number.isSafeInteger(b.hostTimeMs) || b.hostTimeMs<900000 || b.hostTimeMs>MAX_TIME_S*1000) bad('mega-too-early',409);
    const issued=await issueCoopMegaAuthority(request,env,{room,run:b.runId,member:b.member,dex:b.dex},{cfg,lookup,now});
    if (!issued.ok) bad('mega-'+issued.error,409);
    const checked=await validateCoopMegaAuthority(request,env,issued.permit,{cfg,lookup,now});
    if (!checked.ok) bad('mega-'+checked.error,409);
    // Review A H1: the passive must describe the form this authoritative permit was issued for, and the permit that reaches the
    // room carries it, so the snapshot keeps the same passive the activation was authorised with.
    let permit=checked.permit;
    if (passiveKeys.length) {
      // R3: a passive is member acceptance, never host inference: the block must come from the member's own activation.
      if (b.member!==me.uid) bad('coop-passive-member',409);
      const bound=bindCoopPassive(b.passive,checked.permit);
      if (!bound.ok) bad('coop-passive-'+bound.error,409);
      permit={...checked.permit,passive:bound.passive};
    }
    await unchanged();
    const committed=await privateRoom(env,'/mega-commit',{...body,permit,hostTimeMs:b.hostTimeMs},{receipt:true});
    // Only the serialized durable Room write can establish freshness. Missing proof is a replay.
    activationRepeat=committed.repeat!==false;
    await unchanged();
  }
  let state=await privateRoom(env,'/mega-state',body);
  for (const record of Object.values(state.byMember)) {
    if (record.status!=='active') continue;
    if (me.uid===f.host) {
      const fresh=await issueCoopMegaAuthority(request,env,{room,run:f.run,member:record.member,dex:record.dex},{cfg,lookup});
      if (!fresh.ok) {
        if (fresh.error!=='not-owned') bad('mega-'+fresh.error,409);
        await unchanged(); state=await privateRoom(env,'/mega-revoke',{...body,member:record.member});
      } else {
        await unchanged(); state=await privateRoom(env,'/mega-commit',{...body,permit:carryPassive(record.permit,fresh.permit),hostTimeMs:record.hostTimeMs});
      }
    } else {
      const fresh=await validateCoopMegaAuthority(request,env,carryPassive(record.permit,record.permit),{cfg,lookup,purpose:'snapshot'});
      if (!fresh.ok) bad('mega-refresh-required',409);
    }
  }
  state=await privateRoom(env,'/mega-state',body);
  await unchanged();
  const snapshot={mv:runMv,room,run:f.run,runKey:f.runKey,configVersion:f.configVersion,roomRevision:f.roomRevision,seq:state.seq,
    expiresAt:f.expiresAt,members:f.members,activations:Object.values(state.byMember).map(({activationSeq,hostTimeMs,status,permit})=>
      ({activationSeq,hostTimeMs,status,permit}))};
  // The stored run version authorizes this table even when the lobby no longer advertises passives.
  if (v2 && b.op==='snapshot') snapshot.megaPassives=COOP_PASSIVES_CONFIG;
  return reply(200,b.op==='activate'?{ok:true,snapshot,repeat:activationRepeat}:snapshot);
}
