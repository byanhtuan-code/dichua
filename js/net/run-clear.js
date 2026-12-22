G.RunClearNet = (() => {
  const prefix = 'pt.run-clear.proof.v3:';
  const authKey = 'pt.run-clear.proof.auth';
  const accountKey = 'pt.run-clear.proof.account';
  const linkKey = 'pt.link.done';
  const tabKey = 'pt.run-clear.proof.tab';
  const expiryMargin = 60000;
  const records = new Map();
  const snapshots = new WeakMap();
  const phases = ['opening', 'open', 'boss-sent', 'boss-ok', 'clear-sent', 'done', 'dead'];
  const terminal = new Set(['ended', 'expired', 'settled', 'already-settled', 'identity', 'no-run', 'session', 'active-session', 'open-used', 'no-nick', 'bad-body']);
  const hex = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
  const token = value => typeof value === 'string' && /^[A-Za-z0-9_-]{10,40}$/.test(value);
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const validResult = value => value === null || (value?.op === 'end' && ['lost', 'quit'].includes(value.outcome)) ||
    (value?.op === 'clear' && count(value.time_s) && count(value.kills));
  const enabled = () => G.Cloud?.runClearProof === true;
  let active, sessionId, tabId, reconnectMaxRunMs, running, timer, wake = 0, delay = 5000;
  let identityEpoch = 0, bindingEpoch, identity, lastConfirmed, sharedAccount, trustServer = true;
  let reconnect = false, reconnectEnabled = false;

  const key = record => prefix + record.openId;
  const oldest = () => [...records.values()].sort((left, right) =>
    Number(!!(right.runId || right.openAttemptAt)) - Number(!!(left.runId || left.openAttemptAt)) ||
    left.ts - right.ts || left.openId.localeCompare(right.openId))[0];
  function getTabId() {
    if (tabId || !globalThis.crypto?.randomUUID) return tabId;
    tabId = crypto.randomUUID();
    try {
      const previous = sessionStorage.getItem(tabKey);
      if (globalThis.performance?.getEntriesByType?.('navigation')[0]?.type === 'reload' && token(previous)) tabId = previous;
      sessionStorage.setItem(tabKey, tabId);
    } catch {}
    return tabId;
  }
  function pastLifetime(record) {
    const maximum = G.Cloud?.runClearMaxRunMs ?? reconnectMaxRunMs;
    const lastPossibleOpen = Math.max(record.ts, record.openAttemptAt || 0, record.openAckAt || 0, record.heartbeatAt || 0);
    return count(maximum) && maximum > 0 && Date.now() - lastPossibleOpen > maximum + expiryMargin;
  }
  function current(record) {
    try { return localStorage.getItem(key(record)) === (snapshots.get(record) ?? null); } catch { return false; }
  }
  function save(record) {
    if (!current(record)) return false;
    const value = JSON.stringify(record);
    try { localStorage.setItem(key(record), value); } catch { return false; }
    snapshots.set(record, value);
    return true;
  }
  function load() {
    const durable = new Map();
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const name = localStorage.key(index);
        if (!name?.startsWith(prefix)) continue;
        const value = localStorage.getItem(name);
        let record;
        try { record = JSON.parse(value); } catch { continue; }
        if (token(record?.openId) && key(record) === name && token(record.sessionId) && phases.includes(record.phase) &&
          (record.phase === 'opening' || ['dead', 'done'].includes(record.phase) || hex(record.runId)) &&
          count(record.ts) && validResult(record.result) && (record.phase !== 'clear-sent' || record.result?.op === 'clear')) {
          const previous = records.get(record.openId);
          if (previous && snapshots.get(previous) === value) record = previous;
          if (record !== previous && active?.record === previous && previous) active = null;
          snapshots.set(record, value);
          durable.set(record.openId, record);
        }
      }
    } catch { return false; }
    for (const record of records.values()) {
      if (!durable.has(record.openId)) {
        if (active?.record === record) active = null;
        records.delete(record.openId);
      }
    }
    for (const record of durable.values()) {
      records.set(record.openId, record);
    }
    return true;
  }
  function finish(record, phase) {
    if (!current(record)) return false;
    record.phase = phase;
    if (!save(record)) return false;
    try { localStorage.removeItem(key(record)); } catch {}
    records.delete(record.openId);
    if (active?.record === record) active = null;
    return true;
  }
  function syncBinding() {
    let epoch;
    try {
      epoch = JSON.stringify([localStorage.getItem(authKey), localStorage.getItem(linkKey)]);
      const confirmed = JSON.parse(localStorage.getItem(accountKey));
      sharedAccount = confirmed?.epoch === epoch ? confirmed.account : null;
    } catch { return false; }
    if (bindingEpoch !== undefined && epoch !== bindingEpoch) {
      identityEpoch++;
      identity = lastConfirmed = null;
      trustServer = false;
    }
    bindingEpoch = epoch;
    return true;
  }
  function depart() {
    try {
      syncBinding();
      localStorage.setItem(authKey, crypto.randomUUID());
      if (syncBinding()) return true;
    } catch {}
    identityEpoch++;
    identity = lastConfirmed = null;
    trustServer = false;
    for (const record of records.values()) if (!record.owner) finish(record, 'dead');
    return false;
  }
  function confirm(account) {
    const previous = lastConfirmed || sharedAccount;
    if (previous && previous !== account && !depart()) return false;
    const epoch = bindingEpoch;
    if (sharedAccount !== account) {
      try { localStorage.setItem(accountKey, JSON.stringify({ epoch, account })); } catch { return false; }
    }
    if (!syncBinding() || bindingEpoch !== epoch) return false;
    identity = lastConfirmed = account;
    return true;
  }
  const canBind = record => record.sessionId === sessionId && record.bindingEpoch === bindingEpoch;
  async function api(path, options) {
    try { return await G.Cloud.api(path, options); } catch { return null; }
  }
  async function owner() {
    const cached = (trustServer && G.Server?.historyKey?.()) || identity;
    if (hex(cached)) return cached;
    const epoch = identityEpoch;
    const reply = await api('/api/me');
    if (epoch !== identityEpoch) return null;
    if (reply?.status === 401 || (reply?.status === 200 && reply.body?.signedIn === false)) return false;
    if (reply?.status === 200 && hex(reply.body?.historyKey)) return reply.body.historyKey;
    return null;
  }
  async function step(record) {
    if (!syncBinding() || !current(record)) return false;
    if (['done', 'dead'].includes(record.phase)) return finish(record, record.phase);
    if (!record.owner && record.bindingEpoch !== bindingEpoch) return finish(record, 'dead');
    const pending = active || [...records.values()].some(item => item.result);
    const originalDocument = sessionId && record.sessionId === sessionId;
    // A recorded win is resent by its own tab, or by any document once both its owner and server runId are recorded; the owner is re-verified below.
    const recoverableWin = record.result?.op === 'clear' && ((hex(record.owner) && hex(record.runId)) || (record.tabId === getTabId() && !!tabId));
    if ((!originalDocument && !recoverableWin) || (active?.record !== record && !record.result)) {
      if (pastLifetime(record)) return finish(record, 'dead');
      return pending ? false : null;
    }
    if (!pending) return null;
    if (!record.owner && !canBind(record)) return finish(record, 'dead');
    if (active?.record === record && !record.result && !record.pauseInFlight && record.paused === record.pauseAck &&
        ((record.phase === 'open' && !record.bossQueued) || record.phase === 'boss-ok')) return null;
    const epoch = identityEpoch;
    const account = await owner();
    if (!syncBinding() || epoch !== identityEpoch || account === null || !current(record)) return false;
    if (account === false) {
      depart();
      return record.owner ? null : finish(record, 'dead');
    }
    if (!confirm(account)) return false;
    if (!record.owner && !canBind(record)) return finish(record, 'dead');
    if (record.owner && record.owner !== account) return finish(record, 'dead');
    record.owner = account;

    const ids = { sessionId: record.sessionId, runId: record.runId };
    let op, body = ids;
    if (record.phase === 'opening') {
      if (!load() || oldest() !== record) return false;
      op = 'open';
      record.openAttemptAt = Date.now();
      body = { sessionId: record.sessionId, openId: record.openId, owner: record.owner, region: record.region, hard: false };
    } else if (record.result?.op === 'end') {
      op = 'end';
      body = { ...ids, outcome: record.result.outcome };
    } else if (record.pauseInFlight || record.paused !== record.pauseAck) {
      op = record.paused ? 'pause' : 'resume';
      record.pauseInFlight = true;
    } else if (record.paused) {
      return null;
    } else if (record.phase === 'boss-sent' || (record.phase === 'open' && record.bossQueued)) {
      op = 'boss';
      record.phase = 'boss-sent';
    } else if (record.phase === 'clear-sent' || (record.phase === 'boss-ok' && record.result?.op === 'clear')) {
      op = 'clear';
      record.phase = 'clear-sent';
      body = { ...ids, time_s: record.result.time_s, kills: record.result.kills };
    } else {
      return save(record) ? null : false;
    }
    if (!save(record)) return false;
    const sentEpoch = identityEpoch;
    const reply = await api('/api/run-clear/' + op, { method: 'POST', body: JSON.stringify(body), keepalive: op === 'clear' || op === 'end' });
    if (!current(record)) return false;
    if (reply?.status !== 200 || reply.body?.ok !== true) {
      if (terminal.has(reply?.body?.error)) return finish(record, 'dead');
      if (reply?.status === 401) {
        if (reply.body?.error === 'signed-out' && syncBinding() && sentEpoch === identityEpoch) depart();
        else identity = null;
      }
      return reply?.body?.error === 'disabled' ? null : false;
    }
    if (op === 'open') {
      if (!hex(reply.body.runId)) return false;
      record.runId = reply.body.runId;
      record.openAckAt = Date.now();
      record.phase = 'open';
    } else if (op === 'boss') record.phase = 'boss-ok';
    else if (op === 'pause' || op === 'resume') {
      if (reply.body.paused !== (op === 'pause')) return false;
      record.pauseAck = op === 'pause';
      record.pauseInFlight = false;
    } else if (op === 'end' || reply.body.runId === record.runId) return finish(record, 'done');
    else return false;
    return save(record);
  }
  async function pump() {
    if (G.Cloud?.runClearProof === false || (!enabled() && !reconnectEnabled && !reconnect)) return null;
    if (!load() || !syncBinding()) return false;
    if (!records.size) return null;
    if (!enabled() && !reconnectEnabled) {
      const reply = await api('/api/config');
      if (reply?.status !== 200) return false;
      reconnect = reconnectEnabled = reply.body?.runClearProof === true;
      if (!reconnectEnabled) return null;
      reconnectMaxRunMs = reply.body.runClearMaxRunMs;
    }
    while ((enabled() || reconnectEnabled) && G.Cloud?.runClearProof !== false && records.size) {
      const advanced = await step(oldest());
      if (advanced !== true) return advanced;
      if (!load()) return false;
    }
    return null;
  }
  function retry() {
    wake++;
    if (timer != null) { clearTimeout(timer); timer = null; }
    if (running) return running;
    let ticket;
    running = Promise.resolve().then(() => { ticket = wake; return pump(); }).catch(() => false).then(blocked => {
      running = null;
      if (ticket !== wake) return retry();
      if (blocked !== false) delay = 5000;
      if (blocked === false) {
        timer = setTimeout(() => { timer = null; return retry(); }, delay);
        delay = Math.min(delay * 2, 30000);
      }
    });
    return running;
  }
  function forRun(epoch) {
    return active?.epoch === epoch && active.record.phase !== 'dead' && records.has(active.record.openId) ? active.record : null;
  }
  function start({ epoch, ordinary, region }) {
    if (active) end(active.epoch, {});
    if (!ordinary || !enabled() || G.Cloud.signedIn !== true || G.Cloud.regionFinalMark !== true ||
        G.BOSS_FINAL?.on !== true || !G.BOSS_FINAL.regions.includes(region) || !G.BOSS_FINAL.bosses[region] || !globalThis.crypto?.randomUUID) return;
    if (!load() || !syncBinding()) return;
    sessionId ||= crypto.randomUUID();
    const ts = [...records.values()].reduce((next, record) => Math.max(next, record.ts + 1), Date.now());
    const known = trustServer && G.Server?.historyKey?.();
    if (hex(known) && !confirm(known)) return;
    const record = { runId: null, openId: crypto.randomUUID(), sessionId, tabId: getTabId(), phase: 'opening', ts, region, bindingEpoch,
      owner: lastConfirmed || null, bossQueued: false, paused: false, pauseAck: false,
      pauseInFlight: false, result: null };
    active = { epoch, record };
    records.set(record.openId, record);
    save(record);
    return retry();
  }
  function boss(epoch) {
    const record = forRun(epoch);
    if (!record || record.bossQueued) return;
    record.bossQueued = true;
    record.paused = false;
    save(record);
    return retry();
  }
  function pause(epoch, paused) {
    const record = forRun(epoch);
    if (!record || record.paused === paused) return;
    record.paused = paused;
    save(record);
    return retry();
  }
  function end(epoch, { dead, victory, time, kills }) {
    const record = forRun(epoch);
    if (active?.epoch === epoch) active = null;
    if (!record) return;
    record.paused = false;
    record.result = victory && record.bossQueued
      ? { op: 'clear', time_s: Math.floor(time), kills }
      : { op: 'end', outcome: dead ? 'lost' : 'quit' };
    save(record);
    return retry();
  }
  G.Cloud?.on?.((_status, change) => {
    if (change?.accountSignedOut) {
      if (enabled() || reconnectEnabled || bindingEpoch !== undefined || (load() && records.size)) depart();
    }
    else if (!change?.sameIdentity) { identityEpoch++; identity = null; }
    if (enabled()) return retry();
  });
  G.Server?.listen?.(() => {
    const known = G.Server.historyKey?.();
    if (!enabled() || !hex(known) || known === identity) return;
    if (syncBinding() && trustServer) confirm(known);
    return retry();
  });
  globalThis.addEventListener?.('storage', event => {
    if (!enabled() && !reconnectEnabled) return;
    if (event.key === authKey || event.key === linkKey || event.key === null) {
      syncBinding();
      return retry();
    }
    if (event.key?.startsWith(prefix) && !event.newValue) return retry();
  });
  globalThis.addEventListener?.('online', () => { reconnect = true; identity = null; return retry(); });
  if (enabled()) retry();
  return { start, boss, pause, end };
})();
