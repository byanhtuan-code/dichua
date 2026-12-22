/* Client for the 1.2 server: player row, nick, runs, leaderboard, profiles, mail and promo codes (functions/api, server/pt-game.js).
   Only signed-in Google players call it; guests never send a request. Requests happen on actions (menu open, run end, a tap), never on a timer. */
G.RULES_VERSION = 1;
G.ONLINE = { firstSeason: '2026-W43' };
G.Server = (() => {
  let me = null, meAt = 0;
  let identityEpoch = 0, meEpoch = -1, requestId = 0;
  let profileRequest = null;
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => { try { fn(me); } catch (e) { /* Ignored. */ } });

  /* ok: 200 with ok:true; expected refusals arrive as 200 with ok:false and an error code. */
  async function api(path, { method = 'GET', body } = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      let j = null; try { j = await r.json(); } catch (e) { j = null; }
      return { status: r.status, body: j, ok: r.status === 200 && !!j && j.ok !== false };
    } catch (e) { return { status: 0, body: null, ok: false }; }
    finally { clearTimeout(t); }
  }
  const on = () => !!(G.Cloud && G.Cloud.available && G.Cloud.signedIn);
  // The durable intent survives a lost response/reload. Only Cloud adopts the authoritative server save.
  async function calendarRestore() {
    const refused = error => ({ ok: false, error });
    if (!on() || me?.dailyCalendar !== true || !navigator.locks?.request) return refused('unavailable');
    return navigator.locks.request('poketide-calendar-restore', { ifAvailable: true }, async lock => {
      if (!lock || !on() || me?.dailyCalendar !== true) return refused('busy');
      const owner = G.Server.historyKey(), created = G.DB.save?.created;
      if (!owner || !Number.isSafeInteger(created)) return refused('identity');
      const key = 'pt.calendar.restore.v1:' + owner + ':' + created;
      const same = () => on() && G.Server.historyKey() === owner && G.DB.save?.created === created;
      let record, encoded;
      try {
        encoded = localStorage.getItem(key);
        record = encoded === null ? null : JSON.parse(encoded);
      } catch { return refused('storage'); }
      if (record && (record.owner !== owner || record.created !== created || record.intent?.action !== 'restore' ||
          typeof record.intent.op !== 'string' || record.intent.created !== created)) return refused('identity');
      if (!record) {
        if (!await G.Cloud.calendarPrepare()) return refused('cloud-refused');
        await G.Server.refresh(true);
        if (!same()) return refused('identity');
        const state = await api('/api/daily-calendar');
        if (!same()) return refused('identity');
        const s = state.body;
        if (!state.ok || !s?.ok || !Number.isSafeInteger(s.total) || !Number.isSafeInteger(s.cycle) ||
            !Number.isSafeInteger(s.recovery?.missed) || s.recovery.missed < 1 || typeof s.today !== 'string')
          return refused('unavailable');
        record = { owner, created, intent: { action: 'restore', op: crypto.randomUUID(), created,
          day: s.today, ordinal: s.total + 1, cycle: s.cycle, missed: s.recovery.missed } };
        encoded = JSON.stringify(record);
        try { localStorage.setItem(key, encoded); if (localStorage.getItem(key) !== encoded) return refused('storage'); }
        catch { return refused('storage'); }
      }
      if (!same()) return refused('identity');
      let result;
      try { result = await G.Cloud.c8Operation('/api/daily-calendar', record.intent, { owner, created }); }
      catch { return refused('unavailable'); }
      if (!same()) return { ...refused('identity'), uncertain: true };
      // An adoption/storage failure retains the same op. No new purchase can replace an unresolved command.
      const settled = result?.ok === true && result.durableAdopted === true;
      const rejected = [400, 409].includes(result?.status) && !result.serverAccepted && !result.committed;
      if (settled || rejected) {
        try {
          if (localStorage.getItem(key) !== encoded) return { ...refused('storage'), uncertain: true };
          localStorage.removeItem(key);
          if (localStorage.getItem(key) !== null) return { ...refused('storage'), uncertain: true };
        } catch { return { ...refused('storage'), uncertain: true }; }
      }
      return settled ? result : { ...result, ok: false };
    });
  }
  // Only a native current-save upload may explicitly preserve the verified identity.
  // Pull/auth/link/restore and unmarked notifications still invalidate it; no polling or inferred identity.
  if (G.Cloud && G.Cloud.on) G.Cloud.on((_status, change) => {
    if (!(change?.sameIdentity === true && on() && Number.isSafeInteger(change.created) && change.created >= 0 && change.created === G.DB?.save?.created)) {
      identityEpoch++; requestId++;
      if (!on()) { me = null; meAt = 0; }
    }
    emit();
  });

  /* The signed-in player's row, refreshed at most once a minute unless forced. */
  async function refresh(force = false) {
    if (!on()) { identityEpoch++; requestId++; me = null; emit(); return null; }
    if (!force && me && meEpoch === identityEpoch && Date.now() - meAt < 60000) return me;
    const epoch = identityEpoch, id = ++requestId;
    const pending = (async () => {
      const r = await api('/api/me');
      if (!on() || epoch !== identityEpoch) return null;
      if (id !== requestId) return profileRequest?.epoch === epoch ? profileRequest.promise : null;
      if (r.status === 200 && r.body && r.body.signedIn) { me = r.body; meAt = Date.now(); meEpoch = epoch; }
      else me = null;
      emit();
      return me;
    })();
    profileRequest = { epoch, promise: pending };
    return pending;
  }

  /* 1.15.1 (P2-3): routes that hand out a reward carry this save's line (save.created). The server refuses the line a
     link archived (409 archived) without marking anything; the device then takes the linked copy. Daily start and
     finish ask once more on the linked copy, since the attempt belongs to the player; a gift, a promo code or a trade
     waits for the player's next tap. */
  const line = () => (G.DB && G.DB.save && G.DB.save.created) || undefined;
  async function reward(path, body, again = false) {
    let r = await api(path, { method: 'POST', body: { ...body, created: line() } });
    if (r.status === 409 && r.body && r.body.reason === 'archived') {
      const took = G.Cloud && G.Cloud.onArchived ? await G.Cloud.onArchived() : false;
      if (again && took) return api(path, { method: 'POST', body: { ...body, created: line() } });
      r.archived = true;
    }
    return r;
  }

  const enc = encodeURIComponent;
  return {
    get on() { return on(); }, get me() { return me; }, refresh, listen(fn) { listeners.add(fn); },
    historyKey: () => on() && meEpoch === identityEpoch && me && typeof me.historyKey === 'string' && /^[a-f0-9]{32}$/.test(me.historyKey) ? me.historyKey : null,
    checkNick: nick => api('/api/nick?check=' + enc(nick)),
    setNick: async nick => { const r = await api('/api/nick', { method: 'POST', body: { nick } }); if (r.status === 200 && r.body && r.body.ok) await refresh(true); return r; },
    // D-46: the one-time change; `from` is the nick shown to the player. A repeat after a lost answer comes back as
    // already-changed with the new nick, which counts as done.
    renameNick: async (nick, from) => {
      const r = await api('/api/nick', { method: 'POST', body: { nick, from, rename: true } });
      const p = r.body && r.body.player;
      if (r.status === 200 && r.body && !r.body.ok && r.body.error === 'already-changed' && p && String(p.nick).toLowerCase() === String(nick).toLowerCase()) r.ok = true;
      if (r.status === 200 && r.body && (r.ok || p)) await refresh(true);
      return r;
    },
    setProfile: async fields => { const r = await api('/api/me', { method: 'POST', body: fields }); if (r.status === 200 && r.body && r.body.ok) await refresh(true); return r; },
    submitRun: run => on() && me && me.player ? api('/api/run', { method: 'POST', body: run }) : Promise.resolve(null),
    board: (q, mine) => api('/api/board?' + new URLSearchParams({ region: q.region, season: q.season || 'current', ...(q.period ? { period: q.period } : {}), partner: q.partner || 0, ...(mine ? { me: 1 } : {}) })),
    // Co-op boards (server/coop-board.js): the best run per team composition and the weekly kill table.
    coopBest: q => api('/api/coop-board/best?' + new URLSearchParams({ composition: q.composition || 2, region: q.region, difficulty: q.difficulty || 'normal' })),
    coopKills: () => api('/api/coop-board/kills?period=week'),
    // T041 seasons (only called while G.SeasonsUI.available()): the registry and one season board.
    seasons: () => api('/api/seasons'),
    seasonBoard: q => api('/api/seasons/board?' + new URLSearchParams({ board: q.board, region: q.region || 'kanto', size: q.size || 2, ...(q.season ? { season: q.season } : {}) })),
    coopRun: id => api('/api/coop-board/run?' + new URLSearchParams({ id })),
    profile: nick => api('/api/profile/' + enc(nick)),
    // C10 lobby badge: D1 account ids only (google_/tg_), never a Firebase social name.
    top3Uids: uids => api('/api/top3?uids=' + enc((Array.isArray(uids) ? uids : []).slice(0, 8).join(','))),
    shinyBoard: mine => api('/api/shiny-board' + (mine ? '?me=1' : '')),
    report: (run, reason) => api('/api/report', { method: 'POST', body: { run, reason } }),
    gifts: () => api('/api/gifts'),
    claim: (id, campaignReceipt = false) => reward('/api/gifts/' + enc(id) + '/claim', campaignReceipt ? { campaignReceipt: 1 } : {}),
    // A campaign callback belongs to this exact observed session, not only a reused save object.
    campaignIdentity: () => on() && meEpoch === identityEpoch && me && me.historyKey ? identityEpoch + ':' + me.historyKey : null,
    campaignGeneration: () => identityEpoch,
    // Region reward (server/pt-dex.js): the account's region records, and a claim for one fully collected region.
    regions: () => api('/api/dex/regions'),
    regionClaim: region => reward('/api/dex/region-claim', { region }),
    promo: code => reward('/api/promo', { code }),
    // 1.3 trades.
    offerable: nick => api('/api/trade/offerable?nick=' + enc(nick)),
    trades: () => api('/api/trades'),
    tradeCreate: offer => api('/api/trade', { method: 'POST', body: offer }),
    tradeAction: (id, action) => action === 'accept' ? reward('/api/trade/' + enc(id) + '/accept', {}) : api('/api/trade/' + enc(id) + '/' + action, { method: 'POST' }),
    // 1.3 friends.
    friends: () => api('/api/friends'),
    friendAdd: nick => api('/api/friends', { method: 'POST', body: { nick } }),
    friendRemove: nick => api('/api/friends', { method: 'POST', body: { remove: nick } }),
    friendAnswer: (id, action) => api('/api/friends/' + enc(id) + '/' + action, { method: 'POST' }),
    friendsBoard: q => api('/api/friends/board?' + new URLSearchParams({ region: q.region, season: q.season || 'current' })),
    // 1.3 daily challenge.
    daily: () => api('/api/daily' + (on() ? '?me=1' : '')),
    // Daily reward calendar (dormant behind DAILY_CALENDAR_ENABLED): the read-only state; the claim adopts the
    // server save through G.Cloud.c8Operation, never through this stateless helper.
    calendar: () => api('/api/daily-calendar'),
    calendarRestore,
    dailyBoard: () => api('/api/daily/board'),
    dailyStart: () => reward('/api/daily/start', {}, true),
    dailyFinish: res => reward('/api/daily/finish', res, true)
  };
})();

/* Rewards from gifts and promo codes, applied to the local save; the caller commits and uploads. */
G.Rewards = {
  apply(save, r) {
    const got = [];
    if (!r) return got;
    if (r.dust) { save.coins = (save.coins || 0) + r.dust; got.push({ kind: 'dust', n: r.dust }); }
    if (r.t1 || r.t10) { save.tickets = save.tickets || { t1: 0, t10: 0 }; save.tickets.t1 += r.t1 || 0; save.tickets.t10 += r.t10 || 0;
      if (r.t1) got.push({ kind: 't1', n: r.t1 }); if (r.t10) got.push({ kind: 't10', n: r.t10 }); }
    for (const mon of [r.mon, ...(Array.isArray(r.mons) ? r.mons : [])].filter(Boolean)) if (G.DEX_BY[mon.dex]) {
      // Same copy rules as eggs and the gacha (1.0 hotfix): kept below G.COPY_CAP, recycled into the duplicate refund above it.
      const shiny = !!mon.shiny && G.Sprites.hasShiny(mon.dex);
      const copy = G.Copies.add(save, mon.dex, shiny, 'gift');
      if (copy.recycled) save.coins = (save.coins || 0) + (G.Gacha.REFUND[G.DEX_BY[mon.dex].rarity] || 0) * (shiny ? 3 : 1);
      got.push({ kind: 'mon', dex: mon.dex, shiny });
    }
    if (r.egg && r.egg.kind === 'dark') { if (G.Eggs.giftDark(save, r.egg.shinyX)) got.push({ kind: 'darkEgg', shinyX: r.egg.shinyX || 1 }); }
    else if (r.egg && G.Eggs.gift(save, r.egg.dex, r.egg.shiny)) got.push({ kind: 'egg', dex: r.egg.dex, shiny: !!r.egg.shiny });
    return got;
  },
  text(got) {
    return got.map(g => g.kind === 'dust' ? G.L('online.rw.dust', g.n) : g.kind === 't1' ? G.L('online.rw.t1', g.n) : g.kind === 't10' ? G.L('online.rw.t10', g.n)
      : g.kind === 'darkEgg' ? G.L(g.shinyX > 1 ? 'event.rw.darkEggShiny' : 'event.rw.darkEgg')
      : G.L(g.kind === 'egg' ? 'online.rw.egg' : 'online.rw.mon', G.DEX_BY[g.dex].name + (g.shiny ? ' ★' : ''))).join(' · ');
  }
};

/* Only Discord-link campaign mail has replayable descriptors. Receipts and grants share one durable commit. */
G.CampaignGifts = (() => {
  const ids = s => Array.isArray(s.campaignGifts) ? s.campaignGifts.filter(n => Number.isSafeInteger(n) && n > 0) : [];
  const progress = s => { if (!s) return null; const { updated, base, ...rest } = s; return JSON.stringify(rest); };
  function owner() {
    const db = G.DB, save = db && db.save;
    return { db, save, line: save && save.created, mode: db && db.mode, guest: db && db.guest,
      generation: G.Server.campaignGeneration(), identity: G.Server.campaignIdentity() };
  }
  function current(o) {
    const now = owner();
    return !!(o && now.db === o.db && now.save === o.save && now.line === o.line && now.generation === o.generation &&
      now.mode === o.mode && now.guest === o.guest && G.Server.on);
  }
  function valid(o) {
    const now = owner();
    return !!(current(o) && o.identity && now.identity === o.identity && now.guest === false && !o.db.foreign && !o.db.heldTab && o.db.storageOk !== false &&
      progress(o.db.storedCopy) === progress(o.save) &&
      G.Cloud && G.Cloud.signedIn && G.Cloud.status !== 'update-required');
  }
  function prepare(o) {
    if (!valid(o)) return false;
    try { return o.db.commit(true) === true && valid(o); } catch (e) { return false; }
  }
  function apply(o, response) {
    const b = response && response.body;
    if (!valid(o) || response.status !== 200 || !b || b.campaign !== 'discord-link' ||
      !Number.isSafeInteger(b.gift) || b.gift <= 0 || !(b.ok === true || b.error === 'claimed') ||
      !b.reward || !b.reward.mon || !G.DEX_BY[b.reward.mon.dex]) return { done: false };
    if (ids(o.save).includes(b.gift)) return { done: true, fresh: false };
    if (!prepare(o)) return { done: false };
    // Stage without touching live balances. Roll back both reward and receipt if the final write fails or is held.
    const before = structuredClone(o.save), draft = structuredClone(o.save);
    const got = G.Rewards.apply(draft, b.reward);
    draft.campaignGifts = [...new Set([...ids(draft), b.gift])];
    if (!valid(o)) return { done: false };
    const replace = s => { for (const k of Object.keys(o.save)) if (!(k in s)) delete o.save[k]; Object.assign(o.save, s); };
    replace(draft);
    let stored = false;
    try { stored = o.db.commit(true) === true; } catch (e) { /* Restore the pre-grant state below. */ }
    if (!stored) { replace(before); return { done: false }; }
    return { done: true, fresh: true, got };
  }
  /* W4-4 K2: an upload was refused because this copy lacks a receipt the server holds ('campaign-receipt'). The
     account's received campaign gifts the copy lacks go back into it through the same replayed claim as the mailbox.
     True when one was added (the caller uploads again). */
  async function recover() {
    await G.Server.refresh(true);
    const o = owner();
    if (!valid(o)) return false;
    const r = await G.Server.gifts();
    if (r.status !== 200 || !r.body || !current(o)) return false;
    let fixed = false;
    for (const id of Array.isArray(r.body.campaignGifts) ? r.body.campaignGifts : []) {
      if (!Number.isSafeInteger(id) || id <= 0 || ids(o.save).includes(id)) continue;
      if (!prepare(o)) break;
      const res = apply(o, await G.Server.claim(id, true));
      if (!res.done) break;
      if (res.fresh) fixed = true;
    }
    return fixed;
  }
  return { owner, current, valid, prepare, apply, recover, has: (s, id) => ids(s).includes(id) };
})();
