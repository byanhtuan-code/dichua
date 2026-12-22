/* Optional survival-time ranking storage. Firestore summary documents contain a top50 map per board; individual entry documents support exact all-time ranks. Board IDs encode solo/group mode, daily/weekly/monthly/all-time periods and optional species filters. Solo entries use uid; teams use sorted joined uids. Browser caches retain board reads, best scores and thresholds to avoid redundant traffic. Current-period top50 boards omit lower scores. Calendar periods use Europe/Madrid. Client score storage is not deterministic replay verification. */
G.Ranking = (() => {
  const TZ = 'Europe/Madrid';
  const PERIODS = [['d', G.L("ui.31be0d7b96")], ['w', G.L("ui.490124c091")], ['m', G.L("account.d31edb7b8a")], ['a', G.L("ui.bea29e92ac")]];
  // Periods whose boards store only the top50 entries.
  // Species all-time boards also retain only their top50
  // instead of writing almost every species-specific result.
  const TOP_ONLY = new Set(['d', 'w', 'm', 'p']);
  const TOP = 50;
  // Skip scores shorter than two minutes to reduce low-value writes.
  // Most new players' short attempts would not enter a meaningful top board.
  // Players often die during the first minute; the threshold was one minute before 2026-10-14.
  const MIN_T = 120;
  const TTL = 30 * 60 * 1000;            // Thirty-minute read cache reduces Firestore requests.

  const fbx = () => G.DB.online ? G.DB.fb : null;

  // Periods.

  function madridDate(date) {
    const p = {};
    for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)) p[x.type] = x.value;
    return { y: +p.year, m: +p.month, d: +p.day };
  }

  /* ISO week from a calendar year, month and day. */
  function isoWeek(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return { year: t.getUTCFullYear(), week: Math.ceil(((t - y0) / 86400000 + 1) / 7) };
  }

  const ALL = 'all2';                     // All-time board identifier.
  function periodIds(date = new Date()) {
    const { y, m, d } = madridDate(date);
    const w = isoWeek(y, m, d);
    const p2 = n => String(n).padStart(2, '0');
    return { d: 'd' + y + p2(m) + p2(d), w: 'w' + w.year + '-' + p2(w.week), m: 'm' + y + p2(m), y: 'y' + y, a: ALL };
  }

  /* Weekly and monthly board IDs have a version suffix after the Judgment-era reset. Keep periodIds unchanged because missions also use it. */
  function boardIds(date) {
    const p = periodIds(date);
    return Object.assign({}, p, { w: p.w + 'j', m: p.m + 'j' });
  }

  /* Species filtering exists only on all-time boards. */
  function board(mode, period, dex) {
    return mode + '_' + boardIds()[period] + (dex && period === 'a' ? '_p' + dex : '');
  }

  const col = b => fbx().fs.collection('lb').doc(b).collection('e');
  const sumRef = b => fbx().fs.collection('lbs').doc(b);

  // Browser ranking cache.

  const mem = new Map();                 // Key -> { at, v }.
  // Exact ranks outside the top50 use aggregate reads per1000higher scores.
  // Cache them for six hours and refresh earlier after a new best.
  const RANK_TTL = 6 * 3600 * 1000;
  const ttlOf = k => (k.startsWith('r:') ? RANK_TTL : TTL);
  function cacheGet(k) {
    let c = mem.get(k);
    if (!c) { try { c = JSON.parse(localStorage.getItem('ps.rk.c.' + k) || 'null'); } catch (e) { c = null; } if (c) mem.set(k, c); }
    return c && Date.now() - c.at < ttlOf(k) ? c.v : undefined;
  }
  function cacheSet(k, v) {
    const c = { at: Date.now(), v };
    mem.set(k, c);
    try { localStorage.setItem('ps.rk.c.' + k, JSON.stringify(c)); } catch (e) { /* Full. */ }
  }
  /* Remove expired cache entries to bound browser storage. */
  function cachePrune() {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith('ps.rk.c.')) continue;
        const c = JSON.parse(localStorage.getItem(k) || 'null');
        if (!c || Date.now() - c.at > ttlOf(k.slice(8))) localStorage.removeItem(k);
      }
    } catch (e) { /* Ignored. */ }
  }
  cachePrune();

  // Remember personal bests per board to avoid reads before writes.
  // A versioned cache key invalidates earlier removed score records
  // so corrected personal scores can be submitted again.
  const bestKey = () => 'ps.rk.best2.' + (fbx() ? fbx().uid : '');
  function bests() { try { return JSON.parse(localStorage.getItem(bestKey()) || '{}'); } catch (e) { return {}; } }
  function saveBests(b) {
    // Retain current-period boards and all-time boards only.
    const cur = Object.values(boardIds());
    for (const k of Object.keys(b)) if (!cur.some(p => k.split(':')[0].split('_')[1] === p)) delete b[k];
    try { localStorage.setItem(bestKey(), JSON.stringify(b)); } catch (e) { /* Full. */ }
  }

  // Threshold for each leaderboard.
  /* Cache the lowest score in a full top50 board. Since that threshold can only increase, scores below a cached threshold cannot enter and need no summary read. */
  const THR = 'ps.rk.thr';
  function thresholds() { try { return JSON.parse(localStorage.getItem(THR) || '{}'); } catch (e) { return {}; } }
  function noteTop(b, top) {
    const vals = Object.values(top || {});
    if (vals.length < TOP) return;
    const low = Math.min(...vals.map(v => v.t));
    const t = thresholds();
    if ((t[b] || 0) >= low) return;
    t[b] = low;
    // Keep thresholds only for current periods and all-time boards.
    const cur = Object.values(boardIds());
    for (const k of Object.keys(t)) if (!cur.some(p => k.split('_')[1] === p)) delete t[k];
    try { localStorage.setItem(THR, JSON.stringify(t)); } catch (e) { /* Full. */ }
  }

  // Saving.

  const rowOf = (id, v) => ({ id, t: v.t, uids: v.uids || [], names: v.names || [], dex: v.dex || [], shiny: v.shiny || [], lv: v.lv, kills: v.kills });
  const sorted = top => Object.entries(top || {}).map(([id, v]) => rowOf(id, v)).sort((a, b) => b.t - a.t);
  const now = () => firebase.firestore.FieldValue.serverTimestamp();

  // Score integrity checks.

  /* Record a server timestamp once at the session's first run, after the previous submission finishes. It provides an elapsed-time bound for score rules but does not validate the simulated run. */
  let busy = Promise.resolve(), runMarked = '';
  function runStarted(mode) {
    const fb = fbx();
    if (!fb || runMarked === fb.uid) return;
    runMarked = fb.uid;
    const go = n => fb.fs.collection('runs').doc(fb.uid).set({ startedAt: now(), mode })
      .catch(e => {
        console.warn('[Ranking] initialization:', e.code || e.message);
        if (n < 2) setTimeout(() => go(n + 1), 15000); else runMarked = '';
      });
    busy.then(() => go(0));
  }
  /* Track an upload so the next run can wait for it to finish. */
  function track(p) { busy = p.catch(() => {}); return p; }

  /* Save to every improved leaderboard and return the improved periods. */
  async function store(boards, id, entry) {
    const fb = fbx();
    const better = [];
    const known = bests();
    await Promise.all(boards.map(async ([b, period]) => {
      const key = b + ':' + id;
      try {
        const topOnly = TOP_ONLY.has(period);
        // Scores below the cached fiftieth-place threshold need no board access
        // for current-period or species top50 boards.
        const thr = thresholds()[b] || 0;
        if (topOnly && thr && entry.t <= thr) return;
        // Check an unknown all-time personal best with a single read.
        // Other periods expose the relevant state through their summary
        // within the transaction below.
        if (known[key] === undefined && !topOnly) {
          const old = await col(b).doc(id).get();
          known[key] = old.exists ? old.data().t : 0;
        }
        if ((known[key] || 0) >= entry.t) return;
        const data = Object.assign({}, entry, { at: firebase.firestore.FieldValue.serverTimestamp() });
        // Do not update a full summary when the score misses its top50.
        // Daily, weekly and monthly entries are not saved either.
        const cached = cacheGet('s:' + b);
        if (thr && entry.t <= thr && !(cached && id in cached)) {
          if (!topOnly) await col(b).doc(id).set(data);
          else { known[key] = entry.t; return; }
        } else {
          let entered = true;
          let newTop = null;
          await fb.fs.runTransaction(async tx => {
            const s = await tx.get(sumRef(b));
            const top = Object.assign({}, s.exists ? s.data().top : {});
            // Omit shiny metadata if none is present, reducing summary size.
            const mine = { t: entry.t, uids: entry.uids, names: entry.names, dex: entry.dex, lv: entry.lv, kills: entry.kills };
            if (entry.shiny.some(Boolean)) mine.shiny = entry.shiny;
            let ev = '';
            // Another device already stored a better score; nothing to write.
            if (id in top && top[id].t >= entry.t) { entered = false; newTop = top; return; }
            if (!(id in top) && Object.keys(top).length >= TOP) {
              const low = sorted(top).pop();
              if (low.t >= entry.t) {                                // Outside the top entries.
                if (!topOnly) tx.set(col(b).doc(id), data);
                entered = false; newTop = top; return;
              }
              ev = low.id; delete top[ev];
            }
            tx.set(col(b).doc(id), data);
            top[id] = mine;
            tx.set(sumRef(b), { top, me: id, ev });
            newTop = top;
          });
          if (newTop) { cacheSet('s:' + b, newTop); noteTop(b, newTop); }
          if (topOnly && !entered) { known[key] = entry.t; return; }
        }
        known[key] = entry.t;
        if (b.startsWith('g_')) known[b + ':*'] = Math.max(known[b + ':*'] || 0, entry.t);
        mem.delete('r:' + b); try { localStorage.removeItem('ps.rk.c.r:' + b); } catch (e) { /* Ignored. */ }
        if (period && period !== 'p' && !better.includes(period)) better.push(period);
      } catch (e) { console.warn('[Ranking] could not save to', b, e.code || e.message); }
    }));
    saveBests(known);
    return better;
  }

  function announce(better) {
    if (!better.length) return;
    const names = { d: G.L("ui.5aebe3835d"), w: G.L("account.face16a44a"), m: G.L("account.d64a3e0896"), a: G.L("account.be3fc0f0cf") };
    const best = PERIODS.map(p => p[0]).filter(p => better.includes(p)).pop();
    G.UI.toast(G.L('ranking.newBest', names[best]), 3400);
  }

  function submitSolo(r) { return track(submitSoloNow(r)); }
  async function submitSoloNow(r) {
    const fb = fbx();
    if (!fb || !G.Social.me || r.t < MIN_T) return [];
    const ids = boardIds();
    const entry = { t: r.t, uids: [fb.uid], names: [G.Social.me.name], dex: [r.dex], shiny: [!!r.shiny], lv: r.lv, kills: r.kills };
    const boards = PERIODS.map(([p]) => ['s_' + ids[p], p]);
    boards.push(['s_' + ALL + '_p' + r.dex, 'p']);
    const better = await store(boards, fb.uid, entry);
    announce(better);
    return better;
  }

  /* The host submits the full team's group result. */
  function submitGroup(r) { return track(submitGroupNow(r)); }
  async function submitGroupNow(r) {
    const fb = fbx();
    if (!fb || r.t < MIN_T || !r.members || r.members.length < 2) return [];
    const ms = r.members.slice().sort((a, b) => (a.uid < b.uid ? -1 : 1));
    const id = ms.map(m => m.uid).join('_');
    const entry = { t: r.t, uids: ms.map(m => m.uid), names: ms.map(m => m.name), dex: ms.map(m => m.dex),
                    shiny: ms.map(m => !!m.shiny), lv: r.lv, kills: r.kills };
    const ids = boardIds();
    const boards = PERIODS.map(([p]) => ['g_' + ids[p], p]);
    for (const d of new Set(entry.dex)) boards.push(['g_' + ALL + '_p' + d, 'p']);
    const better = await store(boards, id, entry);
    announce(better);
    return better;
  }

  // Reading.

  /* Read a board's top50 using one request or its recent cache. */
  const inflight = new Map();             // Leaderboard -> pending read shared by the entry list and user position.
  async function summary(b) {
    const c = cacheGet('s:' + b);
    if (c !== undefined) return c;
    if (!inflight.has(b)) {
      inflight.set(b, sumRef(b).get().then(s => {
        const top = s.exists ? (s.data().top || {}) : {};
        cacheSet('s:' + b, top);
        noteTop(b, top);
        return top;
      }).finally(() => inflight.delete(b)));
    }
    return inflight.get(b);
  }

  /* Return a board's best scores; friendsOnly restricts results to the player and friends. */
  async function top(mode, period, dex, friendsOnly) {
    const fb = fbx();
    if (!fb) return [];
    const b = board(mode, period, dex);
    const rows = sorted(await summary(b));
    if (!friendsOnly) return rows.slice(0, TOP);
    const circle = [fb.uid, ...G.Social.friends.filter(f => f.status === 'ok').map(f => f.uid)].slice(0, 30);
    const inTop = rows.filter(r => r.uids.some(u => circle.includes(u)));
    // Current-period and species boards do not store entries outside their top50.
    if (TOP_ONLY.has(period) || dex) return inTop;
    // Fetch friends absent from the summary separately and cache them for30minutes.
    const ck = 'f:' + b + ':' + circle.slice().sort().join(',');
    let extra = cacheGet(ck);
    if (extra === undefined) {
      if (mode === 's') {
        const missing = circle.filter(u => !inTop.some(r => r.id === u));
        const docs = await Promise.all(missing.map(u => col(b).doc(u).get().catch(() => null)));
        extra = docs.filter(d => d && d.exists).map(d => rowOf(d.id, d.data()));
      } else {
        const s = await col(b).where('uids', 'array-contains-any', circle).get();
        extra = s.docs.map(d => rowOf(d.id, d.data()));
      }
      cacheSet(ck, extra);
    }
    const all = new Map();
    for (const r of [...inTop, ...extra]) all.set(r.id, r);
    return [...all.values()].sort((a, c) => c.t - a.t).slice(0, TOP);
  }

  /* Current user's position, including outside the top entries. Returns { pos, t, row } or null. */
  async function myRank(mode, period, dex) {
    const fb = fbx();
    if (!fb) return null;
    const b = board(mode, period, dex);
    // A top50 position is already known from the summary.
    const rows = sorted(await summary(b));
    const i = rows.findIndex(r => r.uids.includes(fb.uid));
    if (i >= 0) return { pos: i + 1, t: rows[i].t, row: rows[i] };
    if (TOP_ONLY.has(period) || dex) return { out: true };
    const ck = 'r:' + b;
    const c = cacheGet(ck);
    if (c !== undefined) return c;
    // Skip a read when the browser already knows no entry exists.
    const kb = bests(), mk = b + ':' + (mode === 's' ? fb.uid : '*');
    if (kb[mk] === 0) { cacheSet(ck, null); return null; }
    let mine = null;
    if (mode === 's') {
      const d = await col(b).doc(fb.uid).get();
      if (d.exists) mine = rowOf(d.id, d.data());
    } else {
      const s = await col(b).where('uids', 'array-contains', fb.uid).get();
      for (const d of s.docs) { const r = rowOf(d.id, d.data()); if (!mine || r.t > mine.t) mine = r; }
    }
    kb[mk] = mine ? mine.t : 0;
    saveBests(kb);
    let res = null;
    if (mine) res = { pos: (await countAbove(b, mine.t)) + 1, t: mine.t, row: mine };
    cacheSet(ck, res);
    return res;
  }

  /* Use the aggregation REST API to count higher scores when the compat SDK lacks count(). This avoids reading every entry and is only needed outside the top50. */
  async function countAbove(b, t) {
    const fb = fbx();
    const cfg = G.FIREBASE_CONFIG;
    const base = fb.emulator ? 'http://127.0.0.1:8080/v1' : 'https://firestore.googleapis.com/v1';
    const url = `${base}/projects/${cfg.projectId}/databases/(default)/documents/lb/${encodeURIComponent(b)}:runAggregationQuery`;
    const token = await fb.auth.currentUser.getIdToken();
    const body = { structuredAggregationQuery: {
      structuredQuery: { from: [{ collectionId: 'e' }],
        where: { fieldFilter: { field: { fieldPath: 't' }, op: 'GREATER_THAN', value: { integerValue: String(t) } } } },
      aggregations: [{ alias: 'n', count: {} }] } };
    try {
      const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      const n = j && j[0] && j[0].result && j[0].result.aggregateFields && j[0].result.aggregateFields.n;
      return n ? +n.integerValue : 0;
    } catch (e) {
      console.warn('[Ranking] position:', e.message);
      return 0;
    }
  }

  /* Remove known summary rows when deleting an account. */
  async function removeMine() {
    const fb = fbx();
    if (!fb) return;
    const ids = boardIds();
    const boards = new Set();
    for (const m of ['s', 'g']) for (const [p] of PERIODS) boards.add(m + '_' + ids[p]);
    for (const k of Object.keys(bests())) boards.add(k.split(':')[0]);
    await Promise.all([...boards].map(b => fb.fs.runTransaction(async tx => {
      const s = await tx.get(sumRef(b));
      if (!s.exists) return;
      const top = s.data().top || {};
      for (const [id, v] of Object.entries(top)) {
        if (!(v.uids || []).includes(fb.uid)) continue;
        // Remove one row per write, as required by the rules.
        const next = Object.assign({}, top); delete next[id];
        tx.set(sumRef(b), { top: next, me: '', ev: id });
        return;
      }
    }).catch(() => {})));
    try { localStorage.removeItem(bestKey()); } catch (e) { /* Ignored. */ }
  }

  // Reports and moderation.

  /* Report a suspicious score at most once per player and score; return whether sent. */
  const repKey = () => 'ps.rk.rep.' + (fbx() ? fbx().uid : '');
  function reported() { try { return new Set(JSON.parse(localStorage.getItem(repKey()) || '[]')); } catch (e) { return new Set(); } }
  async function report(b, row) {
    const fb = fbx();
    if (!fb) return false;
    const key = b + '__' + row.id;
    const done = reported();
    if (!done.has(key)) {
      // The server also prevents duplicate reports from another device.
      await fb.fs.collection('reports').doc(key + '__' + fb.uid)
        .set({ board: b, e: row.id, names: row.names.slice(0, 4), t: row.t | 0, by: fb.uid, at: now() }).catch(() => {});
      done.add(key);
      try { localStorage.setItem(repKey(), JSON.stringify([...done].slice(-300))); } catch (e) { /* Full. */ }
    }
    return true;
  }

  // Moderator account access controls the hidden mod-ui screen.
  const ADMINS = []; // Moderator accounts come from server config; none ship in the public source.
  const isAdmin = () => !!fbx() && ADMINS.includes(fbx().uid);

  /* Admin: group reports by score, most reported first. */
  async function reports() {
    const s = await fbx().fs.collection('reports').orderBy('at', 'desc').limit(400).get();
    const by = new Map();
    for (const d of s.docs) {
      const v = d.data(), k = v.board + '__' + v.e;
      if (!by.has(k)) by.set(k, { board: v.board, e: v.e, names: v.names || [], t: v.t, n: 0, ids: [], at: v.at && v.at.toMillis ? v.at.toMillis() : 0 });
      const g = by.get(k); g.n++; g.ids.push(d.id);
    }
    return [...by.values()].sort((a, b) => b.n - a.n || b.at - a.at);
  }

  /* Admin: retrieve a score's top50 row or null if absent. */
  async function entryInfo(b, e) {
    const top = await summary(b);
    return top[e] ? rowOf(e, top[e]) : null;
  }

  /* Admin: remove both an entry and its top50 row. */
  async function removeEntry(b, e) {
    const fb = fbx();
    await col(b).doc(e).delete().catch(() => {});
    await fb.fs.runTransaction(async tx => {
      const s = await tx.get(sumRef(b));
      const top = Object.assign({}, s.exists ? s.data().top : {});
      if (!(e in top)) return;
      delete top[e];
      tx.set(sumRef(b), { top, me: '', ev: e });
    }).catch(err => console.warn('[Ranking] remove', b, err.code || err.message));
    cacheSet('s:' + b, undefined);
  }

  /* Admin: remove a player or team score from current boards and explicit extra boards. */
  async function removeEverywhere(e, mode, dexes = [], also = null) {
    const ids = boardIds();
    const boards = new Set(PERIODS.map(([p]) => mode + '_' + ids[p]));
    for (const d of dexes) boards.add(mode + '_' + ALL + '_p' + d);
    if (also) boards.add(also);
    await Promise.all([...boards].map(b => removeEntry(b, e)));
  }

  /* Admin: remove scores exceeding maxT from summaries and individual all-time entries. Judgment bounds legal run duration; return affected row and board counts. */
  async function purgeAbove(maxT, onProgress) {
    const fs = fbx().fs;
    const all = await fs.collection('lbs').get();
    let rows = 0, boards = 0, n = 0;
    for (const d of all.docs) {
      n++;
      if (onProgress && n % 50 === 0) onProgress(n, all.size);
      const top = d.data().top || {};
      const bad = Object.keys(top).filter(id => (top[id].t || 0) > maxT);
      if (!bad.length) continue;
      await fs.runTransaction(async tx => {
        const s = await tx.get(d.ref);
        const cur = Object.assign({}, (s.exists && s.data().top) || {});
        const gone = Object.keys(cur).filter(id => (cur[id].t || 0) > maxT);
        if (!gone.length) return;
        for (const id of gone) delete cur[id];
        tx.set(d.ref, { top: cur, me: '', ev: gone[0] });
      });
      await Promise.all(bad.map(id => fs.collection('lb').doc(d.id).collection('e').doc(id).delete().catch(() => {})));
      rows += bad.length; boards++;
      mem.delete('s:' + d.id); try { localStorage.removeItem('ps.rk.c.s:' + d.id); } catch (e) { /* Ignored. */ }
    }
    // Individual all-time scores outside the top50 support exact ranks.
    for (const b of ['s_' + ALL, 'g_' + ALL]) {
      const q = await col(b).where('t', '>', maxT).get();
      await Promise.all(q.docs.map(e => e.ref.delete().catch(() => {})));
      rows += q.size;
    }
    return { rows, boards };
  }

  /* Admin: ban or unban ranking submissions for an account. */
  function setMarked(uid, on) { return fbx().fs.collection('saves').doc(uid).update({ ban: !!on }); }
  /* Admin: remove reviewed reports. */
  function dismiss(ids) { return Promise.all(ids.map(id => fbx().fs.collection('reports').doc(id).delete().catch(() => {}))); }
  /* Admin: list ranking-banned accounts. */
  async function markedAccounts() {
    const s = await fbx().fs.collection('saves').where('ban', '==', true).limit(100).get();
    return s.docs.map(d => { const v = d.data().save || {}; return { uid: d.id, name: v.name || '?', coins: v.coins || 0,
      t1: (v.tickets || {}).t1 || 0, t10: (v.tickets || {}).t10 || 0, owned: Object.keys(v.owned || {}).length }; });
  }

  return { PERIODS, periodIds, board, runStarted, submitSolo, submitGroup, top, myRank, removeMine,
           report, reported, isAdmin, reports, entryInfo, removeEntry, purgeAbove, removeEverywhere, setMarked, dismiss, markedAccounts };
})();
