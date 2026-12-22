/* Device-local run summaries. Never writes a game save, currency or server state. */
G.RunHistory = (() => {
  if (G.RunHistory) return G.RunHistory;
  const MAX = 10, ENTRY = 8500, STORE = 100000;
  const objects = new WeakMap(), players = new WeakMap(), starts = new WeakMap();
  let seq = 0, wrappedGame = null, preparing = null, identityEpoch = 0;
  // Every Cloud notification fences unknown identity associations, including work not yet issued.
  if (G.Cloud && typeof G.Cloud.on === 'function') G.Cloud.on(() => { identityEpoch++; });
  const text = v => typeof v === 'string' ? v.slice(0, 240) : '';
  function owner() {
    const db = G.DB, s = db && db.save;
    if (!s) return null;
    if (db.guest) return 'guest';
    let accountKey = null;
    try { accountKey = G.Server && typeof G.Server.historyKey === 'function' ? G.Server.historyKey() : null; } catch (e) { /* Identity is not ready. */ }
    if (typeof accountKey === 'string' && /^[a-f0-9]{32}$/.test(accountKey)) return 'cloud:' + accountKey;
    // Signed-in history requires the canonical backend namespace, never save metadata or a legacy UID.
    if (G.Cloud && G.Cloud.signedIn) return null;
    let session = null;
    try { session = JSON.parse(localStorage.getItem('ps.session') || 'null'); } catch (e) { /* Unavailable. */ }
    return 'local:' + encodeURIComponent(typeof session === 'string' ? session : 'poketide-local') + ':' + (Number.isFinite(s.created) ? s.created : 0);
  }
  const key = o => 'pt.history.' + o;
  function prepare() {
    if (!G.Cloud || !G.Cloud.signedIn || !G.Server || typeof G.Server.refresh !== 'function') return Promise.resolve(owner());
    const epoch = identityEpoch;
    if (!preparing || preparing.epoch !== epoch) {
      const attempt = { epoch, promise: null };
      attempt.promise = Promise.resolve().then(() => epoch === identityEpoch ? G.Server.refresh() : null).catch(() => null)
        .then(reply => epoch === identityEpoch && reply !== null ? owner() : null)
        .finally(() => { if (preparing === attempt) preparing = null; });
      preparing = attempt;
    }
    return preparing.promise;
  }
  function clone(v, depth = 0, seen = new Set(), info = {}) {
    if (v == null || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string') { if (v.length > 240) info.truncated = true; return v.slice(0, 240); }
    if (typeof v !== 'object' || depth > 7 || seen.has(v) || (typeof Node !== 'undefined' && v instanceof Node)) { if (depth > 7 || seen.has(v)) info.truncated = true; return undefined; }
    seen.add(v);
    const out = Array.isArray(v) ? [] : Object.create(null);
    const keys = Object.keys(v), cap = Array.isArray(v) ? 48 : 40;
    if (keys.length > cap) info.truncated = true;
    for (const k of keys.slice(0, cap)) {
      if (['__proto__', 'prototype', 'constructor', 'portrait'].includes(k)) continue;
      const d = Object.getOwnPropertyDescriptor(v, k);
      if (!d || !('value' in d)) continue;
      const c = clone(d.value, depth + 1, seen, info);
      if (c !== undefined) out[k] = c;
    }
    seen.delete(v); return out;
  }
  function valid(r) { return !!r && typeof r === 'object' && !Array.isArray(r) && ['time', 'level', 'kills'].every(k => Number.isFinite(r[k]) && r[k] >= 0); }
  const hash = s => { let n = 2166136261; for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619); return (n >>> 0).toString(16); };
  function context(opts) {
    const game = G.Game, p = game && game.player, s = G.DB && G.DB.save;
    const mode = opts && opts.daily ? 'daily' : opts && opts.event ? 'event' : p && p.uid ? 'coop' : game && game.daily ? 'daily' : game && game.event ? 'event' : 'solo';
    return { owner: owner(), mode, region: text(opts && opts.daily && opts.daily.config.region || opts && opts.event && opts.event.region || s && s.regions && s.regions.selected), partner: p && (p.starterDex || p.dex) || s && s.partner || null,
      epoch: identityEpoch, endedAt: null, token: Date.now().toString(36) + '-' + (++seq).toString(36) };
  }
  function observe() {
    const game = G.Game;
    if (!game) return;
    if (wrappedGame !== game && typeof game.startRun === 'function') {
      const start = game.startRun;
      game.startRun = function (...args) { const result = start.apply(this, args); try { if (game.player) { const p = game.player, ctx = context(args[1]); players.set(p, ctx); starts.set(p, prepare().then(o => { if (ctx.epoch === identityEpoch && ctx.owner == null && typeof o === 'string' && o.startsWith('cloud:')) ctx.owner = o; return ctx; })); } } catch (e) { /* History must never break a native start. */ } return result; };
      wrappedGame = game;
    }
    const p = game.player;
    if (p && game.state !== 'over' && !players.has(p)) players.set(p, context());
  }
  function list() {
    const o = owner(); if (!o) return [];
    try {
      const raw = localStorage.getItem(key(o)); if (!raw || raw.length > STORE) return [];
      const data = JSON.parse(raw);
      if (!data || data.v !== 1 || data.owner !== o || !Array.isArray(data.rows) || data.rows.length > MAX) return [];
      const out = [];
      for (const e of data.rows) {
        if (!e || typeof e.id !== 'string' || e.id.length > 100 || !Number.isFinite(e.at) || !valid(e.r) || !['solo', 'daily', 'event', 'coop', 'unknown'].includes(e.mode)) return [];
        if (JSON.stringify(e).length > ENTRY) return [];
        const safe = clone(e); if (!safe || !valid(safe.r)) return [];
        // Envelope identity survives the generic object-key cap on restored results.
        safe.r.historyId = e.id; out.push(safe);
      }
      return out;
    } catch (e) { return []; }
  }
  function record(r, frozenContext = null, captureInfo = null) {
    try {
      if (!valid(r)) return false;
      const o = owner(); if (!o) return false;
      let meta = objects.get(r);
      const p = G.Game && G.Game.player;
      if (!meta) {
        const observed = frozenContext || p && players.get(p);
        meta = observed ? { ...observed } : { ...context(), mode: text(r.mode) || 'unknown' };
        meta.endedAt = Number.isFinite(r.endedAt) ? r.endedAt : Date.now();
        const explicit = text(r.runId || r.id);
        // Context token is stable across fresh result objects for the same live player.
        meta.id = explicit ? 'id:' + explicit.slice(0, 90) : 'h:' + hash([Number.isFinite(r.endedAt) ? '' : meta.token, meta.endedAt, r.time, r.level, r.kills, meta.region].join('|'));
        if (typeof r.historyId === 'string' && /^(id:|h:)[\s\S]{1,90}$/.test(r.historyId)) meta.id = r.historyId;
        if (observed && observed.id) meta.id = observed.id;
        if (observed) { observed.id = meta.id; observed.endedAt = meta.endedAt; }
        objects.set(r, meta);
      }
      if (meta.owner !== o) return false;
      const rows = list(); if (rows.some(e => e.id === meta.id)) return false;
      const info = { truncated: !!(captureInfo && captureInfo.truncated) }, safe = clone(r, 0, new Set(), info); if (!valid(safe)) return false;
      // Persist the receipt identity with the snapshot so a restored copy can deduplicate.
      safe.historyId = meta.id;
      let entry = { id: meta.id, at: meta.endedAt, mode: ['solo', 'daily', 'event', 'coop'].includes(meta.mode) ? meta.mode : 'unknown', region: meta.region, partner: Number.isInteger(meta.partner) ? meta.partner : null, r: safe, truncated: !!info.truncated };
      // UTF-16 storage uses up to two bytes per code unit; ten entries stay below 200 KiB.
      if (JSON.stringify(entry).length > ENTRY) {
        entry.truncated = true;
        for (const a of ['caught', 'moves']) if (Array.isArray(safe[a])) safe[a] = safe[a].slice(0, 12);
        if (safe.stats && Array.isArray(safe.stats.moves)) safe.stats.moves = safe.stats.moves.slice(0, 16);
        for (const k of ['eco', 'mastery', 'breakdown']) { if (JSON.stringify(entry).length <= ENTRY) break; delete safe[k]; }
      }
      if (JSON.stringify(entry).length > ENTRY) {
        entry = { ...entry, r: { time: safe.time, level: safe.level, kills: safe.kills, dead: safe.dead, coins: safe.coins, t1: safe.t1, t10: safe.t10, runId: safe.runId, endedAt: safe.endedAt }, truncated: true };
      }
      // Every clipping path must retain a receipt, including the minimal replacement.
      entry.r.historyId = meta.id;
      const data = { v: 1, owner: o, rows: [entry, ...rows].slice(0, MAX) }, encoded = JSON.stringify(data);
      if (encoded.length > STORE) return false;
      localStorage.setItem(key(o), encoded); return true;
    } catch (e) { return false; }
  }
  const original = G.RunUI && G.RunUI.showOver;
  if (original) G.RunUI.showOver = function (r, ...args) {
    if (!record(r) && G.Cloud && G.Cloud.signedIn && !owner()) {
      // Refresh only on the result action; never delay the native end screen or reuse another player's context.
      try {
        const p = G.Game && G.Game.player, ctx = p && players.get(p), epoch = identityEpoch, info = {}, snapshot = clone(r, 0, new Set(), info);
        if (ctx && valid(snapshot)) Promise.resolve(starts.get(p))
          .then(() => epoch === identityEpoch ? prepare() : null)
          .then(o => { if (epoch === identityEpoch && o && ctx.owner === o) record(snapshot, ctx, info); }).catch(() => {});
      } catch (e) { /* Optional history capture must never block the native result. */ }
    }
    return original.call(this, r, ...args);
  };
  if (typeof setInterval === 'function') setInterval(() => { try { observe(); } catch (e) { /* Optional metadata only. */ } }, 50);
  return { list, record, observe, owner, prepare, limits: { entries: MAX, entryCodeUnits: ENTRY, totalCodeUnits: STORE } };
})();
