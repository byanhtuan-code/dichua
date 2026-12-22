/* Cooperative sessions support up to four players in a host-authoritative topology. The host controls enemies, pickups, team XP/levels, the clock and run completion. Each client owns its partner state and forwards enemy hits to the host. Guests render enemy replicas and harmless teammate attack ghosts. Every frame repeats selection/hold state so lost messages cannot leave the team waiting forever. State frames carry partner state, team statistics, enemies and Judgment state; gameplay facts travel independently over ordered reliable event batches. Start messages include seed, host and member identities. */
G.Coop = (() => {
  const ANIMS = ['Idle', 'Walk', 'Attack', 'Shoot', 'Charge', 'Hurt', 'Faint'];
  const COLORS = ['#ffcb3d', '#5fc8ff', '#7ee07a', '#ff8ad8'];
  // Network rate: fifteen messages per second directly, four through the metered relay.
  // Existing traffic limits reduce direct-channel bandwidth
  // and use an even lower frame rate for database relay traffic.
  const RATE_FAST = 1 / 15, RATE_TURN = 1 / 4, RATE_SLOW = 1 / 3;
  // A direct link is not automatically a fast one: a round trip over half a second means the 15 Hz world frame
  // spends most of its life in the queue. Send it at the relay cadence instead, leaving the link for the ordered
  // facts and for the state frame that prunes ghost replicas.
  // Relay 8 Hz (default OFF): only the metered TURN path may send at 8 Hz instead of 4 Hz. The server flag
  // COOP_RELAY_8HZ reaches the client as G.COOP_CONFIG.relay8hz and is latched once per session in begin(), so the
  // rate never changes mid-run. The slow database path and the high-RTT direct path keep their own rates.
  const RATE_TURN_8HZ = 1 / 8;
  let relay8hz = false;
  const rateFor = u => {
    if (G.Net.slow(u)) return RATE_SLOW;
    if (G.Net.viaTurn(u)) return relay8hz ? RATE_TURN_8HZ : RATE_TURN;
    const info = G.Net.info ? G.Net.info(u) : null;
    return info && info.rtt > 500 ? RATE_TURN : RATE_FAST;
  };
  const NEAR = 950;                     // Enemy replication radius for each recipient.
  // A full live-id list rides a normal frame this often. It is small (a few hundred bytes) and makes removal
  // authoritative without waiting for a repair snapshot: a replica created by a frame or left behind by a lost
  // `eg` fact cannot outlive the next list. The old path relied on the 1.2 s prune alone, which a delayed or
  // re-created replica could extend past the five-second ghost bar.
  const KEEP_MS = 2000;

  let active = false, host = false, me = null, hostUid = null;
  let local = null;                     // Local Player instance.
  const mates = new Map();              // uid -> { uid, name, color, pl, connected, q:[], flushT, xpMul }
  let outEv = [];                       // Guest events awaiting delivery to the host.
  let flushT = 0;
  let hitFrom = null;                   // Guest whose hit is being applied, avoiding a duplicate local damage number.
  let api = {};                         // Callbacks supplied by game.js.
  let waiting = new Set();              // Players still choosing a level-up card.
  let selfName = '';                    // The roster name of this client, so the wait line can say "You" before the profile is loaded (reload / rejoin).
  let holds = new Set();                // Players choosing fusion; all simulation waits.
  // Pause the entire team when the host leaves the tab or freezes,
  // rather than leaving host-owned enemies stationary
  // while guests continue with an unfair advantage.
  let hostAway = false, stalled = false, lastHostAt = 0;
  // Track the host's level-up round and the guest's last received/selected round,
  // plus the latest applied hold state.
  let levelSeq = 0, levelNow = 1, seenSeq = 0, doneSeq = 0, lastHo = '';
  const STALL_MS = 2500;
  // No choice screen may hold the team for long. Each client picks its first card itself after PICK_MS;
  // the host stops waiting for a silent player after FORCE_MS (that player's card is applied when it
  // returns). Item and bond choices stop holding the team after HOLD_MS. A guest whose host has been away
  // or silent for AWAY_MAX_MS ends its run with the rewards earned so far; a host that is still on the wire
  // but stopped sending state is reported as stalled, never as a lost connection.
  const PICK_MS = 15000, FORCE_MS = 20000, HOLD_MS = 15000, AWAY_MAX_MS = 120000;
  /* 1.42f host resume (server flag COOP_HOST_RESUME, default off). N = HOST_RESUME_MS is the one place for the window: a reloaded host
     may re-enter its own run when its checkpoint is at most N old. It stays below the guests' Net grace (js/net/net.js GRACE_MS, 45 s) with
     room for the host's boot and login. Snapshot limits are in validateWsnap. */
  const HOST_RESUME_MS = 40000, RESUME_PICK_MS = 1500, RESUME_REQ_MS = 2000, RESUME_FAR = 1400;
  /* HR-F1: what a snapshot pickup may carry is what the game really drops: coins at most 8 (js/entities/enemy.js:284), a Pokeball boost of 0, 1 or G.MEGA.ballBoost (enemy.js:262, systems/economy.js:156),
     tickets worth 1 and counted against the per-run ticket cap (applyWsnap), an egg's value is its tier name (systems/eggs.js:39), XP orbs below the xpBig threshold of 20 (entities/pickup.js:76) or a merged big orb. */
  /* F7: the number of coin pickups a snapshot may place. The honest world holds at most Pickups.MAX = 420 pickups of every kind together (js/entities/pickup.js:4, :31) and the guest's own export stops at 400 entries
     (answerWsreq below), so no honest snapshot carries more than 400 coins; the rest of a forged list is skipped. No reward number is touched: a coin is worth at most 8 (enemy.js:284). */
  const RESUME_COIN_MAX = 400;
  const RESUME_STAT_RUN_MAX_MS = 3600 * 1000;   // game.js RUN_MAX_S: one run cannot last longer, so no saved active time may either
  const RESUME_KINDS = ['egg', 'xp', 'xpBig', 'heal', 'magnet', 'bomb', 'coin', 'ticket', 'ticket10', 'item'];
  function resumePickupValue(kind, v) {
    const n = finiteNum(v) ? Math.round(v) : 0;
    switch (kind) {
      case 'egg': return typeof v === 'string' && Object.hasOwn(G.EGG_TIERS || {}, v) ? v : 'common';
      case 'xp': return Math.max(0, Math.min(n, 20));
      case 'xpBig': return Math.max(0, Math.min(n, 2000));
      case 'coin': return Math.max(0, Math.min(n, 8));
      case 'item': return [0, 1, G.MEGA && G.MEGA.ballBoost].includes(n) ? n : 0;
      case 'ticket': case 'ticket10': return 1;
      default: return 0;
    }
  }
  const resumeDiag = { drops: 0, rejected: 0, disagree: 0 };
  let lastDrop = null;
  let lastFinish = null, resumedRun = null;
  let resumeSynced = null, hostResumeState = null, hostResumed = false, resumeBoot = false, wsAnswerAt = -Infinity;
  const endLatch = new Set();           // runKeys whose orphan end path already ran in this page
  // Down state and revive (v1 scope): a fallen player lies for thirty seconds and then leaves the run through
  // the existing exit. One helper standing beside them raises them in three seconds; two or three helpers
  // make that up to three times faster. The host owns the down clock, the raise progress, the moment of the
  // raise, the resulting health, the knockback and the invulnerability; a guest only states that it is
  // standing by and applies the host's result. The revive radius is the one the old local revive used, so no
  // new balance value appears here.
  const DOWN_MS = 30000, REVIVE_MS = 3000, REVIVE_HELPERS = 3, REVIVE_NEAR = 56 * 56;
  const REVIVE_HP = 0.5, REVIVE_INVULN_MS = 3000, REVIVE_INTENT_MS = 1000, REVIVE_EVENT_MS = 250;
// S2: a player returning to the same run gets two seconds of protection while the world redraws and a short
// visible countdown so the return is not a silent jump into a live fight. S7: a host removes a teammate who
// has sent no frame, event or movement for five minutes; host-away stays AWAY_MAX_MS.
const RESUME_INVULN_S = 2, AFK_MS = 300000, RESUME_CUE_MS = 3000;
  // Effect distances of the knockback around a raised player; these are presentation values, not dials.
  const REVIVE_KNOCK_NEAR = 160, REVIVE_KNOCK = 220;
  // A late state frame still says "down" for one round trip after the host raised the player.
  const REVIVE_SETTLE_MS = 2000;
  let levelAt = 0, shownAt = 0, awaySince = 0;
  const holdAt = new Map();             // uid -> time its current hold started (host)
  const holdDone = new Set();           // uids whose current hold expired; ignored until their choice closes
  const unknown = new Set();            // Guest: enemy ids seen in host frames without a replica
  const lastSeen = new Map();           // Guest: enemy id -> host time its newest list named it (evidence, not arrival)
  // Guest: the newest host list with the fact cut and frame sequence that produced it. Frames carry the near list
  // every cadence; the complete keep list rides them every KEEP_MS and also travels alone when a frame was skipped.
  // Presence is read from this list instead of inferred from channel silence.
  const hostList = { cut: -1, sq: -1, at: 0, ids: new Set() };
  // Guest: replicas presence pruning removed before their death fact arrived. The reliable stream can lag the
  // prune by seconds, and the death fact is the only authority for the guest's own run counters, so a bounded
  // record keeps the one credit it proves. An entry is spent by the first `ed` that reaches it and dies with TTL.
  const prunedSeen = new Map();          // enemy id -> { at, types, boss, legend, dex }
  const PRUNED_TTL_MS = 20000, PRUNED_MAX = 512;
  const diagN = { pruned: 0, reforms: 0, needs: 0, forced: 0, expired: 0, autoPicks: 0, resyncs: 0, protocolErrors: 0, appliedStateAgeMS: null, eventEnqueues: 0, eventRebinds: 0, eventSendFalse: 0, ackSendFalse: 0, cutAheadOfFacts: 0, staleGenDrops: 0, uncalibratedApplies: 0, reviveDowns: 0, reviveRaises: 0, reviveEliminations: 0, eventOverflows: 0, overflowDropped: 0, overflowEvicted: 0, moEvicted: 0, rewardHeld: 0, rewardPackets: 0, rewardReplays: 0, rewardLate: 0, frameSpawns: 0, framePruned: 0, keepPruned: 0, edMissing: 0, edCredited: 0, peerJoined: 0, startRepeats: 0, startEntryRetries: 0 };
  // Host: uid -> { at, lastAt, progress, helpers, sentAt, done, round }. Guest: which teammates are down.
  let hostCont = false;                   // Host: a down host keeps the run alive while a capable teammate stands (default ON; the server can switch it off with COOP_HOST_DOWN_CONTINUE='false').
  const downs = new Map(), reviveIntent = new Map(), reviveHold = new Map();
  const remoteAmbushes = new Map();      // host: guest map-object ambush key -> { from, ref, ids }
const moSeen = new Set();              // host: guest|ref already spawned; a replay cannot spawn twice
  // Host: per-admitted-uid counters for the group results (damage, kos, revives, downs and join time). The wire
  // carries no move id, so bestMove stays null here and the provider renders a dash instead of inventing one.
  const mateCounters = new Map();
  const counter = uid => { let c = mateCounters.get(uid); if (!c) { c = { damage: 0, kos: 0, revives: 0, downs: 0, since: wall(), activeMs: 0 }; mateCounters.set(uid, c); } return c; };
  const downSeen = new Set();
  // Guest: uid -> the host's last reported window and raise progress, so the HUD can show the same numbers the
  // host owns even though the guest never runs the down model.
  const seenDown = new Map();
  let myDownPct = 0;                        // Guest: the host's raise progress for the local player.
  let overSeen = false;                    // One run end and one local reward path per run.
  let reviveRoundSeq = 0;
  let stateDegradedAt = 0;                  // Guest: when the visible state degradation started (0 = none).
  let intentSentAt = 0;                     // Guest: coalescing of the help intent.
  let needT = 0, healT = 0, outSq = 0, cardOpen = false;   // a local level-up card is on screen right now
  const lastSq = new Map();             // sender uid -> newest state frame sequence applied in the current generation
  const FRESH_MS = 1000;
  let lastAppliedAtMS = 0, snapshotRequestAt = -Infinity, recoveryLatencyMS = null;
  const pendingFrames = new Map(), lastStateGen = new Map();   // uid -> newest known frame generation
  const cutFrames = new Map();                                // guest: descriptor frame and authoritative keep wait independently
  const framePresence = new WeakMap();                        // replica object -> newest causal descriptor observation
  const peerGenAt = new Map(), peerGenMissing = new Set();     // uid -> when its generation became available again
  let uncalibratedGen = '';                                    // generation whose one uncalibrated frame was applied
  let frameRetryAt = 0;
  // State silence is repaired in-band first. Replacing the connection is the last resort and keeps a
  // growing cooldown, so a live but lossy line is not rebuilt every few seconds.
  // LINE_QUIET_MS matches G.Net's STALE_MS: a silent line escalates like a missing state does.
  const NO_STATE_MS = 3000, LINE_QUIET_MS = 3000, RECOVERY_DELAYS = [8000, 16000], RETRY_FRAME_MS = 250;
  let recoveryIdx = 0, recoveryAt = 0;
  let lastAppliedState = null;
  let members = [];
  const streams = new Map();
  const EVENT_LIMIT = 8192, EVENT_BYTES = 240000, RETRY_MS = 750;
  // A start announcement is one reliable message, and a guest that missed it has no way to ask for it again: it does
  // not know that a run exists until its lobby reads the room. The host therefore repeats the same announcement while
  // the peer is connected and has not entered the run, on a bounded schedule (about half a minute); the facts
  // themselves stay held until that first packet, so a repeat can never reorder or duplicate a reward.
  const START_ANNOUNCE_MS = 1000, START_ANNOUNCE_MAX = 30;
  const START_WAIT_MS = 20000; // R4.1 candidate: bound initial hold, never fabricate peer entry or ACK.
  // A guest's own entry is two server calls (the start read and the participant admission). One transient refusal of
  // either is not an answer: the attempt is repeated a bounded number of times while that start is still current.
  const START_ENTRY_ATTEMPTS = 6, START_ENTRY_MS = 700;
  // Facts the peer rebuilds from the snapshot that follows an overflow, plus pure presentation. Everything
  // else is an authoritative one-off: the snapshot does not carry it back, so dropping it would lose an item,
  // a raise, an elimination or the run end for that peer alone. Enemy shots stay as well: a shot the guest
  // never sees cannot hurt its player.
  const OVERFLOW_DROP = new Set(['ne', 'ed', 'eg', 'hn', 'c', 'pk', 'pc', 'hp', 'lu', 'lr', 'say', 'bomb', 'mag', 'fxr']);
  // Held one-offs wait for the acknowledgements, so the queue has to stay bounded. Player state and rewards
  // come first: a raise, an item, a shiny or a leave must not be evicted by newer enemy shots, because nothing
  // else replays it. State and the evictable tail are capped separately.
  const OVERFLOW_HOLD = 256, OVERFLOW_STATE = 1024;
  const OVERFLOW_PROTECT = new Set(['item', 'heal', 'rvu', 'rvd', 'rvh', 'lw', 'lp', 'bye', 'ha', 'hx', 'sh', 'moend', 'moaltar', 'morefuse']);
  // A snapshot only rebuilds the world: enemies, pickups, holds and the level. Presentation and one-off facts
  // are gone when dropped, so asking for a snapshot over them only rebuilt the world once a second for nothing.
  const OVERFLOW_REBUILT = new Set(['ne', 'ed', 'eg', 'pk', 'pc', 'hp', 'lu']);
  // Facts that write a permanent reward on the guest: a wild shiny (js/game.js:352-365) and a rescue award
  // (js/systems/events.js:196-204 -> js/game.js:341-349). Both add a collection copy, coins and a committed
  // save; the run end (js/game.js:367-413) is the third and is a terminal fact that always overtakes the
  // backlog. No snapshot carries a reward back, so this budget may never evict one: rewards leave the noise
  // queue for their own list, go out in a packet of their own after the snapshot that the overflow schedules,
  // and that packet stays in the numbered stream until the acknowledgement reaches it. The fact identity
  // travels in the last slot of the payload, so a re-delivery applies once.
  const REWARD_ID_AT = { sh: 2, ev: 4 };
  const rewardFact = ev => ev[0] === 'sh' || (ev[0] === 'ev' && ev[1] === 'rw');
  const rewardId = ev => { const i = REWARD_ID_AT[ev[0]]; const id = i === undefined ? 0 : ev[i]; return Number.isSafeInteger(id) ? id : 0; };
  let rewardSeq = 0;
  // These keep moving through a full backlog: the peer must still learn that the run ended or that it is out,
  // and the snapshot itself is the repair.
  const terminalFact = ev => ev[0] === 'ov' || ev[0] === 'el' || ev[0] === 'repair';
  let repairSeq = 0, terminalT = 0, terminalRoom = null, failureCode = null;
  const terminalPending = () => !active && [...streams.values()].some(s => s.pending.length || s.ackDirty || s.rew.length);
  function drainTerminal() { if (quarantined()) return;
    // Never rebind an old run's facts to another room. Keep them fenced and block another start.
    if (G.Net.roomId !== terminalRoom || G.Net.open_ === false) { clearInterval(terminalT); terminalT = 0; return; }
    for (const [u, st] of streams) { flushRewards(u, st); pumpStream(u, st); }
    if (!terminalPending()) { clearInterval(terminalT); terminalT = 0; G.Net.endRun?.(); }
  }
  function stream(u) {
    if (!streams.has(u)) streams.set(u, { tx: 0, rx: 0, ack: 0, pending: [], enqueued: {}, queuedAt: {}, ackDirty: false, ackQueuedGen: null,
                                          rew: [], rewAt: {}, rewIds: new Set(), rewSync: false });
    const st = streams.get(u);
    st.enqueued ||= {}; st.queuedAt ||= {}; st.rew ||= []; st.rewAt ||= {};
    if (typeof st.rewIds?.has !== 'function') st.rewIds = new Set();   // A restored checkpoint carries no set.
    return st;
  }
  function protocolFailure(code) {
    if (!active) return;
    diagN.protocolErrors++;
    const cb = api.protocolError || api.lost;
    failureCode = code;
    // Use the existing disconnect text; a stream failure is not proof of a build mismatch.
    // Localization must never prevent the mandatory Game failure transition.
    let text = '';
    try { text = G.L('account.14195f5263'); } catch (e) { /* The callback must still run. */ }
    end(false); cb?.(text, code);
  }
  function liveStream(u, st) {
    const g = G.Net.generation(u);
    if (!g) return null;
    const gen = g.runGen + '/' + g.connGen, now = wall();
    if (st.liveGen !== gen) { st.liveGen = gen; st.eventRetryAt = 0; st.ackRetryAt = 0; }
    return { gen, now };
  }
  function pumpAck(u, st, live = liveStream(u, st)) {
    if (!live) return;
    const { gen, now } = live;
    if (st.rx && (st.ackDirty || st.ackQueuedGen !== gen) && now >= (st.ackRetryAt || 0)) {
      if (G.Net.send(u, { k: 'ack', id: st.rx }, false)) { st.ackDirty = false; st.ackQueuedGen = gen; st.ackRetryAt = 0; }
      else { st.ackDirty = true; st.ackRetryAt = now + RETRY_MS; diagN.ackSendFalse++; }
    }
  }
  function pumpStream(u, st) { if (quarantined()) return;
    const live = liveStream(u, st);
    if (!live) return;
    pumpAck(u, st, live);
    const { gen, now } = live;
    if (now < (st.eventRetryAt || 0)) return;
    for (const packet of st.pending) {
      // A successful send is already outstanding on this reliable connection. Keep the logical fact,
      // but let SCTP deliver it; only a failed enqueue or a new live generation needs another enqueue.
      if (st.enqueued[packet.id] === gen) continue;
      if (!G.Net.send(u, packet, false)) { st.eventRetryAt = now + RETRY_MS; diagN.eventSendFalse++; break; }
      if (st.enqueued[packet.id]) diagN.eventRebinds++; else diagN.eventEnqueues++;
      st.enqueued[packet.id] = gen;
    }
  }
  function queueAck(u, st) { if (quarantined()) return;
    st.ackDirty = true; pumpAck(u, st);
    if (!active && st.ackDirty && !terminalT) terminalT = setInterval(drainTerminal, RETRY_MS);
  }
  /* The host numbers a reliable fact for a peer only after that peer has sent its first packet in this run. Before
     that the guest has no session at all - the start message reaches it first, then its own admission and initializer
     run - so it drops every packet it is sent. Numbering in that window left the guest either with a gap it cannot
     close (rc Preview 7: the guest left the run a moment after Start run) or, with a made-up baseline, acknowledging
     facts it never applied, which lost the shiny caught in that window. Unnumbered facts wait in the peer's own
     queue, which is the only source of numbers here, so nothing is reordered and nothing is acknowledged unseen. */
  function joinedPeer(u) { const m = mates.get(u); return (!m || m.joined === true) && !(host && resumeSynced && !resumeSynced.has(u)); }   // R2: a resumed host numbers nothing for a guest before that guest's wsnap restarted its stream
  function markJoined(u) { if (!host) return; const m = mates.get(u); if (m && m.joined !== true) { m.joined = true; diagN.peerJoined++; } }
  /* A guest that missed the start announcement cannot ask for it: it has no session, no stream and no way to tell the
     host that a run exists. The host repeats the same announcement to every peer that is connected and has not entered
     yet, once a second for about half a minute, so a single lost message or a link that was being rebuilt right at Start
     run is not the end of the guest's run. The repeat is the identical message: the guest ignores it once it is active
     (or already entering), and the facts themselves keep waiting in the peer queue until that first packet. */
  function announceStart() {
    if (!host || !startMsg) return;
    const t = wall();
    for (const [u, m] of mates) {
      if (m.joined === true || !m.connected || m.startTries >= START_ANNOUNCE_MAX || t < (m.startAt || 0)) continue;
      m.startAt = t + START_ANNOUNCE_MS;
      if (G.Net.send(u, startMsg, false)) { m.startTries++; diagN.startRepeats++; }
    }
  }
  function eventSend(u, queue) { if (quarantined()) return;
    const st = stream(u);
    if (host && !joinedPeer(u)) {
      // The wait has its own bound, with the same protected facts the send budget keeps: a peer that never enters the
      // run cannot grow the host's memory, and a reward is never what gets dropped.
      if (queue.length > OVERFLOW_HOLD + OVERFLOW_STATE) {
        const kept = queue.filter(ev => rewardFact(ev) || terminalFact(ev) || OVERFLOW_PROTECT.has(ev[0]));
        const evicted = queue.length - kept.length;
        queue.length = 0; for (const ev of kept) queue.push(ev);
        if (evicted > 0) { diagN.eventOverflows++; diagN.overflowEvicted += evicted; }
      }
      return active;                       // state frames keep flowing: they are what the guest enters on
    }
    const backlog = st.pending.reduce((n, p) => n + p.ev.length, 0);
    let room = Math.max(0, EVENT_LIMIT - backlog);
    if (backlog >= EVENT_LIMIT) {
      // A peer that cannot keep up is a transport problem, not a protocol error: the host and the other
      // guests keep playing. Facts still queued here have no sequence number yet, so dropping them cannot
      // open a gap in the reliable stream; the peer is scheduled for one full snapshot instead of that
      // backlog. Only the run end, the peer's own elimination and the snapshot overtake the backlog; the
      // rest waits for the acknowledgements to drain, so a one-off fact is delayed but never lost.
      if (queue.length) {
        const kept = queue.filter(ev => !OVERFLOW_DROP.has(ev[0]));
        const now = kept.filter(terminalFact);
        const rest = kept.filter(ev => !terminalFact(ev));
        // A reward fact is neither noise nor recoverable state: it is lifted out of the queue before any cap
        // is applied, so no budget can count it, trim it or evict it.
        const reward = rest.filter(rewardFact);
        const restFold = rest.filter(ev => !rewardFact(ev));
        // Player state never leaves through the cap and has its own, larger budget: the evictable tail goes
        // first, so a raise is not trimmed by newer shots while a queue is saturated.
        const state = restFold.filter(ev => OVERFLOW_PROTECT.has(ev[0]));
        const plain = restFold.filter(ev => !OVERFLOW_PROTECT.has(ev[0]));
        const stateKept = state.length > OVERFLOW_STATE ? state.slice(-OVERFLOW_STATE) : state;
        const keptPlain = plain.slice(Math.max(0, plain.length - OVERFLOW_HOLD));
        const keep = new Set([...stateKept, ...keptPlain]);
        const held = restFold.filter(ev => keep.has(ev));
        // Facts the snapshot rebuilds and everything else are two different things: only the first kind needs a
        // snapshot, and arming it for presentation or for cap evictions rebuilt the whole world once a second.
        const rebuilt = queue.filter(ev => OVERFLOW_REBUILT.has(ev[0])).length;
        const evicted = restFold.filter(ev => !keep.has(ev)).length;
        const dropped = queue.length - held.length - now.length - reward.length;
        if (dropped > 0) diagN.eventOverflows++;
        diagN.overflowDropped += dropped;
        diagN.overflowEvicted += evicted;
        // The three host outcomes are protected now; the counter makes any future regression visible in samples.
        // A refusal is an outcome too: dropping it left a stuck guest with a live remote ambush or a spent altar.
        diagN.moEvicted += restFold.filter(ev => !keep.has(ev) && (ev[0] === 'moend' || ev[0] === 'moaltar' || ev[0] === 'morefuse')).length;
        queue.length = 0;
        for (const ev of now) queue.push(ev);
        for (const ev of held) queue.push(ev);
        // The protected queue outgrew the budget: the peer is moved to one full snapshot and the rewards follow
        // it. The retry latch is the reward list itself: while it waits for acknowledgements, a saturated queue
        // does not schedule a second snapshot a second later.
        if (reward.length) {
          holdRewards(st, reward);
          if (!st.rewSync) { st.rewSync = true; if (host) { const m = mates.get(u); if (m) m.resync = true; } else requestSnapshot(); }
        } else if (rebuilt > 0) { if (host) { const m = mates.get(u); if (m) m.resync = true; } else requestSnapshot(); }
        room = Math.max(room, now.length);
      }
      if (!queue.length) { pumpStream(u, st); return active; }
    }
    while (queue.length && room > 0) {
      const take = Math.min(128, queue.length, room), ev = queue.slice(0, take);
      const packet = { k: 'v', id: st.tx + 1, ev };
      if (JSON.stringify(packet).length > EVENT_BYTES) { protocolFailure('event-size'); return false; }
      st.tx++; st.pending.push(packet); st.queuedAt[packet.id] = wall(); queue.splice(0, ev.length); room -= take;
      if (!host) checkpoint();
    }
    pumpStream(u, st);
    // A reward held for the snapshot leaves as soon as the backlog has drained in front of it. While a snapshot
    // is still armed, its own flush carries them, so no reward ever overtakes the repair fact.
    if (host && st.rew.length && room > 0) { const m = mates.get(u); if (m && !m.resync) flushRewards(u, st); }
    return active;
  }
  /* Rewards leave the noise queue for their own list. Nothing caps or evicts it: it grows only with the rewards
     the run really produced, and a fact already waiting is not queued twice. */
  function holdRewards(st, rewards) {
    for (const ev of rewards) {
      const id = rewardId(ev);
      if (id && st.rewIds.has(id)) continue;
      if (id) st.rewIds.add(id);
      st.rew.push({ id, ev }); diagN.rewardHeld++;
    }
  }
  /* One packet of its own, after the snapshot and outside the noise budget, kept in the numbered stream until
     the acknowledgement reaches it: a failed send or a new connection generation replays it instead of losing
     it, and the guest applies each fact id once. */
  function flushRewards(u, st) { if (quarantined()) return;
    if (!st.rew.length) return false;
    const live = liveStream(u, st);
    if (!live) return false;
    const ev = [];
    for (const r of st.rew) if (st.rewAt[r.id] === undefined) ev.push(r.ev);
    if (!ev.length) return false;
    const packet = { k: 'v', id: st.tx + 1, ev };
    if (JSON.stringify(packet).length > EVENT_BYTES) { protocolFailure('event-size'); return false; }
    st.tx++; st.pending.push(packet); st.queuedAt[packet.id] = wall(); diagN.rewardPackets++;
    for (const r of st.rew) if (st.rewAt[r.id] === undefined) st.rewAt[r.id] = packet.id;
    if (!host) checkpoint();
    pumpStream(u, st);
    return true;
  }
  function eventReceive(from, msg) {
    const st = stream(from);
    if (msg.k === 'ack') {
      if (msg.id > st.tx) { protocolFailure('future-ack'); return; }
      st.ack = Math.max(st.ack, msg.id); st.pending = st.pending.filter(p => p.id > st.ack);
      for (const id of Object.keys(st.enqueued)) if (+id <= st.ack) delete st.enqueued[id];
      for (const id of Object.keys(st.queuedAt)) if (+id <= st.ack) delete st.queuedAt[id];
      // A protected reward leaves its list only when an acknowledgement proves the guest has it.
      if (st.rew.length) {
        st.rew = st.rew.filter(r => { const at = st.rewAt[r.id]; if (at === undefined || at > st.ack) return true; delete st.rewAt[r.id]; return false; });
        if (!st.rew.length) { st.rewIds.clear(); st.rewSync = false; }
      }
      return;
    }
    if (msg.id <= st.rx) { queueAck(from, st); return; }
    // Ordered transport and ordered replay must never skip a confirmed fact. The host numbers nothing for a guest
    // that has not entered the run yet (eventSend), so a guest's first fact is number one and this rule holds.
    if (msg.id !== st.rx + 1) { protocolFailure('event-gap'); return; }
    try { if (host) onClientFrame(from, msg); else onHostEvents(msg); }
    catch (e) { console.error('[Coop] event apply failed:', e); protocolFailure('event-apply'); return; }
    if (streams.get(from) === st) { st.rx = msg.id; if (!host) { checkpoint(); applyCutFrame(from); } queueAck(from, st); }
  }
  /* Ranked-path liveness (TZ INV-9 / 8.3): every member of a run tells the server it is still playing, and the server
     keeps its own clock (the client sends no time). OFF by default: nothing is sent unless the ranked path is on for this
     page (G.CoopBoardClient.ranked, set by the room config or by the board view). The cadence is the client's sampling
     rate, not a ranking threshold; a refused or lost beat changes nothing in the run. */
  let beatAt = 0;
  const BEAT_EVERY_MS = 5000;
  function beatTick(dt) {
    if (!G.CoopBoardClient || typeof G.CoopBoardClient.beat !== 'function' || G.CoopBoardClient.ranked !== true) return;
    const room = resumeCfg && resumeCfg.room;
    if (typeof room !== 'string' || !/^[a-f0-9]{32}$/.test(room)) return;
    const now = wall();
    if (beatAt && now - beatAt < BEAT_EVERY_MS) return;
    beatAt = now;
    try { G.CoopBoardClient.beat({ room }); } catch (e) { /* a lost beat never changes the run */ }
  }
  let resumeCfg = null, checkpointAt = 0, lifecycleT = 0, localAwayAt = 0, megaDelivery = null, startMsg = null, startHoldAt = 0;
  let resumeCueAt = 0, hostClockT = 0, hostClockAt = 0, cueEl = null;
  const SESSION_KEY = 'pt.coop.session.v1';
  // One id per page load. A guest reload restarts its map-object ids (G.MapObj.reset), so the host has to tell a
  // genuine replay on the same page from a new object that reuses an old ref after a resume. The id travels in the
  // last slot of `mo` and only widens the host's dedup key; a five-field request still means "no page id".
  const PAGE_ID = Math.random().toString(36).slice(2, 10);
  // A map-object outcome may name the page that asked. A result tagged with another page belongs to an object
  // this page does not own (the guest reloaded and reused the ref), so it must not close or restore anything.
  // An outcome without a page id comes from a five-field request and keeps the old behaviour.
  const outcomePage = page => page === undefined || page === '' || page === PAGE_ID;
  let admission = null, restoredAdmission = null, deliveryFailure = null;
  const quarantined = () => !!deliveryFailure || (admission && ['committing', 'terminal-failed'].includes(admission.phase));
  function quarantineLocalMegaDelivery({identity} = {}) {
    const b = resumeCfg?.megaBinding;
    if (!b || identity?.room !== b.room || identity.run !== b.run || identity.runKey !== resumeCfg.runKey || identity.member !== me ||
        !Object.hasOwn(megaDelivery?.entries || {},identity.commit)) return false;
    // Latch before native callbacks/transport teardown: partial live state must never replace the committed checkpoint.
    deliveryFailure = { room: b.room, run: b.run, member: me, error: 'mega-delivery-application' };
    clearInterval(lifecycleT); lifecycleT = 0;
    try { api.away?.(nameOf(me) || me); }
    finally { G.Net?.close?.(); }
    return true;
  }
  /* 1.45 option B (reports/COOP-RELOAD-B-145-20261117.md): a reloaded GUEST page may start its restore before the audio tap.
     Only a fresh guest checkpoint of the loaded save line qualifies (savedSession checks the line); a host checkpoint keeps
     the tap, because the host branch ends or resumes a run and must not start without the player. */
  function restoreBeforeTap() {
    // Safe default: OFF until the two-client stand proves B; only an explicit true turns it on.
    if (G.PROTO?.coopRestoreBeforeTap !== true || quarantined() || active || G.Net?.open_) return false;
    const s = savedSession();
    if (!s || typeof s.cfg?.host !== 'string' || s.cfg.host === s.uid) return false;
    // savedSession accepts a legacy checkpoint with no line (manual path); the automatic path needs an explicit equal line.
    if (!Number.isSafeInteger(s.line) || s.line !== G.DB?.save?.created) return false;
    const age = wall() - s.at;
    return age >= 0 && age <= linkHoldMs();
  }
  function cancelRestore() {
    if (!admission || quarantined()) return;
    admission.cancelled = true; admission.controller?.abort(); G.Net.cancelResume?.();
  }
  function accountKey() { try { return G.Server?.historyKey?.() || null; } catch (e) { return null; } }
  function resumeIdentity() {
    const db = G.DB, save = db?.save;
    let account = null;
    try { account = G.Server?.historyKey?.() || null; } catch (e) { /* Unknown identity defers admission. */ }
    // HTTP profiles expose a signed history key, not an account UID. Native UID is only a candidate
    // until verifyMegaStart binds it to that key using the server's existing history-key derivation.
    const checkpoint = account && !G.Net?.roomId ? savedSession() : null;
    const uid = db?.fb?.uid || (account ? G.Server?.me?.uid : null) ||
      (account ? (G.Net?.roomId ? G.Net.uid : checkpoint && (checkpoint.cfg?.megaBinding || ownCheckpoint(checkpoint, account, save)) ? checkpoint.uid : null) : null) || null;
    return { db, save, line: save?.created, mode: db?.mode, guest: db?.guest, uid, account };
  }
  // An ordinary checkpoint names its co-op uid; it is this session's only when it was written by the same cloud account
  // (history key) on the same save line. The server still admits only the cookie's own seat.
  function ownCheckpoint(c, account, save) { return typeof c.account === 'string' && c.account === account && Number.isSafeInteger(c.line) && c.line === save?.created; }
  function sameResumeIdentity(a) {
    const b = resumeIdentity();
    return a.db === b.db && a.save === b.save && a.line === b.line && a.mode === b.mode && a.guest === b.guest && a.uid === b.uid && a.account === b.account;
  }
  const wall = () => Date.now();
  const MEGA_VERSION = 'coop-mega/1', COOP_MEGA_VERSION = 'coop-mega/2', verifiedMegaStarts = new WeakMap();
  let megaRunPassives = null;
  /* The provider binds the admission version at prepare. An OFF client keeps the legacy version and payload. */
  const supportedMegaVersion = mv => mv === MEGA_VERSION || (mv === COOP_MEGA_VERSION && G.MegaPassives?.FLAG === true);
  // Review A F3: fingerprint the authorised TARGET form (the member being activated), not the already applied local marker.
  const megaPassiveBlock = dex => {
    const key = G.PLAYER_MEGAS?.find(form => form.dex === dex)?.key;
    return key ? G.CoopPassives?.coopFingerprintFor(key) : null;
  };
  let megaConsumer = null, megaContextRead = null, megaStartPending = null, megaReadInflight = null, megaRefreshAt = 0, megaGuestWaiter = null, megaKnownSeq = 0, megaHintSeq = 0, megaCommitRemote = null;
  /* Guest entry trace: the one place a guest can see why the run did not start. Steps follow the attempt (received,
     snapshot, room-read, admission, entered, no-start-message); the code field names the failed room comparison or the
     server reason. No ids and no tokens. */
  let guestStartTrace = null, lastGuestStart = null;
  function guestStep(step, extra = {}) {
    guestStartTrace = Object.assign({ at: wall(), room: G.Net?.roomId || null, step, code: null, status: null, attempt: null }, extra);
  }
  function guestStartDiagnostics() {
    if (!guestStartTrace) return null;
    // A trace belongs to the room it was recorded in: a new room never shows the previous room's refusal.
    if (guestStartTrace.room && G.Net?.roomId !== guestStartTrace.room) return null;
    // A run that did start has no refusal to show: the room read that noted "no-start-message" can precede the start message.
    if (active && guestStartTrace.step === 'no-start-message') return null;
    return { step: guestStartTrace.step, code: guestStartTrace.code, status: guestStartTrace.status,
      attempt: guestStartTrace.attempt, ageMS: Math.max(0, wall() - guestStartTrace.at),
      exhausted: guestStartTrace.exhausted === true };
  }
  /* A room read that already shows this account in a live run while the page never applied a start message is its own
     step: nothing was received, so no attempt ever ran. */
  function noteNoStart() {
    if (active || megaStartPending) return;
    if (guestStartTrace && guestStartTrace.step === 'no-start-message') return;
    guestStep('no-start-message', { exhausted: true });
  }
  const megaStartSignature = cfg => JSON.stringify([cfg.room,cfg.seed,cfg.host,cfg.runKey,cfg.megaBinding,cfg.members]);
  async function megaRequest(binding,op,fields={}) {
    const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),8000);
    const mv = binding.mv ?? MEGA_VERSION;
    const passive = mv === COOP_MEGA_VERSION && op === 'activate' && fields.member === me ? megaPassiveBlock(fields.dex) : null;
    try {
      const r=await fetch('/api/coop/room/'+binding.room+'/mega',{method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'Content-Type':'application/json',...(G.Cloud?.megaExtraForms?.length?{'X-PT-Mega-Extras':G.Cloud.megaExtraForms.join(',')}:{})},signal:ctl.signal,
        body:JSON.stringify({v:G.Updater?.version||G.COOP_CONFIG?.build,p:1,mv,op,runId:binding.run,...fields,...(passive ? { passive } : {})})});
      const body=await r.json();
      return r.status===200?{ok:true,body,status:200}:{ok:false,error:body?.error||'unavailable',status:r.status};
    } catch { return {ok:false,error:'unavailable',status:0}; }
    finally {clearTimeout(timer);}
  }
  function isVerifiedMegaStart(cfg) {
    const accepted=verifiedMegaStarts.get(cfg);
    return !!accepted && accepted.signature===megaStartSignature(cfg) && sameResumeIdentity(accepted.identity);
  }
  /* Which comparison refused the guest's start: the step is the phase (snapshot or room-read), the code names the field
     that did not match or the server reason. Copy diagnostics prints exactly that, without any id. */
  async function verifyMegaStartDetailed(cfg, stillCurrent = () => true) {
    const b = cfg?.megaBinding, identity = resumeIdentity(), signature = megaStartSignature(cfg);
    if (!b || !supportedMegaVersion(b.mv) || !/^[a-f0-9]{32}$/.test(b.room || '') || !/^[a-f0-9]{32}$/.test(b.run || '') ||
        b.room !== cfg.room || b.runKey !== cfg.runKey || !/^[A-Za-z0-9_-]{1,64}$/.test(b.runKey || '') ||
        !Number.isSafeInteger(b.roomRevision) || b.roomRevision < 1 || typeof b.configVersion !== 'string' ||
        !identity.uid || !stillCurrent() || !Array.isArray(cfg.members) || cfg.members.length < 2 || cfg.members.length > 4)
      return { ok: false, step: 'snapshot', code: 'binding' };
    const native = () => JSON.stringify([G.Net?.uid, G.Net?.roomId, G.Net?.hostUid, G.Net?.generation?.(cfg.host)]);
    const nativeOrigin = native();
    const current = () => stillCurrent() && sameResumeIdentity(identity) && signature === megaStartSignature(cfg) && native() === nativeOrigin;
    if (!identity.db?.fb?.uid && !G.Server?.me?.uid) {
      if (!/^[a-f0-9]{32}$/.test(identity.account || '')) return { ok: false, step: 'snapshot', code: 'identity' };
      try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pt-history:v1:' + identity.uid));
        const owner = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
        if (!current() || owner !== identity.account) return { ok: false, step: 'snapshot', code: 'identity' };
      } catch { return { ok: false, step: 'snapshot', code: 'identity' }; }
    }
    const result = await megaRequest(b, 'snapshot');
    if (!result.ok || !current()) return { ok: false, step: 'snapshot', code: result.error || 'unavailable', status: result.status ?? null };
    const s = result.body, keys = ['room', 'run', 'runKey', 'roomRevision', 'configVersion'];
    const snapshotStatus = result.status ?? null;
    if (s.mv !== b.mv) return { ok: false, step: 'snapshot', code: 'mv', status: snapshotStatus };
    const passives = s.mv === COOP_MEGA_VERSION ? G.CoopPassives?.parseConfig(s.megaPassives) : null;
    if (s.mv === COOP_MEGA_VERSION && !passives) return { ok: false, step: 'snapshot', code: 'megaPassives', status: snapshotStatus };
    const field = keys.find(k => s[k] !== b[k]);
    if (field) return { ok: false, step: 'snapshot', code: field, status: snapshotStatus };
    if (!Number.isSafeInteger(s.seq) || s.seq < 0) return { ok: false, step: 'snapshot', code: 'seq', status: snapshotStatus };
    if (!Number.isSafeInteger(s.expiresAt) || s.expiresAt <= wall()) return { ok: false, step: 'snapshot', code: 'expiresAt', status: snapshotStatus };
    if (!Array.isArray(s.activations)) return { ok: false, step: 'snapshot', code: 'activations', status: snapshotStatus };
    if (!Array.isArray(s.members) || s.members.length !== cfg.members.length ||
        new Set(cfg.members.map(m => m.uid)).size !== cfg.members.length ||
        !cfg.members.some(m => m.uid === identity.uid) || !cfg.members.some(m => m.uid === cfg.host) ||
        !s.members.every(m => Number.isSafeInteger(m.epoch) && m.epoch >= 0 && cfg.members.some(c => c.uid === m.uid)))
      return { ok: false, step: 'snapshot', code: 'members', status: snapshotStatus };
    // The direct room read binds the peer's partner choices and HOST to the same committed native run.
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch('/api/coop/room/' + b.room, { credentials: 'same-origin', cache: 'no-store', signal: ctl.signal });
      const v = await r.json(), run = v?.run;
      if (r.status !== 200) return { ok: false, step: 'room-read', code: 'status', status: r.status };
      if (!current()) return { ok: false, step: 'room-read', code: 'stale', status: 200 };
      if ((v.room || v.id) !== b.room) return { ok: false, step: 'room-read', code: 'room', status: 200 };
      if (v.host !== cfg.host) return { ok: false, step: 'room-read', code: 'host', status: 200 };
      if (v.mode !== 'normal') return { ok: false, step: 'room-read', code: 'mode', status: 200 };
      if (v.phase !== 'playing') return { ok: false, step: 'room-read', code: 'phase', status: 200 };
      if (v.revision !== b.roomRevision) return { ok: false, step: 'room-read', code: 'revision', status: 200 };
      if (run?.revision !== b.roomRevision) return { ok: false, step: 'room-read', code: 'runRevision', status: 200 };
      if (run.id !== b.run) return { ok: false, step: 'room-read', code: 'run', status: 200 };
      if (run.key !== b.runKey) return { ok: false, step: 'room-read', code: 'runKey', status: 200 };
      if (run.configVersion !== b.configVersion) return { ok: false, step: 'room-read', code: 'configVersion', status: 200 };
      if (!Array.isArray(v.m) || v.m.length !== cfg.members.length) return { ok: false, step: 'room-read', code: 'members', status: 200 };
      if (!Array.isArray(run.roster) || run.roster.length !== cfg.members.length) return { ok: false, step: 'room-read', code: 'roster', status: 200 };
      if (!cfg.members.every(m => run.roster.includes(m.uid))) return { ok: false, step: 'room-read', code: 'rosterMember', status: 200 };
      if (cfg.members.some(m => !v.m.some(n => n.uid === m.uid && n.dex === m.dex && !!n.shiny === !!m.shiny)))
        return { ok: false, step: 'room-read', code: 'partner', status: 200 };
      verifiedMegaStarts.set(cfg, { identity, signature, passives });
      return { ok: true };
    } catch { return { ok: false, step: 'room-read', code: 'unavailable', status: 0 }; }
    finally { clearTimeout(timer); }
  }
  async function verifyMegaStart(cfg, stillCurrent = () => true) {
    const verdict = await verifyMegaStartDetailed(cfg, stillCurrent);
    return verdict.ok === true;
  }
  /* One guest entry: verify the start against the committed run, journal the participant admission, then enter. Every
     refusal is recorded for Copy diagnostics; the retry repeats the same message and the same request id, so the server
     admits the guest exactly once. */
  function enterMegaStart(msg, from, room, session) {
    if (active || megaStartPending) return null;
    lastGuestStart = { msg, from, room, session };
    guestStep('received');
    const generation = JSON.stringify(G.Net.generation?.(from));
    const pending = { cfg: msg };
    megaStartPending = pending;
    const current = () => !active && !quarantined() && G.Net.roomId === room.id && G.Net.hostUid === from &&
      session?.incomingStartBlocked !== true && generation === JSON.stringify(G.Net.generation?.(from));
    const attempt = async n => {
      let verdict = null;
      try { verdict = await verifyMegaStartDetailed(msg, current); } catch (e) { verdict = { ok: false, step: 'snapshot', code: 'exception' }; }
      if (!current()) return;
      let step = verdict.step, code = verdict.code ?? null, status = verdict.status ?? null;
      if (verdict.ok) {
        let ready = null;
        try { ready = await G.CoopUIProvider?.prepareGuestMegaJournal?.(msg, current); } catch (e) { ready = null; }
        if (ready?.ok && !ready.abandoned && current() && isVerifiedMegaStart(msg)) {
          guestStep('entered', { attempt: n + 1 });
          G.Flow.startCoop?.(msg);
          return;
        }
        if (!current()) return;
        // Guest equivalent of P0 #56: the journal was never begun on this device, so join the host's run as an ordinary
        // co-op run. Only the native binding is dropped (no Mega progress is recorded); the host's room and runKey stay and the same notice the host shows is raised.
        if (ready?.fallback === true && ready.ok === false) {
          const ordinary = { ...msg };
          delete ordinary.megaBinding;   // keep room and runKey: net.js beginRun rejects a start without runKey
          try { if (G.UI && typeof G.UI.toast === 'function') G.UI.toast(G.L('coop.ui.megaJournalOff'), 4200); } catch (e) { /* a toast never blocks a start */ }
          guestStep('entered', { attempt: n + 1, code: 'journal-off' });
          G.Flow.startCoop?.(ordinary);
          return;
        }
        step = 'admission'; code = ready?.error?.code || 'unavailable'; status = null;
      }
      const last = n + 1 >= START_ENTRY_ATTEMPTS;
      guestStep(step, { code, status, attempt: n + 1, exhausted: last });
      if (last) {
        // The one line a player can hand over without DevTools: the same fields as Copy diagnostics, no ids, no tokens.
        try {
          const d = guestStartDiagnostics();
          console.warn('[Coop] guest start refused:', 'guestStart=' + [d.step, d.code ?? '', d.status ?? '', d.attempt ?? '', d.ageMS].join('/'));
        } catch (e) { /* a console that refuses the line never breaks the entry */ }
        return;
      }
      diagN.startEntryRetries++;
      await new Promise(resolve => setTimeout(resolve, START_ENTRY_MS * (n + 1)));
      if (!current()) return;
      return attempt(n + 1);
    };
    const run = attempt(0).catch(() => {});
    run.finally(() => { if (megaStartPending === pending) megaStartPending = null; });
    return run;
  }
  /* The panel's retry: the same start message and request id while the run is still the current one. */
  function retryGuestStart() {
    const last = lastGuestStart;
    if (!last || active || megaStartPending) return null;
    if (G.Net.roomId !== last.room?.id || G.Net.hostUid !== last.from) return null;
    if (last.session?.incomingStartBlocked === true) return null;
    return enterMegaStart(last.msg, last.from, last.room, last.session);
  }
  function stopMegaConsumer() {
    megaConsumer?.close();megaConsumer=null;megaContextRead=null;megaCommitRemote=null;
    if (megaGuestWaiter) {clearTimeout(megaGuestWaiter.timer);megaGuestWaiter.resolve({ok:false,error:'lifecycle'});megaGuestWaiter=null;}
    megaReadInflight=null;
  }
  function startMegaConsumer() {
    const binding=resumeCfg?.megaBinding;
    if (!binding) return;
    if (!G.CoopMega?.create) throw new Error('co-op Mega consumer integration required');
    stopMegaConsumer();megaKnownSeq=0;megaHintSeq=0;megaRefreshAt=0;
    const identity=resumeIdentity();
    const current=()=>active&&!quarantined()&&resumeCfg?.megaBinding?.run===binding.run&&resumeCfg.runKey===binding.runKey&&sameResumeIdentity(identity);
    const readSnapshot=()=>{
      if (!current()) return Promise.resolve({ok:false,error:'lifecycle'});
      if (megaReadInflight?.run===binding.run) return megaReadInflight.promise;
      const slot={run:binding.run};
      slot.promise=megaRequest(binding,'snapshot').then(r=>{
        if (!current()) return {ok:false,error:'lifecycle'};
        if (!r.ok) return r;
        megaKnownSeq=Math.max(megaKnownSeq,Number.isSafeInteger(r.body.seq)?r.body.seq:0);
        if (host) {emit(['mega-committed',megaKnownSeq]);flushAll();}
        return {ok:true,snapshot:r.body};
      }).finally(()=>{if(megaReadInflight===slot)megaReadInflight=null;});
      megaReadInflight=slot;return slot.promise;
    };
    const commitActivation=async(member,dex,hostTimeMs)=>{
      if (!current()) return {ok:false,error:'lifecycle'};
      if (!host) {
        if (member!==me || megaGuestWaiter) return {ok:false,error:'busy'};
        return new Promise(resolve=>{
          const pending={resolve,readSnapshot,dex};megaGuestWaiter=pending;
          pending.timer=setTimeout(()=>{if(megaGuestWaiter===pending){megaGuestWaiter=null;resolve({ok:false,error:'unavailable'});}},8000);
          outEv.push(['mega-intent',dex]);flushClient(true);
        });
      }
      const target=member===me?local:mates.get(member)?.pl;
      const state=member===me?local:target?.net;
      if (!target || (member!==me&&!mates.get(member)?.connected) || target.dex!==dex || state?.dead || target.dead || G.Game?.player!==local || hostTimeMs<900000) return {ok:false,error:'down'};
      const r=await megaRequest(binding,'activate',{member,dex,hostTimeMs});
      if (!current() || !r.ok) return r.ok?{ok:false,error:'lifecycle'}:r;
      if (!r.body?.ok || !r.body.snapshot) return {ok:false,error:'snapshot'};
      megaKnownSeq=Math.max(megaKnownSeq,r.body.snapshot.seq);
      emit(['mega-committed',megaKnownSeq]);flushAll();
      return r.body;
    };
    const readContext=()=>({...binding,mode:'normal',phase:active?'playing':'ended',enabled:G.Server?.on===true&&G.Cloud?.signedIn===true,
      observer:!local||local.remote===true||G.Game?.player!==local,down:!!local?.dead,quarantined:!current(),
      hostTimeMs:Math.max(0,Math.floor((host?(api.team?.().time||0):hostClockT)*1000)),
      baselineReady:!!local&&((!local.mods?.c8Mega&&!local._c8MegaHp)||(!!megaDelivery&&Number.isFinite(local._c8MegaHp)))});
    megaContextRead=readContext;
    megaConsumer=G.CoopMega.create({binding,readSnapshot,commitActivation,resolvePlayer:member=>member===me?local:mates.get(member)?.pl,
      readLocalMegaDelivery,commitLocalMegaDelivery,quarantineDelivery:quarantineLocalMegaDelivery,
      context:readContext});
    megaCommitRemote=async(member,dex)=>{
      const r=await commitActivation(member,dex,Math.max(0,Math.floor((api.team?.().time||0)*1000)));
      if (r.ok && current()) await refreshMegaState();
    };
  }
  async function refreshMegaState() {
    if (!megaConsumer || quarantined() || !active) return;
    const pending=megaGuestWaiter;
    if (pending) {
      const r=await pending.readSnapshot();
      if (r.ok && megaGuestWaiter===pending && r.snapshot.activations?.some(a=>a.permit?.member===me&&a.permit.dex===pending.dex)) {
        clearTimeout(pending.timer);megaGuestWaiter=null;pending.resolve({...r,repeat:true});
      }
    } else await megaConsumer.reconcile();
  }
  // Passive UI hint from the same consumer context; no snapshot fetch, journal write or activation.
  function megaActivationContext() {
    return megaConsumer && megaContextRead ? {...megaContextRead(),member:me,dex:local?.dex??null} : null;
  }
  const megaDexAllowed = dex => [6,65,248,94,115,142,150].includes(dex) ||
    !!G.MEGA_EXTRA_FORMS?.list((G.Cloud?.megaExtraForms || []).join(',')).some(form => form.dex === dex);
  function activateMega(dex) {
    if (!megaDexAllowed(dex) || local?.dex!==dex) return Promise.resolve({ok:false,error:'unavailable'});
    return megaConsumer?megaConsumer.apply(me,dex):Promise.resolve({ok:false,error:'integration-required'});
  }

  // This tab-local checkpoint is disposable run state, never a cloud save or a reward receipt.
  const SNAP_FIELDS = ['x', 'y', 'hp', 'maxHp', '_statHp', '_c8MegaHp', 'baseSpd', 'baseAtk', '_atkMul', '_spdMul', '_cdMul', '_xpMul', '_coinMul', '_magnet', 'armorK', 'level', 'xp', 'xpNext', 'dead', 'bonds', 'evolutionStage', 'starterDex', 'statsTaken', 'mods', 'items', 'rerolls', 'bind', 'active', 'hypnoUses'];
  function capturePartner() {
    const partner = { dex: local.dex, shiny: local.shiny, fields: {}, moves: local.moves.map(m => [m.id, m.lvl, !!m.evolved]), slots: local.slots.map(s => s.map(m => local.moves.indexOf(m))) };
    for (const k of SNAP_FIELDS) partner.fields[k] = local[k];
    return partner;
  }
  function mateStatsOf(u) {
    const c = mateCounters.get(u), m = mates.get(u);
    if (!c && !m) return null;
    return { damage: c ? c.damage : 0, kos: c ? c.kos : 0, revives: c ? c.revives : 0, downs: c ? c.downs : 0,
      activeMs: c ? Math.max(0, (c.activeMs || 0) + ((c.endedAt || wall()) - c.since)) : 0,
      level: m && Number.isInteger(m.pl?.level) && m.pl.level > 0 ? m.pl.level : null, bestMove: null };
  }
  /* 1.42f F8: the guests' board numbers (damage, kos, revives, downs, active time, level) live only in the host's counters, so the host checkpoint carries them (about once a second, like the run totals) and a
     resumed or orphan-ended run posts them instead of zeros. Plain data only; every number is clamped again when it is read back (resumeMateRows). */
  /* 1.45 security F8 (reports/SPEC-COOP-F8-CLIENT-145-20261117.md): the server's anti-cheat damage ceiling D arrives as
     /api/coop/config damagePerActiveS (G.COOP_CONFIG). Every stats row this client posts is capped with the server's own
     formula max(1, ceil(activeMs / 1000)) x D; without D the value is returned unchanged, so posts stay byte-identical.
     A reloaded host page has not loaded the config, so the checkpoint carries the D the run had (savedCap). */
  function capDamage(damage, activeMs, d = G.COOP_CONFIG?.damagePerActiveS) {
    if (!Number.isSafeInteger(d) || d <= 0 || !Number.isFinite(damage) || damage < 0) return damage;   // structurally invalid is left to the server
    const budget = Math.max(1, Math.ceil(Math.max(0, Number(activeMs) || 0) / 1000)) * d;
    return Math.min(damage, Number.isSafeInteger(budget) ? budget : Number.MAX_SAFE_INTEGER);
  }
  function checkpointMates() {
    const out = {};
    for (const [u, c] of mateCounters) {
      if (u === me) continue;
      const m = mates.get(u), st = mateStatsOf(u);
      out[u] = { damage: c.damage, kos: c.kos, revives: c.revives, downs: c.downs, activeMs: st ? st.activeMs : c.activeMs, level: st && st.level ? st.level : (m && m.pl && m.pl.level) || 1 };
    }
    return out;
  }
  /* The saved numbers are the host's own text (sessionStorage), so they get the board's own ceilings (server/coop-t7/stats.js validateStats) before anyone sees them: only roster members other than the host;
     whole numbers; activeMs <= the run time in the checkpoint; revives <= whole active seconds (the server's own rule); downs <= 3600 (RUN_MAX_S: no real maximum exists, none is invented); the guests' kos together <= the team kills of the checkpoint (a guest KO is one of them);
     level <= the checkpoint level (XP is shared); damage <= MAX_SAFE_INTEGER / 4 so that the four rows add up inside the server's overflow check. There is no real maximum for damage (a guest hit is already capped by the target's hp, onClientFrame), so none is invented. */
  const savedCap = s => (Number.isSafeInteger(G.COOP_CONFIG?.damagePerActiveS) ? G.COOP_CONFIG.damagePerActiveS : s && s.damagePerActiveS);
  function resumeMateRows(s) {
    const raw = s && s.mates && typeof s.mates === 'object' && !Array.isArray(s.mates) ? s.mates : {};
    const num = (x, hi) => (Number.isFinite(x) ? Math.min(hi, Math.max(0, Math.floor(x))) : 0);
    const timeS = Number.isFinite(s && s.run && s.run.time) ? s.run.time : Number(s && s.team && s.team.time);
    const runMs = num((Number.isFinite(timeS) ? timeS : 0) * 1000, RESUME_STAT_RUN_MAX_MS);
    let killsLeft = num(s && s.run && s.run.kills, 10000000);
    const runLevel = Math.max(1, num(s && s.run && s.run.level, 10000));   // XP is shared: a guest is never above the host's checkpoint level
    const rows = {};
    for (const m of (s && s.cfg && Array.isArray(s.cfg.members)) ? s.cfg.members : []) {
      const u = m && m.uid, r = Object.hasOwn(raw, u) ? raw[u] : null;
      if (typeof u !== 'string' || u === s.uid || !r || typeof r !== 'object') continue;
      const activeMs = num(r.activeMs, runMs), kos = Math.min(killsLeft, num(r.kos, 10000000)); killsLeft -= kos;
      rows[u] = { damage: capDamage(num(r.damage, Math.floor(Number.MAX_SAFE_INTEGER / 4)), activeMs, savedCap(s)), kos, revives: Math.min(num(r.revives, 3600), Math.floor(activeMs / 1000)),
        downs: num(r.downs, 3600), activeMs, level: Math.max(1, num(r.level, runLevel)) };
    }
    return rows;
  }
  function nativeCheckpoint(partner, delivery = megaDelivery) {
    const saved = { v: 1, at: wall(), uid: me, cfg: resumeCfg, ...(Number.isSafeInteger(G.COOP_CONFIG?.damagePerActiveS) ? { damagePerActiveS: G.COOP_CONFIG.damagePerActiveS } : {}), partner, eventStream: host ? null : stream(hostUid), outEv: host ? [] : outEv, seenSeq, doneSeq, levelSeq, levelNow, pickAt: shownAt, team: api.checkpointTeam ? api.checkpointTeam() : api.team(), run: host && api.checkpointRun ? api.checkpointRun() : undefined, mates: host ? checkpointMates() : undefined, line: G.DB?.save?.created, account: accountKey() };
    if (a1Run()) saved.a1 = true;   // T025: a reloaded former leader may return as a member
    if (delivery) saved.megaDelivery = delivery;
    return saved;
  }
  let rewardCheckpointAt = 0, rewardCheckpointRun = null, rewardCheckpointFinal = null;
  function checkpointReward(final = false) {
    const runKey = resumeCfg?.runKey;
    if (G.Cloud?.coopRewards !== true || !runKey || !G.CoopBoardClient?.checkpointReward) return null;
    if (rewardCheckpointRun !== runKey) {
      rewardCheckpointRun = runKey;
      rewardCheckpointAt = 0;
      rewardCheckpointFinal = null;
    }
    if (rewardCheckpointFinal || !final && rewardCheckpointAt && wall() - rewardCheckpointAt < 15000) return rewardCheckpointFinal;
    const totals = api.rewardTotals?.();
    if (!totals) return null;
    rewardCheckpointAt = wall();
    const request = { room: resumeCfg.room, runKey, runId: resumeCfg.boardRunId, member: me, totals, final };
    const posted = G.CoopBoardClient.checkpointReward(request);
    if (final) rewardCheckpointFinal = posted;
    return rewardCheckpointFinal || posted;
  }
  function checkpoint() {
    if (quarantined() || !active || !local || !resumeCfg) return;
    checkpointReward();
    const saved = nativeCheckpoint(capturePartner());
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(saved)); } catch (e) { /* A full or disabled store must not interrupt the run. */ }
  }
  // Native LOCAL health is a client checkpoint, never server ownership proof. C8 validates the direct snapshot.
  function freshMegaDelivery() {
    const b = resumeCfg?.megaBinding, owner = G.Server?.historyKey?.();
    if (!b || b.room !== resumeCfg.room || b.runKey !== resumeCfg.runKey || !supportedMegaVersion(b.mv) ||
        !/^[a-f0-9]{32}$/.test(b.run || '') || !/^[a-f0-9]{32}$/.test(owner || '') || !Number.isSafeInteger(G.DB?.save?.created)) return null;
    return { v: 1, room: b.room, run: b.run, runKey: b.runKey, member: me, owner, created: G.DB.save.created, entries: {} };
  }
  function localMegaCheckpoint(identity) {
    if (quarantined() || !active || !local || local.remote || local.uid !== me || !resumeCfg || !megaDelivery) return null;
    const b = resumeCfg.megaBinding, owner = G.Server?.historyKey?.(), created = G.DB?.save?.created;
    if (!identity || Object.keys(identity).length !== 5 || !['room','run','runKey','member','commit'].every(k => Object.hasOwn(identity,k)) ||
        !b || identity.room !== b.room || identity.run !== b.run || identity.runKey !== resumeCfg.runKey || identity.member !== me ||
        typeof identity.commit !== 'string' || identity.commit.length > 512) return null;
    const c = JSON.parse(identity.commit);
    if (!Array.isArray(c) || c.length !== 8 || c[0] !== b.room || c[1] !== b.run || c[2] !== me ||
        !Number.isSafeInteger(c[3]) || c[3] < 1 || c[4] !== local.dex || typeof c[5] !== 'string' || c[6] !== owner || c[7] !== created) return null;
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw || raw.length > 65536) return null;
    const s = JSON.parse(raw), d = s.megaDelivery;
    if (s.v !== 1 || s.uid !== me || s.line !== created || !Number.isFinite(s.at) || s.at > wall() || wall() - s.at > 60000 ||
        s.cfg?.room !== b.room || s.cfg?.runKey !== b.runKey || s.cfg?.megaBinding?.run !== b.run || !d ||
        d.v !== 1 || d.room !== b.room || d.run !== b.run || d.runKey !== b.runKey || d.member !== me || d.owner !== owner || d.created !== created ||
        JSON.stringify(d) !== JSON.stringify(megaDelivery) || !d.entries || Array.isArray(d.entries) || Object.keys(d.entries).length > 1) return null;
    const keys = Object.keys(d.entries);
    if (keys.length && (keys[0] !== identity.commit || d.entries[keys[0]]?.delivered !== true)) return null;
    return s;
  }
  function readLocalMegaDelivery(identity) {
    try {
      const s = localMegaCheckpoint(identity);
      if (!s) return { ok: false, error: 'delivery-unknown' };
      return Object.hasOwn(s.megaDelivery.entries,identity.commit) ? { ok: true, status: 'delivered', partner: s.partner } : { ok: true, status: 'undelivered' };
    } catch { return { ok: false, error: 'delivery-unknown' }; }
  }
  function commitLocalMegaDelivery(identity, preparedNativePartner) {
    try {
      const s = localMegaCheckpoint(identity);
      if (!s) return { ok: false, error: 'delivery-unknown' };
      if (Object.hasOwn(s.megaDelivery.entries,identity.commit)) return { ok: true, status: 'delivered', partner: s.partner };
      const p = preparedNativePartner, f = p?.fields;
      const baseline = capturePartner();
      if (local.dead || local.mods?.c8Mega || local._c8MegaHp || p?.dex !== local.dex || p.shiny !== local.shiny || !f ||
          Object.keys(baseline.fields).some(k => baseline.fields[k] !== undefined && !Object.hasOwn(f,k)) ||
          Object.keys(f).some(k => !SNAP_FIELDS.includes(k)) || !Number.isFinite(f.hp) || !Number.isFinite(f.maxHp) || f.hp <= 0 || f.hp > f.maxHp ||
          !Number.isFinite(f._statHp) || !Number.isFinite(f._c8MegaHp) || f._c8MegaHp < 0 || f.dead !== false || f.mods?.c8Mega !== true ||
          !Array.isArray(p.moves) || !Array.isArray(p.slots)) return { ok: false, error: 'prepared-partner' };
      const delivery = JSON.parse(JSON.stringify(s.megaDelivery));
      delivery.entries[identity.commit] = { delivered: true, baseline };
      const text = JSON.stringify(nativeCheckpoint(p,delivery));
      if (text.length > 65536) return { ok: false, error: 'local-durability' };
      sessionStorage.setItem(SESSION_KEY,text);
      if (sessionStorage.getItem(SESSION_KEY) !== text) return { ok: false, error: 'local-durability' };
      // C8 must apply this same prepared effect synchronously, without an await after this return.
      megaDelivery = delivery;
      return { ok: true, status: 'delivered', partner: JSON.parse(text).partner };
    } catch { return { ok: false, error: 'local-durability' }; }
  }
  function forgetSession() { if (quarantined()) return; cancelRestore(); try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* Storage is optional. */ } }
  function savedSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw || raw.length > 65536) return null;
      const s = JSON.parse(raw);
      if ((s.line !== undefined && s.line !== G.DB?.save?.created) || s.v !== 1 || !Number.isFinite(s.at) || wall() < s.at || (wall() - s.at > 60000 && s.cfg?.host !== s.uid) || typeof s.uid !== 'string' || !s.cfg || typeof s.cfg.room !== 'string' || !Array.isArray(s.cfg.members) || !s.cfg.members.some(m => m.uid === s.uid) || !G.DEX_BY[s.partner?.dex]) return null;
      return s;
    } catch (e) { return null; }
  }
  /* P1-d: a reloaded host cannot resume its run (no authoritative world). It records the run it can still name, with the
     facts the checkpoint holds (its own level; zero counters for everyone, since the guests' numbers lived in the lost
     world), so the guests get one board row and one weekly count; any other answer ends the directory run instead.
     Best effort and never awaited by login: the promise is only handed back for tests. */
  /* The reload destroyed the host's world, so Game.endRun never runs for this player (js/game.js endRun): the board row and the weekly grant land on the server for both players, but the host's own
     save would get nothing. Policy (R5): the host is paid only when the server confirms that THIS host was in a live run (the room read in endOrphanedHostRun shows host + run); a run the server
     does not know (404, no run, another host) pays nothing. The payment goes through Game.settleOrphanedRun -> settleRunRewards (the code endRun uses) from the run totals in the last checkpoint
     (written with every co-op checkpoint, about once a second; clamped; rewards after it are lost), exactly once per runKey (marker in the save + the journal, R1/R4), and it does not depend on the
     board answers (a failed or repeated end still pays once, R2/R3). The totals are journaled BEFORE the checkpoint is retired and paid after the confirmation; a page that dies in between is
     finished on the next load (reconcileCredits). A Mega-bound checkpoint is untouched. */
  function journalOrphanedHost(s) {
    if (G.Cloud?.coopRewards === true) return false;
    if ((s.cfg && s.cfg.megaBinding) || !G.Game || typeof G.Game.journalOrphanCredit !== 'function') return false;
    try {
      const totals = s.run && typeof s.run === 'object' ? s.run : { time: s.team && s.team.time, level: s.partner && s.partner.fields && s.partner.fields.level };
      return G.Game.journalOrphanCredit(totals, s.cfg && s.cfg.runKey, s.partner && s.partner.dex, s.line, s.cfg && s.cfg.room, s.cfg && s.cfg.host);
    } catch (e) { return false; }
  }
  let creditsDone = Promise.resolve(0);
  // Every load: apply what the journal still owes (save not ready earlier, or a cloud pull replaced the save), and ask the server about entries a dying page left unconfirmed.
  function reconcileCredits() {
    if (G.Cloud?.coopRewards === true) return Promise.resolve(0);
    if (!G.Game || typeof G.Game.reconcileCoopCredits !== 'function') return Promise.resolve(0);
    try { G.Game.reconcileCoopCredits(); } catch (e) { /* retried on the next load */ }
    let list = []; try { list = G.Game.unconfirmedCredits ? G.Game.unconfirmedCredits() : []; } catch (e) { list = []; }
    return Promise.all(list.map(async en => {
      try {
        const r = await fetch('/api/coop/room/' + en.room, { credentials: 'same-origin', cache: 'no-store' });
        if (r.status === 200) { const v = await r.json(); if (v && v.phase === 'playing' && v.run && v.host === en.host) G.Game.confirmOrphanCredit(en.runKey, en.line); else G.Game.dropOrphanCredit(en.runKey, en.line); }
        else if (r.status === 404 || r.status === 403) G.Game.dropOrphanCredit(en.runKey, en.line);
      } catch (e) { /* offline: the entry stays for the next load */ }
    })).then(() => 0);
  }
  async function endOrphanedHostRun(s, onConfirmed, mateRows) {
    const ID = /^[a-f0-9]{32}$/, room = s.cfg.room, build = (G.CoopUIProvider?.clientBuild?.() || G.Updater?.version);
    try {
      if (!ID.test(String(room)) || !build) return 'skipped';
      const read = await fetch('/api/coop/room/' + room, { credentials: 'same-origin', cache: 'no-store' });
      const view = read.status === 200 ? await read.json() : null;
      const run = view && view.phase === 'playing' && view.host === s.uid ? view.run : null;
      if (!run || !ID.test(String(run.id))) { if (onConfirmed) onConfirmed(false, read.status); return 'no-run'; }
      if (onConfirmed) onConfirmed(true);   // the server knows this host in a live run: the credit is paid now, before any board post
      let answer = null;
      if (G.CoopBoardClient && Number.isSafeInteger(run.startedAt)) {
        const level = Math.max(1, Math.min(Number(s.partner?.fields?.level) || 1, 999));
        // F8: only for a run the server marked resumable (flag on); with the flag off the post stays today's zeros. The guests' rows are the host's own counters (live after a resume, from the checkpoint after a failed one); the host's row keeps today's level-only numbers. Active time cannot exceed the elapsed time the post claims.
        const elapsedMs = G.Cloud?.coopRewards === true
          ? Math.max(0, Math.floor((s.run?.time || s.team?.time || 0) * 1000))
          : Math.max(0, wall() - run.startedAt - 5000);
        const roster = s.cfg.members.map(m => {
          // T025 A1: the leader that carried the run posts every member's counted row, its own included (finishResumedRun).
          const a1Row = s.a1 === true && mateRows && Object.hasOwn(mateRows, m.uid) ? mateRows[m.uid] : null;
          const r = m.uid !== s.uid && mateRows && run.resumable === true && Object.hasOwn(mateRows, m.uid) ? mateRows[m.uid] : a1Row, activeMs = r ? Math.min(r.activeMs, elapsedMs) : 0;
          return { uid: m.uid, stats: { damage: r ? capDamage(r.damage, activeMs, savedCap(s)) : 0, kos: r ? r.kos : 0, revives: r ? Math.min(r.revives, Math.floor(activeMs / 1000)) : 0, downs: r ? r.downs : 0, activeMs,
            level: m.uid === s.uid ? level : (r && r.level) || 1, bestMove: null } };
        });
        /* F-2: this page lost the run before it ended, so the record is marked partial: the server stores it unranked
           (the guests' rows are zeros unless the run was resumable) and the replay semantics still hold. */
        const input = { room, runId: run.id, elapsedMs, roster, ...(s.a1 === true ? {} : { partial: true }) };
        if (G.Cloud?.coopRewards === true) {
          const ready = rewardCheckpointFinal || (s.run && G.CoopBoardClient.checkpointReward({
            room, runId: run.id, runKey: s.cfg.runKey, member: s.uid, totals: s.run, final: true
          }));
          const queued = await G.CoopBoardClient.finishRewardRun(input, ready);
          if (queued.pending) return 'pending';
          return queued.ok ? 'recorded' : 'end-failed';
        }
        const post = () => G.CoopBoardClient.finish(input);
        answer = await post();
        // A lost answer (status 0) is retried once with the SAME finishId (the client keeps one per run): if the first post was recorded, the retry is the 200 repeat below (R3).
        if (answer && answer.status === 0) answer = await post();
      }
      // 201: this call recorded the run and the server closed it. 200 with repeat: an earlier post of the SAME finishId (the client keeps one per run) was recorded and its 201 was lost (R3).
      if (answer && (answer.status === 201 || (answer.status === 200 && answer.body && answer.body.repeat === true))) return 'recorded';
      const closed = await fetch('/api/coop/room/' + room + '/mega', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: build, p: 1, mv: run.mv ?? MEGA_VERSION, op: 'finish-run', runId: run.id }) });
      return closed.status === 200 ? 'ended' : 'end-failed';
    } catch (e) { return 'end-failed'; }
  }
  /* Today's host-reload path (P1-d): journal the orphan totals, retire the checkpoint, end the directory run for the guests, pay on the server's word.
     Run once per runKey in a page (the latch covers a resume that was dropped after it started). */
  function endHostRun(s) {
    const runKey = s.cfg && s.cfg.runKey;
    if (endLatch.has(runKey)) return { state: 'host-unrecoverable', reason: 'authoritative-world-unavailable', ended: Promise.resolve('skipped'), credited: Promise.resolve(null) };
    endLatch.add(runKey);
    journalOrphanedHost(s);   // R2: the totals are on disk before the checkpoint goes
    try {
      sessionStorage.removeItem(SESSION_KEY);
      if (sessionStorage.getItem(SESSION_KEY) !== null) return { state: 'deferred' };
    } catch { return { state: 'deferred' }; }
    // The run cannot be re-entered, so end it for the guests: without this the room stays 'playing' and nobody records it.
    let credit = null;
    const ended = endOrphanedHostRun(s, (confirmed, status) => {
      if (!runKey || !G.Game) return;
      if (confirmed) { try { credit = G.Game.confirmOrphanCredit(runKey, s.line); } catch (e) { credit = null; } }
      else if (status === 200 || status === 404 || status === 403) { try { G.Game.dropOrphanCredit(runKey, s.line); } catch (e) { /* kept for the next load */ } }
    }, resumeMateRows(s));
    return { state: 'host-unrecoverable', reason: 'authoritative-world-unavailable', ended, credited: ended.then(() => credit) };
  }
  /* 1.42f: re-enter the run as host. Eligible only for a non-Mega checkpoint at most N old, a room that is playing with this host and a run the
     server marks resumable. Returns null whenever it does not start (the caller then runs today's end path), or {state:'host-resumed'}. */
  async function tryHostResume(s, raw, stillCurrent) {
    const ID = /^[a-f0-9]{32}$/;
    let st = null;
    try {
      if (G.Net.open_ || quarantined()) return null;
      const read = await fetch('/api/coop/room/' + encodeURIComponent(s.cfg.room), { credentials: 'same-origin', cache: 'no-store' });
      const view = read.status === 200 ? await read.json() : null;
      const run = view && view.phase === 'playing' && view.host === s.uid ? view.run : null;
      if (!run || !ID.test(String(run.id)) || run.resumable !== true || !Array.isArray(view.m) || s.cfg.members.some(m => !view.m.some(r => r.uid === m.uid))) return null;
      // The signaling config is loaded only for a run the server marked resumable (flag on); with the flag off nothing but the room read happens inside the window.
      if (!G.COOP_CONFIG?.signalUrl) { const ready = await G.CoopUIProvider?.prepareResumeSignaling?.(stillCurrent); if (!ready) return null; }
      if (!stillCurrent() || sessionStorage.getItem(SESSION_KEY) !== raw || G.Net.open_) return null;
      const me0 = s.cfg.members.find(m => m.uid === s.uid);
      resumeSynced = new Set();   // R2: guests whose event numbering restarted with their wsnap; see the guard before markJoined
      st = hostResumeState = { s, deadline: s.at + HOST_RESUME_MS, frozen: true, connected: false, snaps: new Map(), tried: new Set(), req: new Map(), pickAt: 0 };
      // F2: the room socket never opening (connect refused, e.g. a deploy bumped the version) drops the resume at once.
      st.watch = (ev, a) => {
        if (hostResumeState !== st) return;
        if (ev === 'hello') st.connected = true;
        else if (!st.connected && (ev === 'closed' || (ev === 'state' && (a === 'reconnecting' || a === 'closed')))) dropHostResume('connect');
      };
      G.Signal.on(st.watch);
      G.Net.open(s.cfg.room, true, s.uid, { uid: s.uid, name: me0.name, dex: me0.dex, shiny: !!me0.shiny });
      if (!G.Net.seedHostResume(s.cfg.runKey)) throw new Error('host resume link unavailable');
      resumeBoot = true;
      try { G.Game.startRun(s.cfg, { coopHistoryRegion: view.region, coopResume: s, hostResume: true }); } finally { resumeBoot = false; }
      if (hostResumeState !== st) return { state: 'host-resumed', dropped: true };   // dropped while starting (F2): the end path already ran
      if (!active || !host || resumeCfg?.runKey !== s.cfg.runKey) throw new Error('host resume postcondition failed');
      try { G.UI.toast(G.L('coop.hostResuming'), 4200); } catch (e) { /* a toast never blocks the resume */ }
      return { state: 'host-resumed' };
    } catch (e) {
      resumeBoot = false;
      if (st && hostResumeState === st) { hostResumeState = null; try { G.Signal.off(st.watch); } catch (e2) { /* ignore */ } try { G.Net.close(); } catch (e2) { /* ignore */ } try { end(false); } catch (e2) { /* ignore */ } return { started: true }; }
      return null;
    }
  }
  /* The resume ends without a world: today's end path, once, then the menu. */
  function dropHostResume(reason) {
    const st = hostResumeState;
    if (!st) return null;
    hostResumeState = null; resumeDiag.drops++; lastDrop = { reason };
    try { G.Signal.off(st.watch); } catch (e) { /* ignore */ }
    const out = endHostRun(st.s); lastDrop.out = out;
    try { G.Net.close(); } catch (e) { /* ignore */ }
    const cb = api.resumeFailed;
    try { end(false); } catch (e) { /* ignore */ }
    if (cb) { try { cb(reason); } catch (e) { /* ignore */ } }
    return out;
  }
  function finiteNum(v) { return typeof v === 'number' && Number.isFinite(v); }
  /* F1: the host trusts only ids, species, positions and the clock from a guest. Strength, damage and pickup values come from host tables, the level from
     the checkpoint (a guest may be one level round ahead), team XP only from the checkpoint. Any failed check drops the whole snapshot. */
  function validateWsnap(m, s, now) {
    if (!m || m.runKey !== s.cfg.runKey || !Array.isArray(m.en) || !Array.isArray(m.pk) || !G.Enemies?.resumeDef) return null;
    const cpT = Number(s.team && s.team.time) || 0, cpLs = Number.isSafeInteger(s.levelSeq) ? s.levelSeq : 0, age = Math.max(0, (now - s.at) / 1000);
    if (!finiteNum(m.clock) || m.clock < cpT - 3 || m.clock > cpT + age + 2) return null;
    if (!Number.isSafeInteger(m.ls) || m.ls < cpLs || m.ls > cpLs + 1 || !Number.isSafeInteger(m.ln) || m.ln < 1 || m.ln > (Number(s.levelNow) || 1) + 1) return null;
    const enemyMax = (G.Spawner?.CAP || 64) + 15 + 200, pickupMax = G.Pickups?.MAX || 420;
    if (m.en.length > enemyMax || m.pk.length > pickupMax) return null;
    const clock = Math.max(m.clock, cpT), own = s.partner && s.partner.fields || {};
    const near = [[own.x, own.y], [m.px, m.py]].filter(p => finiteNum(p[0]) && finiteNum(p[1]));
    const eids = new Set(), pids = new Set(), enemies = [], pickups = [];
    let bosses = 0, maxId = 0, coins = 0;
    for (const r of m.en) {
      if (!Array.isArray(r)) return null;
      const [id, dex, x, y, boss, shiny, hp] = r;
      if (!Number.isSafeInteger(id) || id < 1 || eids.has(id) || !Number.isSafeInteger(dex)) return null;
      eids.add(id); maxId = Math.max(maxId, id);
      if (!G.Enemies.resumeDef(dex, clock)) return null;
      if (boss && ++bosses > 1) return null;
      if (!finiteNum(x) || !finiteNum(y) || !finiteNum(hp)) continue;   // R5: dropped on its own, the rest is kept
      if (!boss && !shiny && near.length && near.every(p => (x - p[0]) ** 2 + (y - p[1]) ** 2 > RESUME_FAR * RESUME_FAR)) continue;
      enemies.push({ id, dex, x, y, boss: !!boss, shiny: !!shiny, hp });
    }
    for (const r of m.pk) {
      if (!Array.isArray(r)) return null;
      const [id, kind, x, y, value] = r;
      if (!Number.isSafeInteger(id) || id < 1 || pids.has(id) || typeof kind !== 'string' || !RESUME_KINDS.includes(kind)) return null;
      pids.add(id); maxId = Math.max(maxId, id);
      if (!finiteNum(x) || !finiteNum(y)) continue;
      if (kind === 'coin' && ++coins > RESUME_COIN_MAX) continue;
      pickups.push({ id, kind, x, y, value: resumePickupValue(kind, value) });
    }
    return { enemies, pickups, maxId, clock, levelSeq: m.ls, levelNow: m.ln };
  }
  /* The counters of a resumed host start from the checkpoint's clamped rows (the guests' numbers from before the reload) and go on counting; a guest that is not connected now stops counting at once. */
  function restoreMateCounters(s) {
    const rows = resumeMateRows(s);
    for (const [u, r] of Object.entries(rows)) {
      const m = mates.get(u);
      if (!m) continue;
      mateCounters.set(u, { damage: r.damage, kos: r.kos, revives: r.revives, downs: r.downs, since: wall(), activeMs: r.activeMs, ...(m.connected ? {} : { endedAt: wall() }) });
    }
  }
  /* Apply one validated snapshot to the host's fresh world (frozen until now), then let the guests converge with an ordinary resync. */
  function applyWsnap(st, v) {
    const players = 1 + [...mates.values()].filter(m => m.connected).length;
    // New ids start above the snapshot's. The world is empty and frozen here, so the manager's checkpoint round trip only moves its id counter (js/entities/enemy.js is license-pinned).
    { const c = G.EnemyMgr.duelCheckpoint(); G.EnemyMgr.duelCheckpoint({ ...c, nextId: Math.max(c.nextId, v.maxId + 1) }); }
    G.Pickups.bumpIds(v.maxId + 1);
    for (const d of v.enemies) {
      const def = G.Enemies.resumeDef(d.dex, v.clock), sc = d.boss ? G.Enemies.bossScale(v.clock) : G.Enemies.scale(v.clock);
      const e = new G.Enemy(def, d.x, d.y, { hp: sc.hp * scaleHp(players), spd: sc.spd, dmg: sc.dmg }, d.boss);
      e.id = d.id; if (d.shiny) e.makeShiny();
      e.hp = Math.max(1, Math.min(d.hp, e.maxHp));
      G.EnemyMgr.add(e);
    }
    // addRemote does not pass the per-run ticket cap that drop() enforces (entities/pickup.js underCap): tickets already banked or held by this host count against it here.
    const tk = (st.s.team && st.s.team.banked) || {}, T = G.TICKETS || {}, pl0 = local, left = {
      ticket: Math.max(0, (T.capT1 || 0) - (Number(tk.t1) || 0) - (pl0 ? Number(pl0.t1) || 0 : 0)),
      ticket10: Math.max(0, (T.capT10 || 0) - (Number(tk.t10) || 0) - (pl0 ? Number(pl0.t10) || 0 : 0)) };
    for (const o of v.pickups) {
      if ((o.kind === 'ticket' || o.kind === 'ticket10') && left[o.kind]-- <= 0) continue;
      G.Pickups.addRemote(o.id, o.kind, o.x, o.y, o.value);
    }
    if (pl0) pl0.tkDrop = { t1: (T.capT1 || 0) - Math.max(0, left.ticket), t10: (T.capT10 || 0) - Math.max(0, left.ticket10) };
    if (v.clock > (api.team ? api.team().time : 0)) api.restoreTeam?.({ time: v.clock });
    if (v.levelSeq > levelSeq) { levelSeq = v.levelSeq; levelNow = v.levelNow; }
    const pl = local; if (pl) pl.invuln = Math.max(Number(pl.invuln) || 0, RESUME_INVULN_S);
    st.frozen = false;
    restoreMateCounters(st.s);
    hostResumed = true; hostResumeState = null; resumedRun = { uid: me, cfg: { ...resumeCfg }, partner: { fields: { level: local && local.level } } };
    try { G.Signal.off(st.watch); } catch (e) { /* ignore */ }
    for (const m of mates.values()) if (m.connected) m.resync = true;
    try { G.UI.toast(G.L('coop.hostResumed'), 3200); } catch (e) { /* ignore */ }
  }
  /* Called about every 500 ms (lifecycleCheck): choose and apply a snapshot, ask guests that have not sent one, or give up at the deadline. */
  function resumeTick() {
    const st = hostResumeState;
    if (!st) {
      if (host && hostResumed && resumeSynced && resumeCfg) {
        const t = wall();
        for (const [u, m] of mates) {
          if (!m.connected || resumeSynced.has(u) || t - (m.lateReqAt ?? -Infinity) < RESUME_REQ_MS) continue;
          if (G.Net.send(u, { k: 'wsreq', runKey: resumeCfg.runKey }, false)) m.lateReqAt = t;
        }
      }
      return;
    }
    const t = wall();
    if (t >= st.deadline) { dropHostResume('deadline'); return; }
    if (st.pickAt && t >= st.pickAt) {
      const cands = [...st.snaps.entries()].filter(([, x]) => finiteNum(x.clock)).sort((a, b) => (b[1].clock - a[1].clock) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      st.snaps.clear(); st.pickAt = 0;
      for (const [u, x] of cands) {
        const v = validateWsnap(x, st.s, t);
        if (v) { if (cands.length > 1) resumeDiag.disagree++; applyWsnap(st, v); return; }
        st.tried.add(u); resumeDiag.rejected++;
      }
    }
    for (const [u, m] of mates) {
      if (!m.connected || st.snaps.has(u) || st.tried.has(u) || t - (st.req.get(u) ?? -Infinity) < RESUME_REQ_MS) continue;
      if (G.Net.send(u, { k: 'wsreq', runKey: resumeCfg.runKey }, false)) st.req.set(u, t);   // retried every RESUME_REQ_MS until the link carries it
    }
  }
  // Resume payloads carry the last host-reported position, never the predicted presentation target.
  function rawReplica(e) { const t = e.remote && e.net && replicaMotion.get(e.net); return t || e; }
  /* Guest side of the handshake: the host is a fresh page, so the numbers kept for the old one are forgotten, then the world this guest holds is sent once. */
  function answerWsreq() {
    if (wall() - wsAnswerAt < 1000) return;
    wsAnswerAt = wall();
    replicaEpoch++;
    streams.delete(hostUid); outEv = []; lastSq.delete(hostUid); lastStateGen.delete(hostUid); pendingFrames.delete(hostUid); cutFrames.delete(hostUid); peerGenAt.delete(hostUid); peerGenMissing.delete(hostUid);
    hostList.cut = -1; hostList.sq = -1; hostList.at = 0; hostList.ids = new Set(); lastAppliedState = null; hostClockAt = 0;
    const en = [], pk = [];
    for (const e of G.EnemyMgr.all()) if (!e.dead && en.length < 400) en.push([e.id, e.dex, r1(rawReplica(e).x), r1(rawReplica(e).y), e.boss ? 1 : 0, e.shiny ? 1 : 0, Math.ceil(e.hp)]);
    for (const o of (G.Pickups.all ? G.Pickups.all() : [])) if (o.id && pk.length < 400) pk.push([o.id, o.kind, r1(o.x), r1(o.y), o.value]);
    G.Net.send(hostUid, { k: 'wsnap', runKey: resumeCfg.runKey, clock: api.team ? api.team().time : 0, ls: levelSeq, ln: levelNow, px: local ? r1(local.x) : null, py: local ? r1(local.y) : null, en, pk }, false);
  }
  /* A resumed host has no provider session (it lived in the lost page), so its normal finish would post nothing: the run ends through the same board finish
     the orphan path uses, with the real elapsed time. Called by Game.endRun before Coop.end(). */
  function finishResumedRun() {
    const s = resumedRun;   // captured when the snapshot was applied; Game.quit calls Coop.leave (which ends the run) before endRun
    if (!hostResumed || !s) return null;
    hostResumed = false; resumedRun = null;
    if (G.Cloud?.coopRewards === true) s.run = api.rewardTotals?.();
    const rows = {};   // read now: Game.endRun calls Coop.end() right after, which clears the counters
    for (const m of s.cfg.members) { const r = m.uid !== s.uid ? mateStatsOf(m.uid) : null; if (r) rows[m.uid] = r; }
    // T025 A1: this player's own row is what the former leaders carried for it plus what this page measured since.
    if (s.a1 === true) rows[s.uid] = a1SelfRow(G.Game && G.Game.player, s);
    return (lastFinish = endOrphanedHostRun(s, null, rows));
  }
  /* T025 co-op A1 (ops/specs/SPEC-COOP-WORLD-AUTHORITY-A1-DRAFT-20261123.md; server switch COOP_A1_HANDOFF, default OFF).
     Hybrid authority: the leader simulates and writes its world to the room object every A1_SNAP_MS; the Directory moves
     the leadership when the leader leaves the run or its slot runs out, and the room broadcast names the new leader. The
     new leader re-enters the SAME run in this tab from the stored world (the 1.42f host-resume restore) and sends no frame
     before the room confirmed its first world of the new generation. Every other member follows in place, and a former
     leader comes back only as a member. Without a usable world the run stops: no new world and no result, while each
     member keeps the normal end of its own earned progress. The run key and every reward key stay the same. An A1 run is
     decided by the server at the start (run.a1); nothing here runs for any other run. */
  const A1_V = 'coop-a1/1', A1_SNAP_MS = 3000, A1_WORLD_MS = 4000, A1_ACK_MS = 3000, A1_ACK_MAX_MS = 20000, A1_WORLD_AGE_MS = 180000;
  const A1_EN_MAX = 120, A1_PK_MAX = 120, A1_BYTES = 14000;
  let a1Enc = false, a1SnapAt = 0, a1Seq = 0, a1Pending = null, a1Gate = null, a1NoResult = false, a1LastKey = null, a1Left = null;
  const a1Keys = new Set();               // runKeys of A1 runs this page took part in (once-per-run settlement in Game.endRun)
  const a1Diag = { snaps: 0, acks: 0, takeovers: 0, follows: 0, yields: 0, stops: 0, rejoins: 0, lastStop: null };
  function a1RunInfo() {
    const r = G.Signal && G.Signal.run;
    return r && r.a1 && r.a1.v === A1_V && resumeCfg && !resumeCfg.megaBinding && typeof r.id === 'string' && r.id === resumeCfg.boardRunId ? r : null;
  }
  function a1Run() { return active && !quarantined() && !!a1RunInfo(); }
  /* This leader's own row: what the former leaders counted for it (carried in the world, every generation) plus what this
     tab measured since it took over. The first leader has nothing carried. Later worlds and the final post use the same row,
     so a second or third handover never replaces carried counters with local totals. */
  function a1SelfRow(player = local, carried = resumedRun && resumedRun.a1 === true ? resumedRun : null) {
    let rs = null; try { rs = G.RunStats && G.RunStats.summary ? G.RunStats.summary(player) : null; } catch (e) { rs = null; }
    const n = x => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
    const p = (carried && carried.self) || {}, c = mateCounters.get(me), kills = Number(rs && rs.kills) || 0;
    // The game clock was restored to the team clock at the takeover: only the time since then is this tab's own measure.
    const clock = api.team ? Number(api.team().time) : NaN;
    const sinceMs = carried ? (Number.isFinite(carried.clockBase) && Number.isFinite(clock) ? Math.max(0, (clock - carried.clockBase) * 1000) : 0)
      : (Number(rs && rs.time) || 0) * 1000;
    return { damage: n(p.damage) + n(Math.round(Number(rs && rs.total) || 0)), kos: carried ? n(p.kos) + n(kills - n(carried.killBase)) : n(kills),
      revives: n(p.revives) + (c ? n(c.revives) : 0), downs: n(p.downs) + (c ? n(c.downs) : 0),
      activeMs: n(p.activeMs) + n(sinceMs), level: (player && player.level) || 1 };
  }
  function a1Counters() {
    const out = checkpointMates();
    out[me] = a1SelfRow();
    return out;
  }
  // An encounter the world cannot carry (Rift arena, Judgment): a takeover inside one stops the run (the no-world rule).
  function a1Encounter() { try { return a1EncMark || !!(G.Rift && G.Rift.inArena) || !!(G.Judgment && G.Judgment.active); } catch (e) { return true; } }
  /* Called by js/systems/rift.js and js/systems/judgment.js in the same turn, right BEFORE an arena or Judgment starts and
     after it ended. The leader sends the mark to the room first, so a crash inside the fight still stops the run. */
  let a1EncMark = false, a1EncWait = null, a1EncAttempt = null, a1EncClear = null, a1EncSeq = 0;
  const A1_ENC_ACK_MS = 3000;
  // Marks are set only through a1EncounterGate; this clears the mark of the attempt that entered (the end of the fight).
  function a1EncounterMark(on) {
    if (on || !host || !a1Run() || !a1EncMark) return;
    a1EncMark = false;
    a1QueueClear(a1EncAttempt); a1EncAttempt = null;
    a1SendWorld();
  }
  /* A clear is kept until the room answered it for that attempt: resent every A1_ENC_ACK_MS and when the socket opens
     again. The room ignores a clear of an older attempt, so a late resend cannot clear a newer mark. */
  function a1QueueClear(attempt) {
    const r = a1RunInfo();
    if (!r || !attempt) return;
    a1EncClear = { runId: r.id, gen: r.a1.gen, attempt, sentAt: -Infinity };
    a1SendClear();
  }
  function a1SendClear() {
    const c = a1EncClear;
    if (!c || !G.Signal.a1) return;
    if (G.Signal.a1({ t: 'a1-enc', runId: c.runId, gen: c.gen, on: 0, attempt: c.attempt })) c.sentAt = wall();
  }
  /* Called by the leader's Rift arena and Judgment start BEFORE anything of the encounter exists. Outside an A1 run (or
     on a member) it returns false and the start goes on as before. On the A1 leader it asks the room to store the mark
     and returns true: the start waits. Only the room's acknowledgement calls resume(); without one inside A1_ENC_ACK_MS
     the encounter is not entered (cancel(); the caller may ask again later), so no fight exists without a stored mark. */
  function a1EncounterGate(kind, resume, cancel) {
    if (!host || !a1Run() || a1EncMark) return false;
    if (a1EncWait) return true;
    const r = a1RunInfo(), attempt = 'e' + (++a1EncSeq) + '.' + Math.floor(Math.random() * 1e9).toString(36);
    if (!G.Signal.a1 || !G.Signal.a1({ t: 'a1-enc', runId: r.id, gen: r.a1.gen, on: 1, attempt })) { try { cancel?.(); } catch (e) { /* the caller keeps its state */ } return true; }
    a1EncWait = { kind, resume, cancel, runId: r.id, gen: r.a1.gen, attempt, at: wall(), phase: 'mark' };
    a1Diag.encWaits = (a1Diag.encWaits || 0) + 1;
    return true;
  }
  function a1EncAck(m) {
    if (m.on === 0) { if (a1EncClear && m.attempt === a1EncClear.attempt) a1EncClear = null; return; }
    const w = a1EncWait;
    // Two acknowledged steps for the CURRENT attempt of this run and generation: the mark (on:1), then the durable
    // "entered" (on:2). The fight begins only on the second acknowledgement; a closed socket, a lost message or a
    // timeout never starts it (the leader stays in the world, clears this attempt and may ask again).
    if (!w || !active || !host || m.runId !== w.runId || m.attempt !== w.attempt || m.gen !== w.gen || m.current !== true) return;
    // The attempt has one deadline for the whole sequence: an answer at or after it expires the attempt (cleared in the
    // room for that attempt), whether or not a tick has run since. Checked before either phase advances.
    if (wall() - w.at >= A1_ENC_ACK_MS) { a1EncFail(w); return; }
    if (m.on === 1 && w.phase === 'mark') {
      w.phase = 'entered';
      if (!G.Signal.a1 || !G.Signal.a1({ t: 'a1-enc', runId: w.runId, gen: w.gen, on: 2, attempt: w.attempt })) a1EncFail(w);
      return;
    }
    if (m.on !== 2 || w.phase !== 'entered' || m.entered !== 1) return;
    a1EncWait = null; a1EncMark = true; a1EncAttempt = w.attempt; a1Diag.encAcks = (a1Diag.encAcks || 0) + 1;
    w.resume();
    a1SendWorld();
  }
  function a1EncFail(w) {
    if (a1EncWait !== w) return;
    a1EncWait = null; a1Diag.encTimeouts = (a1Diag.encTimeouts || 0) + 1;
    try { w.cancel?.(); } catch (e) { /* the caller keeps its state */ }
    // The mark (even a stored "entered") of an attempt that never began is cleared for that attempt.
    a1QueueClear(w.attempt);
  }
  function a1EncTimeout() {
    const w = a1EncWait;
    if (!w || wall() - w.at < A1_ENC_ACK_MS) return;
    a1EncFail(w);
  }
  // Open item and bond choices are taken now (the same pick the PICK_MS timeout makes), so no reward is lost to the re-entry.
  function a1SettleChoices() { for (let i = 0; i < 6 && api.choosing?.() && !api.inLevelUp?.(); i++) api.autoChoice?.(); }
  function a1Plain(x) { try { return x == null ? null : JSON.parse(JSON.stringify(x)); } catch (e) { return null; } }
  // The world as the leader holds it: bosses and shinies first, then the enemies nearest to a player; loot that is not plain XP first.
  function a1World() {
    const near = players().filter(Boolean), d2 = e => near.reduce((b, p) => Math.min(b, (e.x - p.x) ** 2 + (e.y - p.y) ** 2), Infinity);
    const en = G.EnemyMgr.all().filter(e => !e.dead && Number.isSafeInteger(e.id)).map(e => [e.boss || e.shiny ? -1 : d2(e), e])
      .sort((a, b) => a[0] - b[0]).slice(0, A1_EN_MAX).map(([, e]) => [e.id, e.dex, r1(e.x), r1(e.y), e.boss ? 1 : 0, e.shiny ? 1 : 0, Math.ceil(e.hp)]);
    const pk = (G.Pickups.all ? G.Pickups.all() : []).filter(o => o && o.id).map(o => [o.kind === 'xp' ? 1 : 0, o])
      .sort((a, b) => a[0] - b[0]).slice(0, A1_PK_MAX).map(([, o]) => [o.id, o.kind, r1(o.x), r1(o.y), o.value]);
    let sp = null; try { sp = G.Spawner && G.Spawner.duelCheckpoint ? G.Spawner.duelCheckpoint() : null; } catch (e) { sp = null; }
    let wx = null, evn = null;
    try { wx = a1Plain(G.Weather && G.Weather.duelCheckpoint ? G.Weather.duelCheckpoint() : null); evn = G.Events && G.Events.duelCheckpoint ? G.Events.duelCheckpoint().nextT : null; } catch (e) { wx = null; }
    const out = { v: 1, runKey: resumeCfg.runKey, clock: api.team ? api.team().time : 0, ls: levelSeq, ln: levelNow, sp, wx, evn: Number.isFinite(evn) ? evn : null,
      enc: a1Encounter() ? 1 : 0, mates: a1Counters(),
      px: local ? r1(local.x) : null, py: local ? r1(local.y) : null, en, pk };
    while (JSON.stringify(out).length > A1_BYTES && (out.pk.length || out.en.length)) {
      if (out.pk.length > 16) out.pk.length = Math.floor(out.pk.length * 0.7);
      else if (out.en.length > 8) out.en.length = Math.floor(out.en.length * 0.7);
      else { out.pk.length = 0; out.sp = null; break; }
    }
    return out;
  }
  function a1SendWorld() {
    const r = a1RunInfo();
    if (!r || !G.Signal.a1) return false;
    a1SnapAt = wall();
    const seq = Math.max(a1Seq + 1, wall()); a1Seq = seq;
    const ok = G.Signal.a1({ t: 'a1-snap', runId: r.id, gen: r.a1.gen, seq, s: a1World() });
    if (ok) a1Diag.snaps++;
    if (a1Gate) { a1Gate.seq = seq; a1Gate.sentAt = wall(); }
    return ok;
  }
  // Leader, every tick: write the world; a new leader sends nothing else until the room confirmed its first world.
  function a1Tick() {
    if (!host || hostResumeState || !a1Run()) return;
    a1EncTimeout();
    if (a1EncClear && wall() - a1EncClear.sentAt >= A1_ENC_ACK_MS) a1SendClear();
    const t = wall();
    if (a1Gate) {
      if (t - a1Gate.at >= A1_ACK_MAX_MS) { a1Stop('ack'); return; }
      if (t - a1Gate.sentAt >= A1_ACK_MS) a1SendWorld();
      return;
    }
    // Entering or leaving an encounter is written at once, so the stored world never says "no encounter" during one.
    const enc = a1Encounter();
    if (enc !== a1Enc || t - a1SnapAt >= A1_SNAP_MS) { a1Enc = enc; a1SendWorld(); }
  }
  function a1Reply(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'a1-ack') {
      a1Diag.acks++;
      if (a1Gate && m.seq === a1Gate.seq && active && host) { a1Gate = null; for (const x of mates.values()) if (x.connected) x.resync = true; }
    } else if (m.t === 'a1-world' && a1Pending && a1Pending.waiting && m.runId === a1Pending.runId) a1Pending.waiting(m);
    else if (m.t === 'a1-enc-ack') a1EncAck(m);
  }
  /* The run cannot go on with a world (none stored, too old, refused): end this member's run the ordinary way, with the
     progress it earned, and post no result. The room is told, so another member can be asked or the run is stopped. */
  function a1Stop(why) {
    a1Diag.stops++; a1Diag.lastStop = why; a1NoResult = true; a1Gate = null; a1Pending = null;
    const r = a1RunInfo(), runId = r ? r.id : a1Left && a1Left.runId;
    if (runId && G.Signal.a1) G.Signal.a1({ t: 'a1-leave', runId });
    if (runId) a1Left = { runId };
    const cb = api.lost;
    if (active) end(false);
    try { if (cb) cb(G.L('account.14195f5263')); } catch (e) { /* the run already ended */ }
  }
  // The stop is recorded on the run before this member leaves, so no later election resumes it from an older world.
  function a1StopRun(why) {
    const r = a1RunInfo();
    if (r && G.Signal.a1) G.Signal.a1({ t: 'a1-stop', runId: r.id, why });
    a1Stop(why);
  }
  // Room broadcast: the server named the leader of the A1 run this page plays.
  function a1Members(next) {
    if (typeof next !== 'string' || !next) return;
    if (!active) {
      // A former leader that left the run stops offering links as a leader; it stays in the room as a member.
      if (a1Left && G.Signal.run && G.Signal.run.id === a1Left.runId && G.Net.isHost && next !== me) G.Net.a1Retarget(next, null);
      return;
    }
    const r = a1RunInfo();
    if (!r || quarantined()) return;
    a1Keys.add(resumeCfg.runKey);
    if (r.a1.stopped) { a1Stop('stopped'); return; }
    if (next === hostUid || a1Pending) return;
    if (next === me) void a1Takeover();
    else if (host) a1Yield(next);
    else a1Follow(next);
  }
  // A member follows the new leader in place: its own player, run and rewards stay; numbering bound to the old leader goes.
  function a1Follow(next) {
    const old = hostUid;
    if (!G.Net.a1Retarget(next, resumeCfg.runKey)) return;
    a1Diag.follows++;
    hostUid = next; resumeCfg.host = next; replicaEpoch++;
    streams.delete(old); outEv = []; rewardSeen.clear();
    lastSq.delete(old); lastStateGen.delete(old); pendingFrames.delete(old); cutFrames.delete(old); peerGenAt.delete(old); peerGenMissing.delete(old);
    hostList.cut = -1; hostList.sq = -1; hostList.at = 0; hostList.ids = new Set(); lastAppliedState = null; hostClockAt = 0;
    lastHostAt = wall(); awaySince = 0; hostAway = false; stalled = true; updateAway();
    if (mates.has(old)) mateGone(old, false, 'link');
    checkpoint();
  }
  // A leader whose page lived through the move (a socket blackout) becomes a member of the new leader: no second world.
  function a1Yield(next) {
    a1Diag.yields++; a1NoResult = true;
    a1SettleChoices();
    const cfg = { ...resumeCfg, host: next }, ownRun = api.checkpointRun ? api.checkpointRun() : null, region = G.Signal.region, eggs = a1Plain(G.Eggs?.captureSolo?.());
    const s = { v: 1, at: wall(), uid: me, cfg, partner: capturePartner(), eventStream: null, outEv: [], seenSeq: levelSeq, doneSeq: levelSeq, levelSeq, levelNow,
      pickAt: 0, team: api.checkpointTeam ? api.checkpointTeam() : api.team(), line: G.DB?.save?.created, account: accountKey(), a1: true };
    end(false);
    if (!G.Net.a1Retarget(next, cfg.runKey)) { a1Stop('yield-link'); return; }
    G.Game.startRun(cfg, { coopHistoryRegion: region, coopResume: s });
    api.restoreRunTotals?.(ownRun);
    if (eggs) G.Eggs.restoreSolo(eggs);
    a1Keys.add(cfg.runKey); a1LastKey = cfg.runKey;
    stalled = true; updateAway();
  }
  function a1Ask(runId) {
    return new Promise(resolve => {
      const p = a1Pending; let done = false;
      const finish = v => { if (done) return; done = true; if (p) p.waiting = null; resolve(v); };
      if (p) p.waiting = finish;
      if (!G.Signal.a1 || !G.Signal.a1({ t: 'a1-get', runId })) { setTimeout(() => finish(null), 500); return; }
      setTimeout(() => finish(null), A1_WORLD_MS);
    });
  }
  async function a1Takeover() {
    const r = a1RunInfo();
    if (!r || host || a1Pending) return;
    const p = a1Pending = { runId: r.id, gen: r.a1.gen, at: wall(), waiting: null };
    stalled = true; updateAway();
    let answer = null;
    for (let i = 0; i < 3 && !(answer && answer.world); i++) {
      answer = await a1Ask(r.id);
      if (a1Pending !== p || !active || host) return;
    }
    a1Pending = null;
    const cur = a1RunInfo();
    if (!cur || cur.id !== p.runId || G.Signal.host !== me) return;   // superseded by a newer broadcast
    const w = answer && answer.world;
    if (!w || !Number.isFinite(w.age) || w.age > A1_WORLD_AGE_MS || !w.s || w.s.runKey !== resumeCfg.runKey) { a1Stop('no-world'); return; }
    if (w.s.enc === 1 || a1Encounter()) { a1StopRun('encounter'); return; }   // Rift/Judgment are not carried: the stop is recorded for the run
    try { a1Enter(w.s); } catch (e) { a1Stop('enter'); }
  }
  /* Weather is carried as plain data; the event schedule goes on from the carried timer, a running event is closed. */
  function a1WeatherEvents(world) {
    const wx = world.wx, cur = wx && wx.cur;
    if (wx && G.Weather && G.Weather.duelCheckpoint && Number.isFinite(wx.checkT) && Number.isFinite(wx.chipT) &&
        (cur === null || (cur && typeof cur.kind === 'string' && cur.kind.length <= 32 && Number.isFinite(cur.t) && Number.isFinite(cur.dur)))) {
      G.Weather.duelCheckpoint({ cur: cur ? { kind: cur.kind, t: cur.t, dur: cur.dur } : null, checkT: wx.checkT, chipT: wx.chipT });
    }
    if (Number.isFinite(world.evn) && world.evn >= 0 && G.Events && G.Events.duelCheckpoint) {
      const e = G.Events.duelCheckpoint(); G.Events.duelCheckpoint({ ...e, nextT: Math.min(world.evn, 600), cur: null });
    }
  }
  function a1Spawner(sp) {
    if (!sp || typeof sp !== 'object' || !G.Spawner || !G.Spawner.duelCheckpoint) return;
    const cur = G.Spawner.duelCheckpoint(), next = { ...cur };
    for (const k of ['crowdT', 'acc', 'surgeT', 'announceT', 'preloadT']) if (Number.isFinite(sp[k])) next[k] = sp[k];
    if (Number.isSafeInteger(sp.bossIdx) && sp.bossIdx >= 0 && sp.bossIdx <= 1000) next.bossIdx = sp.bossIdx;
    if (typeof sp.shinyRun === 'boolean' || Number.isFinite(sp.shinyRun)) next.shinyRun = sp.shinyRun;
    if (typeof sp.announce === 'string' && sp.announce.length <= 200) next.announce = sp.announce;
    G.Spawner.duelCheckpoint(next);
  }
  // The new leader re-enters the same run: the 1.42f host-resume start, fed with the room's confirmed world.
  function a1Enter(world) {
    a1SettleChoices();
    const old = hostUid, cfg = { ...resumeCfg, host: me }, region = G.Signal.region, eggs = a1Plain(G.Eggs?.captureSolo?.());
    const ownRun = api.checkpointRun ? api.checkpointRun() : null, team = api.checkpointTeam ? api.checkpointTeam() : api.team();
    const clock = Math.max(Number(world.clock) || 0, Number(team && team.time) || 0);
    const ls = Math.max(Number.isSafeInteger(world.ls) ? world.ls : 0, seenSeq), ln = Number.isSafeInteger(world.ln) && world.ln > 0 ? world.ln : levelNow;
    const mateRows = world.mates && typeof world.mates === 'object' && !Array.isArray(world.mates) ? world.mates : {};
    const s = { v: 1, at: wall(), uid: me, cfg, partner: capturePartner(), eventStream: null, outEv: [], seenSeq, doneSeq, levelSeq: ls, levelNow: ln, pickAt: shownAt,
      team: { time: clock, banked: team && team.banked }, run: ownRun ? { ...ownRun, time: clock } : undefined, mates: mateRows,
      line: G.DB?.save?.created, account: accountKey(), a1: true,
      ...(Number.isSafeInteger(G.COOP_CONFIG?.damagePerActiveS) ? { damagePerActiveS: G.COOP_CONFIG.damagePerActiveS } : {}) };
    const snap = { runKey: cfg.runKey, clock, ls, ln, px: world.px, py: world.py, en: Array.isArray(world.en) ? world.en : [], pk: Array.isArray(world.pk) ? world.pk : [] };
    const info = a1RunInfo(), left = new Set(info && Array.isArray(info.a1.left) ? info.a1.left : []);
    end(false);
    if (!G.Net.a1Retarget(me, cfg.runKey)) throw new Error('a1 link');
    resumeSynced = new Set();
    const st = hostResumeState = { s, deadline: wall() + 30000, frozen: true, connected: true, snaps: new Map(), tried: new Set(), req: new Map(), pickAt: 0 };
    resumeBoot = true;
    try { G.Game.startRun(cfg, { coopHistoryRegion: region, coopResume: s, hostResume: true }); } finally { resumeBoot = false; }
    if (!active || !host || resumeCfg?.runKey !== cfg.runKey) throw new Error('a1 start');
    const v = validateWsnap(snap, s, wall());
    if (!v) { hostResumeState = null; throw new Error('a1 world'); }
    api.restoreRunTotals?.(ownRun);
    if (eggs) G.Eggs.restoreSolo(eggs);
    a1Spawner(world.sp);
    a1WeatherEvents(world);
    applyWsnap(st, v);
    if (resumedRun) { resumedRun.a1 = true; resumedRun.self = mateRows[me] && typeof mateRows[me] === 'object' ? mateRows[me] : null; resumedRun.killBase = ownRun ? ownRun.kills : 0; resumedRun.clockBase = clock; }
    emit(['ev', 'a1']);   // an event that was running on the former leader is closed for every member, its rescue creature too (its schedule goes on)
    if (mates.has(old)) mateGone(old, false, left.has(old) ? 'left' : 'link');
    for (const u of left) if (u !== old && mates.has(u)) mateGone(u, false, 'left');
    a1Keys.add(cfg.runKey); a1LastKey = cfg.runKey; a1Diag.takeovers++;
    a1Gate = { at: wall(), sentAt: 0, seq: 0 };
    a1SendWorld();
  }
  /* A former leader's reload: its checkpoint names it as the leader, but the room moved the run on. It returns as a
     member of the current leader (never as a leader again by itself). Returns the member checkpoint, or null. */
  async function a1Rejoin(s, raw) {
    try {
      const answer = await fetch('/api/coop/room/' + encodeURIComponent(s.cfg.room), { credentials: 'same-origin', cache: 'no-store' });
      const view = answer.status === 200 ? await answer.json() : null, run = view && view.run;
      if (!view || view.phase !== 'playing' || !run || !run.a1 || run.a1.v !== A1_V || run.a1.stopped || run.id !== s.cfg.boardRunId ||
          typeof view.host !== 'string' || view.host === s.uid || !Array.isArray(run.roster) || !run.roster.includes(s.uid) ||
          (Array.isArray(run.a1.left) && run.a1.left.includes(s.uid))) return null;
      if (sessionStorage.getItem(SESSION_KEY) !== raw) return null;
      const m = { ...s, at: wall(), cfg: { ...s.cfg, host: view.host }, eventStream: null, outEv: [], run: undefined, mates: undefined };
      const text = JSON.stringify(m);
      sessionStorage.setItem(SESSION_KEY, text);
      if (sessionStorage.getItem(SESSION_KEY) !== text) return null;
      a1Diag.rejoins++;
      return { s: m, raw: text };
    } catch (e) { return null; }
  }
  async function restoreSession({ stillCurrent = () => true } = {}) {
    if (quarantined()) return { state: 'initializer-failed' };
    cancelRestore();
    creditsDone = reconcileCredits();
    let raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return { state: 'none' };
    let s = savedSession(), identity = resumeIdentity();
    if (!s || !Number.isFinite(s.cfg.seed) || typeof s.cfg.runKey !== 'string' || !s.cfg.runKey || typeof s.cfg.host !== 'string' || !s.cfg.host) return { state: 'invalid' };
    const roster = s.cfg.members;
    if (roster.length < 2 || roster.length > 4 || new Set(roster.map(m => m?.uid)).size !== roster.length || !roster.some(m => m.uid === s.cfg.host) ||
      roster.some(m => typeof m?.uid !== 'string' || !m.uid || !Number.isSafeInteger(m.dex) || m.dex < 1) || !Array.isArray(s.partner.moves) || !Array.isArray(s.partner.slots)) return { state: 'invalid' };
    if (active || !identity.uid) return { state: 'deferred' };
    if (identity.uid !== s.uid) return { state: 'invalid' };
    // The host checkpoint has no authoritative world; never admit a fresh world into its existing run.
    // Retire only this identity's valid local checkpoint so login can reach the ordinary menu.
    // T025 A1: a former leader whose run moved on comes back as a member of the current leader.
    if (s.cfg.host === s.uid && s.a1 === true && !s.cfg.megaBinding) {
      const member = await a1Rejoin(s, raw);
      if (member) { s = member.s; raw = member.raw; }
    }
    if (s.cfg.host === s.uid) {
      if (!stillCurrent() || !sameResumeIdentity(identity) || sessionStorage.getItem(SESSION_KEY) !== raw) return { state: 'superseded' };
      if (!s.cfg.megaBinding && wall() - s.at <= HOST_RESUME_MS) {
        // 1.42f: only when the server marks the run resumable (flag on); otherwise this returns null and the path below is today's.
        const resumed = await tryHostResume(s, raw, stillCurrent);
        if (resumed && resumed.state) return resumed;
        // HR-F6: the base checked identity and checkpoint right before the journal and the removal; the room read above is an await gap, so check again (a resume that started and failed already retired it).
        if (!resumed && (!stillCurrent() || !sameResumeIdentity(identity) || sessionStorage.getItem(SESSION_KEY) !== raw)) return { state: 'superseded' };
      }
      return endHostRun(s);
    }
    const a = admission = { phase: 'pending', raw, s, identity, cancelled: false, controller: new AbortController() };
    const current = () => admission === a && !a.cancelled && sameResumeIdentity(identity) && sessionStorage.getItem(SESSION_KEY) === raw &&
      savedSession() && (['committing','committed'].includes(a.phase) || (!active && stillCurrent()));
    const timer = setTimeout(() => a.controller.abort(), 8000);
    try {
      if (G.Net.open_ || !current()) return { state: 'superseded' };
      if (!G.COOP_CONFIG?.signalUrl) {
        const ready = await G.CoopUIProvider?.prepareResumeSignaling?.(current);
        if (!current()) return { state: 'superseded' };
        if (!ready) return { state: 'deferred' };
      }
      const response = await fetch('/api/coop/room/' + encodeURIComponent(s.cfg.room), { credentials: 'same-origin', cache: 'no-store', signal: a.controller.signal });
      if (!current()) return { state: 'superseded' };
      let body; try { body = await response.json(); } catch (e) { return { state: 'deferred' }; }
      if (!current()) return { state: 'superseded' };
      const view = resumeRoom(body, s);
      if (response.status === 404 && body?.error === 'no-room') return { state: 'invalid' };
      if (response.status !== 200 || !view) return { state: 'deferred' };
      if (body.host !== s.cfg.host || !body.m.some(m => m.uid === s.uid)) return { state: 'invalid' };
      if (body.m.length !== s.cfg.members.length || s.cfg.members.some(m => !body.m.some(row => row.uid === m.uid && row.dex === m.dex))) return { state: 'deferred' };
      if (s.cfg.megaBinding) {
        if (!await verifyMegaStart(s.cfg,current)) return {state:'deferred'};
        if (!current()) return {state:'superseded'};
        const ready=await G.CoopUIProvider?.prepareGuestMegaJournal?.(s.cfg,current,true);
        if (!current()) return {state:'superseded'};
        if (!ready?.ok || ready.abandoned || !isVerifiedMegaStart(s.cfg)) return {state:'deferred'};
      }
      const member = s.cfg.members.find(m => m.uid === s.uid);
      const outcome = await G.Net.admitResume({ room: s.cfg.room, host: s.cfg.host, member, runKey: s.cfg.runKey, stillCurrent: current, commit() {
        if (!current()) return false;
        a.phase = 'committing'; restoredAdmission = null;
        a.beginAllowed = true;
        try {
          G.Game.startRun(s.cfg, { coopHistoryRegion: body.region, coopResume: s });
          // S2: two seconds of protection while the resumed world redraws, before enemies can touch the player.
          const resumed = G.Game.player;
          if (resumed) resumed.invuln = Math.max(Number(resumed.invuln) || 0, RESUME_INVULN_S);
          if (!current() || restoredAdmission !== s || !active || resumeCfg.runKey !== s.cfg.runKey || local?.dex !== s.partner.dex) throw new Error('resume postcondition failed');
          a.phase = 'committed'; return true;
        } catch (e) { a.phase = 'terminal-failed'; clearInterval(lifecycleT); lifecycleT = 0; throw e; }
      } });
      if (outcome.state === 'initializer-failed') { a.phase = 'terminal-failed'; clearInterval(lifecycleT); lifecycleT = 0; }
      if (outcome.state==='resumed' && s.cfg.megaBinding && current()) {startMegaConsumer();void refreshMegaState();}
      return outcome;
    } catch (e) { return { state: a.phase === 'terminal-failed' ? 'initializer-failed' : a.cancelled ? 'superseded' : 'deferred' }; }
    finally { clearTimeout(timer); if (admission === a && !quarantined()) admission = null; }
  }
  function resumeRoom(b, s) {
    if (!b || typeof b !== 'object' || (b.room || b.id) !== s.cfg.room || ['room','id','roomId'].some(k => b[k] !== undefined && b[k] !== s.cfg.room)) return false;
    if (typeof b.host !== 'string' || !b.host || b.v !== G.Updater?.version || b.p !== 1 || !['lobby','playing'].includes(b.phase) ||
      !Number.isSafeInteger(b.revision) || b.revision < 0 || !Number.isInteger(b.capacity) || b.capacity < 2 || b.capacity > 4 || b.mode !== 'normal' || b.difficulty !== 'normal' || typeof b.region !== 'string' || !b.region || typeof b.public !== 'boolean') return false;
    if (!Object.hasOwn(b, 'run') || !Array.isArray(b.m) || b.m.length < 1 || b.m.length > b.capacity) return false;
    const ids = new Set();
    for (const m of b.m) { if (!m || typeof m.uid !== 'string' || !m.uid || ids.has(m.uid) || typeof m.on !== 'boolean' || typeof m.ready !== 'boolean' || !Number.isSafeInteger(m.dex) || m.dex < 1) return false; ids.add(m.uid); }
    if (!ids.has(b.host)) return false;
    if (b.run !== null && b.run !== undefined) {
      const r = b.run;
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || typeof r.key !== 'string' || !r.key ||
        !Number.isSafeInteger(r.preparedAt) || !Number.isSafeInteger(r.revision) || typeof r.configVersion !== 'string' ||
        !Array.isArray(r.roster) || new Set(r.roster).size !== r.roster.length || r.roster.some(uid => typeof uid !== 'string' || !uid) ||
        (r.startedAt !== undefined && (!Number.isSafeInteger(r.startedAt) || r.startedAt < r.preparedAt))) return false;
    }
    return true;
  }
  function restorePartner(s) {
    if (quarantined() && (deliveryFailure || !(admission?.phase === 'committing' && s === admission.s && restoredAdmission !== s))) return;
    if (!s || s.uid !== me || s.cfg.seed !== resumeCfg.seed) return;
    const p = s.partner;
    if (!host && s.eventStream && Number.isSafeInteger(s.eventStream.tx) && Number.isSafeInteger(s.eventStream.rx) && Array.isArray(s.eventStream.pending)) {
      streams.set(hostUid, { ...s.eventStream, retryAt: 0 }); outEv = Array.isArray(s.outEv) ? s.outEv : [];
    }
    local.setLook(G.DEX_BY[p.dex], p.shiny);
    for (const k of SNAP_FIELDS) if (Object.hasOwn(p.fields || {}, k)) local[k] = p.fields[k];
    megaDelivery = s.megaDelivery || null;
    local.refreshStats();
    local.moves = (p.moves || []).filter(a => G.Moves.BY_ID[a[0]]).map(a => { const m = G.Moves.instance(a[0], a[1]); m.evolved = !!a[2]; return m; });
    local.slots = (p.slots || []).map(a => a.map(i => local.moves[i]).filter(Boolean)).filter(a => a.length);
    if (!local.slots.length) local.slots = local.moves.map(m => [m]);
    seenSeq = s.seenSeq || 0; doneSeq = s.doneSeq || 0;
    if (s.team) api.restoreTeam?.(s.team);
    if (doneSeq < seenSeq) {
      // Preserve the original card deadline across a tab reload; old checkpoints use their capture time.
      shownAt = Number.isFinite(s.pickAt) && s.pickAt > 0 && s.pickAt <= s.at ? s.pickAt : Math.min(s.at, wall());
      openCard(s.levelNow || local.level);
    }
    restoredAdmission = s;
    // The visible re-entry countdown belongs to a restored partner, not to a fresh run.
    resumeCueAt = wall();
  }
  /* S2 presentation: the numbers 3, 2, 1 after a tab reload. It never moves the player or the world; the
     host stays authoritative and the two seconds of protection below cover the redraw. */
  function countdown() {
    if (!active || !resumeCueAt) return null;
    const elapsed = wall() - resumeCueAt;
    if (elapsed < 0) return null;
    if (elapsed >= RESUME_CUE_MS) { resumeCueAt = 0; hideCue(); return null; }
    return { total: 3, left: Math.ceil((RESUME_CUE_MS - elapsed) / 1000) };
  }
  function hideCue() { if (cueEl) { try { cueEl.remove(); } catch (e) { /* A detached overlay is already gone. */ } cueEl = null; } }
  /* The visible 3-2-1 sits above the canvas and never intercepts input. It is created only after a restored
     partner, so a fresh run or a host that never left shows nothing. Numbers are locale-neutral. */
  function cueTick() {
    if (!resumeCueAt) return;
    const elapsed = wall() - resumeCueAt;
    if (elapsed < 0) return;
    if (elapsed >= RESUME_CUE_MS) { resumeCueAt = 0; hideCue(); return; }
    if (typeof document === 'undefined' || !document.createElement || !document.body) return;
    if (!cueEl) {
      cueEl = document.createElement('div');
      cueEl.id = 'pt-coop-resume-cue';
      cueEl.setAttribute('role', 'status'); cueEl.setAttribute('aria-live', 'polite');
      Object.assign(cueEl.style, {
        position: 'fixed', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center',
        pointerEvents: 'none', zIndex: '9999', background: 'rgba(20,16,40,.18)',
        font: '900 min(18vmin, 110px) system-ui, sans-serif', color: '#fff',
        textShadow: '0 4px 0 #141028, 0 0 22px rgba(20,16,40,.85)'
      });
      document.body.append(cueEl);
    }
    const text = String(Math.max(1, 3 - Math.floor(elapsed / 1000)));
    if (cueEl.textContent !== text) cueEl.textContent = text;
  }
  function lifecycleCheck() {
    if (quarantined()) return;
    if (!active) return;
    resumeTick();
    const expiredHost = host && localAwayAt && wall() - localAwayAt >= AWAY_MAX_MS;
    const expiredGuest = !host && ((awaySince && wall() - awaySince >= AWAY_MAX_MS) || (localAwayAt && wall() - localAwayAt >= 60000));
    if (!expiredHost && !expiredGuest) return;
    if (host) { emit(['ov', Object.assign(api.summary?.() || {}, { why: 'host' })]); flushAll(); }
    // The guest's own lifetime check ends the run here as well as on the away branch below; a host that is
    // still on the wire but stopped sending state is reported as stalled in both places.
    const cb = api.lost; end(); cb?.(G.L(!host && stalled ? 'coop.hostStalled' : 'account.14195f5263'));
  }
  function visibility(away) {
    if (quarantined()) return;
    if (!active) return;
    lifecycleCheck(); if (!active) return;
    if (away) { if (!localAwayAt) localAwayAt = wall(); checkpoint(); }
    else localAwayAt = 0;
    if (host) { emit(['ha', away ? 1 : 0]); flushAll(); }
    else if (!away) G.Net.repairNow?.();
  }
  document.addEventListener('visibilitychange', () => visibility(document.hidden));
  addEventListener('pagehide', () => visibility(true));
  addEventListener('pageshow', () => visibility(false));
  document.addEventListener('freeze', () => visibility(true));
  document.addEventListener('resume', () => visibility(false));

  // Difficulty scaling.

  const scaleRate = n => 1 + 0.75 * Math.max(0, n - 1);
  const scaleHp = n => 1 + 0.3 * Math.max(0, n - 1);

  // Startup and shutdown.

  /* Game owns the borrowed local Player; this session owns only its unique remotes. */
  function disposeRemoteVisuals() {
    const owners = new Set([...mates.values()].map(m => m.pl));
    for (const player of owners) if (player && player !== local) player.disposeVisuals();
  }

  /* @param cfg { seed, host, members }. @param pl Existing local Player. @param cb Callbacks for levelStart, resume, waiting, over, lost, team and shiny. */
  function begin(cfg, pl, cb) {
    if (quarantined()) {
      if (deliveryFailure || !(admission?.phase === 'committing' && admission.beginAllowed && cfg === admission.s.cfg)) return;
      admission.beginAllowed = false;
    }
    if (terminalPending()) throw new Error('previous co-op events await acknowledgement');
    if (cfg.megaBinding && (!isVerifiedMegaStart(cfg) || !G.CoopMega?.create)) throw new Error('native co-op Mega integration required');
    stopMegaConsumer();
    disposeRemoteVisuals();
    clearInterval(terminalT); terminalT = 0;
    if (G.COOP_CONFIG?.metrics === true) G.CoopMetrics?.begin();
    active = true; startHoldAt = wall();
    relay8hz = G.COOP_CONFIG?.relay8hz === true;
    // B1: the cadence belongs to the run, not to the page. A host or guest resume passes the saved run config, so a
    // config change between the original start and the resume cannot move the relay rate mid-run.
    if (typeof cfg.relay8hz === 'boolean') relay8hz = cfg.relay8hz;
    me = G.Net.uid; hostUid = cfg.host;
    selfName = String((cfg.members || []).find(m => m && m.uid === me)?.name || '');
    host = me === hostUid;
    // Host-down continuation is latched for the whole run so a config change cannot alter a run in progress. Default ON: the host's death alone
    // does not end the run; only an explicit server `false` restores the old exit.
    hostCont = host && G.COOP_CONFIG?.hostDownContinue !== false;
    local = pl;
    api = cb;
    members = cfg.members;
    resumeCfg = { seed: cfg.seed, host: cfg.host, members: cfg.members, room: G.Net.roomId, runKey: cfg.runKey, boardRunId: cfg.boardRunId || cfg.megaBinding?.run, relay8hz };
    if (cfg.megaBinding) resumeCfg.megaBinding = { ...cfg.megaBinding };
    // The authenticated start supplies this table on entry and resume. Lobby config can refresh independently.
    megaRunPassives = cfg.megaBinding ? verifiedMegaStarts.get(cfg).passives : null;
    // The announcement this host made, kept verbatim so a peer that was not reachable then (or that lost the link right
    // after) can still be given the same start: the repeat is the same message, not a second run.
    startMsg = host ? {
      k: 'start', seed: resumeCfg.seed, host: resumeCfg.host,
      members: (cfg.members || []).map(m => ({ uid: m.uid, name: m.name, dex: m.dex, shiny: m.shiny === true })),
      // An ordinary run repeats the same room and runKey too: the guest's beginRun (net.js) rejects a start without one.
      room: resumeCfg.room, runKey: resumeCfg.runKey, boardRunId: resumeCfg.boardRunId,
      ...(cfg.megaBinding ? { megaBinding: { ...cfg.megaBinding } } : {})
    } : null;
    megaDelivery = null;
    // F1: per-player results belong to one run. A new run in the same tab starts them from zero.
    mates.clear(); mateCounters.clear();
    outEv = []; flushT = 0; waiting = new Set(); holds = new Set();
    hostAway = false; stalled = false; lastHostAt = wall();
    levelSeq = 0; levelNow = 1; seenSeq = 0; doneSeq = 0; lastHo = '';
    // The reward identity space belongs to the run, not to the page: the sender numbers the next run from one,
    // and the guest forgets the identities it applied. A host tab restarted between runs therefore cannot reuse
    // an id the guest still remembers (which silently swallowed the first reward of that run), while a
    // re-delivery inside one run is still applied once.
    rewardSeq = 0; rewardSeen.clear();
    a1Enc = false; a1EncMark = false; a1EncWait = null; a1EncAttempt = null; a1EncClear = null; a1SnapAt = 0; a1Gate = null; a1Pending = null; a1NoResult = false; a1Left = null; a1LastKey = cfg.runKey || null;
    levelAt = 0; shownAt = 0; awaySince = 0; holdAt.clear(); holdDone.clear(); unknown.clear(); lastSeen.clear(); needT = 0; healT = 0; cardOpen = false;
    hostList.cut = -1; hostList.sq = -1; hostList.at = 0; hostList.ids = new Set();
    prunedSeen.clear();
    remoteAmbushes.clear(); moSeen.clear();
    for (const k in diagN) diagN[k] = 0;
    lastSq.clear(); lastStateGen.clear(); pendingFrames.clear(); cutFrames.clear(); lastAppliedState = null; lastAppliedAtMS = wall(); snapshotRequestAt = -Infinity; streams.clear(); failureCode = null; repairSeq = 0; outSq = 0;
    recoveryLatencyMS = null; recoveryIdx = 0; recoveryAt = 0; frameRetryAt = 0; peerGenAt.clear(); peerGenMissing.clear();
    uncalibratedGen = '';
    downs.clear(); reviveIntent.clear(); reviveHold.clear(); downSeen.clear(); seenDown.clear(); myDownPct = 0;
    overSeen = false; reviveRoundSeq = 0; stateDegradedAt = 0; intentSentAt = 0;
    checkpointAt = 0; localAwayAt = 0; resumeCueAt = 0; hostClockT = 0; hostClockAt = 0; hideCue();
    clearInterval(lifecycleT);
    lifecycleT = setInterval(lifecycleCheck, 500);
    cfg.members.forEach((m, i) => {
      const x = (i - (cfg.members.length - 1) / 2) * 34, y = 0;
      if (m.uid === me) { pl.x = x; pl.y = y; pl.uid = me; pl.coopHost = host; pl.tagColor = COLORS[i]; return; }
      const mon = G.DEX_BY[m.dex] || G.DEX_BY[25];
      const p = new G.Player(mon, {}, !!m.shiny);
      p.remote = true; p.uid = m.uid; p.tag = m.name; p.tagColor = COLORS[i]; p.revLabel = G.L("account.0cf8c01104");
      p.x = x; p.y = y;
      p.net = { x, y, ang: Math.PI / 2, walk: 0, hp: p.maxHp, maxHp: p.maxHp, dead: 0, mv: G.startMoveOf(mon.dex), ml: 1, mag: 78, aim: Math.PI / 2, rev: 0 };
      G.Sprites.preload([mon.dex], 8000, p.shiny);
      mates.set(m.uid, { uid: m.uid, name: m.name, color: COLORS[i], pl: p, connected: true, link: true, q: [], flushT: 0, xpMul: 1, dex: mon.dex, shiny: !!p.shiny, lastActive: wall(),
        // The host numbers facts for a peer only once that peer has sent its first packet in this run: see eventSend.
        joined: !host, startAt: wall() + START_ANNOUNCE_MS, startTries: 0 });
        counter(m.uid);
    });
    G.Net.beginRun?.(cfg);
    resumeCfg.runKey = cfg.runKey;
    if (resumeBoot && host) for (const m of mates.values()) m.startTries = START_ANNOUNCE_MAX;   // 1.42f: the guests are already in this run
    hostResumed = false;
    if (!(admission?.phase === 'committing' && cfg === admission.s.cfg)) {
      megaDelivery = freshMegaDelivery();
      if (megaDelivery) checkpoint(); // Versioned empty delivery state precedes any first activation intent.
      if (megaDelivery) {startMegaConsumer();void refreshMegaState();}
    }
  }

  function end(retain = true) {
    if (quarantined()) return;
    if (!active) return;
    if (hostResumed && resumedRun && local) resumedRun.partner.fields.level = local.level;
    /* Before the drain is judged: a link-closed slot that is out of its window is a departure, and NO disconnected mate
       can acknowledge anything once the run is over, so their protected rewards stop being pending. Without this a guest
       that never comes back holds the host's endRun open for good (review A recheck NEW-1). */
    if (host) {
      expireLinkSlots();
      /* Only a slot the TRANSPORT lost (gone === 'link', inside its window; the expired ones the sweep above already
         turned into departures) can never answer. A mate that left the run (bye, AFK removal, elimination) still has its
         channel, and its unacknowledged 'el' has to stay retryable - clearing it erased the retry (review A recheck
         NEW-3). A bye on an already-closed slot drops its stream where it is handled. */
      for (const m of mates.values()) if (!m.connected && m.gone === 'link') dropStream(m.uid);
    }
    // Freeze all remaining facts into the existing stream before removing simulation/player objects.
    if (retain) {
      if (host) { for (const m of mates.values()) if (m.connected && !eventSend(m.uid, m.q)) return; }
      else if (!eventSend(hostUid, outEv)) return;
    } else streams.clear(); // An explicit protocol failure, not a successful delivery or retry expiry.
    stopMegaConsumer();
    disposeRemoteVisuals();
    clearInterval(lifecycleT); lifecycleT = 0; forgetSession(); resumeSynced = null; resumeCfg = null; startMsg = null; startHoldAt = 0; resumeCueAt = 0; hostClockT = 0; hostClockAt = 0; hideCue();
    megaRunPassives = null;
    G.CoopMetrics?.end();
    active = false; host = false; hostCont = false; local = null;
    mates.clear(); outEv = []; waiting = new Set(); holds = new Set(); cardOpen = false;
    // No frame may outlive the run that accepted it.
    pendingFrames.clear(); lastStateGen.clear(); lastSq.clear(); peerGenAt.clear(); peerGenMissing.clear(); cutFrames.clear();
    downs.clear(); reviveIntent.clear(); reviveHold.clear(); downSeen.clear(); seenDown.clear(); myDownPct = 0; stateDegradedAt = 0; intentSentAt = 0;
    remoteAmbushes.clear(); moSeen.clear();
    terminalRoom = G.Net.roomId;
    clearInterval(terminalT); terminalT = 0;
    if (terminalPending()) terminalT = setInterval(drainTerminal, RETRY_MS);
    else G.Net.endRun?.();
  }

  /* Leave the run while remaining teammates continue. */
  function leave() {
    if (quarantined()) return;
    if (!active) return;
    if (G.Cloud?.coopRewards === true) checkpointReward(true);
    const a1 = a1RunInfo() && a1Run() ? a1RunInfo() : null;
    if (host && a1) {
      // T025 A1: the leader hands the run on (its last world first, then the leave); it records no result of its own.
      a1NoResult = true; a1Left = { runId: a1.id };
      a1SendWorld();
      // Leaving inside a Rift arena or Judgment: the run cannot be carried, so the leader records the stop itself.
      if (a1Encounter()) G.Signal.a1({ t: 'a1-stop', runId: a1.id, why: 'encounter' });
      G.Signal.a1({ t: 'a1-leave', runId: a1.id });
    } else if (host) {
      // If the host leaves, the run ends for everyone.
      overSeen = true;
      emit(['ov', Object.assign(api.summary ? api.summary() : {}, { why: 'host' })]);
      flushAll();
    } else {
      outEv.push(['bye']);
      flushClient(true);
      if (a1) { a1Left = { runId: a1.id }; G.Signal.a1({ t: 'a1-leave', runId: a1.id }); }
    }
    end();
  }

  // Player list.

  function players() {
    const out = [local];
    for (const m of mates.values()) if (m.connected) out.push(m.pl);
    return out;
  }
  function puppets() { const out = []; for (const m of mates.values()) if (m.connected) out.push(m.pl); return out; }
  /* Host: true while a teammate is inside its reconnect grace - the peer slot is held but no frames arrive (the
     js/net/net.js GRACE_MS slot), so its last stored state is not a fresh word about that player. The team-wipe check
     must not read a held slot as a confirmed dead teammate: a guest reloading the page keeps its slot (connected
     stays true, link becomes false) and would otherwise end the run for everyone within 1.6 s. A slot closed by the
     link (mateGone with why 'link') is held for the same bounded window, using the transport's own
     js/net/net.js GRACE_MS when it exposes it. */
  /* The hold is an ADDITIONAL post-close window that starts when coop sees the record's terminal closed/failed. It is
     not a continuation of any Net deadline: whether Net ran its own graceDeadline first (js/net/net.js:249, from
     lostAt) depends on the path, so no fixed total is claimed - the coop hold is bounded by itself. Same duration as
     js/net/net.js GRACE_MS by choice, so the numbers stay recognisable. */
  const LINK_HOLD_MS = 45000;
  const linkHoldMs = () => (Number.isFinite(G.Net?.GRACE_MS) ? G.Net.GRACE_MS : LINK_HOLD_MS);
  /* True while a mate's slot is closed by its LINK and the transport's own window has not run out: the run must not read
     that slot as a departure yet (team wipe, down deadline, reward queue), and must stop treating it as recoverable the
     moment the window closes. A bye, an AFK removal and an elimination are never 'link' (mateGone stores the reason). */
  const linkHeld = m => !!m && !m.connected && m.gone === 'link' && wall() - (m.goneAt || 0) <= linkHoldMs();
  function unreachable() {
    if (!host) return false;
    const t = wall();
    /* A mate whose slot closed on its LINK is not gone: the run's own contract holds that peer record for
       its own bounded POST-CLOSE window after the record was given up (not the Net grace deadline continued), so the
       team-wipe rule must read it as "not a word about that player" for that window instead of counting it out of the team. Without
       this, the order "host goes down first, then the guest's link closes" wipes the run for a guest that is
       reloading (review A P1). The hold is the existing net.js window, not a new balance number, and it is
       bounded: after it the slot is really gone and the normal wipe rule applies unchanged. 'bye', AFK and
       elimination never take this path (they are final at once). */
    for (const m of mates.values()) {
      if (m.connected && m.link === false) return true;
      if (linkHeld(m)) return true;
    }
    return false;
  }

  /* Average partner XP bonuses and divide shared XP across players; cooperative drops would otherwise level the team much faster than solo play. */
  function xpFactor() {
    let s = local.xpMul, n = 1;
    for (const m of mates.values()) if (m.connected) { s += m.xpMul || 1; n++; }
    return (s / n) / local.xpMul / (1 + 0.6 * (n - 1));
  }

  // Partner state serialization.

  const r1 = v => Math.round(v), r2 = v => Math.round(v * 100) / 100;

  function myState() {
    // Include orbit state after fusion because ordinary cast events do not replicate it.
    const g = local.activeGroup();
    const m = g.find(x => x.kind === 'orbit') || g[0];
    return [r1(local.x), r1(local.y), r2(local.moveAngle), local.walking ? 1 : 0, r1(local.hp), r1(local.maxHp),
            local.dead ? 1 : 0, m ? m.id : '', m ? m.lvl : 1, r1(local.magnet), r2(local.aim), r2(local.xpMul),
            r2(local.reviveT || 0), api.choosing && api.choosing() ? 1 : 0, doneSeq, local.dex, local.shiny ? 1 : 0,
            r1(local.level || 1)];
  }

  function readState(a) {
    return { x: a[0], y: a[1], ang: a[2], walk: a[3], hp: a[4], maxHp: a[5], dead: a[6], mv: a[7], ml: a[8],
             mag: a[9], aim: a[10], xpMul: a[11], rev: a[12], ch: a[13], ld: a[14], dex: a[15], sh: a[16], level: a[17] };
  }

  // Outgoing frames.

  /* Host event for every guest except an optional excluded recipient. */
  function emit(ev, except) { if (quarantined()) return;
    if (!host) return;
    // A reward fact carries its own identity, so a re-delivery after a snapshot can never grant it twice.
    if (rewardFact(ev) && !rewardId(ev)) ev[REWARD_ID_AT[ev[0]]] = ++rewardSeq;
    for (const m of mates.values()) {
      if (m.uid === except) continue;
      if (m.connected) { m.q.push(ev); continue; }
      /* A mate whose slot closed on its LINK is still in this run (review A P2) INSIDE the transport window: a reward
         granted then is kept in its protected list with its fact id, so the re-admission delivers it exactly once. Past
         the window, and for any terminal departure, the slot takes no facts - otherwise a guest that never returns
         would hold the host's terminal drain open (review A recheck NEW-1). */
      if (linkHeld(m) && rewardFact(ev)) holdRewards(stream(m.uid), [ev]);
    }
  }

  /* Host event limited to nearby recipients, such as damage numbers. */
  function emitNear(ev, x, y, except) { if (quarantined()) return;
    for (const m of mates.values()) {
      if (!m.connected || m.uid === except) continue;
      if (G.U.dist2(m.pl.x, m.pl.y, x, y) > 700 * 700) continue;
      if (m.q.length > 400) continue;
      m.q.push(ev);
    }
  }

  function enemyList(near) {
    const out = [];
    const r2n = NEAR * NEAR;
    for (const e of G.EnemyMgr.all()) {
      if (e.dead || G.U.dist2(e.x, e.y, near.x, near.y) > r2n) continue;
      const a = ANIMS.indexOf(e.anim.cur);
      // The descriptor fields let a guest create a replica without the ordered `ne` fact: species, boss/shiny
      // bits and max HP. The three extra numbers per nearby enemy are the cost of the missing/ghost fix.
      out.push([e.id, r1(e.x), r1(e.y), Math.ceil(e.hp), a < 0 ? 0 : a, e.anim.dir,
                (e.burn > 0 ? 1 : 0) | (e.poison > 0 ? 2 : 0) | (e.shield > 0 ? 4 : 0),
                e.dex, (e.boss ? 1 : 0) | (e.shiny ? 2 : 0), Math.ceil(e.maxHp)]);
    }
    return out;
  }

  function hostFrame(m) {
    const st = api.team();
    const p = { [me]: myState() };
    for (const o of mates.values()) {
      if (o.connected && o.uid !== m.uid && o.state) p[o.uid] = o.state;
    }
    const ev = [];
    const now = wall();
    const f = { k: 'f', t: r2(st.time), lv: st.level, xp: r2(st.xp), xn: st.xpNext, ki: st.kills, bo: st.bosses, co: st.coins, tk: [st.t1, st.t10],
                p, e: enemyList(m.pl), ev, stateAt: now / 1000, evAt: stream(m.uid).tx, fw: 2 };
    if (megaConsumer) f.megaSeq=megaKnownSeq; // Refresh hint only; direct HTTP remains activation authority.
    const cut = m.snapshotCut !== undefined && f.evAt === m.snapshotCut;
    // The snapshot cut and the periodic keep both carry the complete live id list. Only a keep frame may remove
    // remote replicas; a later ordinary frame is creation-only, because the near list is built from the guest
    // position the host last heard. A periodic list bounds a ghost by KEEP_MS even when no removal fact arrives.
    if (cut || !m.keepAt || now - m.keepAt >= KEEP_MS) {
      f.keep = G.EnemyMgr.all().filter(e => !e.dead && !e.remote).map(e => e.id);
      m.keepAt = now;
    }
    const ja = G.Judgment.netState();       // Arceus during judgment.
    if (ja) f.ja = ja;
    // Always include selection holds and any pending level-up cards.
    f.ho = holdNames();
    if (waiting.size) f.lu = [levelSeq, levelNow];
    return f;
  }

  // Facts always use ordered reliable v, including forced sends and repair.
  // The event cap holds about 8k facts; at roughly twenty bytes each a saturated queue is ~160 KB. The old 256 KB
  // guard therefore sat above the cap and never shed anything before the whole queue, enemy descriptors included,
  // hit the overflow path. Start shedding cosmetics well below that point so the ordered channel stays short.
  const FACT_BACKLOG = 64 * 1024;   // A reliable channel this far behind is already rebuilding from state.
  // Only presentation facts are held back. Enemy replicas, pickups and health are not: the state channel may be
  // skipped too, and a guest without those facts rendered missing enemies and ghosts for seconds. Damage
  // numbers are presentation like the other five: the HP bar already comes from the state frame and the fact
  // stream is ordered, so one number per hit is the cheapest thing to lose while that stream is behind.
  const PRESENTATION_FACTS = new Set(['c', 'say', 'fxr', 'bomb', 'mag', 'hn']);
  function sendFrame(m, droppable) { if (quarantined()) return;
    // S1: the reliable fact channel is ordered, so one stalled SCTP association can grow its buffer for minutes
    // and then miss the 45 s reconnection window. While a peer is that far behind, hold back only cosmetics:
    // the world facts stay in the same order and are never dropped, because a held spawn is a missing enemy.
    const health = G.Net.info ? G.Net.info(m.uid) : null;
    if (health && health.buf > FACT_BACKLOG) m.q = m.q.filter(ev => !PRESENTATION_FACTS.has(ev[0]));
    if (!eventSend(m.uid, m.q)) return;
    const f = hostFrame(m);
    f.sq = m.sq = (m.sq || 0) + 1;
    if (m.snapshotCut !== undefined && f.evAt === m.snapshotCut) { f.snapshot = true; f.evSeq = m.snapshotCut; }
    const sentFrame = G.Net.send(m.uid, f, droppable);
    // The keep frame may be the one the high-water budget skips. Repeat just its list on the same channel: the
    // message is tiny, so it can pass where a whole frame cannot, and it removes replicas the host no longer has.
    if (!sentFrame && f.keep) G.Net.send(m.uid, { k: 'k', keep: f.keep, evAt: f.evAt, sq: f.sq, stateAt: f.stateAt }, true);
    return sentFrame;
  }
  function flushAll() { if (quarantined()) return; for (const m of mates.values()) if (m.connected) sendFrame(m, false); }

  function flushClient(force) { if (quarantined()) return;
    if (!eventSend(hostUid, outEv)) return;
    G.Net.send(hostUid, { k: 'f', hd: 1, p: myState(), ev: [], sq: ++outSq, evAt: stream(hostUid).tx, stateAt: (G.Net.hostNow ? G.Net.hostNow() : wall()) / 1000 }, !force);
  }

  /* Host: close a guest's map-object ambush once every foe it spawned is gone (dead or removed). The guest
   * keeps its own reward; this only tells it when the fight it asked for has ended. */
  function trackRemoteAmbushes() {
    if (!remoteAmbushes.size) return;
    for (const [key, a] of [...remoteAmbushes]) {
      let live = false;
      for (const id of a.ids) { const e = G.EnemyMgr.get(id); if (e && !e.dead) { live = true; break; } }
      if (live) continue;
      remoteAmbushes.delete(key);
      // The outcome names the page that asked: a late result of the previous page must not close the object a
      // reloaded page opened with the same ref.
      emit(a.page ? ['moend', a.from, a.ref, a.page] : ['moend', a.from, a.ref]);
    }
  }

  /* Run every frame, including while level-up cards are open. */
  function tick(dt) {
    if (quarantined()) return;
    if (!active) return;
    beatTick(dt);
    if (G.CoopMetrics?.collecting && !G.Coop.metricsPlaying) G.CoopMetrics.pause();
    cueTick();
    lifecycleCheck();
    if (!active) return;
    a1Tick();
    if (!active) return;
    // A frame that arrived while the link had no ready generation is retried at most every 250 ms.
    if (pendingFrames.size && wall() - frameRetryAt >= RETRY_FRAME_MS) {
      frameRetryAt = wall();
      for (const u of [...pendingFrames.keys()]) retryFrame(u);
    }
    if (host) expireLinkSlots();
    // An applied terminal fact still needs its ACK even after gameplay membership ends.
    // This control-only pass never sends pending/new gameplay facts to a departed actor.
    for (const [u, st] of streams) if (st.ackDirty) pumpAck(u, st);
    if (wall() - checkpointAt >= 1000 && !hostResumeState) { checkpointAt = wall(); checkpoint(); }   // 1.42f: no new checkpoint while resuming, so its age stays the time since the crash
    if (host) {
      announceStart();
      for (const m of mates.values()) {
        if (!m.connected || a1Gate) continue;   // T025: a new A1 leader sends nothing before its first world is confirmed
        // A mate whose event queue overflowed gets one full snapshot as soon as its acknowledged backlog
        // drains; until then the host keeps its queue bounded instead of widening it again.
        if (m.resync && wall() - (m.resyncAt || 0) >= FRESH_MS) { m.resyncAt = wall(); resync(m); }
        if (hostResumeState) continue;   // 1.42f: an empty world must not be sent to guests that still hold the real one
        m.flushT -= dt;
        if (m.flushT > 0) continue;
        m.flushT = rateFor(m.uid);
        sendFrame(m, true);
      }
      trackRemoteAmbushes();
      timeouts();
      reviveStep();
      afkStep();
    } else {
      const now = wall();
      // The escalation ladder runs before the in-band request: a shared budget must not let the cheap channel
      // starve the signaling rebuild, which is the only path that arms the Net stall fuse for this episode.
      stateRecovery(now);
      if (now - lastAppliedAtMS > FRESH_MS) requestSnapshot();
      degradeState(now);
      // S1: the host clock is interpolated from its last frame. While state frames are skipped the guest timer
      // keeps running at the host's rate instead of freezing and then jumping on the next frame.
      if (!hostAway && hostClockAt) {
        const estimate = hostClockT + (now - hostClockAt) / 1000;
        const current = api.team ? api.team().time : NaN;
        if (!Number.isFinite(current) || Math.abs(estimate - current) > 0.05) api.restoreTeam?.({ time: estimate });
      }
      reviveIntentTick(now);
      // A held episode is bounded by the state itself, not by the last message: reliable facts and new handshakes
      // can keep the link busy while the world never updates, and each of them used to re-arm the deadline. The
      // anchor is the moment the missing state started (lastAppliedAtMS + NO_STATE_MS), so the run still ends
      // once, with the stall text, after the same 120 s however many handshakes and facts arrived in between.
      if (stateDegradedAt && now - stateDegradedAt >= AWAY_MAX_MS) {
        const cb = api.lost; end(); if (cb) cb(G.L('coop.hostStalled')); return;
      }
      // Older builds still advance a local raise timer; the host's progress (including none) is what the
      // player sees, so the stale local value cannot fake a raise that the host has not decided.
      if (local && local.dead && seenDown.has(me)) local.reviveT = myDownPct * (G.Player?.REVIVE_TIME || 3);
      if (!stalled && now - lastHostAt > STALL_MS) { stalled = true; updateAway(); }
      if (hostAway || stalled) {
        if (!awaySince) awaySince = now;
        else if (now - awaySince > AWAY_MAX_MS) {
          // A silent link is ended by the Net deadline long before this one, so reaching AWAY_MAX_MS with
          // `stalled` set means the host still answered pings but stopped sending state: that run ends with
          // the stall text, never with "lost connection".
          const cb = api.lost; end(); if (cb) cb(G.L(stalled ? 'coop.hostStalled' : 'account.14195f5263')); return;
        }
      } else awaySince = 0;
      flushT -= dt;
      if (flushT <= 0) {
        flushT = rateFor(hostUid);
        flushClient(false);
      }
      heal(now);
    }
    // Every client picks its own first card when its player stays on the level-up screen too long.
    if (shownAt && api.inLevelUp && api.inLevelUp() && wall() - shownAt >= PICK_MS) {
      shownAt = 0; diagN.autoPicks++;
      if (api.autoPick) api.autoPick();
    }
    if (api.choosing?.()) {
      if (!holdAt.has(me)) holdAt.set(me, wall());
      if (wall() - holdAt.get(me) >= PICK_MS) { api.autoChoice?.(); holdAt.delete(me); }
    } else holdAt.delete(me);
  }

  /* Host: release choices that hold the team for too long. */
  function timeouts() {
    const now = wall();
    if (waiting.size && levelAt && now - levelAt > FORCE_MS) {
      for (const u of [...waiting]) if (u !== me) { diagN.forced++; picked(u); }
    }
    for (const [u, t] of holdAt) {
      if (!holds.has(u)) { holdAt.delete(u); continue; }
      if (now - t > HOLD_MS) {
        diagN.expired++;
        holdDone.add(u); holdAt.delete(u);
        emit(['hx', u]);
        if (u === me) api.autoChoice?.();
        holdOff(u);
      }
    }
  }

  /* Guest: escalate a missing state only while the line keeps answering. Replacing the connection is the
     last resort after the in-band snapshot requests and follows a growing cooldown (3 s, then 8 s, then 16 s).
     An applied frame resets the ladder, so a live but lossy line is never rebuilt on a fixed short timer. */
  function stateRecovery(now) {
    noteGeneration(hostUid);
    const noState = now - lastAppliedAtMS;
    // A silent line escalates like a missing state does; the accessor is skipped once state is missing.
    const quiet = noState < NO_STATE_MS && (G.Net.info ? (G.Net.info(hostUid)?.quiet ?? 0) : 0);
    if (noState < NO_STATE_MS && quiet < LINE_QUIET_MS) { recoveryIdx = 0; recoveryAt = 0; return; }
    if (now < recoveryAt) return;
    // The ladder only advances when the recovery request actually left this client: a shared budget that refuses
    // it (or a signaling socket that throws) must not consume the next step, or the escalation would never be
    // attempted again. A Net without the call keeps the previous behaviour.
    const sent = G.Net.recoverState ? G.Net.recoverState(hostUid) : true;
    if (!sent) return;
    recoveryAt = now + RECOVERY_DELAYS[Math.min(recoveryIdx, RECOVERY_DELAYS.length - 1)];
    recoveryIdx++;
  }

  /* Guest: ask for unknown listed enemies and retire stale remote replicas. A direct link may still carry
     pings while state waits in backlog: listed presence expires after 3500 ms plus one heal cadence. With a
     non-direct link the last list remains protected. Expiry only removes presentation; ordered death facts
     retain their exactly-once credit through rememberPruned. All leases use host construction time. */
  function heal(now) {
    if (unknown.size && now - needT > 1000) {
      needT = now; diagN.needs += unknown.size;
      outEv.push(['nd', [...unknown].slice(0, 64)]);
      unknown.clear();
    }
    if (now - healT < 1000) return;
    healT = now;
    // An applied frame can prove absence earlier; direct-link expiry also works without a newer stamp.
    const stamp = lastAppliedAtMS;
    // A starving state channel (the u-channel queues behind a recovered reliable backlog) can stay silent for
    // seconds while the link reports direct. The wall clock is a ceiling below the ghost window for a replica
    // whose current absence or expired list is waiting for a removal fact.
    const direct = !G.Net.mode || G.Net.mode(hostUid) === 'direct';
    // A copy: removing a replica may splice the manager's live list, and two stale replicas in one pass must
    // both go (more than one can be pruned at once).
    for (const e of [...G.EnemyMgr.all()]) {
      if (!e.remote) continue;
      if (e.dead) { rememberPruned(e, now); G.EnemyMgr.removeRemote(e.id, false); lastSeen.delete(e.id); diagN.pruned++; continue; }
      const seen = lastSeen.get(e.id);
      if (!seen) { lastSeen.set(e.id, now); continue; }
      // A direct link can deliver pings while all newer state waits in backlog. Old presence is not a lease.
      const listed = listedByHost(e) && (!direct || now - hostList.at <= 3500);
      if (!listed && ((stamp && stamp - seen > 1200) || (direct && now - seen > 3500))) {
        rememberPruned(e, now);
        G.EnemyMgr.removeRemote(e.id, false); lastSeen.delete(e.id); diagN.pruned++;
      }
    }
  }

  /* Guest: fold one host list into the slot. Lists arrive on both channels, so only a strictly newer (fact cut,
     frame sequence) pair may replace the stored one; a reordered older list proves nothing. A keep list and the
     near list of the same frame carry the same pair, so the near list is stored first and the keep does not
     replace it; a keep-only retry of a skipped frame does, because that frame never arrived. */
  function hostListBuiltAt(msg, now) {
    const clock = G.Net.hostNow ? G.Net.hostNow() : now;
    const age = Number.isFinite(clock) && Number.isFinite(msg.stateAt) ? clock - msg.stateAt * 1000 : Infinity;
    // Legacy keep packets and an uncalibrated clock carry no evidence of fresh presence.
    return Number.isFinite(age) && age >= 0 ? now - age : null;
  }

  function noteHostList(msg, ids, now) {
    const cut = Number.isSafeInteger(msg.evAt) ? msg.evAt : -1;
    const sq = Number.isSafeInteger(msg.sq) ? msg.sq : -1;
    if (hostList.at && (cut < hostList.cut || (cut === hostList.cut && sq <= hostList.sq))) return false;
    const set = new Set();
    for (const id of ids) if (Number.isSafeInteger(id)) set.add(id);
    hostList.cut = cut; hostList.sq = sq; hostList.at = hostListBuiltAt(msg, now) ?? (hostList.at || now); hostList.ids = set;
    return true;
  }

  /* Guest: membership in the newest complete host list. heal() also bounds the lease of a direct-link list;
     a fresh list renews presence, while a reconnect preserves its listed replicas without wall-clock expiry. */
  function listedByHost(e) {
    return !hostList.at || hostList.ids.has(e.id);
  }

  /* Guest: remember what a removed replica would need to be credited if its death fact is still queued. Only the
     fields G.Progress.kill reads are kept, and the record never survives longer than the reliable backlog it
     covers: a later run or a reused id must not inherit a kill. */
  function rememberPruned(e, now) {
    if (!e || !e.remote) return;
    prunedSeen.delete(e.id);
    prunedSeen.set(e.id, { at: now, types: Array.isArray(e.types) ? e.types.slice(0, 4) : [], boss: !!e.boss,
      legend: e.legend || 0, dex: Number.isSafeInteger(e.dex) ? e.dex : 0 });
    while (prunedSeen.size > PRUNED_MAX) prunedSeen.delete(prunedSeen.keys().next().value);
  }

  /* Guest: the record of a replica this client already removed, if the death fact arrives inside its window.
     Taking it deletes it, so a repeated fact cannot credit the same kill twice. */
  function takePruned(id) {
    const rec = prunedSeen.get(id);
    if (!rec) return null;
    prunedSeen.delete(id);
    return wall() - rec.at <= PRUNED_TTL_MS ? rec : null;
  }

  /* Visible degradation: no applied state frame for longer than the freshness threshold means the line
     stopped delivering positions, even if stray facts still arrive. The guest says so through the existing
     away/updateAway path instead of freezing silently, and clears it on the first frame applied again. */
  function degradeState(now) {
    const silent = lastAppliedAtMS > 0 && now - lastAppliedAtMS > NO_STATE_MS;
    if (silent) { if (!stateDegradedAt) { stateDegradedAt = lastAppliedAtMS + NO_STATE_MS; updateAway(); } }
    else if (stateDegradedAt) { stateDegradedAt = 0; updateAway(); }
  }

  // Down state and revive. The host computes everything; a guest states intent and applies the result.

  function playerOf(uid) {
    if (uid === me) return local;
    const m = mates.get(uid);
    return m && m.connected ? m.pl : null;
  }
  /* The host's view of a player's position: its own object for itself, the received state for a teammate. */
  function revivePos(uid) {
    const p = playerOf(uid);
    if (!p) return null;
    if (p === local) return { x: local.x, y: local.y };
    const n = p.net;
    return n && Number.isFinite(n.x) && Number.isFinite(n.y) ? { x: n.x, y: n.y } : { x: p.x, y: p.y };
  }
  function isDown(uid) {
    if (uid === me) return !!local && !!local.dead;
    const m = mates.get(uid);
    return !!m && m.connected && !!m.pl.net && !!m.pl.net.dead;
  }
  function livePlayers() {
    const out = [{ uid: me, pl: local }];
    for (const m of mates.values()) if (m.connected) out.push({ uid: m.uid, pl: m.pl });
    return out;
  }
  /* Host: helpers stand inside the revive radius and, for a guest, also say that they are helping. */
  function reviveHelpers(uid, vp, now) {
    const out = [];
    for (const { uid: hu, pl } of livePlayers()) {
      if (hu === uid || pl.dead) continue;
      const hp = revivePos(hu);
      if (!hp || !vp || G.U.dist2(hp.x, hp.y, vp.x, vp.y) > REVIVE_NEAR) continue;
      if (hu !== me && now - (reviveIntent.get(hu) || 0) > REVIVE_INTENT_MS) continue;
      out.push(hu);
      if (out.length >= REVIVE_HELPERS) break;
    }
    return out;
  }
  /* Host: the authoritative down clock and raise model, for every player including the host itself. */
  function reviveStep() {
    if (!host || !active || !local) return;
    const now = wall();
    for (const { uid } of livePlayers()) {
      const settling = now - (reviveHold.get(uid) || 0) < REVIVE_SETTLE_MS;
      if (!isDown(uid) || settling) { downs.delete(uid); continue; }
      if (downs.has(uid)) continue;
      downs.set(uid, { at: now, lastAt: now, progress: 0, helpers: [], sentAt: 0, done: false, round: ++reviveRoundSeq });
      counter(uid).downs++;
      diagN.reviveDowns++;
      // The marker and the progress ride the ordinary frame cadence; only the raise and the exit flush at once.
      emit(['rvd', uid, DOWN_MS / 1000]);
    }
    for (const [uid, d] of [...downs]) {
      const step = Math.max(0, Math.min(500, now - d.lastAt));
      d.lastAt = now;
      /* isDown() needs a connected mate, so a link-closed slot would lose its window on the first host tick and a return
         would open a fresh 30 s window and count the down twice (review A recheck NEW-2). Inside the transport window the
         slot's last known state stands: the ORIGINAL deadline keeps running and can still eliminate while the mate is
         away; past the window the slot is a departure and the entry goes with it. */
      const away = !isDown(uid) && linkHeld(mates.get(uid));
      if (!isDown(uid) && !away) { downs.delete(uid); continue; }
      // Flag on: the host's own closed window keeps the run alive while every connected teammate is capable and one still stands.
      if (now - d.at >= DOWN_MS) {
        // The host's window closed but the run goes on and a teammate can still raise it: that is a held, revivable state, NOT a final
        // elimination, so nothing is announced here. The host's final elimination is the end of the run (eliminate -> finishDown).
        if (uid === me && hostCanContinue()) d.held = true;
        else { eliminate(uid); continue; }
      }
      // An absent mate gets no helpers, no progress and no progress fact: only its deadline keeps running.
      if (away) continue;
      const vp = revivePos(uid);
      d.helpers = reviveHelpers(uid, vp, now);
      const k = d.helpers.length;
      // One helper raises in three seconds; each extra helper up to three speeds the raise up.
      d.progress = k ? Math.min(REVIVE_MS, d.progress + step * k) : Math.max(0, d.progress - step * 0.5);
      if (uid === me) local.reviveT = d.progress / REVIVE_MS * (G.Player?.REVIVE_TIME || 3);
      if (now - d.sentAt >= REVIVE_EVENT_MS) {
        d.sentAt = now;
        emit(['rvp', uid, Math.round(d.progress / REVIVE_MS * 100), Math.max(0, Math.ceil((DOWN_MS - (now - d.at)) / 1000))]);
      }
      if (d.progress >= REVIVE_MS) completeRevive(uid, d);
    }
  }
  /* Host: one raise per down round. Health, knockback and invulnerability are decided here, so no screen
     computes its own result. */
  function completeRevive(uid, d) {
    if (!d || d.done) return;
    d.done = true;
    downs.delete(uid);
    reviveHold.set(uid, wall());
    const victim = playerOf(uid);
    if (!victim) return;
    const maxHp = uid === me ? local.maxHp : (mates.get(uid)?.pl.net?.maxHp || victim.maxHp || 0);
    const hp = Math.max(1, Math.round((maxHp || 1) * REVIVE_HP));
    const vp = revivePos(uid) || { x: victim.x, y: victim.y };
    // The host owns enemy positions, so the knockback around the raised player is applied here only.
    for (const e of G.EnemyMgr.all()) {
      if (e.dead || e.remote || e.boss) continue;
      if (G.U.dist2(e.x, e.y, vp.x, vp.y) > REVIVE_KNOCK_NEAR * REVIVE_KNOCK_NEAR) continue;
      const dx = e.x - vp.x, dy = e.y - vp.y, n = Math.hypot(dx, dy) || 1;
      e.kx = (e.kx || 0) + dx / n * REVIVE_KNOCK;
      e.ky = (e.ky || 0) + dy / n * REVIVE_KNOCK;
    }
    const helper = d.helpers[0] || me, hname = nameOf(helper), vname = nameOf(uid);
    for (const h of d.helpers) counter(h).revives++;
    diagN.reviveRaises++;
    emit(['rvu', uid, hp, REVIVE_INVULN_MS / 1000]);
    emit(['rvs', hname, vname]);
    emit(['fxr', r1(vp.x), r1(vp.y), 70, '#5fe08a']);
    flushAll();
    if (uid === me) applyRevive(hp);
    // Those facts reach the guests only, so the host shows the same banner and ring locally, exactly once:
    // in a duo the host is the raiser most of the time and its screen must never stay silent about a raise.
    reviveBanner(hname, vname);
    reviveFx(vp.x, vp.y);
  }
  /* The ring is shown on every screen, the raiser's included. A build without the effect layer must never
     fail a raise or a run, so the call is guarded here and in the fact handler below. */
  function reviveFx(x, y, r = 70, color = '#5fe08a') {
    try { if (G.FX?.ring) G.FX.ring(x, y, 8, r, color, 0.5, 3); } catch (e) { /* A missing effect is not a failure. */ }
  }
  /* The downed client applies the host's result: half health, three seconds of invulnerability, no leftovers. */
  function applyRevive(hp) {
    if (!local || !local.dead) return false;
    const frac = Number.isFinite(hp) && local.maxHp > 0 ? Math.min(1, hp / local.maxHp) : REVIVE_HP;
    if (typeof local.revive === 'function') local.revive(frac);
    else { local.dead = false; local.hp = Math.max(1, local.maxHp * frac); }
    if (Number.isFinite(hp) && hp > 0) local.hp = Math.min(local.maxHp, hp);
    local.invuln = Math.max(local.invuln || 0, REVIVE_INVULN_MS / 1000);
    local.reviveT = 0;
    myDownPct = 0;
    return true;
  }
  /* The banner names both players; the sentence itself belongs to the dictionaries. Until DS-i18n adds the
     dedicated key, the existing translated revived word carries the sentence, so no raw key is ever shown. */
  function reviveBanner(helper, victim) {
    const key = (k, ...a) => { try { return G.L(k, ...a); } catch (e) { return ''; } };
    const named = key('coop.revived', helper, victim);
    const text = named || helper + ' \u2192 ' + victim + ' \u00b7 ' + (key('eco.revived') || 'Revived!');
    try { G.Spawner.say(text, 3, true); } catch (e) { /* A missing banner must never break the raise. */ }
  }
  /* Host: the thirty second window closed, so the player leaves the run through the existing exit. */
  function eliminate(uid) {
    const d = downs.get(uid);
    if (!d || d.done) return;
    d.done = true; downs.delete(uid);
    reviveIntent.delete(uid);
    diagN.reviveEliminations++;
    if (uid === me) { finishDown(); return; }
    /* A deadline that closes while the mate's link is closed is still final: mateGone returns early for a disconnected
       slot, so the elimination tombstone is marked here. A later handshake cannot re-admit it (review A network N1). */
    const away = mates.get(uid); if (away && !away.connected) { away.gone = 'eliminated'; dropStream(uid); }
    // The fact leaves before the slot is marked gone; the departing guest ends its own run with its rewards.
    emit(['el', uid, 1]);   // the third element is the authoritative reason: 1 = eliminated (window closed); the AFK removal sends no reason and stays "left"
    flushAll();
    mateGone(uid, true);
  }
  /* Host: true when the host's closed down window must not end the run: the flag is on, at least one connected teammate
     is standing, and every connected teammate has announced the capability (an old build keeps the old exit). */
  function hostCanContinue() {
    if (!hostCont || !host) return false;
    let alive = 0;
    for (const m of mates.values()) {
      if (!m.connected) continue;
      if (m.hd !== true) return false;
      if (!(m.pl.net && m.pl.net.dead)) alive++;
    }
    return alive > 0;
  }
  /* Host: where the camera looks while the host lies down past its window (the nearest standing teammate), else null. */
  function spectate() {
    if (!host || !active || !local || !local.dead || !hostCont) return null;
    const d = downs.get(me);
    if (!d || !d.held) return null;
    let best = null, bd = Infinity;
    for (const m of mates.values()) {
      if (!m.connected || (m.pl.net && m.pl.net.dead)) continue;
      const n = m.pl.net;                               // the authoritative state; the puppet follows it with smoothing
      if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      const k = G.U.dist2(local.x, local.y, n.x, n.y);
      if (k < bd) { bd = k; best = { x: n.x, y: n.y }; }
    }
    return best;
  }
  /* Host: its own window closed. The host owns the run, so the team ends through the existing exit. */
  function finishDown() {
    if (overSeen) return;
    overSeen = true;
    const d = Object.assign(api.summary ? api.summary() : {}, { why: 'down' });
    emit(['ov', d]);
    flushAll();
    end();
    const cb = api.over;
    if (cb) cb(d);
  }
  /* Guest: state the intent to help a fallen teammate. The host still verifies the positions itself. */
  /* Host: S7. A teammate who has not sent a frame, an event or a movement for five minutes leaves the run; the rest
     keep playing. Host-away (AWAY_MAX_MS) and this are separate clocks. */
  function afkStep() {
    if (!host || !active) return;
    const now = wall();
    for (const m of [...mates.values()]) {
      if (!m.connected || m.afkLeft) continue;
      if (now - (m.lastActive || now) < AFK_MS) continue;
      m.afkLeft = true;
      emit(['el', m.uid]);
      flushAll();
      mateGone(m.uid);
    }
  }
  function reviveIntentTick(now) {
    if (host || !active || !local || local.dead) return;
    if (now - intentSentAt < 500) return;
    const mx = local.x, my = local.y;
    for (const m of mates.values()) {
      if (!m.connected || !((m.pl.net && m.pl.net.dead) || downSeen.has(m.uid))) continue;
      const n = m.pl.net;
      if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      if (G.U.dist2(mx, my, n.x, n.y) > REVIVE_NEAR) continue;
      intentSentAt = now;
      outEv.push(['rvh', m.uid]);
      if (outEv.length > 64) break;
    }
  }

  // Raw samples stay separate from rendered targets and never enter checkpoints or the wire.
  const replicaMotion = new WeakMap();
  let replicaEpoch = 0;   // bumped on generation, snapshot and resume boundaries; older tracks never feed velocity
  const EXTRAPOLATE_MS = 150, REPLICA_SPEED = 600, REPLICA_JUMP = 160;
  function bufferPosition(o, x, y, stopped = false) {
    const now = wall(), q = o.positions || (o.positions = []);
    if (!host) {
      let previous = replicaMotion.get(o);
      if (previous && previous.epoch !== replicaEpoch) { previous = null; q.length = 0; }
      const elapsed = previous ? now - previous.at : 0;
      let vx = 0, vy = 0;
      if (previous) {
        const dx = x - previous.x, dy = y - previous.y, distance = Math.hypot(dx, dy);
        // A discontinuity starts a fresh track; never predict through a teleport or stale gap.
        if (distance > REPLICA_JUMP || elapsed >= 1000) q.length = 0;
        else if (!stopped && elapsed > 20) {
          const scale = Math.min(1000 / elapsed, REPLICA_SPEED / (distance || 1));
          vx = dx * scale; vy = dy * scale;
        }
      }
      replicaMotion.set(o, { at: now, x, y, vx, vy, epoch: replicaEpoch });
    }
    q.push({ at: now, x, y });
    if (q.length > 32) q.shift();
  }
  const replicaRender = new WeakMap();
  function bufferedPosition(o, at, predict = false) {
    const q = o.positions;
    if (!q?.length) return null;
    while (q.length > 2 && q[1].at <= at) q.shift();
    const a = q[0], b = q[1] || a;
    const sample = predict && !host && replicaMotion.get(o);
    if (sample && sample.epoch === replicaEpoch && at > sample.at) {
      const lead = Math.min(EXTRAPOLATE_MS, at - sample.at) / 1000;
      return { x: sample.x + sample.vx * lead, y: sample.y + sample.vy * lead };
    }
    const k = Math.max(0, Math.min(1, (at - a.at) / Math.max(1, b.at - a.at)));
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }
  // Render poses never replace simulation coordinates or serialized raw samples.
  function renderPose(actor) {
    const pose = !host && replicaRender.get(actor);
    return pose && pose.epoch === replicaEpoch ? pose : null;
  }
  function renderTarget(actor, key, at) {
    if (host) return;
    const target = bufferedPosition(key, at, true);
    if (!target) return;
    let pose = renderPose(actor);
    if (!pose) {
      pose = { x: actor.x, y: actor.y, epoch: replicaEpoch };
      replicaRender.set(actor, pose);
    }
    pose.targetX = target.x; pose.targetY = target.y;
  }
  function updateRenderPose(actor, dt, threshold, rate) {
    const pose = renderPose(actor);
    if (!pose) return;
    if (G.U.dist2(pose.x, pose.y, pose.targetX, pose.targetY) > threshold * threshold) {
      pose.x = pose.targetX; pose.y = pose.targetY;
    } else {
      pose.x = G.U.damp(pose.x, pose.targetX, rate, dt);
      pose.y = G.U.damp(pose.y, pose.targetY, rate, dt);
    }
  }
  function interpolate() {
    const at = wall() - 100;
    for (const m of mates.values()) {
      const p = bufferedPosition(m, at);
      if (p && m.pl.net) { m.pl.net.x = p.x; m.pl.net.y = p.y; renderTarget(m.pl, m, at); }
    }
    if (!host) for (const e of G.EnemyMgr.all()) {
      if (!e.remote || !e.net) continue;
      const p = bufferedPosition(e.net, at);
      if (p) { e.net.x = p.x; e.net.y = p.y; e.net.vx = e.net.vy = e.net.age = 0; renderTarget(e, e.net, at); }
    }
  }

  // Incoming frames.

  function validClientEvent(e) {
    const nums = (from, to) => e.slice(from, to).every(Number.isFinite);
    switch (e[0]) {
      case 'h': return e.length >= 7 && nums(1, 3) && typeof e[3] === 'string' && nums(4, 7);
      case 's': return e.length >= 4 && Number.isFinite(e[1]) && ['b', 'p', 's'].includes(e[2]) && Number.isFinite(e[3]);
      case 'c': return typeof e[1] === 'string' && Number.isFinite(e[2]) && Number.isFinite(e[3]);
      case 'pb': return e.length >= 3 && nums(1, 3);
      case 'nd': return Array.isArray(e[1]) && e[1].length <= 64 && e[1].every(Number.isFinite);
      case 'rvh': return e.length === 2 && typeof e[1] === 'string' && e[1].length > 0 && e[1].length <= 64;
      case 'mega-intent': return e.length===2 && Number.isSafeInteger(e[1]) && megaDexAllowed(e[1]);
      case 'mo': return (e.length === 5 || e.length === 6) && (e[1] === 'cursed' || e[1] === 'altar') && Number.isFinite(e[2]) && Number.isFinite(e[3]) && Number.isSafeInteger(e[4]) && (e.length === 5 || (typeof e[5] === 'string' && e[5].length <= 16));
      case 'lp': case 'hs': case 'he': case 're': case 'bye': return e.length === 1;
      default: return false;
    }
  }

  function validMessage(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return false;
    let count = 0;
    function safe(x, depth = 0) {
      if (++count > 60000 || depth > 12) return false;
      if (typeof x === 'number') return Number.isFinite(x) && Math.abs(x) <= 1e12;
      if (typeof x === 'string') return x.length <= 4096;
      if (x === null || typeof x === 'boolean') return true;
      if (!x || typeof x !== 'object') return false;
      if (Array.isArray(x)) return x.length <= 4096 && x.every(a => safe(a, depth + 1));
      // Net authenticates the envelope generation before delivery. A resumed host seeds it from epoch
      // milliseconds, above the world-data limit; keep that exception at the top-level envelope only.
      return Object.keys(x).length <= 64 && Object.entries(x).every(([k, v]) => !['__proto__', 'constructor', 'prototype'].includes(k) &&
        (depth === 0 && k === 'connGen' ? Number.isSafeInteger(v) && v >= 0 : safe(v, depth + 1)));
    }
    if (!safe(msg)) return false;
    if (msg.k === 'start') return Array.isArray(msg.members) && msg.members.length >= 2 && msg.members.length <= 4;
    if (msg.k === 'snapshot-request') return true;
    if (msg.k === 'wsreq') return typeof msg.runKey === 'string' && msg.runKey.length <= 128;   // 1.42f host resume: request / answer (bounded by safe() above, checked again in validateWsnap)
    if (msg.k === 'wsnap') return typeof msg.runKey === 'string' && msg.runKey.length <= 128 && Array.isArray(msg.en) && Array.isArray(msg.pk);
    if (msg.k === 'ack') return Number.isSafeInteger(msg.id) && msg.id >= 0;
    if (msg.k === 'k') return Number.isSafeInteger(msg.evAt) && msg.evAt >= 0 && Array.isArray(msg.keep) && msg.keep.length <= 4096 && msg.keep.every(Number.isSafeInteger) && (msg.sq === undefined || (Number.isSafeInteger(msg.sq) && msg.sq >= 0));
    if (!['f', 'v'].includes(msg.k) || (msg.ev !== undefined && (!Array.isArray(msg.ev) || !msg.ev.every(e => Array.isArray(e) && typeof e[0] === 'string')))) return false;
    if (msg.k === 'v') return Number.isSafeInteger(msg.id) && msg.id > 0 && Array.isArray(msg.ev) && (!host || msg.ev.every(validClientEvent));
    if (!Array.isArray(msg.ev) || msg.ev.length || !Number.isSafeInteger(msg.evAt) || msg.evAt < 0) return false;
    if (msg.snapshot !== undefined && (msg.snapshot !== true || !Number.isSafeInteger(msg.evSeq) || msg.evSeq !== msg.evAt)) return false;
    if (msg.sq !== undefined && (!Number.isSafeInteger(msg.sq) || msg.sq < 0)) return false;
    const state = a => Array.isArray(a) && a.length >= 13 && a.length <= 18 && a.every((v, i) => i === 7 ? typeof v === 'string' : typeof v === 'number' && Number.isFinite(v));
    if (host) return (!msg.p || state(msg.p)) && (msg.ev || []).every(validClientEvent);
    return typeof msg.t === 'number' && Number.isFinite(msg.t) && (!msg.p || !Array.isArray(msg.p) && Object.values(msg.p).every(state)) && (!msg.e || Array.isArray(msg.e) && msg.e.every(e => Array.isArray(e) && (e.length === 7 || e.length === 10) && e.every(Number.isFinite))) && (!msg.d || Array.isArray(msg.d) && msg.d.every(d => Array.isArray(d) && d.length === 4 && d.every(Number.isFinite))) && (!msg.ho || Array.isArray(msg.ho)) && (!msg.lu || Array.isArray(msg.lu));
  }


  /* Guest: ask the host for state. The request shares one recovery budget with Net's signaling rebuild, so a
     held guest asks at most once per snapshot window across both channels. A refused send spends nothing: the
     transport rejects it before anything is encoded, so the retry stays cheap and the next allowed attempt is
     not lost behind a window it never used. */
  function requestSnapshot() {
    if (host) return;
    const t = wall();
    // While a signaling recovery is open it owns the shared window. The co-op tick asks Net to retry that recovery
    // here, before falling back: a tick that runs before the watchdog would otherwise spend every boundary on the
    // in-band frame and never let a restored socket take its window back. Only a refused retry releases the
    // window to the healthy in-band channel.
    if (G.Net.stateRecovering && G.Net.stateRecovering(hostUid)) {
      if (G.Net.retryRecovery && G.Net.retryRecovery(hostUid)) return;
      if (!G.Net.snapshotYield || G.Net.snapshotYield(hostUid)) return;
    }
    const allowed = G.Net.snapshotAllowed ? G.Net.snapshotAllowed(hostUid) : t - snapshotRequestAt >= FRESH_MS;
    if (!allowed) return;
    if (G.Net.send(hostUid, { k: 'snapshot-request' }, false)) {
      snapshotRequestAt = t;
      G.Net.snapshotTaken?.(hostUid);
    }
  }
  /* A frame is kept, not thrown away, when the link has no ready generation: one frame per peer waits for
     the next fact, a direct link event or the tick retry. A newer generation restarts the peer's sequence. */
  function holdFrame(from, msg) {
    const held = pendingFrames.get(from);
    if (!held || msg.sq > held.sq) pendingFrames.set(from, msg);
  }
  function retryFrame(from) { const msg = pendingFrames.get(from); if (msg) receiveState(from, msg); }
  /* The frame's own generation wins (G.Net.send stamps it); a message without one belongs to the peer's
     current live generation. Returns null while the link reports no generation yet. */
  function frameGeneration(from, msg) {
    if (Number.isSafeInteger(msg.runGen) && Number.isSafeInteger(msg.connGen)) return { runGen: msg.runGen, connGen: msg.connGen };
    const live = G.Net.generation ? G.Net.generation(from) : null;
    return live && Number.isSafeInteger(live.runGen) && Number.isSafeInteger(live.connGen) ? { runGen: live.runGen, connGen: live.connGen } : null;
  }
  function noteGeneration(from) {
    const live = G.Net.generation ? G.Net.generation(from) : null;
    if (!live) { peerGenMissing.add(from); return false; }
    // Only the transition back to a usable generation is timed; a healthy line has no latency to report.
    if (peerGenMissing.delete(from)) peerGenAt.set(from, wall());
    return true;
  }
  function receiveState(from, msg) {
    const live = noteGeneration(from);
    const generation = live ? frameGeneration(from, msg) : null;
    if (!generation) { holdFrame(from, msg); return; }
    const known = lastStateGen.get(from);
    // A frame of a generation strictly older than the newest one known for this run cannot describe the
    // current world any more; a newer generation restarts the peer's frame sequence.
    if (known && known.runGen === generation.runGen && generation.connGen < known.connGen) { pendingFrames.delete(from); diagN.staleGenDrops++; return; }
    if (!known || known.runGen !== generation.runGen || known.connGen !== generation.connGen) { lastSq.delete(from); cutFrames.delete(from); lastStateGen.set(from, generation); replicaEpoch++; }
    const calibrated = G.Net.hostNow ? G.Net.hostNow() : null;
    // A build or stand without the RTT clock probe keeps the guest wall clock as the only time base
    // (legacy fixtures and stands), so that path is left as it was.
    // With the probe present but no fix yet, only one frame per generation may use the wall clock: later
    // frames wait for the calibration, so a skew between the two device clocks cannot move the freshness
    // window for more than one frame.
    const genKey = generation.runGen + '/' + generation.connGen;
    const awaitingClock = calibrated === null && !!G.Net.hostNow && uncalibratedGen === genKey;
    const now = calibrated === null ? wall() : calibrated;
    const age = awaitingClock || !Number.isFinite(msg.stateAt) ? Infinity : now - msg.stateAt * 1000;
    if (!Number.isSafeInteger(msg.sq) || msg.sq <= (lastSq.get(from) || 0) || age < 0 || age > FRESH_MS) {
      if (pendingFrames.get(from) === msg) pendingFrames.delete(from);
      if (!host && wall() - lastAppliedAtMS > FRESH_MS) requestSnapshot();
      return;
    }
    const rx = stream(from).rx;
    // Never fast-forward the reliable cursor: pre-cut one-shot effects must complete exactly once.
    // A frame older than the applied facts is refused, because it could resurrect removed entities or old
    // choice state. A frame ahead of them is applied for positions but its enemy membership waits for the cut
    // (cutFrames): descriptors may create immediately; authoritative removal waits for evAt === rx.
    if (msg.evAt < rx) {
      // A late frame cannot create or reposition replicas, but its keep list still describes the host world at
      // that cut, so a replica proven older than the cut is pruned. It must not refresh presence: its list
      // predates the facts already applied, and stamping it with the arrival time kept a replica the host had
      // dropped alive past the ghost window while every arrival looked fresh (Primary F1, R13 4p30).
      pruneWorldKeep(msg, true);
      pendingFrames.delete(from); return;
    }
    // The newest list this client received is the only evidence the presence rules use: a frame names the enemies
    // alive inside the replication radius, a keep names every live enemy. A late frame is refused above, so an
    // older picture cannot replace a newer one. The id list is version-independent; only descriptors need fw 2.
    if (Array.isArray(msg.e)) noteHostList(msg, msg.e.map(a => Array.isArray(a) ? a[0] : null), wall());
    if (Array.isArray(msg.keep)) noteHostList(msg, msg.keep, wall());
    if (msg.evAt > rx) {
      diagN.cutAheadOfFacts++;
      // An ordinary position frame must not erase the only full membership list. Both bounded slots belong
      // to the current generation and are applied only at their own exact fact cut.
      if (msg.fw === 2 && Array.isArray(msg.e)) {
        const held = cutFrames.get(from) || {};
        held.frame = msg;
        if (Array.isArray(msg.keep)) held.keep = msg;
        cutFrames.set(from, held);
      }
    }
    pendingFrames.delete(from);
    if (host) onClientFrame(from, msg);
    else {
      // This frame spent the generation's one uncalibrated application allowance.
      if (calibrated === null && G.Net.hostNow) { uncalibratedGen = genKey; diagN.uncalibratedApplies++; }
      const appliedAt = wall();
      const staleApply = lastAppliedAtMS > 0 && appliedAt - lastAppliedAtMS > NO_STATE_MS;
      onHostFrame(msg); lastAppliedAtMS = appliedAt; diagN.appliedStateAgeMS = age;
      if (msg.evAt === rx) reconcileWorldFrame(msg);
      // A state frame that ends a real outage (no applied state for longer than the co-op's own missing-state
      // window) closes the episode and may open a new window. A merely slow but healthy stream must not reset the
      // budget on every frame, or the shared limit would disappear exactly where it is needed.
      if (staleApply) { G.Net.snapshotReset?.(from); snapshotRequestAt = -Infinity; }
      // Latency of the first frame applied after this peer's generation became available again.
      recoveryLatencyMS = peerGenAt.has(from) ? wall() - peerGenAt.get(from) : 0;
      peerGenAt.delete(from);
    }
    lastSq.set(from, msg.sq);
    if (!host) lastAppliedState = { sq: msg.sq, stateAt: msg.stateAt, appliedWallMS: wall(), ageAtApplyMS: age, evSeq: msg.evAt, snapshot: !!msg.snapshot, runGen: generation.runGen, connGen: generation.connGen };
  }

  G.Net.on((from, msg) => {
    if (quarantined()) return;
    if (active && msg?.k === 'f' && (!Array.isArray(msg.ev) || msg.ev.length)) { protocolFailure('frame-events'); return; }
    if (!validMessage(msg)) return;
    // A keep-only state message is the fallback for the frame that carries the same list: it is small enough to
    // pass the state channel's high-water mark that skips whole frames, so a replica the host dropped cannot
    // outlive it by the reliable fact backlog.
    if (msg.k === 'k') { if (!host && from === hostUid) applyKeepOnly(msg); return; }
    if (!active && streams.has(from)) {
      if (msg.k === 'ack') { eventReceive(from, msg); drainTerminal(); return; }
      // A reward fact is an account grant, not run state: it is applied and acknowledged even after the run
      // ended, so a shiny that waited behind a snapshot is not lost with the last frame of the run.
      if (msg.k === 'v' && applyLateRewards(from, msg)) return;
      if (msg.k === 'v' && msg.id <= stream(from).rx) { queueAck(from, stream(from)); return; }
    }
    if (msg.k === 'start') {
      // Lobby authority exists before run-local hostUid is initialized. Use the authenticated transport sender
      // and the current provider/legacy room, never the payload's host claim as its own authorization.
      if (G.Net.isHost || from !== G.Net.hostUid) return;
      const session = G.CoopUIRender?.session?.();
      if (session?.incomingStartBlocked === true) return;
      const room = session?.room || G.Social?.room;
      if (!room || room.id !== G.Net.roomId || room.host !== G.Net.hostUid || msg.host !== room.host) return;
      if (msg.room !== undefined && msg.room !== room.id) return;
      if (msg.megaBinding) { enterMegaStart(msg, from, room, session); return; }
      // P0 #56 (owner, variant A): the host could not settle its profile, so this run has no native Mega journal. Say it
      // here, before the run starts, with the same dictionary key the host used.
      if (msg.megaJournal === false) {
        try { if (G.UI && typeof G.UI.toast === 'function') G.UI.toast(G.L('coop.ui.megaJournalOff'), 4200); } catch (e) { /* a toast never blocks a start */ }
      }
      if (G.Flow.startCoop) G.Flow.startCoop(msg);
      return;
    }
    if (!active || !mates.has(from) || (!host && from !== hostUid)) return;
    // This peer is in the run now: from its first packet on, the host numbers facts for it (eventSend).
    // R2: a reloaded host has empty event streams, but a guest that has not yet answered wsreq still numbers its facts and acks from the old page. Such a packet
    // is not a protocol fault of this run (it would end the host with 'event-gap' or 'future-ack'): it is dropped unacknowledged, and the guest restarts at 1 with its wsnap.
    if (host && resumeSynced && (msg.k === 'v' || msg.k === 'ack') && !resumeSynced.has(from)) return;
    if (host) markJoined(from);
    if (msg.k === 'wsreq') { if (!host && from === hostUid && resumeCfg && msg.runKey === resumeCfg.runKey) answerWsreq(); return; }
    if (msg.k === 'wsnap') {
      if (host && resumeSynced) {
        if (!resumeSynced.has(from) && !hostResumeState) {
          const mate = mates.get(from);
          if (mate) mate.resync = true;
        }
        resumeSynced.add(from);
      }
      if (host && hostResumeState && !hostResumeState.snaps.has(from)) {
        hostResumeState.snaps.set(from, msg);
        if (!hostResumeState.pickAt) hostResumeState.pickAt = wall() + RESUME_PICK_MS;
      }
      return;
    }
    if (msg.k === 'snapshot-request') {
      if (host) { const m = mates.get(from); if (m.connected && wall() - (m.snapshotAt || 0) >= FRESH_MS) { m.snapshotAt = wall(); resync(m); } }
      return;
    }
    if (msg.k === 'v' || msg.k === 'ack') { eventReceive(from, msg); retryFrame(from); return; }
    receiveState(from, msg);
  });

  if (G.Signal && typeof G.Signal.on === 'function') G.Signal.on((ev, a, b) => { try { if (ev === 'members') a1Members(b); else if (ev === 'a1') a1Reply(a); else if (ev === 'state' && a === 'open' && a1EncClear) a1SendClear(); } catch (e) { console.warn('[Coop] a1', e); } });
  G.Net.onPeer((u, mode, reason) => {
    if (quarantined()) return;
    /* A lost channel is a fact about DELIVERY, not about the run: whatever that mate still holds can never be retried on
       it, so its protected rewards and unacknowledged packets stop being pending here - including after the run ended,
       when the run-side handlers below no longer run (review A recheck NEW-6). A member whose channel is still open keeps
       its retry. Nothing here is age-based: only an actual closed/failed channel clears a live peer's packets. */
    if (mode === 'closed' || mode === 'failed') {
      const m = mates.get(u);
      if (!active || (host && m && !m.connected)) dropStream(u);
    }
    if (!active) return;
    if (mode==='direct' && megaConsumer) void refreshMegaState();
    // A link that becomes direct again is one of the retry points for a frame held without a generation.
    if (mode === 'direct') { noteGeneration(u); retryFrame(u); }
    if (G.Net.stateRecovering?.(u) && !['closed', 'failed'].includes(mode)) {
      if (mode === 'direct') { if (host) { const m = mates.get(u); if (m?.connected) resync(m); } else if (u === hostUid) requestSnapshot(); }
      return;
    }
    if (mode === 'closed' || mode === 'failed') {
      // A departed peer owns no buffered frame or generation mark.
      pendingFrames.delete(u); lastStateGen.delete(u); lastSq.delete(u); peerGenAt.delete(u); peerGenMissing.delete(u);
      if (host) mateGone(u, false, 'link');
      else if (u === hostUid) { const cb = api.lost; end(); if (cb) cb(G.L(reason === 'stalled' ? 'coop.hostStalled' : 'account.14195f5263')); }
      return;
    }
    // A short loss keeps the player's slot: the host stops waiting for them and resynchronises on return.
    if (host) {
      const m = mates.get(u);
      if (!m) return;
      /* A closed record is a link event, not a departure: net.js closes one on a dropped data channel, on a
         signaling close (every peer is dropped) and when the room list briefly loses the member, while the run and
         the member's room slot keep going. Ignoring such a player for the rest of the run left players() with the
         host alone, so the team wipe ended the run for a guest that was still playing (F2 reload path). Only a link
         loss re-enters here: a bye, an AFK removal and an elimination are final (mateGone stores the reason). */
      if (!m.connected) {
        if (m.gone !== 'link') return;
        /* Only a validated current-generation handshake is a return (review A network N2): net.js allocates a record and
           reports 'connecting' for retained room membership or an outgoing attempt (net.js:329/423), which is not proof
           that the page came back. Until 'direct' the slot stays excluded from players()/puppets() and the bounded hold
           in unreachable() keeps the wipe from reading it as a departure. */
        if (mode !== 'direct') return;
        /* Two elapsed cutoffs are decided BEFORE membership and state are restored, because neither is safe to learn on
           the next tick (review A network recheck of e4ad0c78):
           - the post-close hold is over: the slot is a departure, not a return (N3);
           - the mate's ORIGINAL down deadline already elapsed while it was away: a return is not a revive, so the
             deadline eliminates it here instead of leaving an expired entry for the next reviveStep to delete (N1). */
        if (!linkHeld(m)) { m.gone = 'left'; dropStream(m.uid); return; }
        const gone = downs.get(m.uid);
        if (gone && wall() - gone.at >= DOWN_MS) { eliminate(m.uid); return; }
        m.connected = true; m.link = false; m.gone = null;
      }
      const up = mode === 'direct';
      if (up === m.link) return;
      m.link = up;
      if (!up) { if (waiting.has(u)) picked(u); if (holds.has(u)) { holdDone.add(u); holdOff(u); } }
      else resync(m);
      if (api.mateLink) api.mateLink(m, up);
    } else if (u === hostUid) { if (mode === 'direct') requestSnapshot(); else if (mode !== 'connecting') { stalled = true; updateAway(); } }
  });

  /* Host: send a returning guest everything it may have missed: enemies, pickups and the choice state. */
  function resync(m) {
    diagN.resyncs++;
    const descriptors = [], ids = [];
    for (const e of G.EnemyMgr.all()) {
      if (e.dead || e.remote) continue;
      ids.push(e.id);
      descriptors.push(['ne', e.id, e.dex, r1(e.x), r1(e.y), e.boss ? 1 : 0, e.shiny ? 1 : 0, Math.ceil(e.maxHp), r2(e.dmg), e.behavior]);
    }
    const pickups = (G.Pickups.all ? G.Pickups.all() : []).filter(o => o.id).map(o => ['pk', o.id, o.kind, r1(o.x), r1(o.y), o.value]);
    // One atomic reliable fact is the causal cut: earlier queued facts precede it; later mutations follow it.
    // No chunk assembly or state-channel end marker can prune post-cut entities.
    m.q.push(['repair', ++repairSeq, descriptors, pickups, ids, holdNames(), levelSeq, levelNow, waiting.size > 0]);
    if (levelSeq > (m.state?.[14] || 0)) waiting.add(m.uid);
    const cut = stream(m.uid).tx;
    if (!eventSend(m.uid, m.q)) return;
    // The overflow guard may have dropped the snapshot itself; the mate keeps its flag and retries later.
    if (stream(m.uid).tx === cut) { m.resync = true; return; }
    m.resync = false;
    m.snapshotCut = stream(m.uid).tx;
    sendFrame(m, false);
    // The snapshot is the cut: the protected reward facts follow it in their own numbered packet.
    flushRewards(m.uid, stream(m.uid));
  }

  /* The line shown to every player when a player is eliminated: "<name> eliminated" (the word is a dictionary key in every locale). */
  function eliminatedNotice(name) {
    try {
      const word = G.L('coop.ui.eliminated');
      if (word && word !== 'coop.ui.eliminated') G.Spawner.say(name + ' ' + word, 3, true);
    } catch (e) { /* A missing banner must never break an elimination. */ }
  }
  /* Terminal clearing of a mate's protected reward list. It runs for every FINAL departure and, for a link-closed slot,
     as soon as the slot stops being recoverable: an unacknowledged reward must never hold the host's terminal drain open
     (review A recheck NEW-1). */
  function dropRewards(u) {
    const st = streams.get(u);
    if (st) { st.rew.length = 0; st.rewAt = {}; st.rewIds = new Set(); st.rewSync = false; }
  }
  /* A slot nobody can answer for: its protected rewards AND its unacknowledged packets stop being pending. Without the
     packets, a reward that was already on the wire would keep terminalPending() true for a mate that can never ack
     (review A recheck NEW-1). Used for every final departure and for a link-closed slot that is out of its window. */
  function dropStream(u) {
    dropRewards(u);
    const st = streams.get(u);
    if (st) { st.pending.length = 0; st.enqueued = {}; st.queuedAt = {}; st.ackDirty = false; }
  }
  /* A link-closed slot that is out of its window is a departure for every rule that matters here. The leave line already
     ran when the slot closed, so nothing new is announced. */
  function expireLinkSlots() {
    for (const m of mates.values()) {
      if (m.connected || m.gone !== 'link' || linkHeld(m)) continue;
      m.gone = 'left';
      dropStream(m.uid);
    }
  }
  function mateGone(u, eliminated = false, why = null) {
    const m = mates.get(u);
    if (!m || !m.connected) return;
    m.connected = false;
    /* Why the slot closed: only 'link' may re-enter the run when the peer comes back (see the peer handler);
       a bye, an AFK removal and an elimination are final. */
    m.gone = eliminated ? 'eliminated' : (why || (m.afkLeft ? 'afk' : 'left'));
    m.goneAt = wall();
    // D14-2: the active time of a departed player stops here instead of growing until the tab closes.
    const c = mateCounters.get(u);
    if (c && !c.endedAt) c.endedAt = wall();
    /* A closed LINK is not a departure (review A P2/P3): the mate keeps the run's own state it must not lose —
       its down window and downs count (a return must not restart the 30 s clock or count the same down twice) and
       its protected reward list with the fact ids already applied (a grant issued before or during the gap must
       reach it exactly once on re-admission), and every older layer above must keep reading what it pinned.
       Only a terminal departure (bye, AFK removal, elimination) drops that state. */
    if (m.gone !== 'link') {
      // A departed player owns no down window, help intent or last reported progress, and no grant can be
      // acknowledged on that line any more: an unacknowledged reward must not hold the terminal drain open.
      downSeen.delete(u); seenDown.delete(u); reviveIntent.delete(u); reviveHold.delete(u); downs.delete(u);
      /* Only the protected rewards go: the unacknowledged packets of a mate whose channel is still open must stay
         retryable, because that is how a departing peer learns the end (tests/coop-event-state.node.mjs). */
      dropRewards(u);
    }
    G.Projectiles.clearOrbs(m.pl);
    if (eliminated) eliminatedNotice(m.name); else G.Spawner.say(G.L('account.playerLeft', m.name), 2.6);
    if (waiting.has(u)) picked(u);
    if (holds.has(u)) holdOff(u);
    if (api.mateLeft) api.mateLeft(m);
  }

  // Host-side handling.

  function onClientFrame(from, msg) {
    const m = mates.get(from);
    if (!m) return;
    if (!m.connected) {
      /* A bye is a departure even when the slot is already closed by a link loss (review A P3): without this the
         fact is dropped by the guard below and a late bye would leave the mate re-admittable, i.e. reversible. */
      if (Array.isArray(msg.ev)) for (const ev of msg.ev) if (Array.isArray(ev) && ev[0] === 'bye') { m.gone = 'left'; dropStream(from); }
      return;
    }
    // S7: a frame is not activity by itself. The guest sends its state on every tick, so an idle player would
    // otherwise renew this clock forever. Movement, a changed aim, a walk transition, any fact and a returned
    // player are activity; a frozen replica is not.
    const c = mateCounters.get(from);
    if (c && c.endedAt) {
      // DS17-3: keep the active time before the absence, then start a new active segment on return. The old
      // `since` would otherwise count the whole absence again as soon as the first frame came back.
      c.activeMs = Math.max(0, (c.activeMs || 0) + Math.max(0, c.endedAt - c.since));
      c.since = wall(); c.endedAt = 0;
    }
    if (msg.p) {
      const next = readState(msg.p), prev = m.lastPose;
      if (!prev || Math.abs(next.x - prev.x) >= 2 || Math.abs(next.y - prev.y) >= 2 ||
        Math.abs(next.ang - prev.ang) >= 0.2 || next.walk !== prev.walk) {
        m.lastActive = wall(); m.lastPose = { x: next.x, y: next.y, ang: next.ang, walk: next.walk };
      }
    }
    if (msg.k === 'f') m.hd = msg.hd === 1;   // Capability mark (fact messages carry no frame fields): this build tolerates a host that stays down past the window.
    if (msg.ev && msg.ev.length) m.lastActive = wall();
    if (msg.p) { m.state = msg.p; m.pl.net = readState(msg.p); bufferPosition(m, m.pl.net.x, m.pl.net.y, !!m.pl.net.dead); m.xpMul = m.pl.net.xpMul || 1; reform(m, m.pl.net); reconcile(from, m.pl.net); }
    for (const ev of msg.ev || []) {
      switch (ev[0]) {
        case 'h': {
          const e = G.EnemyMgr.get(ev[1]);
          if (!e || e.dead || e.remote) break;
          // P3: a claimed hit is bounded by the target's health; a non-finite or negative claim counts as zero,
          // so Infinity can never reach the results or the host statistics.
          const raw = Number(ev[2]), wasDead = !!e.dead;
          const cap = Number(e.maxHp) || Number(e.hp) || Infinity;
          const dealt = Number.isFinite(raw) ? Math.max(0, Math.min(Math.round(raw), cap)) : 0;
          hitFrom = from;
          e.hurt(dealt, ev[3], ev[4], ev[5], ev[6]);
          hitFrom = null;
          const c = counter(from);
          c.damage += dealt;
          if (!wasDead && e.dead) c.kos++;
          break;
        }
        case 's': {
          const e = G.EnemyMgr.get(ev[1]);
          if (!e || e.dead) break;
          if (ev[2] === 'b') e.applyBurn(ev[3]);
          else if (ev[2] === 'p') e.applyPoison(ev[3]);
          else if (ev[2] === 's') e.applySlow(ev[3]);
          break;
        }
        case 'c':
          // Co-op Mega: a trailing signature id is replayed and relayed only for a form whose co-op flag is on here.
          if (ev.length > 5 && G.MegaSignatures?.coopOn?.(ev[5])) {
            G.Combat.ghostCast(m.pl, ev[1], ev[2], ev[3], ev[4], ev[5]);
            emit(['c', from, ev[1], ev[2], ev[3], ev[4], ev[5]], from);
            break;
          }
          G.Combat.ghostCast(m.pl, ev[1], ev[2], ev[3], ev[4]);
          emit(['c', from, ev[1], ev[2], ev[3], ev[4]], from);
          break;
        case 'pb':
          G.World.breakAt(ev[1], ev[2]);
          emit(['pb', ev[1], ev[2]], from);
          break;
        case 'lp': picked(from); break;
        case 'hs': holdOn(from); break;
        case 'he': holdOff(from); break;
        case 're': G.Rift.enterRequest(); break;
        case 'mo': {
          // A guest's map object asked for foes: the host rolls and spawns them on the authoritative side.
          // The request must sit next to the requester's replicated position; its coordinates are only a hint
          // for the same local map object the guest sees.
          const pl = m.pl;
          if (!pl || (ev.length !== 5 && ev.length !== 6) || (ev[1] !== 'cursed' && ev[1] !== 'altar')) break;
          // A page id in the last slot separates a replay on the same page from a new object that reuses an old
          // ref after the guest reloaded and its ids restarted at one. Without it the new request was swallowed.
          const page = typeof ev[5] === 'string' ? ev[5] : '';
          const key = from + '|' + page + '|' + ev[4];
          if (moSeen.has(key)) break;                 // A replay of the same object never spawns twice.
          const outcome = page ? [page] : [];
          if ((ev[2] - pl.x) ** 2 + (ev[3] - pl.y) ** 2 > 300 * 300) {
            emit(['morefuse', from, ev[4], ev[1], ...outcome]);   // Explicit refusal: the guest restores its object.
            break;
          }
          const made = G.MapObj && G.MapObj.hostSpawn(ev[1], ev[2], ev[3]);
          if (!made) { emit(['morefuse', from, ev[4], ev[1], ...outcome]); break; }
          moSeen.add(key);
          if (ev[1] === 'cursed') {
            if (made.ids.length) remoteAmbushes.set(key, { from, ref: ev[4], page, ids: made.ids.slice() });
            else emit(['moend', from, ev[4], ...outcome]);   // Nothing could be placed: close the guest's ambush at once.
          } else emit(['moaltar', from, ev[4], made.n, ...outcome]);
          break;
        }
        case 'mega-intent':
          if (megaConsumer && megaCommitRemote && m.connected && m.pl.uid===from) void megaCommitRemote(from,ev[1]);
          break;
        case 'rvh': {
          // The help intent names a fallen teammate, the host included; the host still verifies positions
          // and owns the result.
          const target = ev[1] === me ? local : mates.get(ev[1]);
          if (target && (ev[1] === me || target.connected)) reviveIntent.set(from, wall());
          break;
        }
        case 'bye': mateGone(from); break;
        case 'nd':
          for (const id of (ev[1] || []).slice(0, 64)) {
            const e = G.EnemyMgr.get(id);
            if (e && !e.dead && !e.remote) m.q.push(['ne', e.id, e.dex, r1(e.x), r1(e.y), e.boss ? 1 : 0, e.shiny ? 1 : 0, Math.ceil(e.maxHp), r2(e.dmg), e.behavior]);
          }
          break;
      }
    }
  }

  /* The guest's repeated frame state overrides any lost one-off notices. */
  function reconcile(from, n) {
    if (n.ch === undefined) return;                        // Older protocol version.
    if (!n.ch) holdDone.delete(from);
    if (n.ch && !holds.has(from) && !holdDone.has(from)) holdOn(from);
    else if (!n.ch && holds.has(from)) holdOff(from);
    if (waiting.has(from) && n.ld >= levelSeq) picked(from);
  }

  /* Rebuild a teammate's look when its species or shiny state differs from what this screen shows. */
  function reform(m, n) {
    if (!n.dex || (n.dex === m.dex && !!n.sh === m.shiny)) return;
    const mon = G.DEX_BY[n.dex];
    if (!mon) return;
    m.dex = n.dex; m.shiny = !!n.sh;
    m.pl.setLook(mon, m.shiny);
    diagN.reforms++;
  }

  // Guest-side handling.

  /* Guests pause or resume according to host availability. A state silence that the host-away case does not
     explain is shown through the same path, so missing positions are never a silent freeze. */
  function updateAway() { if (api.away) api.away(hostAway || stalled || !!stateDegradedAt ? nameOf(hostUid) : null); }

  // Notify peers immediately before the host tab becomes hidden,
  // and notify them again on return.


  /* A local card is on screen from the moment it opens until it is resumed, so one round closes it exactly
     once even when its last pick both closes the card and ends the team round. */
  function openCard(level) { cardOpen = true; api.levelStart(level); }
  function resumeCard() { if (!cardOpen) return; cardOpen = false; api.resume?.(); }

  function receiveRound(seq, level) {
    // A returning guest receives every missed card, using the existing round sequence.
    if (api.inLevelUp?.()) api.autoPick?.();
    const missing = Math.min(500, Math.max(0, seq - seenSeq - 1));
    for (let i = missing; i > 0; i--) { seenSeq++; openCard(Math.max(2, level - i)); api.autoPick?.(); }
    seenSeq = seq; levelNow = level; shownAt = wall(); openCard(level);
  }

  function onHostEvents(msg) {
    lastHostAt = wall();
    if (stalled) { stalled = false; updateAway(); }
    for (const ev of msg.ev || []) applyHostEvent(ev);
  }

  /* Guest: reward fact identities already applied. Bounded, because a run carries a handful of rewards, and a
     duplicate stays a duplicate even when it arrives in a different packet after the snapshot. */
  const rewardSeen = new Set();
  function rewardNew(ev) {
    const id = rewardId(ev);
    if (!id) return true;                       // A fact without an identity relies on the packet cursor alone.
    if (rewardSeen.has(id)) { diagN.rewardReplays++; return false; }
    rewardSeen.add(id);
    if (rewardSeen.size > 512) rewardSeen.delete(rewardSeen.values().next().value);
    return true;
  }

  /* Guest: a frame whose cut is the applied fact cursor is an authoritative world picture. Its enemy list carries
     enough descriptor data to create a replica without the ordered `ne` fact, and every remote replica it does not
     list is removed. That is the same rule the repair fact applies, but it rides the state channel, so a lost or
     delayed ordered fact no longer leaves a missing enemy or a ghost until the next rebuild. Only a frame of the
     current protocol (fw 2) is reconciled; the build gate keeps frames of another shape out of a run. */

  function createReplica(entry, msg) {
    if (!Array.isArray(entry) || entry.length < 10) return null;
    const made = G.EnemyMgr.addRemote({ id: entry[0], dex: entry[7] | 0, x: entry[1], y: entry[2], boss: !!(entry[8] & 1),
      shiny: !!(entry[8] & 2), hp: Math.max(1, entry[3] | 0), dmg: 0, beh: 'remote' });
    if (made) { made.maxHp = Math.max(1, entry[9] | 0); made.hp = Math.min(made.maxHp, Math.max(1, entry[3] | 0)); framePresence.set(made, { sq: msg.sq, cut: msg.evAt, generation: lastStateGen.get(hostUid) }); }
    diagN.frameSpawns++;
    return made;
  }

  function reconcileWorldFrame(msg) {
    if (!Array.isArray(msg.e) || msg.fw !== 2) return;
    const now = wall();
    // This frame is applied at its fact cut, which the reliable backlog can put seconds behind its send time.
    // The list proves what the host had then, not what it has now, so presence is stamped with the send moment.
    const hostNow = G.Net.hostNow ? G.Net.hostNow() : null;
    const age = Number.isFinite(hostNow) && Number.isFinite(msg.stateAt) ? Math.max(0, hostNow - msg.stateAt * 1000) : 0;
    const listedAt = now - age;
    const seen = new Set();
    for (const a of msg.e) {
      if (!Array.isArray(a)) return;
      seen.add(a[0]);
      lastSeen.set(a[0], listedAt);
      unknown.delete(a[0]);
      if (G.EnemyMgr.get(a[0])) continue;
      if (a.length >= 10) createReplica(a, msg);
    }
    // Removal is a snapshot rule, not a per-frame one: a delayed guest position makes the near list a poor
    // authority for what is gone, and removing on every cut made replicas churn. The snapshot cut carries the
    // host's complete live id list (`keep`); the ordinary frame only creates what its descriptors prove exists.
    pruneWorldKeep(msg);
  }

  /* A keep-only state message: the same list a frame would carry, without the frame. It removes a replica only
     when the frame that created it is proven no newer than the list's fact cut, so a fact-created or newer
     replica is never removed by an older list. */
  function applyKeepOnly(msg) {
    if (!Array.isArray(msg.keep)) return;
    const keep = new Set(msg.keep), now = wall();
    // The keep list is complete: the newest one is the word on every live enemy, including the far ones no frame
    // names. A reordered older list still prunes replicas its cut proves gone, but it must not renew presence.
    const newest = noteHostList(msg, msg.keep, now);
    const builtAt = hostListBuiltAt(msg, now);
    if (newest && builtAt !== null) for (const id of keep) if (G.EnemyMgr.get(id)) lastSeen.set(id, Math.max(lastSeen.get(id) || 0, builtAt));
    for (const e of [...G.EnemyMgr.all()]) {
      if (!e.remote || keep.has(e.id)) continue;
      const seenAt = framePresence.get(e);
      if (!seenAt) continue;                                  // The ordered facts own a fact-created replica.
      if (seenAt.generation !== lastStateGen.get(hostUid)) continue;
      if (seenAt.cut > msg.evAt || (seenAt.cut === msg.evAt && msg.sq !== undefined && seenAt.sq > msg.sq)) continue;
      rememberPruned(e, now);
      G.EnemyMgr.removeRemote(e.id, false);
      unknown.delete(e.id); lastSeen.delete(e.id);
      diagN.keepPruned++;
    }
  }

  function pruneWorldKeep(msg, late = false) {
    if (!Array.isArray(msg.keep)) return;
    const keep = new Set(msg.keep);
    for (const e of [...G.EnemyMgr.all()]) {
      if (!e.remote || keep.has(e.id)) continue;
      const seenAt = framePresence.get(e);
      // A late keep cannot speak for a replica created by a newer cut or by a fact without a frame presence.
      if (late && !seenAt) continue;
      if (seenAt && seenAt.generation === lastStateGen.get(hostUid) && (seenAt.cut > msg.evAt || (seenAt.cut === msg.evAt && seenAt.sq > msg.sq))) continue;
      rememberPruned(e, wall());
      G.EnemyMgr.removeRemote(e.id, false);
      unknown.delete(e.id); lastSeen.delete(e.id);
      diagN.framePruned++;
    }
  }

  function applyCutFrame(from) {
    const held = cutFrames.get(from);
    if (!held) return;
    const rx = stream(from).rx;
    for (const key of ['keep', 'frame']) {
      const frame = held[key];
      if (!frame || frame.evAt > rx) continue;
      delete held[key];
      if (frame.evAt === rx) {
        reconcileWorldFrame(frame);
      }
    }
    if (!held.keep && !held.frame) cutFrames.delete(from);
  }

  function onHostFrame(msg) {
    if (megaConsumer && Number.isSafeInteger(msg.megaSeq) && msg.megaSeq>megaHintSeq && wall()-megaRefreshAt>=FRESH_MS) {
      megaHintSeq=msg.megaSeq;megaRefreshAt=wall();void refreshMegaState();
    }
    lastHostAt = wall();
    // S1: remember the host clock and the local instant it describes. Subtracting the frame's age keeps the
    // interpolation from starting behind by one network trip; without a calibrated host clock the arrival
    // instant is the only local anchor.
    const hostNow = G.Net.hostNow ? G.Net.hostNow() : null;
    const ageMS = Number.isFinite(hostNow) && Number.isFinite(msg.stateAt) ? Math.max(0, hostNow - msg.stateAt * 1000) : 0;
    hostClockT = msg.t; hostClockAt = wall() - ageMS;
    if (stalled) { stalled = false; updateAway(); }
    if (msg.ja) G.Judgment.netApply(msg.ja);
    // Repeat hold and level-up choices even if an earlier notice was lost.
    // The choice branch is bound to the exact cut: a frame ahead of the facts must not open a round or pick
    // for the guest while the fact that opened or closed it is still queued on the reliable channel.
    // Facts stay the only path that opens, closes and picks a round.
    if (msg.ho && msg.evAt === stream(hostUid).rx) {
      const k = msg.ho.join('|');
      if (k !== lastHo) { lastHo = k; api.hold && api.hold(msg.ho); }
      if (msg.lu && msg.lu[0] > seenSeq) receiveRound(msg.lu[0], msg.lu[1]);
      else if (!msg.lu && api.inLevelUp && api.inLevelUp()) { api.autoPick?.(); resumeCard(); }
    }
    // The clock is interpolated from the newest frame. Passing that interpolation (rather than the frame's own
    // send time) means a late or reordered frame cannot drag the timer back: at this instant the estimate is the
    // host clock now, which is what the guest already shows.
    if (msg.snapshot) replicaEpoch++;
    const estimatedClock = hostClockT + (wall() - hostClockAt) / 1000;
    api.syncTeam({ time: estimatedClock, level: msg.lv, xp: msg.xp, xpNext: msg.xn, kills: msg.ki, bosses: msg.bo, coins: msg.co,
                   t1: (msg.tk || [])[0], t10: (msg.tk || [])[1] });
    for (const u in msg.p || {}) {
      const m = mates.get(u);
      if (m && !m.connected && m.gone === 'link' && a1Run()) { m.connected = true; m.gone = null; }
      if (m) { m.pl.net = readState(msg.p[u]); bufferPosition(m, m.pl.net.x, m.pl.net.y, !!m.pl.net.dead); reform(m, m.pl.net); }
    }
    const now = wall();
    // Presence is stamped with the moment the host built the list, not with the arrival instant: a frame that
    // spent a second in a queue still describes the world of a second ago and must not extend a replica's life.
    const listedAt = now - ageMS;
    for (const a of msg.e || []) {
      lastSeen.set(a[0], listedAt);
      let e = G.EnemyMgr.get(a[0]);
      // Creation is monotonic: a frame accepted at or after its fact cut proves the enemy existed on the host at
      // that moment. If a removal fact is still queued, it is older than this frame and applies after it; a frame
      // that predates an already applied removal was refused above by evAt < rx. So the replica may be created
      // here, while removal still waits for the snapshot keep list.
      if (!e && msg.fw === 2 && Array.isArray(a) && a.length >= 10) {
        createReplica(a, msg);
        e = G.EnemyMgr.get(a[0]);
      }
      if (!e) { unknown.add(a[0]); continue; }
      if (!e.remote || e.dead) continue;
      framePresence.set(e, { sq: msg.sq, cut: msg.evAt, generation: lastStateGen.get(hostUid) });
      const n = e.net;
      // Coop supplies the predicted target; Enemy.netUpdate only damps its correction.
      n.vx = n.vy = 0;
      n.x = a[1]; n.y = a[2]; n.age = 0; n.last = now;
      bufferPosition(n, n.x, n.y);
      e.hp = Math.min(e.maxHp, a[3]);
      n.anim = a[4]; n.dir = a[5]; n.st = a[6];
    }
  }

  function applyHostEvent(ev) {
    switch (ev[0]) {
      case 'repair': {
        if (!Array.isArray(ev[2]) || !Array.isArray(ev[3]) || !Array.isArray(ev[4])) { protocolFailure('repair-shape'); break; }
        for (const d of ev[2]) applyHostEvent(d);
        const keep = new Set(ev[4]);
        for (const e of [...G.EnemyMgr.all()]) if (e.remote && !keep.has(e.id)) { G.EnemyMgr.removeRemote(e.id, false); unknown.delete(e.id); lastSeen.delete(e.id); }
        const pk = new Set(ev[3].map(p => p[1]));
        for (const p of [...(G.Pickups.all?.() || [])]) if (!pk.has(p.id)) G.Pickups.removeId(p.id);
        for (const p of ev[3]) applyHostEvent(p);
        lastHo = (ev[5] || []).join('|'); api.hold?.(ev[5]);
        if (ev[8] && ev[6] > seenSeq) receiveRound(ev[6], ev[7]);
        break;
      }
      case 'ne':
        // Receiving the descriptor resolves any earlier state-only repair request.
        unknown.delete(ev[1]);
        G.EnemyMgr.addRemote({ id: ev[1], dex: ev[2], x: ev[3], y: ev[4], boss: !!ev[5], shiny: !!ev[6], hp: ev[7], dmg: ev[8], beh: ev[9] });
        break;
      case 'ed': {
        // The death fact is authoritative for the guest's own counters as well as for the replica. Presence
        // pruning can remove the replica seconds before that fact arrives, so a bounded record of what was
        // removed restores the one kill the fact proves; the record is spent once, so a repeated fact credits
        // nothing. A replica removed and then created again is credited by its own removal below, so the older
        // record for the same kill must go even when the replica is present, or a repeated fact would count it
        // twice. Both counters are diagnostic: how often a death fact finds no replica, and how many of those
        // were still creditable.
        const present = !!G.EnemyMgr.get(ev[1]);
        const rec = present ? null : takePruned(ev[1]);
        prunedSeen.delete(ev[1]);
        unknown.delete(ev[1]); lastSeen.delete(ev[1]);
        if (!present) diagN.edMissing++;
        G.EnemyMgr.removeRemote(ev[1], true);
        if (rec && G.Progress && G.Progress.kill) { diagN.edCredited++; G.Progress.kill(rec); }
        break;
      }
      case 'eg': unknown.delete(ev[1]); lastSeen.delete(ev[1]); G.EnemyMgr.removeRemote(ev[1], false); break;
      case 'hn': { const e = G.EnemyMgr.get(ev[1]); if (e && !e.dead) e.showHurt(ev[2], ev[3]); break; }
      case 'es':
        G.Projectiles.spawn({ x: ev[1], y: ev[2], vx: ev[3], vy: ev[4], dmg: ev[5], r: ev[6], life: ev[7],
                              friendly: false, color: '#ff7a9e', vis: G.VFX.forType(ev[8]), mtype: ev[8] });
        break;
      case 'c': {
        const m = mates.get(ev[1]);
        if (m && ev.length > 6 && G.MegaSignatures?.coopOn?.(ev[6])) G.Combat.ghostCast(m.pl, ev[2], ev[3], ev[4], ev[5], ev[6]);
        else if (m) G.Combat.ghostCast(m.pl, ev[2], ev[3], ev[4], ev[5]);
        break;
      }
      case 'item': api.item(ev[1]); break;
      case 'pk': G.Pickups.addRemote(ev[1], ev[2], ev[3], ev[4], ev[5]); break;
      case 'pc': G.Pickups.removeId(ev[1]); break;
      case 'mag': G.Pickups.pullAll(); G.FX.ring(local.x, local.y, 10, 420, '#ff9ed8', 0.6, 4); break;
      case 'bomb':
        G.FX.ring(ev[1], ev[2], 20, G.Camera.baseOuterRadius(), '#ff7b3d', 0.5, 6);   // 1.15a: the bomb's base 100 % reach.
        if (G.U.dist2(ev[1], ev[2], local.x, local.y) < 500 * 500) G.Camera.kick(0.8);
        G.Audio.sfx('break');
        break;
      case 'pb': G.World.breakAt(ev[1], ev[2]); break;
      case 'say': G.Spawner.say(ev[1], ev[2]); break;
      case 'moaltar':
        // Only the requester runs the altar ritual; other guests see the host-owned foes through replicas.
        if (ev[1] === me && outcomePage(ev[4]) && G.MapObj) G.MapObj.remoteAltar(ev[2], ev[3]);
        break;
      case 'moend':
        if (ev[1] === me && outcomePage(ev[3]) && G.MapObj) G.MapObj.remoteAmbushDone(ev[2]);
        break;
      case 'morefuse':
        // The host could not place the foes (stale guest position or an unavailable host state). The requester
        // gets its map object back; an ambush closes without the cursed-ball reward.
        if (ev[1] === me && outcomePage(ev[4]) && G.MapObj) G.MapObj.remoteRefuse(ev[2], ev[3]);
        break;
      case 'mega-committed':
        if (megaConsumer && Number.isSafeInteger(ev[1]) && ev[1]>=0) void refreshMegaState();
        break;
      case 'heal': if (!local.dead) { local.heal(local.maxHp * ev[1]); G.FX.ring(local.x, local.y, 6, 60, '#5fe08a', 0.4, 3); } break;
      case 'lu': if (!ev[2] || ev[2] > seenSeq) receiveRound(ev[2] || seenSeq + 1, ev[1]); break;
      case 'lw': api.waiting(ev[1], selfNames()); break;
      case 'lr': resumeCard(); break;
      case 'hp': lastHo = (ev[1] || []).join('|'); api.hold && api.hold(ev[1]); break;
      case 'ha': hostAway = !!ev[1]; if (hostAway && !awaySince) awaySince = wall(); else if (!hostAway) awaySince = 0; updateAway(); break;
      case 'hx': if (ev[1] === me) api.autoChoice?.(); break;
      case 'sync': {
        // Remove replicas the host no longer has (removals missed during a link loss).
        const keep = new Set(ev[1] || []);
        for (const e of G.EnemyMgr.all()) if (e.remote && !keep.has(e.id)) { G.EnemyMgr.removeRemote(e.id, false); diagN.pruned++; }
        break;
      }
      case 'sh': if (rewardNew(ev)) api.shiny(ev[1]); break;
      // Down state and revive results from the host. A duplicate result cannot raise twice: the local player
      // is only revived while it is still down, and the run end below happens once per run.
      case 'rvd':
        downSeen.add(ev[1]);
        if (ev[1] === me) myDownPct = 0;
        seenDown.set(ev[1], { pct: 0, remainingMS: Math.max(0, (Number(ev[2]) || DOWN_MS / 1000) * 1000) });
        break;
      case 'rvp': {
        const pct = G.U.clamp(Number(ev[2]) || 0, 0, 100) / 100;
        const remainingMS = Math.max(0, (Number(ev[3]) || 0) * 1000);
        seenDown.set(ev[1], { pct, remainingMS });
        if (ev[1] === me) myDownPct = pct;
        if (ev[1] === me && local && local.dead) local.reviveT = pct * (G.Player?.REVIVE_TIME || 3);
        break;
      }
      case 'rvu':
        downSeen.delete(ev[1]); seenDown.delete(ev[1]);
        if (ev[1] === me) { myDownPct = 0; applyRevive(ev[2]); }
        break;
      case 'rvs': reviveBanner(ev[1], ev[2]); break;
      case 'el': {
        // Host fact boundary: [el, uid] (removed) or [el, uid, 1] (eliminated). Anything else is malformed and shows nothing.
        if (typeof ev[1] !== 'string' || ev.length > 3 || (ev.length === 3 && ev[2] !== 1)) break;
        if (ev[1] !== me) {
          // Only the host's explicit reason says eliminated; never inferred from the down state (an AFK removal of a down player stays "left").
          downSeen.delete(ev[1]); seenDown.delete(ev[1]); mateGone(ev[1], ev.length === 3); break;
        }
        downSeen.delete(me); seenDown.delete(me); myDownPct = 0;
        if (overSeen) break;
        overSeen = true;
        const d = Object.assign(api.summary ? api.summary() : {}, { why: 'down' });
        const cb = api.over;
        end();
        if (cb) cb(d);
        break;
      }
      case 'ov': {
        if (overSeen) break;
        overSeen = true;
        const cb = api.over; const d = ev[1]; end(); if (cb) cb(d); break;
      }
      case 'rift': case 'riftx': case 'arena': case 'aw': case 'al': G.Rift.onEvent(ev); break;
      case 'jd': case 'jk': G.Judgment.onEvent(ev); break;
      case 'wx': G.Weather.onEvent(ev); break;
      case 'ev':
        // A rescue award brings a collection copy and coins: the same fact never applies twice.
        if (rewardFact(ev) && !rewardNew(ev)) break;
        G.Events.onNet(ev); break;
      case 'hz': G.Hazards.add(ev[1], true); break;
      case 'fxr': reviveFx(ev[1], ev[2], ev[3], ev[4]); break;
    }
  }

  /* A packet of nothing but reward facts is applied even when the run has already ended here: the grant is an
     account write, and dropping it because the run closed would lose a shiny. Only that packet shape takes
     this path, so no run state is ever applied outside a live run. */
  function applyLateRewards(from, msg) {
    const st = stream(from);
    if (!Array.isArray(msg.ev) || !msg.ev.length || !msg.ev.every(rewardFact)) return false;
    if (msg.id <= st.rx) { queueAck(from, st); return true; }
    if (msg.id !== st.rx + 1) return false;
    for (const ev of msg.ev) {
      const replays = diagN.rewardReplays;
      try { applyHostEvent(ev); }                       // The fact identity is checked where it is applied.
      catch (e) { console.error('[Coop] late reward apply failed:', e); }
      if (diagN.rewardReplays === replays) diagN.rewardLate++;
    }
    st.rx = msg.id; queueAck(from, st); return true;
  }

  // Hooks called by gameplay modules.

  /* Other clients replay a local attack as a harmless ghost. */
  function cast(pl, m) {
    if (!active || pl !== local) return;
    // Co-op Mega: one trailing signature id, only for a committed co-op signature whose form flag is on (otherwise the 1.45 bytes).
    const signature = G.MegaSignatures?.wire?.(pl, m) || null;
    if (host) emit(signature ? ['c', me, m.id, m.lvl, r2(pl.aim), m.evolved ? 1 : 0, signature] : ['c', me, m.id, m.lvl, r2(pl.aim), m.evolved ? 1 : 0]);
    else outEv.push(signature ? ['c', m.id, m.lvl, r2(pl.aim), m.evolved ? 1 : 0, signature] : ['c', m.id, m.lvl, r2(pl.aim), m.evolved ? 1 : 0]);
  }

  // Guest.
  function hit(e, d, color, dx, dy, knock) { outEv.push(['h', e.id, d, color, r1(dx), r1(dy), knock || 0]); }
  function status(e, kind, val) { outEv.push(['s', e.id, kind, val]); }

  // Host authority.
  function hurtShown(e, d, color) { emitNear(['hn', e.id, d, color], e.x, e.y, hitFrom); }
  function enemyAdded(e) {
    // Only the first fifteen seconds of this enemy's life carry a descriptor in world frames; the spawn fact is
    // then either applied or recovered by the repair path.
    emit(['ne', e.id, e.dex, r1(e.x), r1(e.y), e.boss ? 1 : 0, e.shiny ? 1 : 0, Math.ceil(e.maxHp), r2(e.dmg), e.behavior]);
  }
  function enemyGone(e, died) { emit([died ? 'ed' : 'eg', e.id]); }
  function enemyShot(p, type) { emit(['es', r1(p.x), r1(p.y), r1(p.vx), r1(p.vy), r2(p.dmg), p.r, p.life, type]); }
  function pickupAdded(o) { emit(['pk', o.id, o.kind, r1(o.x), r1(o.y), o.value]); }
  function pickupGone(id) { emit(['pc', id]); }
  function say(text, secs) { emit(['say', text, secs]); }

  function propBroken(p) {
    if (host) emit(['pb', p.tx, p.ty]);
    else outEv.push(['pb', p.tx, p.ty]);
  }

  /* The host handles collection and reports whether the local player received it. */
  function collected(p, who, allowMagnetPull = true) {
    emit(['pc', p.id]);
    if (p.kind === 'magnet' && allowMagnetPull) emit(['mag']);
    if (p.kind === 'bomb') emit(['bomb', r1(who.x), r1(who.y)]);
    if ((p.kind === 'heal' || p.kind === 'item') && who !== local) {
      const m = mates.get(who.uid);
      if (m) m.q.push(p.kind === 'heal' ? ['heal', 0.3] : ['item', p.value]);
    }
  }

  function shinyCaught(e) { emit(['sh', e.dex]); }

  // Shared level-up flow.

  function levelStart(level) { if (quarantined()) return;
    waiting = new Set([me]);
    for (const m of mates.values()) if (m.connected) waiting.add(m.uid);
    levelSeq++; levelNow = level; levelAt = shownAt = wall();
    // A teammate whose link is down is not waited for; its card is applied when it returns.
    for (const m of mates.values()) if (m.connected && !m.link) waiting.delete(m.uid);
    emit(['lu', level, levelSeq]);
    flushAll();
    openCard(level);
    sendWaiting();
  }

  function nameOf(u) { return u === me ? (G.Social.me?.name || selfName || G.L("ui.e0b8ada702")) : (mates.get(u) || {}).name || '?'; }
  // Names that mean this client in a list of names sent by the host: the profile name and the roster name.
  function selfNames() { return [G.Social.me?.name, selfName].filter(Boolean); }

  function sendWaiting() {
    const names = [...waiting].map(nameOf);
    emit(['lw', names]);
    api.waiting(names, selfNames());
  }

  /* The host records a player's level-up choice. */
  function picked(u) {
    if (!waiting.delete(u)) return;
    if (waiting.size) { sendWaiting(); return; }
    emit(['lr']);
    flushAll();
    resumeCard();
  }

  // Fusion holds only carry the choosing names to the HUD and expire after HOLD_MS: like the level-up card, a
  // hold never pauses the shared simulation, so no player waits for another player's screen.

  function holdNames() { return [...holds].map(nameOf); }

  /* Host: user u starts choosing. */
  function holdOn(u) {
    if (!holds.has(u)) holdAt.set(u, wall());
    holds.add(u);
    emit(['hp', holdNames()]); flushAll();
    api.hold && api.hold(holdNames());
  }

  /* Host: user u finishes choosing or leaves. */
  function holdOff(u) {
    if (!holds.delete(u)) return;
    emit(['hp', holdNames()]); flushAll();
    api.hold && api.hold(holdNames());
  }

  /* Start or finish the local fusion choice. */
  function holdStart() { if (quarantined()) return; if (host) holdOn(me); else { outEv.push(['hs']); flushClient(true); } }
  function holdEnd() { if (quarantined()) return; if (host) holdOff(me); else { outEv.push(['he']); flushClient(true); } }

  /* The local card has been chosen. */
  function localPicked() { if (quarantined()) return;
    shownAt = 0;
    resumeCard();
    if (host) picked(me);
    else { doneSeq = seenSeq; outEv.push(['lp']); flushClient(true); }
  }

  /* Host: finish the run for everyone. One run end, so the local client can grant its solo rewards once. */
  function over(data) {
    if (overSeen) return;
    overSeen = true;
    emit(['ov', data]);
    flushAll();
    end();
  }

  /* Diagnostic view of the reliable stream and of the unsent host queue: which fact kinds are waiting, how many
     packets and bytes they take, and how old the oldest unacknowledged packet is. It reads the queues; it never
     changes them. */
  function kindCounts(events, out = {}) { for (const ev of events) out[ev[0]] = (out[ev[0]] || 0) + 1; return out; }
  function queueDiag() {
    const rows = [];
    for (const [uid, m] of mates) {
      const st = streams.get(uid), pendingEv = [];
      let bytes = 0;
      if (st) for (const p of st.pending) { for (const ev of p.ev) pendingEv.push(ev); bytes += JSON.stringify(p).length; }
      rows.push({ uid, q: m.q.length, qk: kindCounts(m.q), qBytes: JSON.stringify(m.q).length,
        pending: st ? st.pending.length : 0, pk: kindCounts(pendingEv), bytes, rew: st ? st.rew.length : 0 });
    }
    return rows;
  }

  const applicationEntry = fn => (...args) => { if (!quarantined()) return fn(...args); };
  return {
    ANIMS, COLORS, begin, end, leave, tick, players, puppets, xpFactor, scaleRate, scaleHp,
    get megaRunVersion() { return resumeCfg?.megaBinding?.mv; },
    get megaRunPassives() { return megaRunPassives; },
    get terminalPending() { return terminalPending(); },
    checkpoint, creditsReady: () => creditsDone, runKey: () => (resumeCfg && typeof resumeCfg.runKey === 'string' ? resumeCfg.runKey : null), restoreSession, restoreBeforeTap, restorePartner, forgetSession, capDamage, readLocalMegaDelivery, commitLocalMegaDelivery, quarantineLocalMegaDelivery,
    verifyMegaStart, isVerifiedMegaStart, activateMega, megaActivationContext, refreshMegaState,
    renderPose, updateRenderPose,
    interpolate: applicationEntry(interpolate), cancelRestore,
    get restoreTerminal() { return !!deliveryFailure || admission?.phase === 'terminal-failed'; },
    get deliveryQuarantined() { return !!deliveryFailure; },
    get restoreCommitting() { return admission?.phase === 'committing'; },
    // Net admits only packets from the current authenticated run generation. Existing guests
    // send their first run packet after begin(), so no new readiness protocol is needed.
    get hostResuming() { return !!hostResumeState; },
    get hostResumed() { return hostResumed; },
    get lastResumeDrop() { return lastDrop; },
    get lastResumeFinish() { return lastFinish; },
    get resumeDiag() { return { ...resumeDiag }; },
    HOST_RESUME_MS, resumeTick, finishResumedRun, checkpointReward,
    get rewardCheckpointFinal() { return rewardCheckpointFinal; },
    get startPending() { return !!hostResumeState || active && host && wall() - startHoldAt < START_WAIT_MS && [...mates.values()].some(m => m.connected && m.joined !== true); },
    get startWaitingNames() { return active && host ? [...mates.values()].filter(m => m.connected && m.joined !== true).map(m => m.name) : []; },
    get metricsPlaying() { return active && !host && !quarantined() && !hostAway && !stalled && !stateDegradedAt && !cardOpen && !waiting.size && !holds.size && !startMsg && !hostResumeState && G.Game?.state === 'playing'; },
    get levelPending() { return waiting.size > 0; },
    get hostAway() { return hostAway; },
    cast: applicationEntry(cast), hit: applicationEntry(hit), status: applicationEntry(status), hurtShown: applicationEntry(hurtShown),
    enemyAdded: applicationEntry(enemyAdded), enemyGone: applicationEntry(enemyGone), enemyShot: applicationEntry(enemyShot),
    pickupAdded: applicationEntry(pickupAdded), pickupGone: applicationEntry(pickupGone), say: applicationEntry(say),
    propBroken: applicationEntry(propBroken), collected: applicationEntry(collected), shinyCaught: applicationEntry(shinyCaught),
    levelStart, localPicked, over: applicationEntry(over), holdStart, holdEnd,
    /* Host events broadcast to all; guest events go to the host. */
    broadcast(ev) { emit(ev); },
    toHost(ev) { if (!quarantined() && active && !host) { outEv.push(ev[0] === 'mo' && ev.length === 5 ? ev.concat(PAGE_ID) : ev); flushClient(true); } },
    mate(u) { return mates.get(u); },
    unreachable,
    countdown,
    /* Host-collected per-player numbers for the beta-0 results panel (REPORT-DS-13 §4). Damage and kills come from
       the hits the host applies for that guest, downs from the down rounds and revives from the raises that player
       helped with; the level is the replica's and bestMove stays null because the wire carries no move id. */
    mateStats(u) { return mateStatsOf(u); },
    /* Down state for the HUD: remaining window, raise progress, helpers and the raise round. The host reads
       its own model; a guest reads the host's last rvd/rvp report, so the same numbers are available on both
       sides without a second authority. */
    down(uid) {
      const d = downs.get(uid);
      if (d) return { uid, round: d.round, progress: d.progress / REVIVE_MS, helpers: d.helpers.slice(), remainingMS: Math.max(0, DOWN_MS - (wall() - d.at)) };
      const s = seenDown.get(uid);
      if (s) return { uid, round: 0, progress: s.pct, helpers: [], remainingMS: s.remainingMS };
      return downSeen.has(uid) ? { uid, round: 0, progress: 0, helpers: [], remainingMS: null } : null;
    },
    get downPending() { return downs.size > 0 || seenDown.size > 0; },
    /* Stand diagnostics: counters of the self-healing paths and the current choice state. */
    guestStartDiagnostics, retryGuestStart, noteNoStart, guestStep,
    diag() { return Object.assign({ lastAppliedState: lastAppliedState ? { ...lastAppliedState } : null, waiting: [...waiting], holds: [...holds], levelSeq, seenSeq, failureCode, lastAppliedAtMS: lastAppliedAtMS || null, stateSilenceMS: lastAppliedAtMS ? Math.max(0, wall() - lastAppliedAtMS) : null, recoveryLatencyMS, awayShownMS: stateDegradedAt ? Math.max(0, wall() - stateDegradedAt) : 0, streams: [...streams].map(([uid, s]) => ({ uid, tx: s.tx, rx: s.rx, ack: s.ack, pending: s.pending.length, rewards: s.rew.length, oldestUnackedMS: s.pending.length ? Math.max(0, wall() - (s.queuedAt?.[s.pending[0].id] ?? wall())) : 0, ackPending: !!s.ackDirty })), pendingEvents: [...streams.values()].reduce((n, s) => n + s.pending.length, 0), queues: queueDiag() }, diagN); },
    spectate, PICK_MS, FORCE_MS, HOLD_MS, AWAY_MAX_MS, DOWN_MS, REVIVE_MS,
    get mates() { return [...mates.values()]; },
    get members() { return members; },
    get active() { return active; },
    get isHost() { return active && host; },
    /* T025 A1: true when this page must not post a result for the run it just left (the run went on with another leader
       or stopped); the runKey of the last A1 run, for the once-per-run settlement of every member. */
    get a1NoResult() { return a1NoResult; },
    a1EncounterMark, a1EncounterGate, get a1Active() { return a1Run(); },
    a1EndKey() { return a1LastKey && a1Keys.has(a1LastKey) ? a1LastKey : null; },
    a1Diag() { return { ...a1Diag, gate: !!a1Gate, pending: !!a1Pending, run: !!a1RunInfo() }; },
    get boardRunId() { return resumeCfg?.boardRunId || resumeCfg?.megaBinding?.run || null; },
    get local() { return local; }
  };
})();
