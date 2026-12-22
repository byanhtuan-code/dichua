/* Reviewed co-op Mega passives. The solo runtime owns the common rollout flag. */
G.CoopPassives = (() => {
  // One kind table: the single knob name each kind accepts, the band that keeps a data typo from shipping, and the fixed
  // constants that are not owner knobs. A tenth of a second or a pixel of radius is a code change with its own review.
  const KINDS = Object.freeze({
    'pulse-damage': Object.freeze({ knob: 'pulseDamage', min: 0.01, max: 0.6, radius: 96, every: 0.6 }),
    'wave-damage': Object.freeze({ knob: 'waveDamage', min: 0.05, max: 0.35, radius: 150, every: 1.4 }),
    'lifesteal': Object.freeze({ knob: 'siphon', min: 0.005, max: 0.25 }),
    'pulse-stun': Object.freeze({ knob: 'pulseEvery', min: 1, max: 30, radius: 110, stun: 0.7 }),
    'pulse-slow': Object.freeze({ knob: 'pulseEvery', min: 1.5, max: 8, radius: 130, slow: 0.55, slowDur: 0.9 }),
    'regen': Object.freeze({ knob: 'regenRate', min: 0.005, max: 0.04 }),
    'flat-damage': Object.freeze({ knob: 'damageBonus', min: 0.05, max: 0.25 }),
    'flat-resist': Object.freeze({ knob: 'resist', min: 0.05, max: 0.25 }),
    'swift': Object.freeze({ knob: 'cooldown', min: 0.05, max: 0.2 })
  });
  const DAMAGING = new Set(['pulse-damage', 'wave-damage']);
  // Kyogre stays held by its release flag and is excluded from the server allowlist.
  const RELEASES = Object.freeze({ '382/f/0001': 'mega382V1' });
  const ROW_KEYS = ['descKey', 'dex', 'formKey', 'kind', 'nameKey', 'passiveId', 'tuning', 'types'].sort().join(',');
  const ID_PREFIX = 'mega-passive-';
  // Reused caps of the existing lifesteal queue (js/data/proto-config.js ITEM_EFFECTS), so a passive heal obeys the same
  // per-second and per-queue limits as every other heal from damage.
  const queueCap = () => G.ITEM_EFFECTS?.bellQueue ?? 0.08;
  const enabled = () => G.MegaPassives?.FLAG === true;

  let rowsByKey;
  function buildRowIndex() {
    const list = G.COOP_MEGA_PASSIVES || [], forms = G.PLAYER_MEGAS || [];
    const seenForm = new Set(), seenDex = new Set(), seenId = new Set();
    return new Map(list.flatMap(row => {
      if (!row || Object.keys(row).sort().join(',') !== ROW_KEYS) return [];
      const form = forms.find(form => form.key === row.formKey && form.dex === row.dex);
      const kind = KINDS[row.kind], knobs = row.tuning && typeof row.tuning === 'object' ? Object.keys(row.tuning) : null;
      if (!form || !kind || !knobs || knobs.length !== 1 || knobs[0] !== kind.knob) return [];
      if (seenForm.has(row.formKey) || seenDex.has(row.dex) || seenId.has(row.passiveId)) return [];
      const value = row.tuning[kind.knob];
      if (typeof row.passiveId !== 'string' || row.passiveId !== ID_PREFIX + row.dex) return [];
      if (!Number.isFinite(value) || value < kind.min || value > kind.max) return [];
      if (row.nameKey !== 'megaPassive.' + row.dex + '.name' || row.descKey !== 'megaPassive.' + row.dex + '.desc') return [];
      // A damage type must exist in the shared palette, the same table combat colours use (js/core/util.js TYPE_COLOR).
      if (!Array.isArray(row.types) || row.types.some(type => !(G.U?.TYPE_COLOR?.[type]))) return [];
      // Only a damaging pulse or wave carries damage types; every other kind stays untyped so no stray multiplier applies.
      if (DAMAGING.has(row.kind) !== (row.types.length > 0)) return [];
      seenForm.add(row.formKey); seenDex.add(row.dex); seenId.add(row.passiveId);
      return [[row.formKey, row]];
    }));
  }
  const lookup = key => (rowsByKey ??= buildRowIndex()).get(key) || null;

  const released = row => !RELEASES[row.formKey] || G.MEGA_FLAGS?.[RELEASES[row.formKey]] === true;

  /* Parse the lobby advertisement or the authenticated run snapshot into an immutable allowlist. */
  const COOP_VERSION = 'mega-passives-coop/1';
  function parseConfig(raw) {
    if (!raw || raw.version !== COOP_VERSION || !/^[a-f0-9]{8}$/.test(raw.revision || '') ||
        !raw.forms || typeof raw.forms !== 'object' || Array.isArray(raw.forms)) return null;
    const forms = Object.create(null);
    for (const [key, value] of Object.entries(raw.forms)) {
      if (typeof value?.passiveId !== 'string' || typeof value?.kind !== 'string' ||
          typeof value?.value !== 'number' || !Number.isFinite(value.value)) return null;
      forms[key] = Object.freeze({ passiveId: value.passiveId, kind: value.kind, value: value.value });
    }
    return Object.freeze({ version: raw.version, revision: raw.revision, forms: Object.freeze(forms) });
  }
  const COOP_FINGERPRINT = 'coop-mega/2';
  const runConfig = () => enabled() && G.Coop?.active && G.Coop.megaRunVersion === COOP_FINGERPRINT
    ? G.Coop.megaRunPassives : null;
  const knobOf = row => row.tuning[KINDS[row.kind].knob];
  /* A co-op activation needs all three: the shared flag, a readable allowlist and the exact row the server lists for that
   * form — same passive, same kind and the same DRAFT value. Any mismatch (a stale table, a held form, a number drift, a
   * typo) fails closed to no passive. */
  function coopAllowed(row) {
    const listed = row && runConfig()?.forms[row.formKey];
    return !!listed && listed.passiveId === row.passiveId && listed.kind === row.kind &&
      Math.abs(listed.value - knobOf(row)) < 1e-12;
  }
  const coopState = (raw = G.COOP_CONFIG?.megaPassives) => {
    const config = enabled() && parseConfig(raw);
    return Object.freeze({ enabled: !!config, version: config?.version || null, revision: config?.revision || null });
  };

  /* The v2 fingerprint identifies the exact form, table revision and reviewed value. */
  function fingerprintOf(row) {
    return Object.freeze({ version: COOP_FINGERPRINT, formKey: row.formKey, passiveId: row.passiveId, revision: runConfig().revision,
      kind: row.kind, value: knobOf(row) });
  }
  function coopFingerprint(player) {
    const row = live(player);
    return row ? fingerprintOf(row) : null;
  }
  /* Review A F3: fingerprint the authorised target form, not an already applied local marker. Fresh preparation runs before the
   * marker exists, so this is the only correct source there. */
  function coopFingerprintFor(formKey) {
    if (!enabled()) return null;
    const row = lookup(formKey);
    return row && released(row) && coopAllowed(row) ? fingerprintOf(row) : null;
  }
  /* Degradation rule for a peer block: anything that is not an exact coop-mega/2 block for the same form, revision and value
   * is treated as "this peer has no passive". It never throws on a malformed block. */
  function coopPeer(peer, formKey) {
    if (!enabled() || !peer || typeof peer !== 'object' || peer.version !== COOP_FINGERPRINT || peer.formKey !== formKey) return null;
    const row = lookup(formKey), config = runConfig();
    if (!row || !config || !coopAllowed(row) || peer.passiveId !== row.passiveId || peer.kind !== row.kind || peer.revision !== config.revision) return null;
    if (typeof peer.value !== 'number' || !Number.isFinite(peer.value) || Math.abs(peer.value - knobOf(row)) > 1e-12) return null;
    return Object.freeze({ passiveId: row.passiveId, revision: config.revision, kind: row.kind, value: knobOf(row) });
  }
  const coopVersion = () => COOP_FINGERPRINT;

  function live(player) {
    const game = G.Game;
    if (!player || game?.player !== player || game.state !== 'playing') return null;
    return coopLive(player);
  }

  /* Co-op gate (COOP-PLAN.md 2.3): the solo gate's shape plus the shared flag, the server allowlist and the co-op marker.
   * R3 limits authoritative pulses to the host. Guests can apply their own stats or healing locally. */
  function coopLive(player) {
    if (!enabled() || !player) return null;
    if (player.remote === true) return null;
    if (G.Game?.duel || G.Game?.training || G.Game?.daily || G.Game?.event) return null;
    const form = player.playerMega;
    if (!form || form.kind !== 'coop' || form.dex !== player.dex || typeof form.key !== 'string') return null;
    if (player.dead || player.visualDisposed || player.evolving) return null;
    const row = lookup(form.key);
    return row && row.dex === player.dex && released(row) && coopAllowed(row) ? row : null;
  }

  const state = new WeakMap();
  function clear(player) {
    state.delete(player);
    const share = player.bellPassive || 0;
    if (share > 0) {
      player.bellHeal = Math.max(0, player.bellHeal - share);
      player.bellPassive = 0;
    }
  }

  function stat(player, kind, fallback) {
    const row = live(player);
    return row?.kind === kind ? knobOf(row) : fallback;
  }

  /* Pulse damage uses the exported native adapter over the real hit(): type chart, weather, crit, super-effective labels,
   * run-item statuses and the damage report all behave as for a normal hit. No effect of its own is drawn (owner 16.11). */
  function pulseDamage(player, row, kind) {
    const dmg = player.atk * row.tuning[KINDS[row.kind].knob];
    if (!Number.isFinite(dmg) || dmg <= 0) return 0;
    const move = { type: row.types[0], id: row.passiveId };
    let hits = 0;
    for (const e of G.EnemyMgr.queryCircle(player.x, player.y, kind.radius) || []) {
      if (!e || e.dead || e.remote) continue;
      G.Combat.packHit(player, e, dmg, move, { passive: row.passiveId });
      hits++;
    }
    return hits;
  }

  /* A short stun on nearby ordinary foes. Bosses and judges are excluded outright; rift legends keep their own stun
   * immunity and recovery rules inside applyStun (js/entities/enemy.js). */
  function pulseStun(player, row, kind) {
    let stunned = 0;
    for (const e of G.EnemyMgr.queryCircle(player.x, player.y, kind.radius) || []) {
      if (!e || e.dead || e.remote || e.boss || e.judge || typeof e.applyStun !== 'function') continue;
      e.applyStun(kind.stun);
      stunned++;
    }
    return stunned;
  }

  /* A slowing field around the body. applySlow is the engine's own slow (the same one items and ice use), so bosses keep
   * whatever resistance they already have and a co-op replica is skipped here. */
  function pulseSlow(player, row, kind) {
    let slowed = 0;
    for (const e of G.EnemyMgr.queryCircle(player.x, player.y, kind.radius) || []) {
      if (!e || e.dead || e.remote || typeof e.applySlow !== 'function') continue;
      e.applySlow(kind.slow, kind.slowDur);
      slowed++;
    }
    return slowed;
  }

  /* Damage dealt feeds the one native lifesteal queue (player.bellHeal) and its cap, so an equipped Shell Bell and a passive
   * can never add up to twice the specified allowance. The passive part is tracked separately only for attribution. */
  function onDealt(player, dmg) {
    const row = live(player);
    if (!row || row.kind !== 'lifesteal') return 0;
    if (!Number.isFinite(dmg) || dmg <= 0) return 0;
    const before = player.bellHeal || 0, cap = player.maxHp * queueCap();
    const added = Math.min(Math.max(0, cap - before), dmg * row.tuning.siphon);
    if (!(added > 0)) return 0;
    player.bellHeal = before + added;
    player.bellPassive = (player.bellPassive || 0) + added;
    return added;
  }

  function healSource(player) {
    const row = live(player);
    return row?.kind === 'lifesteal' && player.bellPassive > 0 ? row.passiveId : null;
  }

  function update(player, dt) {
    const row = live(player);
    if (!row || !Number.isFinite(dt) || dt <= 0) return 0;
    if (row.kind === 'regen') {
      player.heal(player.maxHp * row.tuning.regenRate * dt, row.passiveId);
      return 0;
    }
    return COOP_HOST_KINDS.has(row.kind) ? tickHost(player, row, dt) : 0;
  }

  /* The host's local update applies a pulse to authoritative enemies once per period. The timer belongs to the
   * committed marker, so a replacement or revoked activation cannot inherit elapsed time. */
  const COOP_HOST_KINDS = new Set(['pulse-damage', 'wave-damage', 'pulse-stun', 'pulse-slow']);
  function coopTickHost(dt) {
    const player = G.Game?.player, row = live(player);
    return row && COOP_HOST_KINDS.has(row.kind) && Number.isFinite(dt) && dt > 0 ? tickHost(player, row, dt) : 0;
  }

  function tickHost(player, row, dt) {
    if (G.Coop?.isHost !== true) return 0;
    const kind = KINDS[row.kind], every = DAMAGING.has(row.kind) ? kind.every : row.tuning.pulseEvery;
    let timer = state.get(player);
    if (timer?.marker !== player.playerMega) {
      timer = { marker: player.playerMega, elapsed: 0 };
      state.set(player, timer);
    }
    timer.elapsed += dt;
    if (timer.elapsed < every) return 0;
    timer.elapsed -= every;
    if (row.kind === 'pulse-stun') return pulseStun(player, row, kind);
    if (row.kind === 'pulse-slow') return pulseSlow(player, row, kind);
    return pulseDamage(player, row, kind);
  }

  return Object.freeze({ lookup, activeFor: live, clear, update, onDealt, healSource, stat,
    parseConfig, coopState, coopAllowed, coopFingerprint, coopFingerprintFor, coopPeer, coopVersion, coopTickHost,
    coopTimerOf: player => state.get(player)?.elapsed || 0 });
})();
