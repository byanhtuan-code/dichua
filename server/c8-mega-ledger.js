import {megaTypedState,unlockLegacyTypedMega,handleTypedMega} from './c8-mega-typed-ledger.js';
// Account-authoritative stones use the native event_claims provenance ledger.
import { json, body, gameContext, playerRow, dbError } from './pt-game.js';
import { archivedLine, archivedReply, linkedAccount, sessionAccount } from './pt-cloud.js';
import { passwordAlias } from './w3-11-password-session.js';
import { COOP_CONFIG, betaAllowed } from './coop-config.js';
import { validateCoopPassive } from './coop-passives.js';
import { accountAliases } from './account-access.js';
import { ensureEventSchema } from './pt-event.js';

import '../js/data/mega-pack3-release.js';
import { extraMegaForms, extraMegaRequestEnv } from './mega-extra-forms.js';
import { GRANTED_NEW_MEGAS } from './mega-new-forms-grant.js';
// T094: a new form joins only while its move flag and pool flag are both on (none today). pool:true lets
// js/systems/mega-region.js lift a NO_DROP form (780) for this catalog.
const withGranted = list => GRANTED_NEW_MEGAS.length ? list.concat(GRANTED_NEW_MEGAS.filter(f => !list.some(m => m.dex === f.dex))
  .map(({ dex, key }) => Object.freeze({ dex, key, pool: true }))) : list;
export const PLAYER_MEGAS = Object.freeze(withGranted([
  [6, '0001'], [65, '0001'], [248, '0001'], [94, '0001'],
  [115, '0001'], [142, '0001'], [150, '0002'], [80, '0002'], [208, '0001'], [229, '0001']
].map(([dex, form]) => Object.freeze({ dex, key: `${dex}/f/${form}` })).concat(
  globalThis.MEGA_PACK3_RELEASE.map(({ dex, key }) => Object.freeze({ dex, key })))));
export const effectivePlayerMegas = (env = {}) => { const extra = extraMegaForms(env).filter(form => !PLAYER_MEGAS.some(base => base.dex === form.dex)); return extra.length ? Object.freeze(PLAYER_MEGAS.concat(extra.map(({dex,key}) => Object.freeze({dex,key})))) : PLAYER_MEGAS; };
const choice = (dex, env) => effectivePlayerMegas(env).some(m => m.dex === dex);
const reply = (status, value) => json(status, value, { 'Cache-Control': 'no-store' });

// Native lineage reads are bounded by indexed canonical keys; no global alias scan.
async function accountLineage(db, account) {
  let links = [], aliases = [];
  if (account.startsWith('tg_')) {
    try { links = (await db.prepare('SELECT tg_id,google_id,keep,archive_id,archived_created,at FROM link_events WHERE tg_id = ? ORDER BY tg_id').bind(account).all()).results || []; }
    catch (e) { if (!/no such table/i.test(String(e.message))) throw e; }
  }
  try { aliases = (await db.prepare('SELECT source,target,archived_created,linked_at FROM password_aliases WHERE source = ? ORDER BY source').bind(account).all()).results || []; }
  catch (e) { if (!/no such table/i.test(String(e.message))) throw e; }
  return [links.map(r=>[r.tg_id,r.google_id,r.keep,r.archive_id,r.archived_created,r.at]),
    aliases.map(r=>[r.source,r.target,r.archived_created,r.linked_at])];
}

// Positional schema1 is deterministic across D1 result-object property ordering.
export async function megaRevision(db, account) {
  const rows = (await db.prepare("SELECT kind,key,reward,at FROM event_claims WHERE event = 'mega' AND account_id = ? ORDER BY kind,key").bind(account).all()).results || [];
  return digest(JSON.stringify([1,account,rows.map(r=>[r.kind,r.key,r.reward,r.at]),await accountLineage(db,account)]));
}

export async function megaState(db, account, env = {}) {
  const rows = (await db.prepare("SELECT key, reward, at FROM event_claims WHERE event = 'mega' AND account_id = ? AND kind = 'mega-stone' ORDER BY key")
    .bind(account).all()).results || [];
  const unlocked = (await db.prepare("SELECT key FROM event_claims WHERE event = 'mega' AND account_id = ? AND kind = 'mega-unlock'").bind(account).all()).results || [];
  const owned = [...new Set(rows.filter(r => /^\d+$/.test(r.reward) && choice(Number(r.reward), env)).map(r => Number(r.reward))
    .concat(unlocked.map(r => Number(r.key)).filter(dex => choice(dex, env))))];
  return megaTypedState(db,account,{stones:rows.filter(r=>r.reward==='').length,owned,claims:rows.map(r=>r.key)},await megaRevision(db,account),env);
}

// Only server callers supply provenance; request bodies never select a source key.
export function stoneStatement(db, account, key, now, { strict = false } = {}) {
  if (!/^(boss|regions-[2468]|regions-10|gn26-top10|daily(?:14|30)-[1-9]\d*|limited-[1-9]\d*|pass:[a-z0-9][a-z0-9-]{0,31}:(?:27|28):stone:0)$/.test(key)) throw Error('mega-source');
  return db.prepare("INSERT INTO event_claims(event, account_id, kind, key, reward, at) VALUES('mega', ?, 'mega-stone', ?, '', ?)" + (strict ? '' : ' ON CONFLICT DO NOTHING'))
    .bind(account, key, now);
}

// Boss credit belongs only to the typed accepted-claim transaction, never mutable save history.
export async function syncMegaSources(db, account, now) {
  const statements = [];
  const regions = (await db.prepare("SELECT DISTINCT key FROM event_claims WHERE event = 'pokedex' AND account_id = ? AND kind = 'region'")
    .bind(account).all()).results || [];
  const ids = new Set(['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea']);
  const count = regions.filter(r => ids.has(r.key)).length;
  for (let n = 2; n <= count; n += 2) statements.push(stoneStatement(db, account, `regions-${n}`, now));
  const prize = await db.prepare("SELECT key FROM event_claims WHERE event = 'hw26' AND account_id = ? AND kind = 'prize' AND key IN ('b1','b2','b3','b4-10') LIMIT 1")
    .bind(account).first();
  if (prize) statements.push(stoneStatement(db, account, 'gn26-top10', now));
  if (statements.length) await db.batch(statements);
}

// One conditional statement is both the debit and permanent species unlock.
// SQLite serializes writers: a racing request cannot spend a second stone on the same species.
export async function unlockMega(db,account,dex,now,env={}){const result=await unlockLegacyTypedMega(db,account,dex,now,env);return {...result,...await megaState(db,account,env)};}

export async function handleMega(request, env, { now = Date.now(), cfg = null } = {}) {
  env = extraMegaRequestEnv(request, env);
  try {
    if (!['GET', 'POST'].includes(request.method)) return reply(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (!c.account) return reply(401, { error: 'signed-out' });
    const player = await playerRow(c.db, c.account);
    if (player?.banned) return reply(403, { error: 'locked' });
    const original=request.clone();
    const b = request.method === 'POST' ? await body(request) : {};
    if (!b) return reply(400, { error: 'bad-body' });
    const archived = await archivedLine(c.db, c.account, b.created);
    if (archived) return reply(409, archivedReply(archived));
    await ensureEventSchema(c.db);
    if (b.version===2 || (request.method==='GET' && new URL(request.url).searchParams.has('operation'))) return handleTypedMega(original,env,{now,cfg,readState:(db,account)=>megaState(db,account,env)});
    if (request.method === 'GET') return reply(200, { ok: true, ...await megaState(c.db, c.account, env) });
    if (b.action === 'sync') {
      await syncMegaSources(c.db, c.account, now);
      return reply(200, { ok: true, ...await megaState(c.db, c.account, env) });
    }
    if (b.action !== 'unlock') return reply(400, { error: 'bad-action' });
    const result = await unlockMega(c.db, c.account, b.dex, now, env);
    return reply(result.ok ? 200 : 409, result);
  } catch (e) { return dbError(e); }
}

// Server-internal co-op authority; caller must supply the native verified run/member lookup.
export const COOP_MEGA_AUTHORITY_VERSION = 1;
// The native permit shape. A co-op passive block is NOT a field of it: the issuer never emits one, so a mandatory list entry
// would expire every native permit (recheck 592051db R1). The block is an optional augmentation on top of this shape.
export const COOP_MEGA_AUTHORITY_FIELDS = Object.freeze(['version','room','run','runKey','configVersion','rosterRevision',
  'member','memberEpoch','actor','actorEpoch','actorRevision','owner','created','revision','issuedAt','expiresAt','startedAt','dex','form']);
// A passive augmentation must be exactly the canonical consumer block (server/coop-passives.js bindCoopPassive) for the form
// this permit was issued for, with the allowlist row's own kind and value. Anything else is refused, never degraded.
const COOP_MEGA_PASSIVE_FIELDS = Object.freeze(['formKey','kind','passiveId','revision','value','version']);
const BINDING_FIELDS = ['requester','requesterEpoch','requesterIsMember','actor','host','target','room','run','member','runKey','configVersion','rosterRevision','memberEpoch',
  'actorEpoch','startedAt','expiresAt','mode','phase','enabled'];
const accountId = value => typeof value === 'string' && /^(google_[a-f0-9]{64}|tg_[1-9]\d{0,19}|pwd_[a-f0-9]{32})$/.test(value);
const runId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === fields.length && fields.every(k=>Object.hasOwn(value,k));
const fail = error => ({ ok: false, error });
/* R1: the optional passive augmentation is checked here as well, so a permit that carries one can never smuggle a block the
 * allowlist does not confirm for this permit's own form. It is the same table the room and the client use. */
function validPassive(block, permit) {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return false;
  if (!exact(block, COOP_MEGA_PASSIVE_FIELDS) || block.version !== 'coop-mega/2' || block.formKey !== permit.form) return false;
  if (Number(String(block.formKey).split('/')[0]) !== permit.dex) return false;
  const checked = validateCoopPassive(block);
  return checked.ok && block.kind === checked.kind && block.value === checked.value;
}
const digest = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');
async function canonicalMember(db, member, cfg) {
  if (!accountId(member)) return null;
  const canonical = member.startsWith('google_') ? await linkedAccount(db,member) : member;
  return cfg.passwordEnabled ? passwordAlias(db,canonical) : canonical.startsWith('pwd_') ? null : canonical;
}
function validBinding(binding, requester, intent, now, purpose) {
  return binding && binding.requester === requester && binding.requesterIsMember === true &&
    Number.isSafeInteger(binding.requesterEpoch) && binding.requesterEpoch >= 0 && accountId(binding.host) &&
    binding.actor === binding.host && (purpose === 'snapshot' || binding.host === requester) && binding.target === intent.member &&
    binding.member === intent.member && binding.room === intent.room && binding.run === intent.run &&
    binding.mode === 'normal' && binding.phase === 'playing' && binding.enabled === true &&
    typeof binding.runKey === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(binding.runKey) && binding.configVersion === COOP_CONFIG.version &&
    Number.isSafeInteger(binding.rosterRevision) && binding.rosterRevision >= 1 &&
    Number.isSafeInteger(binding.memberEpoch) && binding.memberEpoch >= 0 && Number.isSafeInteger(binding.actorEpoch) && binding.actorEpoch >= 0 &&
    Number.isSafeInteger(binding.startedAt) && binding.startedAt >= 0 && binding.startedAt <= now &&
    Number.isSafeInteger(binding.expiresAt) && binding.expiresAt > now && binding.expiresAt > binding.startedAt;
}

// Request authenticates the HOST actor. Only the native server lookup chooses the TARGET account/member.
async function readCoopMegaAuthority(request, env, intent, { lookup, now = Date.now(), cfg = null, purpose = 'commit' } = {}) {
  env = extraMegaRequestEnv(request, env);
  if (!['commit','snapshot'].includes(purpose)) return fail('purpose');
  if (typeof lookup !== 'function') return fail('binding-unavailable');
  if (env.COOP_ENABLED !== 'true') return fail('coop-disabled');
  if (!exact(intent,['room','run','member','dex']) || !runId(intent.room) || !runId(intent.run) || !accountId(intent.member)) return fail('bad-binding');
  const form = effectivePlayerMegas(env).find(m=>m.dex === intent.dex);
  if (!form) return fail('unknown-mega');
  const c = await gameContext(request,env,now,cfg);
  if (c.error || !c.account) return fail('signed-out');
  if (!betaAllowed(env,c.account,await accountAliases(c.db,c.account))) return fail('beta-closed');
  const actorProfile = await playerRow(c.db,c.account);
  if (!actorProfile?.nick || actorProfile.banned) return fail('locked');
  const requesterLineage = JSON.stringify(await accountLineage(c.db,c.account));
  const selectors = {requester:c.account,room:intent.room,run:intent.run,member:intent.member,purpose};
  const binding = await lookup(selectors);
  if (!validBinding(binding,c.account,intent,now,purpose)) return fail('binding');
  if (await canonicalMember(c.db,binding.host,c.cfg) !== binding.host) return fail('identity-changed');
  const actorLineage = JSON.stringify(await accountLineage(c.db,binding.host));
  const hostProfile = await playerRow(c.db,binding.host);
  if (!hostProfile?.nick || hostProfile.banned) return fail('locked');
  const target = await canonicalMember(c.db,binding.target,c.cfg);
  if (!target || target !== binding.target || target !== intent.member) return fail('identity-changed');
  for (const uid of [binding.host,target]) {
    if (!betaAllowed(env,uid,await accountAliases(c.db,uid))) return fail('beta-closed');
  }
  const profile = await playerRow(c.db,target);
  if (!profile?.nick || profile.banned) return fail('locked');
  const row = await c.db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(target).first();
  const created = row && JSON.parse(row.save).created;
  if (!Number.isSafeInteger(created) || created < 0) return fail('save-line');
  if (await archivedLine(c.db,target,created)) return fail('archived');
  await ensureEventSchema(c.db);
  const revision = await megaRevision(c.db,target), state = await megaState(c.db,target,env);
  if (!state.owned.includes(intent.dex)) return fail('not-owned');
  const afterBinding = await lookup(selectors);
  if (!validBinding(afterBinding,c.account,intent,now,purpose) || BINDING_FIELDS.some(k=>afterBinding[k] !== binding[k])) return fail('binding-changed');
  if (await sessionAccount(c.cfg,request.headers.get('Cookie'),now) !== c.account ||
      requesterLineage !== JSON.stringify(await accountLineage(c.db,c.account)) ||
      actorLineage !== JSON.stringify(await accountLineage(c.db,binding.host)) ||
      await canonicalMember(c.db,binding.host,c.cfg) !== binding.host ||
      await canonicalMember(c.db,target,c.cfg) !== target) return fail('identity-changed');
  const afterSave = await c.db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(target).first();
  if (!afterSave || JSON.parse(afterSave.save).created !== created) return fail('save-line');
  if (revision !== await megaRevision(c.db,target)) return fail('ledger-changed');
  const finalHost = await playerRow(c.db,binding.host), finalTarget = await playerRow(c.db,target), finalRequester = await playerRow(c.db,c.account);
  if (!finalHost?.nick || finalHost.banned || !finalTarget?.nick || finalTarget.banned || !finalRequester?.nick || finalRequester.banned) return fail('locked');
  return {ok:true,permit:{version:COOP_MEGA_AUTHORITY_VERSION,room:binding.room,run:binding.run,runKey:binding.runKey,
    configVersion:binding.configVersion,rosterRevision:binding.rosterRevision,member:target,memberEpoch:binding.memberEpoch,
    actor:binding.host,actorEpoch:binding.actorEpoch,actorRevision:await digest(JSON.stringify([1,binding.host,JSON.parse(actorLineage)])),
    owner:(await digest('pt-history:v1:'+target)).slice(0,32),created,revision,
    issuedAt:now,expiresAt:binding.expiresAt,startedAt:binding.startedAt,dex:form.dex,form:form.key}};
}

export async function issueCoopMegaAuthority(request, env, intent, options = {}) {
  return readCoopMegaAuthority(request,env,intent,{...options,purpose:'commit'});
}

export async function validateCoopMegaAuthority(request, env, permit, options = {}) {
  const now = options.now ?? Date.now();
  // R1 (recheck 592051db): the passive block is an optional augmentation, not a native field. It is stripped before the exact
  // shape and identity checks and validated on its own, then re-attached to the returned permit. A native permit therefore
  // validates with the passive switch off and on, and a tampered block is refused instead of being dropped silently.
  if (!permit || typeof permit !== 'object' || Array.isArray(permit)) return fail('expired');
  const { passive, ...native } = permit;
  const augmented = Object.hasOwn(permit, 'passive');
  if (augmented && !validPassive(passive, native)) return fail('passive');
  if (!exact(native,COOP_MEGA_AUTHORITY_FIELDS) || native.version !== COOP_MEGA_AUTHORITY_VERSION ||
      !Number.isSafeInteger(native.issuedAt) || native.issuedAt > now || !Number.isSafeInteger(native.expiresAt) || now >= native.expiresAt) return fail('expired');
  const fresh = await readCoopMegaAuthority(request,env,{room:native.room,run:native.run,member:native.member,dex:native.dex},{...options,now});
  if (!fresh.ok) return fresh;
  for (const key of COOP_MEGA_AUTHORITY_FIELDS) {
    if (key !== 'issuedAt' && native[key] !== fresh.permit[key]) return fail('revoked');
  }
  return {ok:true,permit:augmented?{...fresh.permit,passive}:fresh.permit};
}
