/* Co-op board finish (level A): the host tells the server about a finished co-op run once, so the two co-op boards have
   server-checked rows. It is the write side of /api/coop-board/finish (server/coop-board.js); the window only reads the
   boards. The call sits at the end of the host's run and stays best effort: a refusal, a timeout or a missing session
   never changes the run's own result screen, and a guest never calls it. One run is posted once; if the call has to be
   repeated for the same run it reuses the same finishId, so a lost answer is a repeat the server recognises instead of a
   second record. */
G.CoopBoardClient = (() => {
  const ID = /^[a-f0-9]{32}$/;
  const TIMEOUT_MS = 4000;
  // runId -> { finishId, answer }: the id is fixed for the run, and a successful answer is returned without a new call.
  const sent = new Map();
  const pending = new Map();
  const pendingCheckpoints = new Map();
  const REWARD_RETRY_MS = [5000, 15000, 45000, 120000, 300000];
  let retryTimer = null, retrying = false;
  const rewardOwner = () => G.Cloud?.coopRewards === true && G.Cloud.coopRewardOwner;
  const pendingKey = owner => 'pt.coop.reward.finish.' + owner;
  const retryKey = (owner, id) => owner + ':' + id;
  const checkpointKey = owner => 'pt.coop.reward.checkpoint.' + owner;

  const build = () => {
    try {
      if (G.CoopUIProvider && typeof G.CoopUIProvider.clientBuild === 'function') return G.CoopUIProvider.clientBuild();
      return (G.Updater && G.Updater.version) || null;
    } catch (e) { return null; }
  };

  const finishIdOf = () => {
    try { return crypto.randomUUID().replaceAll('-', ''); } catch (e) { return null; }
  };

  async function post(url, body) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : 0;
    try {
      /* The call runs after the host's result screen, at the very end of the run: keepalive lets the request outlive the
         page if the host leaves or closes the tab right then. */
      const r = await fetch(url, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', keepalive: true,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined
      });
      let value = null; try { value = await r.json(); } catch (e) { value = null; }
      return { status: r.status, body: value };
    } catch (e) { return { status: 0, body: null }; }
    finally { if (timer) clearTimeout(timer); }
  }

  /* `roster` is the host's own snapshot taken while the run was live (the wire carries no per-player level, so the
     server re-checks every row against its ceilings). Nothing is sent without a room, a run id and a real roster. */
  async function finish({ room, runId, elapsedMs, roster, partial, result } = {}) {
    if (!ID.test(String(room)) || !ID.test(String(runId))) return { ok: false, status: 0, error: 'no-run' };
    if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) return { ok: false, status: 0, error: 'no-elapsed' };
    if (!Array.isArray(roster) || roster.length < 2 || roster.length > 4) return { ok: false, status: 0, error: 'no-roster' };
    const v = build();
    if (!v) return { ok: false, status: 0, error: 'no-build' };
    const previous = sent.get(runId);
    if (previous && previous.answer && previous.answer.ok) return previous.answer;
    const finishId = (previous && previous.finishId) || (G.Cloud?.coopRewards === true ? runId : finishIdOf());
    if (!finishId) return { ok: false, status: 0, error: 'no-finish-id' };
    sent.set(runId, { finishId, answer: previous ? previous.answer : null });
    // `partial` is the host-loss marker (F-2): it only ever stores the row unranked and is not part of the replay key.
    // `result` ('win' | 'not-win', V2 only) is the host's end-reason claim; the server checks it against its own clock.
    const r = await post('/api/coop-board/finish', { v, p: 1, room, runId, finishId, elapsedMs, roster, ...(partial === true ? { partial: true } : {}),
      ...(result === 'win' || result === 'not-win' ? { result } : {}) });
    const answer = { ok: r.status === 200 || r.status === 201, status: r.status, finishId, body: r.body };
    // A repeat of an accepted run and a conflict are final; anything else may be retried with the same finishId.
    if (answer.ok || r.status === 409 && !(rewardOwner() && r.body?.error === 'version')) sent.set(runId, { finishId, answer });
    return answer;
  }

  function durableEntries(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; }
    catch { return {}; }
  }

  function storeEntry(key, id, input) {
    try {
      const rows = durableEntries(key);
      if (input) rows[id] = input;
      else delete rows[id];
      localStorage.setItem(key, JSON.stringify(rows));
    } catch { /* The page keeps the live retry if local storage is unavailable. */ }
  }

  function scheduleRewardRetry() {
    clearTimeout(retryTimer);
    retryTimer = null;
    const owner = rewardOwner();
    const entries = [...pending.values(), ...pendingCheckpoints.values()].filter(entry => entry.owner === owner);
    if (entries.length && !retrying) retryTimer = setTimeout(() => {
      retryTimer = null;
      void retryRewardFinishes();
    }, Math.max(0, Math.min(...entries.map(entry => entry.nextAt)) - Date.now()));
  }

  function saveRetry(entries, key, id, entry, final) {
    const queued = retryKey(entry.owner, id);
    if (entries.get(queued) !== entry) return;
    if (final || entry.attempt >= REWARD_RETRY_MS.length) {
      entries.delete(queued);
      storeEntry(key, id, null);
    } else {
      entry.nextAt = Date.now() + REWARD_RETRY_MS[entry.attempt++];
      storeEntry(key, id, { input: entry.input, attempt: entry.attempt, nextAt: entry.nextAt });
    }
  }

  function restoreRetries(entries, key, owner) {
    for (const [id, record] of Object.entries(durableEntries(key))) {
      const queued = retryKey(owner, id);
      if (entries.has(queued) || !record) continue;
      // The original queue stored the request directly.
      entries.set(queued, { owner, input: record.input ?? record, attempt: record.attempt ?? 0, nextAt: record.nextAt ?? 0 });
    }
  }

  async function retryRewardFinishes() {
    const owner = rewardOwner();
    if (!owner || retrying) return;
    restoreRetries(pending, pendingKey(owner), owner);
    restoreRetries(pendingCheckpoints, checkpointKey(owner), owner);
    const due = entry => entry.owner === owner && Date.now() >= entry.nextAt;
    retrying = true;
    try {
      await Promise.all(Array.from(pendingCheckpoints.values()).filter(due).map(sendRewardCheckpoint));
      await Promise.all(Array.from(pending.values()).filter(due).map(async entry => {
        const { input, ready } = entry;
        await ready;
        if (rewardOwner() !== owner) return;
        const answer = await finish(input);
        const final = answer.ok || [400, 403, 404, 410, 413, 422].includes(answer.status) ||
          answer.status === 409 && answer.body?.error !== 'version';
        saveRetry(pending, pendingKey(owner), input.runId, entry, final);
        if (answer.ok) G.Cloud.requestCoopRewards();
      }));
    } finally {
      retrying = false;
      scheduleRewardRetry();
    }
  }

  function finishRewardRun(input, ready) {
    const owner = rewardOwner();
    if (!owner || !ID.test(input.runId || '')) return finish(input);
    restoreRetries(pending, pendingKey(owner), owner);
    const queued = retryKey(owner, input.runId);
    if (!pending.has(queued)) {
      pending.set(queued, { input, owner, ready: Promise.resolve(ready).catch(() => null), attempt: 0, nextAt: 0 });
      storeEntry(pendingKey(owner), input.runId, input);
    }
    void retryRewardFinishes();
    return Promise.resolve({ pending: true });
  }

  async function sendRewardCheckpoint(entry) {
    const v = build(), { owner, input } = entry;
    if (rewardOwner() !== owner) return null;
    if (entry.inFlight) return entry.inFlight;
    entry.inFlight = (async () => {
      const answer = v ? await post('/api/coop-board/reward-checkpoint', { v, p: 1, ...input }) : { status: 0 };
      const final = [200, 400, 410, 413].includes(answer.status);
      saveRetry(pendingCheckpoints, checkpointKey(owner), input.runKey, entry, final);
      if (input.final && answer.status === 200) G.Cloud.requestCoopRewards();
      return answer;
    })();
    try { return await entry.inFlight; }
    finally { entry.inFlight = null; }
  }

  function checkpointReward(input) {
    const owner = rewardOwner();
    if (!owner || !ID.test(input.room || '') || !input.runKey || !input.totals) return Promise.resolve(null);
    const entry = { owner, input, attempt: 0, nextAt: 0 };
    if (!input.final) return sendRewardCheckpoint(entry);
    restoreRetries(pendingCheckpoints, checkpointKey(owner), owner);
    const key = retryKey(owner, input.runKey);
    const queued = pendingCheckpoints.get(key);
    if (queued) return queued.inFlight || Promise.resolve(null);
    pendingCheckpoints.set(key, entry);
    storeEntry(checkpointKey(owner), input.runKey, input);
    return sendRewardCheckpoint(entry).finally(scheduleRewardRetry);
  }

  // Test seam only: forget the per-run ids so a fresh run (or a fresh page) starts from a clean map.
  function reset() { sent.clear(); }

  /* Ranked-path liveness (TZ 8.3): a roster member tells the server the run is still being played. The call carries no
     number that is stored — the server keeps its own clock — and it is OFF by default: nothing is sent until the server
     has told this page that the ranked rules are on (setRanked, called by the board view). A refused or lost beat never
     changes the run or the result screen. */
  let ranked = false;
  const setRanked = on => { ranked = on === true; };
  /* The ranked path is on when the board view read it from the server OR when the room config announced it
     (COOP_BOARD_RANKED, mirrored by js/ui/coop-provider.js like relay8hz): a run that never opened the board must
     still report. OFF unless one of the two says on. */
  const beatRanked = () => ranked === true || !!(globalThis.G && G.COOP_CONFIG && G.COOP_CONFIG.boardRanked === true);
  /* How often a run reports. This is the client's sampling rate, not a ranking threshold: the owner's tolerated-gap
     policy (TZ 9.3) decides what the evidence must cover, and the server bounds storage itself (beatMinIntervalMs). */
  const BEAT_EVERY_MS = 5000;

  /* A beat may name the ROOM ONLY: the run identity is the server's (TZ section 3, T1), and the co-op sender never
     learns the directory run id (js/net/coop.js sends { room }), while server/coop-board.js resolves the live run from the
     Directory. A runId that IS given must be a real id: only OMISSION or undefined means "no run id", because those are
     the shapes the sender uses (js/net/coop.js sends { room }). An explicit null is a caller mistake, not an absent value,
     so it is refused here (Review A P2) instead of being silently dropped from the body. The room and build checks are
     unchanged. */
  async function beat({ room, runId } = {}) {
    if (!beatRanked()) return { ok: false, status: 0, error: 'ranked-off' };
    if (!ID.test(String(room))) return { ok: false, status: 0, error: 'no-run' };   // the released code for a bad room
    if (runId !== undefined && !ID.test(String(runId))) return { ok: false, status: 0, error: 'no-run' };
    const v = build();
    if (!v) return { ok: false, status: 0, error: 'no-build' };
    const r = await post('/api/coop-board/beat', { v, p: 1, room, ...(runId === undefined ? {} : { runId }) });
    return { ok: r.status === 200, status: r.status, body: r.body };
  }

  /* Co-op board V2 (owner 17.11): this player's own self-reported build (moves, run items) for its exact named run in the
     room. The host's finish may land a moment later, so a 409 build-run-pending is retried a few times; any other answer
     ends the attempt. Display only: the server never uses it for rank or points. */
  const BUILD_RETRY_MS = [2000, 6000, 15000];
  const buildVersion = () => build();
  async function postBuild({ room, runId, build } = {}, wait = ms => new Promise(r => setTimeout(r, ms))) {
    if (!ID.test(String(room)) || !ID.test(String(runId)) || !build || typeof build !== 'object') return { ok: false, status: 0, error: 'no-build' };
    const v = buildVersion();   // the page build string (`build` is shadowed by the parameter)
    if (!v) return { ok: false, status: 0, error: 'no-build' };
    for (let i = 0; ; i++) {
      const r = await post('/api/coop-board/build', { v, p: 1, room, runId, build });
      const pending = r.status === 409 && r.body && r.body.error === 'build-run-pending';
      if (!pending || i >= BUILD_RETRY_MS.length) return { ok: r.status === 200, status: r.status, body: r.body };
      await wait(BUILD_RETRY_MS[i]);
    }
  }

  return { finish, finishRewardRun, retryRewardFinishes, checkpointReward, beat, postBuild, setRanked, reset, BEAT_EVERY_MS, get size() { return sent.size; }, get ranked() { return beatRanked(); } };
})();
