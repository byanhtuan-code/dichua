G.MegaMode = (() => {
  const players = new WeakSet();
  const EARLY_SECONDS = 180;
  const EARLY_DAMAGE_DRAFT = 0.90;
  /* One tuning value, three playtest presets. The default is the draft above and every preset is memory-only: nothing is
     written to the save or to storage, and no other balance value moves. */
  const DRAFTS = Object.freeze([EARLY_DAMAGE_DRAFT, 0.95, 1]);
  let draft = EARLY_DAMAGE_DRAFT;
  /* The pending marker names the one save that carries a Mega settlement. It is honoured only by the page session that
     wrote it: a reload or a crash drops an unfinished claim (no rewards were granted for it), and a finished claim that
     the server refuses on a flag rollback is abandoned with the pre-run copy (abandon). Recovery data stays in this
     browser and never enters the save, a request body or another account. */
  const SNAP_KEY = 'pt.mega.pre';
  const ACTIVE_TTL = 30 * 60 * 1000;
  const SESSION = Math.random().toString(36).slice(2) + Date.now().toString(36);
  let snapshot = null;
  let regionProof = null, proofRequest = 0;
  /* The production gate is the server answer alone: /api/config carries megaModeEnabled when the release flag is on, and
     an older server without the field leaves the mode hidden. The local playtest switch may only force it on a loopback
     host, so no deployed page can open the mode from the client. */
  const localStand = () => { try { return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname); } catch (e) { return false; } };
  const enabled = () => G.Cloud?.megaModeEnabled === true && (!localStand() || G.MEGA_MODE_ENABLED === true);
  const clone = value => JSON.parse(JSON.stringify(value));
  const storage = () => { try { return typeof localStorage === 'object' && localStorage ? localStorage : null; } catch (e) { return null; } };
  function readSnapshot() {
    if (snapshot) return snapshot;
    try { const raw = storage()?.getItem(SNAP_KEY); snapshot = raw ? JSON.parse(raw) : null; } catch (e) { snapshot = null; }
    return snapshot;
  }
  function writeSnapshot(value) {
    snapshot = value;
    const store = storage();
    if (!store) return;                                    // No storage at all: this page still holds its own copy.
    const put = () => { value ? store.setItem(SNAP_KEY, JSON.stringify(value)) : store.removeItem(SNAP_KEY); };
    try { put(); return; } catch (e) { /* Quota: free the expendable ranking caches and try once more, as db.js does for the save. */ }
    try {
      for (let i = store.length - 1; i >= 0; i--) { const key = store.key(i); if (key && /^ps\.rk\.c\./.test(key)) store.removeItem(key); }
      put(); return;
    } catch (e) { /* Still refused. */ }
    // A settlement this page could not store is not kept in memory either: abandon then keeps the progress and drops only the claim, as it does after a reload, where only the
    // stored copy (settled: null) is read (Review A on af1bfdb1: the same tab used to roll 602 back to 500).
    if (value && typeof value.settled === 'string') snapshot = { ...value, settled: null };
  }

  function choices() {
    if (!enabled()) return [];
    const proof = G.Mega?.soloProofView?.();
    const region = confirmedRegionProof();
    return G.PLAYER_MEGAS.filter(form => (proof?.owned.includes(form.dex) || region?.owned.includes(form.key)) &&
      form.key !== '382/f/0001' && G.MegaForms?.isHidden?.(form.key) !== true &&
      G.DEX_BY[form.dex] && G.SPRITE_FORMS[form.key] && G.MEGA_SCENE?.[form.dex]?.art);
  }

  const needsRegionProof = () => enabled() && G.Cloud?.signedIn === true && G.DB?.guest !== true &&
    (G.Cloud.megaRegionPools === true || G.Cloud.megaLevels === true);
  const proofIdentity = () => G.Server?.campaignIdentity?.() ?? G.Server?.historyKey?.();
  function confirmedRegionProof() {
    return needsRegionProof() && regionProof && regionProof.identity === proofIdentity() && regionProof.created === G.DB?.save?.created
      ? regionProof : null;
  }
  function refreshRegionProof(dex) {
    if (!needsRegionProof() || (dex !== undefined && G.Mega?.soloProofView?.()?.owned.includes(dex))) return;
    const request = ++proofRequest, created = G.DB?.save?.created, initialIdentity = proofIdentity();
    regionProof = null;
    const current = () => request === proofRequest && needsRegionProof() && G.DB?.save?.created === created;
    return (async () => {
      if (!Number.isSafeInteger(created) || created < 0 || !G.Cloud.api) return false;
      if (!initialIdentity) await G.Server?.refresh?.();
      const identity = proofIdentity(), owner = G.Server?.historyKey?.();
      if (!current() || !owner || !identity || (initialIdentity && identity !== initialIdentity)) return false;
      const { status, body } = await G.Cloud.api('/api/save?megaModeProof=1');
      if (current() && proofIdentity() === identity &&
          status === 200 && body?.owner === owner && body.created === created && Array.isArray(body.owned) &&
          body.owned.every(key => typeof key === 'string')) {
        regionProof = { identity, created, owned: body.owned };
        return true;
      }
      return false;
    })().catch(() => false);
  }

  /* What the selection screen must say. A readable proof with no owned form is a different answer from an unreadable one,
     and only the first is a reason to send the player to unlock something. */
  function ownership() {
    if (!enabled()) return 'disabled';
    if (needsRegionProof() && !confirmedRegionProof()) return 'unconfirmed';
    if (choices().length) return 'ready';
    const proof = G.Mega?.soloProofView?.();
    if (needsRegionProof()) return confirmedRegionProof() ? 'none' : 'unconfirmed';
    if (!proof || !Array.isArray(proof.owned)) return G.MegaForms?.localReady?.() ? 'none' : 'unconfirmed';
    return 'none';
  }

  function admission(coop, options) {
    if (!options.megaMode) return null;
    if (!enabled() || G.Game?.state !== 'ui' || coop || G.Coop?.active || G.Coop?.restoreTerminal || G.Coop?.restoreCommitting || options.daily || options.event || options.duel || options.training) {
      throw Error('Mega mode requires an enabled solo run');
    }
    const pendingClaim = G.C8MegaClaims?.current && !G.C8MegaClaims.current.ended;
    if (G.C8MegaClaims?.waiting || pendingClaim) throw Error('Another claim session is active');
    const form = choices().find(candidate => candidate.dex === options.megaMode.dex);
    if (!form) throw Error('Mega form ownership is not confirmed');
    return Object.freeze({ ...form });
  }

  function start(player, form) {
    if (!form || player.dex !== form.dex || players.has(player) || !choices().some(candidate => candidate.key === form.key)) throw Error('Mega admission expired');
    const shiny = G.Mega?.megaStyle?.(form.key) === 'shiny' && !!G.SPRITE_FORMS[form.key].sh;
    /* 1.41.3 draws Mega forms 12% larger through one shared scale. The mode starts already Mega, so it asks the same
       helper as the ordinary activation path: its sprite and body height follow the release value, and a build without
       the helper keeps the 1:1 sprite. The mode never carries its own size constant. */
    const scale = typeof G.Mega?.visualScale === 'function' ? G.Mega.visualScale(player, true) : 1;
    const animator = player.makeVisualAnimator(form.key, scale, shiny);
    for (const previous of player.visualAnimators()) previous?.dispose();
    player.evolutionQueue.length = 0;
    player.anim = animator;
    player.bodyH = G.Sprites.bodyHeight(form.key, scale);
    player.playerMega = Object.freeze({ dex: form.dex, key: form.key, at: 0, kind: 'mega-mode' });
    player.atkMul *= G.MEGA_PLAYER.attack;
    player.spdMul *= G.MEGA_PLAYER.speed;
    player.maxHp *= G.MEGA_PLAYER.hp;
    G.MegaRegionClient?.applyLevel?.(player, form.key);      // Mega A2 level, MEGA_LEVELS on only.
    player.hp = player.maxHp;
    players.add(player);
    /* The copy taken here is the state a refused settlement is rolled back to. It is written before the marker, so it
       never carries one. */
    // settled: null until the run's settlement is stored (onSettle); a copy from an older build has no such field.
    writeSnapshot({ created: G.DB.save.created, at: Date.now(), save: clone(G.DB.save), settled: null });
    G.DB.save.megaModePending = { run: G.Game.runEpoch, phase: 'active', at: Date.now(), session: SESSION };
    G.Sprites.preload([form.key], 8000, shiny);
  }

  function finish(player) {
    if (!isPlayer(player)) return;
    G.DB.save.megaModePending = { run: G.Game.runEpoch, phase: 'finished', at: Date.now(), session: SESSION };
  }
  /* The settlement is the save the run's own end stores: game.js calls this right after settleRunRewards, which ends with DB.commit('run'), before any later play can. Its
     content is kept with the pre-run copy, so a refused claim is rolled back only while the save holds exactly that settlement; progress made after it wins, whenever its
     upload is first sent (Review B on 13999449: progress committed before the first upload used to be counted as settlement). Recorded once per pre-run copy. */
  function settled() {
    const save = G.DB?.save, marker = save && save.megaModePending;
    if (!marker || marker.phase !== 'finished' || marker.session !== SESSION) return;
    const kept = readSnapshot();
    if (kept && kept.created === save.created && kept.settled === null) writeSnapshot({ ...kept, settled: settlementText(save) });
  }

  function acknowledge(save, marker, sentAt) {
    if (!marker || marker.phase !== 'finished' || G.DB.save !== save || save.megaModePending !== marker || save.updated !== sentAt) return;
    delete save.megaModePending;
    // The server accepted this claim: the pre-run copy is no longer a rollback source and goes now, whatever the local commit does. A refused commit leaves the marker in the stored
    // save; after a reload and a refused upload, abandon must not find a pre-run copy to put over the accepted result (Review A spot-check on a3e33452).
    writeSnapshot(null);
    G.DB.commit();
  }

  /* The settlement is kept as its full content (every field but the stamp, the marker and base; keys sorted at every level, so key order never matters), and a rollback needs
     the exact same text. A digest is not enough on a destructive path: two different saves with an equal 32-bit hash used to roll later progress back (Review A on 4b419a86). */
  const canonical = value => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const settlementText = value => { const { updated, megaModePending, base, ...rest } = value || {}; return JSON.stringify(canonical(rest)); };


  /* Drop a claim this page can no longer stand behind: an unfinished run of a closed tab or a crashed process, a marker
     of an older format, or one kept past the run lifetime. A finished claim is never dropped here: it is settled by the
     save upload itself (acknowledge, or abandon on a refused record). The pre-run copy stays: it is only ever applied to
     a finished claim of the same save line, and the next Mega run overwrites it. */
  function normalize(save = G.DB?.save) {
    const marker = save && save.megaModePending;
    if (!marker || typeof marker !== 'object' || marker.phase === 'finished') return false;
    const live = marker.phase === 'active' && marker.session === SESSION && marker.run === G.Game?.runEpoch &&
      isPlayer(G.Game?.player) && Date.now() - (marker.at || 0) < ACTIVE_TTL;
    if (live) return false;
    delete save.megaModePending;
    return true;
  }

  /* The server refused this save because the mode is switched off: the record is rejected, so the settlement of that
     run must not be stored either. Put this browser back to its pre-run copy and let the ordinary progress upload. A
     save that moved on since the settlement keeps those later changes; only the claim is dropped then. */
  function abandon(save, marker, sentAt) {
    if (!marker || marker.phase !== 'finished' || G.DB.save !== save || save.megaModePending !== marker) return false;
    const kept = readSnapshot();
    // The run's own settlement, compared as exact content, not the stamp of the upload that was refused (Review A spot-check on a3e33452, Review B on 13999449, Review A on
    // 4b419a86). A settlement that was never observed (null), or only as a 32-bit hash by an unreleased build, rolls nothing back: later progress may sit on it, so only the
    // claim is dropped. A pre-run copy written by an older build has no settlement field and keeps the older stamp rule.
    const exact = !!kept && kept.created === save.created &&
      (typeof kept.settled === 'string' ? settlementText(save) === kept.settled : kept.settled === undefined && save.updated === sentAt);
    delete save.megaModePending;
    if (exact) {
      for (const key of Object.keys(save)) if (!(key in kept.save)) delete save[key];
      Object.assign(save, clone(kept.save));
      delete save.megaModePending;
    }
    // F1: the pre-run copy is dropped only once the save that replaces it is stored (or kept aside for another tab).
    if (G.DB.commit()) writeSnapshot(null);
    return true;
  }

  /* A finished settlement is uploaded at once: waiting out the ordinary run gap would keep the claim open for 30 minutes. */
  const urgent = () => G.DB?.save?.megaModePending?.phase === 'finished';

  function isPlayer(player) { return !!player && players.has(player); }
  function damageFactor(player, seconds) {
    if (!isPlayer(player) || !Number.isFinite(seconds) || seconds < 0) return 1;
    return draft + (1 - draft) * Math.min(1, seconds / EARLY_SECONDS);
  }
  /* Enemy HP and damage multiplier of a Mega-mode run (config G.MEGA_MODE_DIFFICULTY); 1 for every other run. */
  function enemyFactor(player, seconds) {
    const c = G.MEGA_MODE_DIFFICULTY;
    if (!c || !isPlayer(player)) return 1;
    const t = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
    return Math.min(c.end, c.start + (c.end - c.start) * Math.min(1, t / c.rampSeconds));
  }
  /* Scale an already built enemy's HP (after floors and caps) by enemyFactor; a no-op outside Mega mode.
     Damage is not touched here: every enemy already gets enemyFactor each frame via G.Spawner.damageFactor (enemy.js update). */
  function applyEnemy(e, seconds, player = G.Game?.player) {
    const k = enemyFactor(player, seconds);
    if (k !== 1 && e && Number.isFinite(e.maxHp)) e.maxHp = e.hp = Math.round(e.maxHp * k);
    return e;
  }
  /* Playtest presets only: an unknown value is refused, so the tuning knob cannot drift from the three listed drafts. */
  function setDraft(value) {
    const next = DRAFTS.find(candidate => Math.abs(candidate - value) < 1e-9);
    if (next === undefined) return false;
    draft = next;
    return true;
  }

  return Object.freeze({ enabled, choices, ownership, refreshRegionProof, admission, start, finish, settled, acknowledge, normalize, abandon, urgent, isPlayer, damageFactor, enemyFactor, applyEnemy,
    setDraft, presets: DRAFTS, get draft() { return draft; } });
})();
