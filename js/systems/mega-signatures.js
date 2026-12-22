/* Bind committed local Mega signatures without rewriting learned moves, slots, saves or shared definitions. */
G.MegaSignatures = (() => {
  // One owner-playtest tuning knob for every form; no per-form damage multipliers.
  const POWER_DRAFT = 1.10;
  // DRAFT for owner playtest (one knob, owner 17.11): every Mega signature recasts after this fixed time in seconds,
  // whatever the base move's cooldown or cooldown reduction.
  const SIGNATURE_CD_SECONDS = 3;
  // Rollout (owner 17.11: 282 first, the other forms only after the owner's OK on 282): the signature gameplay contract (fixed cooldown, aim at a
  // live enemy, wait for one) applies only to the forms listed here, and only while their release flag is exactly true. Every other
  // signature, and these with the flag off, keep the ordinary move's cooldown, aim and prerequisites unchanged.
  const CONTRACT_FLAGS = Object.freeze({ 'mega-signature-282': 'mega282V1', 'mega-signature-303': 'mega303V1', 'mega-signature-334': 'mega334V1', 'mega-signature-354': 'mega354V1', 'mega-signature-359': 'mega359V1', 'mega-signature-380': 'mega380V1', 'mega-signature-362': 'mega362V37', 'mega-signature-65': 'mega65C145', 'mega-signature-80': 'mega80C145', 'mega-signature-248': 'mega248C145', 'mega-signature-94': 'mega94C145', 'mega-signature-115': 'mega115C145', 'mega-signature-323': 'mega323V1', 'mega-signature-150': 'mega150C145', 'mega-signature-227': 'mega227V1', 'mega-signature-319': 'mega319V1', 'mega-signature-229': 'mega229V1', 'mega-signature-428': 'mega428V1', 'mega-signature-302': 'mega302V1', 'mega-signature-530': 'mega530V1', 'mega-signature-381': 'mega381V1', 'mega-signature-382': 'mega382V1', 'mega-signature-383': 'mega383V1', 'mega-signature-384': 'mega384V1', 'mega-signature-448': 'mega448V1', 'mega-signature-475': 'mega475V1', 'mega-signature-719': 'mega719V1' });
  // Co-op rollout (owner 19.11: Mega moves for every player in co-op who owns the Mega, damage as solo): one flag per form,
  // OFF until the owner's playtest. A form listed here casts its signature in co-op only while its flag is exactly true.
  const COOP_FLAGS = Object.freeze({ 'mega-signature-150': 'coopMega150' });
  const coopOn = id => typeof id === 'string' && Object.hasOwn(COOP_FLAGS, id) && G.MEGA_FLAGS?.[COOP_FLAGS[id]] === true;
  // Per-signature aim from the accepted reference (only under the contract): reach = target search radius, cluster = crowd radius
  // (aim at the densest group, counted within this radius). 303: the reference's crowdNear(player, 50, 230).
  const SIG_AIM = Object.freeze({ 'mega-signature-303': Object.freeze({ reach: 230, cluster: 50 }), 'mega-signature-334': Object.freeze({ reach: 276, cluster: 90 }), 'mega-signature-354': Object.freeze({ reach: 220, cluster: 0 }), 'mega-signature-359': Object.freeze({ reach: 172.5, cluster: 0 }), 'mega-signature-227': Object.freeze({ reach: 122, cluster: 50 }), 'mega-signature-319': Object.freeze({ reach: 250, cluster: 0 }), 'mega-signature-229': Object.freeze({ reach: 270, cluster: 90 }), 'mega-signature-428': Object.freeze({ reach: 240, cluster: 50 }), 'mega-signature-302': Object.freeze({ reach: 270, cluster: 0 }), 'mega-signature-530': Object.freeze({ reach: 93.75, cluster: 18.75 }), 'mega-signature-381': Object.freeze({ reach: 260, cluster: 0 }), 'mega-signature-382': Object.freeze({ reach: 260, cluster: 0 }), 'mega-signature-383': Object.freeze({ reach: 72.5, cluster: 20 }), 'mega-signature-384': Object.freeze({ reach: 260, cluster: 90 }), 'mega-signature-448': Object.freeze({ reach: 250, cluster: 0 }), 'mega-signature-475': Object.freeze({ reach: 560, cluster: 0 }), 'mega-signature-719': Object.freeze({ reach: 520, cluster: 0 }) });
  // Signatures whose area is drawn around the caster (not thrown): a live enemy counts only inside that area, and the caster faces the
  // densest group in it. The module owns the area geometry of its accepted art.
  const CASTER_AREA = Object.freeze({ 'mega-signature-362': () => G.MegaBlizzard362, 'mega-signature-65': () => G.MegaPsychic65, 'mega-signature-80': () => G.MegaShell80, 'mega-signature-115': () => G.MegaRockSlide115, 'mega-signature-150': () => G.MegaPsywave150, 'mega-signature-381': () => G.MegaLuster381, 'mega-signature-383': () => G.MegaPrecipice383, 'mega-signature-475': () => G.MegaPsychoCut475 });
  // Area moves aim at the densest enemy cluster: enemies within this radius of a candidate count as its cluster.
  const CLUSTER_R = 90;
  const AREA_SIGNATURES = new Set(['mega-signature-323']);
  const AREA_KINDS = new Set(['nova', 'aura', 'meteor', 'mine', 'turret', 'quake', 'vortex', 'stun', 'trail', 'spin']);
  const ROW_KEYS = ['baseMoveId', 'damageTypes', 'descriptionKey', 'dex', 'effectId', 'formKey', 'nameKey', 'signatureId', 'tuning'].sort().join(',');
  function types(form) {
    const pack = G.MEGA_PACK2?.byDex?.[form.dex] || G.MEGA_PACK2?.archivedForms?.find(entry => entry.dex === form.dex);
    // Megas 254, 491, 780, 807, 691, 978 and 701 have no Mega scene yet (js/data/mega-new-forms.js): their palette and accent come from
    // their release row. Only these, so a later new form keeps its types unchanged until it gets its own signature.
    const scene = G.MEGA_SCENE?.[form.dex] || (form.dex === 254 || form.dex === 491 || form.dex === 780 || form.dex === 807 || form.dex === 691 || form.dex === 978 || form.dex === 701 ? G.MEGA_NEW_FORMS_RELEASE?.find(row => row.dex === form.dex && G.MEGA_FLAGS?.[row.flag] === true) : undefined);
    return pack?.types ? [...pack.types] : [...new Set([scene?.palette, scene?.accent].filter(Boolean))];
  }
  // A second move of the same form (Mega 719 Diamond Storm, flag mega719V2) keeps its own text under megaSignature.<dex>.v2.*; every other
  // row keeps megaSignature.<dex>.name/.desc.
  const textVariant = row => row.dex === 719 && G.MEGA_FLAGS?.mega719V2 === true ? '.v2' : '';
  function list() {
    const rows = G.MEGA_SIGNATURE_PARTS || [], counts = new Map(), ids = new Map();
    for (const row of rows) {
      counts.set(row?.formKey, (counts.get(row?.formKey) || 0) + 1);
      ids.set(row?.signatureId, (ids.get(row?.signatureId) || 0) + 1);
    }
    return Object.freeze(rows.flatMap(row => {
      const form = G.PLAYER_MEGAS?.find(form => form.key === row?.formKey && form.dex === row.dex);
      if (!form || Object.keys(row).sort().join(',') !== ROW_KEYS || counts.get(row.formKey) !== 1 || ids.get(row.signatureId) !== 1 ||
          row.baseMoveId !== G.startMoveOf(form.dex) || !G.Moves?.BY_ID?.[row.baseMoveId] ||
          row.signatureId !== 'mega-signature-' + form.dex || row.effectId !== row.signatureId ||
          row.nameKey !== 'megaSignature.' + form.dex + textVariant(row) + '.name' || row.descriptionKey !== 'megaSignature.' + form.dex + textVariant(row) + '.desc' ||
          row.tuning !== 'megaSignaturePower' || JSON.stringify(row.damageTypes) !== JSON.stringify(types(form))) return [];
      return [Object.freeze({ ...row, damageTypes: Object.freeze([...row.damageTypes]) })];
    }));
  }
  const lookup = key => list().find(row => row.formKey === key) || null;
  /* relaxed: the same binding without the live-run gates (dead, state), for the run-end move list and damage report. */
  function committed(player, relaxed = false) {
    const game = G.Game, active = player?.playerMega;
    if (!game || game.player !== player || (!relaxed && game.state !== 'playing') || game.training !== false || game.daily || game.event ||
        game.duel || (G.Coop?.active && !coopReady(player)) || !player || (!relaxed && player.dead) || player.remote || player.evolving ||
        player.visualDisposed || active?.dex !== player.dex) return null;
    if (G.Coop?.active) return coopCommitted(player, active);
    if (!Number.isFinite(active.at)) return null;
    const row = lookup(active.key);
    if (!row || row.dex !== player.dex) return null;
    if (G.MegaMode?.isPlayer?.(player)) return active.kind === 'mega-mode' ? row : null;
    // The KO-driven temporary Mega binds its signature only while it is live (KoMega owns the state); fail closed otherwise.
    if (active.kind === 'ko') return G.KoMega?.isActive?.(player) ? row : null;
    return active.kind !== 'coop' && active.kind !== 'mega-mode' && active.at >= G.Mega.soloAt ? row : null;
  }
  /* Co-op: only the local player's own Mega, and only one the co-op consumer installed from a server snapshot (kind 'coop':
     G.CoopMega.consume, permit issued after the server read the member's ownership). The client never asserts ownership. */
  function coopReady(player) {
    const active = player?.playerMega, row = active?.kind === 'coop' ? lookup(active.key) : null;
    return !!row && player === G.Coop?.local && !G.MegaMode?.isPlayer?.(player) && coopOn(row.signatureId);
  }
  function coopCommitted(player, active) {
    const row = coopReady(player) ? lookup(active.key) : null;
    return row && row.dex === player.dex && row.formKey === active.key ? row : null;
  }
  // Damage is the solo value (owner 19.11: co-op damage as in solo): one copy for solo, co-op and the co-op replay.
  function bind(row, move) {
    // Derived native stats caches belong to the pre-Mega move, never to its signature copy.
    const { _eff, _effKey, ...native } = move;
    return { ...native, type: row.damageTypes[0], dmg: move.dmg * POWER_DRAFT,
      name: G.L(row.nameKey), desc: G.L(row.descriptionKey), megaSignature: row.signatureId,
      megaEffect: row.effectId, megaFormKey: row.formKey, damageTypes: row.damageTypes };
  }
  function resolve(player, move, relaxed = false) {
    if (!move || move.megaSignature) return move;
    const row = committed(player, relaxed);
    if (!row || move.id !== row.baseMoveId || !Number.isFinite(move.dmg)) return move;
    return bind(row, move);
  }
  /* Co-op wire: the signature id to append to this local cast's 'c' event, or null (nothing appended: the 1.45 bytes). */
  function wire(player, move) {
    if (!G.Coop?.active || player !== G.Coop.local) return null;
    const id = resolve(player, move)?.megaSignature;
    return coopOn(id) ? id : null;
  }
  /* Co-op replay of a teammate's cast (draw-only ghost): tag the native copy with the signature only when the form's co-op flag is on
     here and the sender's replica holds a server-installed co-op Mega of exactly that form (G.Mega.setCoopVisual from the snapshot). */
  function ghost(player, move, id) {
    const row = coopOn(id) && G.Coop?.active ? byId(id) : null, active = player?.playerMega;
    if (!row || !player || player === G.Coop.local || active?.kind !== 'coop' || active.key !== row.formKey || active.dex !== row.dex ||
        player.dex !== row.dex || !move || move.megaSignature || move.id !== row.baseMoveId || !Number.isFinite(move.dmg)) return move;
    return bind(row, move);
  }
  /* The local co-op caster's own signature targets this client's foes: replicas on a guest (hits reach the host through
     Enemy.hurt -> G.Coop.hit), host-owned foes on the host. False everywhere else, so solo targeting is unchanged. */
  const coopCaster = (player, move) => !!G.Coop?.active && !!player && player === G.Coop.local && !player.remote && coopOn(move?.megaSignature);
  /* Display copy (name, type, signature id) of a learned move, also after the run ended; damage is untouched. */
  const view = (player, move) => resolve(player, move, true);
  /* True when the learned move is a committed signature under the gameplay contract (listed in CONTRACT_FLAGS, flag exactly true). */
  const hasContract = resolved => {
    const flag = CONTRACT_FLAGS[resolved?.megaSignature];
    return (!!flag && G.MEGA_FLAGS?.[flag] === true) || G.MegaGameplay?.handles(resolved) === true;
  };
  const contract = (player, move) => hasContract(resolve(player, move));
  /* Solo signatures under the contract may use the passive's signature cooldown rule when enabled. */
  const cooldown = (player, move, ordinary) => {
    const resolved = resolve(player, move);
    if (!hasContract(resolved)) return ordinary;
    const own = G.MegaGameplay?.cooldownFor?.(resolved);
    if (own) return own(player, resolved, ordinary);
    if (G.Coop?.active || G.MegaPassives?.FLAG !== true) return SIGNATURE_CD_SECONDS;
    return SIGNATURE_CD_SECONDS * G.MegaPassives.cooldownMul(resolved?.megaFormKey, { enabled: true, signature: true });
  };
  /* Aim of a signature cast: projectile-like and beam-like moves face the nearest live enemy inside reach, area moves the
     densest cluster; null (keep the facing) for a non-signature move or with no enemy. Returns { angle, target, x, y }. */
  function aim(player, move, enemies, reach) {
    if (!contract(player, move) || !Number.isFinite(reach)) return null;
    const ownAim = G.MegaGameplay?.aimFor(resolve(player, move));
    if (ownAim) return ownAim(player, enemies);
    const own = SIG_AIM[resolve(player, move)?.megaSignature];
    if (own) reach = own.reach;
    const disc = CASTER_AREA[resolve(player, move)?.megaSignature]?.(), centre = disc && disc.centre(player);
    if (disc?.search) return disc.search(player, enemies);
    const live = [], replicas = coopCaster(player, resolve(player, move));
    for (const e of enemies || []) if (e && !e.dead && (!e.remote || replicas) && Number.isFinite(e.x) && Number.isFinite(e.y) &&
      (disc ? disc.inside(centre, e) : Math.hypot(e.x - player.x, e.y - player.y) <= reach)) live.push(e);
    if (!live.length) return null;
    const d = e => Math.hypot(e.x - player.x, e.y - player.y);
    let target = live[0], x, y;
    if (own || disc || AREA_KINDS.has(move.kind) || AREA_SIGNATURES.has(resolve(player, move)?.megaSignature)) {
      let best = -1;
      const cr = own ? own.cluster : CLUSTER_R;
      for (const c of live) {
        const near = live.filter(e => Math.hypot(e.x - c.x, e.y - c.y) <= cr);
        if (near.length > best || (near.length === best && d(c) < d(target))) {
          best = near.length; target = c;
          x = near.reduce((a, e) => a + e.x, 0) / near.length; y = near.reduce((a, e) => a + e.y, 0) / near.length;
        }
      }
    } else {
      for (const e of live) if (d(e) < d(target)) target = e;
      x = target.x; y = target.y;
    }
    return { angle: Math.atan2(y - player.y, x - player.x), target, x, y };
  }
  const byId = id => list().find(row => row.signatureId === id) || null;
  return Object.freeze({ list, lookup, resolve, view, byId, committed, types, contract, cooldown, aim, wire, ghost, coopCaster, coopOn, get power() { return POWER_DRAFT; }, get cooldownSeconds() { return SIGNATURE_CD_SECONDS; } });
})();
