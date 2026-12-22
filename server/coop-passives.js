/* Co-op per-form Mega passive allowlist (COOP-PLAN.md sections 2.1 and 2.2). The server is the source of truth: a client may
 * only activate a passive that this table lists for the exact form key, with the exact DRAFT knob value, and only while
 * MEGA_PASSIVES_COOP is 'true'. Anything else fails closed to "no passive" — an unknown form, an unknown passive, a different
 * value, a stale revision or an unset/mistyped variable. The table carries combat identity only: no rewards, no economy, no
 * save field. `value` is the row's one knob and must match js/data/coop-mega-passives.js; a mismatch closes the gate instead of
 * letting two builds disagree.
 * Kyogre (382) is deliberately absent while its own release flag mega382V1 is false; the client keeps showing the row in the
 * collection, but co-op never activates it. Adding a form here is a release decision, not a code detail. */
export const COOP_PASSIVES_VERSION = 'mega-passives-coop/1';

// formKey -> { passiveId, kind, value }. Keys, ids and values mirror js/data/coop-mega-passives.js.
export const COOP_PASSIVES = Object.freeze({
  '6/f/0001': Object.freeze({ passiveId: 'mega-passive-6', kind: 'pulse-damage', value: 0.12 }),
  '65/f/0001': Object.freeze({ passiveId: 'mega-passive-65', kind: 'flat-damage', value: 0.15 }),
  '80/f/0002': Object.freeze({ passiveId: 'mega-passive-80', kind: 'regen', value: 0.02 }),
  '94/f/0001': Object.freeze({ passiveId: 'mega-passive-94', kind: 'lifesteal', value: 0.03 }),
  '115/f/0001': Object.freeze({ passiveId: 'mega-passive-115', kind: 'lifesteal', value: 0.02 }),
  '142/f/0001': Object.freeze({ passiveId: 'mega-passive-142', kind: 'swift', value: 0.1 }),
  '150/f/0002': Object.freeze({ passiveId: 'mega-passive-150', kind: 'pulse-stun', value: 6 }),
  '208/f/0001': Object.freeze({ passiveId: 'mega-passive-208', kind: 'flat-resist', value: 0.1 }),
  '229/f/0001': Object.freeze({ passiveId: 'mega-passive-229', kind: 'pulse-damage', value: 0.1 }),
  '248/f/0001': Object.freeze({ passiveId: 'mega-passive-248', kind: 'flat-damage', value: 0.12 }),
  '282/f/0001': Object.freeze({ passiveId: 'mega-passive-282', kind: 'pulse-stun', value: 5 }),
  '302/f/0001': Object.freeze({ passiveId: 'mega-passive-302', kind: 'flat-resist', value: 0.08 }),
  '303/f/0001': Object.freeze({ passiveId: 'mega-passive-303', kind: 'flat-resist', value: 0.1 }),
  '310/f/0001': Object.freeze({ passiveId: 'mega-passive-310', kind: 'pulse-damage', value: 0.1 }),
  '323/f/0001': Object.freeze({ passiveId: 'mega-passive-323', kind: 'wave-damage', value: 0.2 }),
  '334/f/0001': Object.freeze({ passiveId: 'mega-passive-334', kind: 'regen', value: 0.018 }),
  '354/f/0001': Object.freeze({ passiveId: 'mega-passive-354', kind: 'pulse-slow', value: 2 }),
  '359/f/0001': Object.freeze({ passiveId: 'mega-passive-359', kind: 'flat-damage', value: 0.13 }),
  '362/f/0001': Object.freeze({ passiveId: 'mega-passive-362', kind: 'pulse-slow', value: 2.5 }),
  '380/f/0001': Object.freeze({ passiveId: 'mega-passive-380', kind: 'lifesteal', value: 0.025 }),
  '381/f/0001': Object.freeze({ passiveId: 'mega-passive-381', kind: 'swift', value: 0.12 }),
  '383/f/0001': Object.freeze({ passiveId: 'mega-passive-383', kind: 'wave-damage', value: 0.16 }),
  '384/f/0001': Object.freeze({ passiveId: 'mega-passive-384', kind: 'wave-damage', value: 0.18 }),
  '428/f/0001': Object.freeze({ passiveId: 'mega-passive-428', kind: 'swift', value: 0.1 }),
  '448/f/0001': Object.freeze({ passiveId: 'mega-passive-448', kind: 'lifesteal', value: 0.02 }),
  '475/f/0001': Object.freeze({ passiveId: 'mega-passive-475', kind: 'pulse-stun', value: 6 }),
  '530/f/0001': Object.freeze({ passiveId: 'mega-passive-530', kind: 'flat-damage', value: 0.12 }),
  '719/f/0001': Object.freeze({ passiveId: 'mega-passive-719', kind: 'flat-resist', value: 0.12 })
});

/* Fail closed: only the exact string 'true' opens the contract, so an unset, empty or mistyped variable keeps it off. */
export function coopPassivesEnabled(env = {}) { return env?.MEGA_PASSIVES_COOP === 'true'; }

/* FNV-1a over the canonical table text: a stable revision every worker instance computes identically, with no async crypto
   and no clock. A client that presents another revision gets no passive. */
function revisionOf(table) {
  const text = Object.keys(table).sort().map(key => key + '|' + table[key].passiveId + '|' + table[key].kind + '|' + table[key].value).join(';');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash.toString(16).padStart(8, '0');
}
export const COOP_PASSIVES_REVISION = revisionOf(COOP_PASSIVES);

export const COOP_PASSIVES_CONFIG = Object.freeze({
  version: COOP_PASSIVES_VERSION, revision: COOP_PASSIVES_REVISION, forms: COOP_PASSIVES
});

/* What /api/coop/config advertises, or null when the switch is off (the route then adds no field at all). */
export function coopPassivesConfig(env = {}) {
  return coopPassivesEnabled(env) ? COOP_PASSIVES_CONFIG : null;
}

/* Exact allowlist check used by admission: the form, the passive id and its value must all match the table row. */
export function coopPassiveAllowed(formKey, passiveId) {
  if (typeof formKey !== 'string' || typeof passiveId !== 'string') return false;
  const row = COOP_PASSIVES[formKey];
  return !!row && row.passiveId === passiveId;
}

/* Admission validation of a client's coop-mega/2 passive block (COOP-PLAN.md 2.2): the form, the passive id, the revision and
 * the one knob value must all match, and a stat kind must report exactly the table value. Returns {ok:true, kind, value} or
 * {ok:false, error}. It never throws on untrusted input. It does NOT authorise anything: the block must still be bound to the
 * authoritative Mega form of the activation permit before it may travel to the room (bindCoopPassive). */
export function validateCoopPassive(input = {}) {
  const { formKey, passiveId, revision, value } = input || {};
  const row = COOP_PASSIVES[formKey];
  if (!row) return { ok: false, error: 'form' };
  if (passiveId !== row.passiveId) return { ok: false, error: 'passive' };
  if (revision !== COOP_PASSIVES_REVISION) return { ok: false, error: 'revision' };
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value - row.value) > 1e-9) return { ok: false, error: 'value' };
  return { ok: true, kind: row.kind, value: row.value };
}

/* Review A H1: a validated block means nothing on its own. It must describe the Mega form the authoritative permit was issued
 * for — the permit's `form` and its `dex` — so a client cannot carry dex 6 while presenting the passive of dex 65. The bound
 * block is what the room retains, and the permit therefore carries the passive it authorised. */
export function bindCoopPassive(block, permit) {
  if (!block) return { ok: false, error: 'missing' };
  if (!permit || typeof permit.form !== 'string' || !Number.isSafeInteger(permit.dex)) return { ok: false, error: 'permit' };
  if (block.formKey !== permit.form) return { ok: false, error: 'form' };
  if (Number(String(block.formKey).split('/')[0]) !== permit.dex) return { ok: false, error: 'dex' };
  const checked = validateCoopPassive(block);
  if (!checked.ok) return { ok: false, error: checked.error };
  // The retained block is the canonical consumer block: the same shape a peer sends, including version and kind, so it passes
  // coopPeer before and after binding and the room can store it verbatim.
  return { ok: true, passive: Object.freeze({ version: 'coop-mega/2', formKey: block.formKey, passiveId: block.passiveId,
    revision: block.revision, kind: checked.kind, value: checked.value }) };
}

/* Review A H2: a run carries one Mega admission version. The value is fixed by the first operation that presents it and every
 * later operation must agree, so a room can never mix coop-mega/1 and coop-mega/2 inside one run. Callers with an existing
 * legacy Directory run treat its missing field as v1; v1 has no stored version field. */
export function agreeRunVersion(current, requested) {
  // An absent body is the released coop-mega/1 identity, not "anything goes": a legacy request can never join a v2 run and a
  // v2 request can never join a released run, in either order.
  const legacy = 'coop-mega/1', resolved = requested === undefined || requested === null ? legacy : requested;
  // The first operation fixes the run identity; every later operation must match it exactly, an absent body included.
  if (current === undefined || current === null) return { ok: true, version: resolved };
  if (current !== resolved) return { ok: false, error: 'version' };
  return { ok: true, version: resolved };
}

/* R1 refresh: a re-issued permit keeps the passive the member already had for the same form, and never invents one. */
export function carryPassive(prior, fresh) {
  if (!fresh || typeof fresh !== 'object') return fresh;
  const block = prior && prior.passive && prior.form === fresh.form && prior.dex === fresh.dex ? prior.passive : null;
  return block ? { ...fresh, passive: block } : fresh;
}
