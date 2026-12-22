/* Halloween event "hw26": the server client (G.Event) and the run mode (G.EventMode). Contract: docs/event-halloween/API.md.
   The mode is a solo run on Daily terms (no Lab, no species upgrades, no partner stars): floors of three waves with a boss on
   the third; floor 7 is Gengar, later floors never end and decide the event board. Only Ghost and Dark species appear
   (js/data/event-halloween.js). The map is dark: the partner sees a small circle, and candles on the map light their area and
   heal once. Candles as currency are credited only by the server for a ranked run; the client sends the run result once. */
G.Event = (() => {
  const ID = 'hw26', CACHE_KEY = 'pt.evt.' + ID, TTL = 60000;
  const OFF = Object.freeze({ ok: false, id: ID, phase: 'off', active: false });
  let state = null, stateAt = 0, pending = null;
  const listeners = new Set();

  /* Same request shape as G.Server: expected refusals are 200 with ok:false; network faults are status 0. */
  async function api(path, { method = 'GET', body } = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      let j = null; try { j = await r.json(); } catch (e) { j = null; }
      return { status: r.status, body: j, ok: r.status === 200 && !!j && j.ok !== false };
    } catch (e) { return { status: 0, body: null, ok: false }; }
    finally { clearTimeout(t); }
  }
  const signed = () => !!(G.Server && G.Server.on);

  /* The phase from the server answer, re-checked against start/end so a cached answer cannot outlive the window. */
  function phaseOf(s, now = Date.now()) {
    if (!s || !s.ok || !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.phase === 'off') return 'off';
    const skew = Number.isFinite(s.now) && s._at ? s.now - s._at : 0;          // Server clock minus local clock at fetch.
    const t = now + skew;
    return t < s.start ? 'before' : t < s.end ? 'live' : 'after';
  }

  function remember(s) {
    try {
      if (s && s.ok) localStorage.setItem(CACHE_KEY, JSON.stringify({ start: s.start, end: s.end, now: s.now, _at: s._at, phase: s.phase, ok: true }));
    } catch (e) { /* Storage may be blocked. */ }
  }
  /* The last window seen, for the night menu before the first answer; it expires at its own end. */
  function cached() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      return c && phaseOf(c) === 'live' ? c : null;
    } catch (e) { return null; }
  }

  /* G.Event.config(): the last /api/event/state answer, refreshed at most once a minute unless forced. Never throws. */
  async function config(force = false) {
    // Like G.Server, no request goes out while the cloud is off (no /api on this host, or not configured).
    if (!(G.Cloud && G.Cloud.available)) return state && !state.offline && state.phase !== 'off' ? state : Object.assign({}, OFF);
    if (!force && state && Date.now() - stateAt < TTL) return state;
    if (pending) return pending;
    pending = (async () => {
      const r = await api('/api/event/state' + (signed() ? '?me=1' : ''));
      if (r.status === 200 && r.body && r.body.ok && r.body.id === ID) {
        state = Object.assign({}, r.body, { _at: Date.now() });
        state.phase = phaseOf(state); state.active = state.phase === 'live';
        remember(state);
        reconcile(state);
      } else if (r.status === 404 || (r.status === 200 && r.body && r.body.ok === false)) {
        state = Object.assign({}, OFF);
        try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* Ignored. */ }
      } else if (!state) state = Object.assign({}, OFF, { offline: true });
      stateAt = Date.now();
      listeners.forEach(fn => { try { fn(state); } catch (e) { /* Ignored. */ } });
      return state;
    })().finally(() => { pending = null; });
    return pending;
  }

  // ---------- local record of event cosmetics and applied claims ----------

  function rec(save = G.DB && G.DB.save) {
    if (!save) return null;
    save.evt = save.evt || {};
    const r = save.evt[ID] = save.evt[ID] || {};
    for (const k of ['applied', 'titles', 'frames', 'avatars']) if (!Array.isArray(r[k])) r[k] = [];
    return r;
  }

  /* Apply a granted reward once: currency and Pokémon through the gift path, cosmetics into save.evt.hw26. */
  function applyReward(key, reward, quiet = false) {
    const r = rec();
    if (!r || !reward || r.applied.includes(key)) return false;
    r.applied.push(key);
    for (const [kind, list] of [['title', 'titles'], ['frame', 'frames'], ['avatar', 'avatars']])
      if (typeof reward[kind] === 'string' && !r[list].includes(reward[kind])) r[list].push(reward[kind]);
    const base = {};
    for (const k of ['dust', 't1', 't10', 'mon', 'mons', 'egg']) if (reward[k]) base[k] = reward[k];
    // A restored claim (quiet) may reach a save that merged the Pokémon from another device while `applied` came from an
    // older copy: skip the Pokémon when that form is already owned, so a recovered tier never grants it twice.
    if (quiet && base.mon && (base.mon.shiny ? G.DB.ownsShiny(base.mon.dex) : G.DB.owns(base.mon.dex))) delete base.mon;
    if (quiet && base.mons) base.mons = base.mons.filter(mon => !(mon.shiny ? G.DB.ownsShiny(mon.dex) : G.DB.owns(mon.dex)));
    if (Object.keys(base).length && G.OnlineUI && !quiet) G.OnlineUI.grant(base);
    else {
      if (Object.keys(base).length) G.Rewards.apply(G.DB.save, base);
      G.DB.commit(true);
      if (G.Cloud && G.Cloud.push) G.Cloud.push();
    }
    if (!quiet && !Object.keys(base).length) G.UI.toast(G.L('event.claimed', rewardText(reward)), 4000);
    return true;
  }

  /* Cosmetics only (title, frame, avatar) of rewards this save already applied, added to its lists when missing. It never
     touches `applied`, currency or Pokémon, so it can run on every state answer; it saves only when a list changed. */
  function topUpCosmetics(rewards) {
    const r = rec();
    if (!r) return 0;
    let added = 0;
    for (const rw of rewards) for (const [kind, list] of [['title', 'titles'], ['frame', 'frames'], ['avatar', 'avatars']])
      if (rw && typeof rw[kind] === 'string' && !r[list].includes(rw[kind])) { r[list].push(rw[kind]); added++; }
    // A plain commit: its upload follows the usual schedule (G.Cloud.onCommit), so a top-up during the boot never races the
    // cloud check of the start (an immediate push there made the cloud ask the player to choose between two copies).
    if (added) G.DB.commit(true);
    return added;
  }

  /* A claim whose answer was lost is still recorded on the server: apply what is claimed there but missing here, once. */
  function reconcile(s) {
    const me = s && s.me, r = rec();
    if (!me || !r) return 0;
    let n = 0;
    for (const tier of me.book || []) {
      const def = (s.book || []).find(b => b.tier === tier);
      if (def && applyReward('book:' + tier, def.reward, true)) n++;
    }
    for (const [id, st] of Object.entries(me.ach || {})) {
      const def = (s.ach || []).find(a => a.id === id);
      if (st === 'claimed' && def && applyReward('ach:' + id, def.reward, true)) n++;
    }
    // Night calendar (task 12): nights 1..claimed are on the server; dust, eggs and titles not yet in this save come once.
    for (let k = 1; k <= ((me.nights && me.nights.claimed) | 0); k++) {
      const def = (s.nights || []).find(x => x.night === k);
      if (def && applyReward('night:' + k, def.reward, true)) n++;
    }
    // API v1.2: place prizes granted by the owner's prize operation, claimed on this or another device.
    for (const p of me.prizes || []) {
      if (p && p.claimed && p.id && p.reward && applyReward('prize:' + p.id, p.reward, true)) n++;
    }
    // 04.11.2026: a cosmetic added to a band after the award (server PRIZE_ADDS, e.g. the avatar of places 2-3) reaches a
    // save that applied that prize before it, silently.
    topUpCosmetics((me.prizes || []).filter(p => p && p.claimed && p.reward).map(p => p.reward));
    if (n && G.UI) G.UI.toast(G.L('event.restored', n), 3500);
    return n;
  }

  /* Claim a Book tier, an achievement or (v1.2) a place prize; only the reward in the server's answer is applied, once,
     under the key '<kind>:<id>'. Like mail and promo codes in 1.15.1 (G.Server reward routes): the cloud is read first when
     it is older than PULL_GAP, every claim carries this save's line (save.created), and a 409 archived marks nothing on
     the server, so the device takes the linked copy (G.Cloud.onArchived) and the player claims again with the next tap. */
  async function claim(kind, x) {
    if (G.Cloud && G.Cloud.freshen) await G.Cloud.freshen();
    const body = Object.assign({ kind }, kind === 'book' ? { tier: x } : kind === 'night' ? { n: x } : { id: x });
    if (G.DB && G.DB.save && G.DB.save.created) body.created = G.DB.save.created;
    const r = await api('/api/event/claim', { method: 'POST', body });
    if (r.ok && r.body.reward) applyReward(kind + ':' + (r.body.key || x), r.body.reward);
    if (archived(r) && G.Cloud && G.Cloud.onArchived) await G.Cloud.onArchived();
    if (r.status === 200) await config(true);
    return r;
  }
  const archived = r => r.status === 409 && !!r.body && r.body.reason === 'archived';

  /* Short text for a reward: dust, tickets, Pokémon, title, frame, avatar. */
  function rewardText(rw) {
    if (!rw) return '';
    const out = [];
    if (rw.dust) out.push(G.L('online.rw.dust', rw.dust));
    if (rw.t1) out.push(G.L('online.rw.t1', rw.t1));
    if (rw.t10) out.push(G.L('online.rw.t10', rw.t10));
    for (const mon of [rw.mon, ...(rw.mons || [])].filter(Boolean))
      if (G.DEX_BY[mon.dex]) out.push(G.L('online.rw.mon', G.DEX_BY[mon.dex].name + (mon.shiny ? ' ★' : '')));
    if (rw.candles) out.push(G.L('event.rw.candles', rw.candles));
    if (rw.egg && rw.egg.kind === 'dark') out.push(G.L((rw.egg.shinyX || 1) > 1 ? 'event.rw.darkEggShiny' : 'event.rw.darkEgg'));
    else if (rw.egg && G.DEX_BY[rw.egg.dex]) out.push(G.L('online.rw.egg', G.DEX_BY[rw.egg.dex].name + (rw.egg.shiny ? ' ★' : '')));
    if (rw.title) out.push(G.L('event.rw.title', titleName(rw.title)));
    if (rw.frame) out.push(cosmeticName('frame', rw.frame));
    if (rw.avatar) out.push(cosmeticName('avatar', rw.avatar));
    return out.join(' · ');
  }
  /* Title ids are stable; their text is a dictionary key, falling back to the id if a newer server sends an unknown one. */
  function titleName(id) { try { return G.L('event.title.' + id); } catch (e) { return id; } }
  /* A frame or avatar by name when the dictionary knows it, else the generic "event frame" / "event avatar". */
  function cosmeticName(kind, id) { try { return G.L('event.' + kind + '.' + id); } catch (e) { return G.L('event.rw.' + kind); } }

  /* Event frames in Notebook order: the ring is the frame until its picture ships in assets/ui/frames (art: true). The
     server owns the check (POST /api/me, eventCosmeticOk); this lists only what the save recorded from a claim. */
  const FRAMES = Object.freeze([
    ['hw26', '#ff9a3d', true], ['hw26-top100', '#a98cff', true], ['hw26-top50', '#bcafff', true],
    ['hw26-bronze', '#d08a4e', true], ['hw26-silver', '#d8dde8', true], ['hw26-gold', '#ffd23f', true]
  ].map(([id, ring, art]) => Object.freeze({ id, ring, art })));
  const FRAME_BY = Object.fromEntries(FRAMES.map(f => [f.id, f]));
  function frames(save = G.DB && G.DB.save) {
    const r = save && save.evt && save.evt[ID], got = r && Array.isArray(r.frames) ? r.frames : [];
    return FRAMES.filter(f => got.includes(f.id)).map(f => ({ id: f.id, label: cosmeticName('frame', f.id), ring: f.ring, art: f.art }));
  }
  const frameRing = id => (FRAME_BY[id] && FRAME_BY[id].ring) || '';
  /* Event avatars (players.avatar_art) in picker order: only ids listed here are offered or drawn, each with its picture in
     assets/event-hw26/avatars (64 px, a 32 px cut, @2x). The place avatars' art was accepted on 04.11.2026. */
  const AVATARS = Object.freeze(['hw26', 'hw26-top10', 'hw26-champ'].map(id => Object.freeze({ id })));
  const AVATAR_BY = Object.fromEntries(AVATARS.map(a => [a.id, a]));
  function avatars(save = G.DB && G.DB.save) {
    const r = save && save.evt && save.evt[ID], got = r && Array.isArray(r.avatars) ? r.avatars : [];
    return AVATARS.filter(a => got.includes(a.id)).map(a => ({ id: a.id, label: cosmeticName('avatar', a.id) }));
  }
  /* The picture of an event avatar for a box of `size` px: the 32 px cut inside a painted frame's window (framed) or up to
     32 px, else the 64 px one; '' when unknown. */
  function avatarArt(id, size = 40, framed = false) {
    if (typeof id !== 'string' || !AVATAR_BY[id]) return '';
    const base = 'assets/event-hw26/avatars/' + id + (framed || size <= 32 ? '-32' : '');
    return `<img class="pt-portrait on-av-art" src="${base}.png" srcset="${base}@2x.png 2x" width="${size}" height="${size}" alt="" draggable="false" style="border-color:#a98cff">`;
  }

  /* How a frame or avatar of the event is earned, read from the server's own tables in the state (owner decision 04.11.2026:
     every player sees all of them, the ones not earned grey with this line): the Book tier that gives it, else the places
     of every band that gives it, joined into ranges, after the event's name and year ("Ghost Night 2026 · Places 2–10").
     '' while no state with those tables has arrived. */
  function howToGet(kind, id, s = state) {
    const has = x => x && x.reward && x.reward[kind] === id;
    const year = s && Number.isFinite(s.end) ? ' ' + new Date(s.end).getUTCFullYear() : '';
    const head = part => part ? G.L('event.name') + year + ' · ' + part : '';
    const tier = s && (s.book || []).find(has);
    if (tier) return head(G.L('event.how.book', G.L('event.tab.book'), tier.tier));
    const ranges = [];
    for (const p of ((s && s.prizes) || []).filter(has).slice().sort((a, b) => a.from - b.from)) {
      const last = ranges[ranges.length - 1];
      if (last && p.from <= last[1] + 1) last[1] = Math.max(last[1], p.to); else ranges.push([p.from, p.to]);
    }
    return head(ranges.map(([a, b]) => a === b ? G.L('event.how.place', a) : G.L('event.how.places', a, b)).join(', '));
  }
  /* Every event frame / avatar for the Collection and the avatar picker, earned or not: owned is what the save recorded
     from a claim (the server still checks each pick, eventCosmeticOk), how says how to earn it. */
  function showcase(kind, save = G.DB && G.DB.save) {
    const r = save && save.evt && save.evt[ID], key = kind === 'frame' ? 'frames' : 'avatars';
    const got = r && Array.isArray(r[key]) ? r[key] : [];
    return (kind === 'frame' ? FRAMES : AVATARS).map(x => ({ id: x.id, label: cosmeticName(kind, x.id), owned: got.includes(x.id), how: howToGet(kind, x.id) }));
  }

  return {
    ID, api, config, phaseOf, cached, reconcile, claim, archived, rewardText, titleName, cosmeticName, applyReward, topUpCosmetics,
    FRAMES, frames, frameRing, AVATARS, avatars, avatarArt, howToGet, showcase,
    get state() { return state; },
    listen(fn) { listeners.add(fn); },
    startRun: () => api('/api/event/start', { method: 'POST', body: {} }),
    finishRun: res => api('/api/event/finish', { method: 'POST', body: res }),
    board: () => api('/api/event/board' + (signed() ? '?me=1' : '')),
    /* Profile titles earned in the event, for G.Progress.titles (glue). */
    titles(save) { const r = save && save.evt && save.evt[ID]; return r && Array.isArray(r.titles) ? r.titles.map(titleName) : []; }
  };
})();

G.EventMode = (() => {
  const D = () => G.EVENT_HW;
  let run = null;           // Present only during an event run.

  // ---------- enemy definitions ----------

  const baseHp = p => (p.hp - 70) / 0.45, baseSpd = p => (p.spd - 78) / 0.42;
  /* Wild tier template for a floor: 0 on floor 1 up to 5 from floor 10. */
  function tierOf(floor) { return floor >= 10 ? 5 : [0, 0, 1, 2, 2, 3, 3, 4, 4, 4][floor] ?? 4; }
  function poolOf(floor) { return D().POOLS[floor <= 2 ? 0 : floor <= 4 ? 1 : 2].filter(([dex]) => G.DEX_BY[dex] && G.SPRITE_META[dex]); }
  /* Simulated run time for the existing scale curves, and the endless multiplier on top. */
  function floorT(floor) {
    const c = D().scaleT, F = D().FINAL.floor;
    return floor <= F ? c.stepS * floor : c.stepS * F + c.endlessS * (floor - F);
  }
  function endless(floor) { const k = Math.max(0, floor - D().FINAL.floor); return { hp: Math.pow(D().endlessHp, k), dmg: Math.pow(D().endlessDmg, k) }; }
  function scaled(sc, floor) { const e = endless(floor); return Object.assign({}, sc, { hp: sc.hp * e.hp, dmg: sc.dmg * e.dmg }); }

  function defOf(dex, role, floor) {
    const p = G.DEX_BY[dex], ti = tierOf(floor), tier = G.Enemies.TIERS[ti];
    const hpK = G.U.clamp(baseHp(p) / 65, 0.7, 1.6), spdK = G.U.clamp(0.75 + baseSpd(p) / 260, 0.75, 1.3);
    const tank = role === 'tank', runner = role === 'runner';
    const d = { dex, name: p.name, behavior: role,
      hp: Math.round(tier.hp * hpK * (tank ? 1.5 : runner ? 0.7 : 1)),
      spd: Math.round(tier.spd * spdK * (tank ? 0.7 : runner ? 1.6 : 1)),
      dmg: Math.round(tier.dmg * (tank ? 1.2 : 1)),
      xp: Math.max(3, Math.round(tier.xp * (tank ? 1.3 : 1))) };
    if (role === 'ranged') { d.shotDmg = Math.round(tier.dmg * 0.8); d.shotCd = +(2.2 - ti * 0.15).toFixed(2); d.range = 190 + ti * 6; }
    return d;
  }

  function bossDex(floor) {
    const E = D();
    if (floor === E.FINAL.floor) return E.FINAL.dex;
    if (floor < E.FINAL.floor) return E.BOSSES[floor - 1];
    return E.ENDLESS_BOSSES[(floor - E.FINAL.floor - 1) % E.ENDLESS_BOSSES.length];
  }
  function bossDef(floor) {
    const E = D(), dex = bossDex(floor), p = G.DEX_BY[dex], final = floor === E.FINAL.floor;
    const slot = G.Enemies.BOSS_SLOTS[Math.min(floor - 1, G.Enemies.BOSS_SLOTS.length - 1)];
    return { dex, name: p.name, hp: Math.round(slot.hp * E.bossHp * (final ? E.finalHp : 1)),
      spd: Math.round(G.U.clamp(40 + baseSpd(p) * 0.5, 40, 100)), dmg: Math.round(slot.dmg * E.bossDmg), xp: slot.xp,
      behavior: final || floor % 2 === 0 ? 'ranged' : (baseSpd(p) > 90 ? 'charger' : 'chase'),
      shotDmg: Math.round(slot.dmg * 0.55), shotCd: final ? 0.9 : 1.1, range: 260 };
  }

  // ---------- placement ----------

  function ringPoint(pl, flying, r) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, d = G.Camera.outerRadius() + G.U.rand(10, 70);
      const x = pl.x + Math.cos(a) * d, y = pl.y + Math.sin(a) * d * 0.9;
      if (flying || G.World.isFree(x, y, r)) return [x, y];
    }
    return null;
  }

  function placeCandles(pl) {
    const c = D().candle, out = [];
    for (let i = 0, tries = 0; i < c.perFloor && tries < c.perFloor * 12; tries++) {
      const a = (i / c.perFloor) * Math.PI * 2 + G.U.rand(-0.4, 0.4), d = G.U.rand(c.minD, c.maxD);
      const x = pl.x + Math.cos(a) * d, y = pl.y + Math.sin(a) * d;
      if (!G.World.isFree(x, y, 14)) continue;
      out.push(candle(x, y)); i++;
    }
    return out;
  }
  /* assets/event-hw26/map-candle.png, loaded on the first event run; until it is ready candles are drawn in code. */
  let candleImg = null;
  function candleArt() {
    if (!candleImg) { candleImg = new Image(); candleImg.src = 'assets/event-hw26/map-candle.png'; }
    return candleImg.complete && candleImg.naturalWidth ? candleImg : null;
  }
  function candle(x, y) {
    return { x, y, lit: false, t: Math.random() * 6,
      draw(ctx) {
        const f = this.lit ? 1 + Math.sin(this.t * 13) * 0.18 + Math.sin(this.t * 7.3) * 0.1 : 0.45;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(x, y, 8, 3, 0, 0, Math.PI * 2); ctx.fill();
        const art = candleArt();
        if (art) {
          // Map candle art (32x32, bottom-centre on the candle's foot); an unlit candle is dimmed.
          if (!this.lit) ctx.globalAlpha = 0.55;
          ctx.drawImage(art, Math.round(x - 16), Math.round(y - 30), 32, 32);
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = '#e9e1cf'; ctx.fillRect(x - 4, y - 16, 8, 16);
          ctx.fillStyle = '#b9ae96'; ctx.fillRect(x + 1, y - 16, 3, 16);
          ctx.fillStyle = '#2b2233'; ctx.fillRect(x - 0.5, y - 19, 1, 3);
        }
        if (this.lit) {
          ctx.globalCompositeOperation = 'lighter';
          const g = ctx.createRadialGradient(x, y - 22, 1, x, y - 22, 16 * f);
          g.addColorStop(0, 'rgba(255,214,120,.9)'); g.addColorStop(1, 'rgba(255,120,40,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y - 22, 16 * f, 0, Math.PI * 2); ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
          if (!art) { ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.ellipse(x, y - 22, 2.4, 4.5 * f, 0, 0, Math.PI * 2); ctx.fill(); }
        } else {
          ctx.fillStyle = 'rgba(170,150,255,' + (0.35 + Math.sin(this.t * 3) * 0.2) + ')';
          ctx.beginPath(); ctx.arc(x, y - 21, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      } };
  }

  // ---------- boss tickets ----------

  /* Enemy.die drops boss tickets through G.Pickups.drop with src 'boss' or 'mega'. During an event run with bossTickets off
     those drops are skipped (before the per-run ticket cap counts them); every other drop and every other run is untouched. */
  let dropHooked = false;
  function hookDrops() {
    if (dropHooked || !G.Pickups || typeof G.Pickups.drop !== 'function') return;
    dropHooked = true;
    const drop = G.Pickups.drop;
    G.Pickups.drop = function (kind, x, y, value, src) {
      if (run && !D().bossTickets && (kind === 'ticket' || kind === 'ticket10') && (src === 'boss' || src === 'mega')) return;
      return drop.apply(this, arguments);
    };
  }

  // ---------- run flow ----------

  /* @param info {ranked, runId, seed, region, startedAt} from G.Event.startRun or a local training run. */
  function begin(info, pl) {
    hookDrops();
    run = { info: info || { ranked: false }, floor: 0, wave: 0, cleared: 0, floorTime: 0, bosses: 0, noHeal: 0, lit: 0,
      phase: 'wave', breakT: 0, waveT: 0, queue: [], qT: 0, members: [], boss: null, candles: [], healed: false,
      hp: pl.hp, maxHp: pl.maxHp, time: 0,
      // The board shows the starting pokemon with its starting shiny state; an evolution later recomputes pl.shiny for the new form.
      mon: { dex: pl.starterDex, shiny: !!pl.shiny } };
    G.Sprites.preload(poolOf(1).map(([d]) => d).concat(bossDex(1)));
    startFloor(pl, 1);
  }

  function startFloor(pl, n) {
    run.floor = n; run.wave = 0; run.healed = false;
    run.candles = placeCandles(pl);
    G.Spawner.say(G.L(n === D().FINAL.floor ? 'event.floorFinal' : n > D().FINAL.floor ? 'event.floorEndless' : 'event.floor', n), 3);
    G.Sprites.preload(poolOf(n + 1).map(([d]) => d).concat(bossDex(n + 1)));
    nextWave(pl);
  }

  function nextWave(pl) {
    const E = D();
    run.wave++; run.waveT = 0; run.members = []; run.queue = []; run.qT = 0.6;
    const pool = poolOf(run.floor);
    const n = run.wave < E.WAVES ? Math.min(E.wave.max, E.wave.base + E.wave.perFloor * (run.floor - 1)) : E.wave.escort;
    for (let i = 0; i < n; i++) run.queue.push(G.U.pick(pool));
    if (run.wave === E.WAVES) spawnBoss(pl);
    else if (run.wave > 1) G.Spawner.say(G.L('event.wave', run.wave, E.WAVES), 2);
  }

  function spawnOne(pl, dex, role) {
    const def = defOf(dex, role, run.floor);
    const pt = ringPoint(pl, G.Sprites.hovers(dex), G.Sprites.bodyRadius(dex));
    if (!pt) return null;
    const e = new G.Enemy(def, pt[0], pt[1], scaled(G.Enemies.scale(floorT(run.floor)), run.floor));
    e.dmg *= D().dmgK; e.xp = Math.round(e.xp * D().xpK);
    G.EnemyMgr.add(e);
    run.members.push(e);
    return e;
  }

  function spawnBoss(pl) {
    const def = bossDef(run.floor), final = run.floor === D().FINAL.floor;
    const pt = ringPoint(pl, true, 20) || [pl.x + 300, pl.y];
    const e = new G.Enemy(def, pt[0], pt[1], scaled(G.Enemies.bossScale(floorT(run.floor)), run.floor), true);
    const floorHp = (G.Judgment && G.Judgment.dps ? G.Judgment.dps() : 0) * G.BOSS_FLOOR.boss;
    if (floorHp > e.maxHp) { e.maxHp = e.hp = Math.round(floorHp); e.hpFloor = true; }
    e.evtBoss = true;
    G.EnemyMgr.add(e);
    run.boss = e;
    G.Spawner.say(G.L(final ? 'event.gengar' : 'event.boss', e.name), 3.2);
    G.Camera.kick(final ? 1.4 : 1.1);
    G.Audio.sfx('boss');
  }

  function floorCleared(pl, time) {
    const E = D();
    run.cleared = run.floor; run.floorTime = Math.floor(time); run.bosses++;
    if (!run.healed) run.noHeal++;
    run.phase = 'break'; run.breakT = E.breakS; run.boss = null;
    G.Spawner.say(G.L(run.floor === E.FINAL.floor ? 'event.gengarDown' : 'event.cleared', run.floor), 3.2);
    G.Audio.sfx('biome');
    G.FX.ring(pl.x, pl.y, 10, G.Camera.outerRadius(), '#b58cff', 0.7, 6);
  }

  /* Called by the game loop instead of G.Spawner.update. Returns true when the run must end (time ceiling). */
  function update(dt, pl, time) {
    if (!run || !pl) return false;
    run.time = time;
    G.Spawner.tickBanner(dt);                       // G.Spawner.update, which owns the banner timer, does not run here.
    if (time >= D().maxTimeS) return true;
    // Healing on this floor: any HP gain beyond what a max-HP increase brings.
    if (!pl.dead && pl.hp - run.hp > Math.max(0, pl.maxHp - run.maxHp) + 0.5) run.healed = true;
    run.hp = pl.hp; run.maxHp = pl.maxHp;

    const C = D().candle;
    for (const c of run.candles) {
      c.t += dt;
      if (!c.lit && !pl.dead && G.U.dist2(c.x, c.y, pl.x, pl.y) < C.touch * C.touch) {
        c.lit = true; run.lit++;
        pl.heal(pl.maxHp * C.heal);
        run.healed = true;
        G.FX.ring(c.x, c.y - 20, 4, C.light * 0.6, '#ffd27a', 0.6, 4);
        G.Audio.sfx('heal');
      }
    }

    if (run.phase === 'break') {
      run.breakT -= dt;
      if (run.breakT <= 0) { run.phase = 'wave'; startFloor(pl, run.floor + 1); }
      return false;
    }
    run.waveT += dt;
    run.qT -= dt;
    while (run.queue.length && run.qT <= 0 && G.EnemyMgr.count < G.Spawner.CAP) {
      const [dex, role] = run.queue.shift();
      spawnOne(pl, dex, role);
      run.qT += D().wave.trickle;
    }
    const alive = run.members.some(e => !e.dead);
    if (run.wave === D().WAVES) {
      if (run.boss && run.boss.dead) floorCleared(pl, time);
    } else if (!run.queue.length && (!alive || run.waveT > D().wave.timeout)) nextWave(pl);
    return false;
  }

  // ---------- drawing ----------

  function drawables() { return run ? run.candles : []; }

  function sightOf(floor) { let r = 0; for (const [f, v] of D().dark.sight) if (floor >= f) r = v; return r; }

  let dark = null, dctx = null;
  /* Screen-space darkness after the world is drawn: holes around the partner and lit candles. Half resolution for speed. */
  function drawDark(ctx, w, h, pl) {
    if (!run || !pl || !w || !h) return;
    const k = 0.5, cw = Math.max(1, Math.ceil(w * k)), ch = Math.max(1, Math.ceil(h * k));
    if (!dark) { dark = document.createElement('canvas'); dctx = dark.getContext('2d'); }
    if (dark.width !== cw || dark.height !== ch) { dark.width = cw; dark.height = ch; }
    const cam = G.Camera, s = cam.scale * k, L = cam.left(), T = cam.top();
    dctx.globalCompositeOperation = 'source-over';
    dctx.clearRect(0, 0, cw, ch);
    dctx.fillStyle = `rgba(6,4,18,${D().dark.alpha})`;
    dctx.fillRect(0, 0, cw, ch);
    dctx.globalCompositeOperation = 'destination-out';
    const hole = (x, y, r) => {
      const sx = (x - L) * s, sy = (y - T) * s, sr = r * s;
      if (sx < -sr || sy < -sr || sx > cw + sr || sy > ch + sr) return;
      const g = dctx.createRadialGradient(sx, sy, Math.max(0, sr - D().dark.fade * s), sx, sy, sr);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      dctx.fillStyle = g; dctx.beginPath(); dctx.arc(sx, sy, sr, 0, Math.PI * 2); dctx.fill();
    };
    hole(pl.x, pl.y - 10, sightOf(run.floor));
    for (const c of run.candles) hole(c.x, c.y - 18, c.lit ? D().candle.light * (1 + Math.sin(c.t * 9) * 0.03) : 26);
    ctx.drawImage(dark, 0, 0, w, h);
  }

  /* The floor badge of the HUD line (assets/event-hw26/ui/hud-floor.png, 16 px; @2x on dense screens), loaded on first use. */
  let floorImg = null;
  function floorBadge() {
    if (!floorImg && typeof Image === 'function') { floorImg = new Image(); floorImg.src = 'assets/event-hw26/ui/hud-floor' + ((globalThis.devicePixelRatio || 1) > 1.25 ? '@2x' : '') + '.png'; }
    return floorImg && floorImg.complete && floorImg.naturalWidth ? floorImg : null;
  }

  /* Floor and wave line under the top bar, and a pointer to the nearest unlit candle. */
  function drawScreen(ctx, w, h, pl) {
    if (!run) return;
    const F = (wt, s) => `${wt} ${s}px Pixelify,"Segoe UI",system-ui,sans-serif`;
    ctx.save();
    // Under the partner portrait and health bar, clear of the centre banner on short landscape screens.
    ctx.font = F(800, 13); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const txt = run.phase === 'break' ? G.L('event.hudBreak', run.floor) : G.L('event.hud', run.floor, Math.min(run.wave, D().WAVES), D().WAVES);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,6,24,.85)'; ctx.fillStyle = '#d8c8ff';
    const badge = floorBadge(), tx = badge ? 96 : 76;
    if (badge) { ctx.imageSmoothingEnabled = false; ctx.drawImage(badge, 76, 55, 16, 16); }
    ctx.strokeText(txt, tx, 56); ctx.fillText(txt, tx, 56);
    const near = pl && run.candles.filter(c => !c.lit).sort((a, b) => G.U.dist2(a.x, a.y, pl.x, pl.y) - G.U.dist2(b.x, b.y, pl.x, pl.y))[0];
    if (near) {
      const s = G.Camera.scale, sx = (near.x - G.Camera.left()) * s, sy = (near.y - G.Camera.top()) * s;
      if (sx < 0 || sy < 0 || sx > w || sy > h) {
        const a = Math.atan2(sy - h / 2, sx - w / 2), r = Math.min(w, h) / 2 - 34;
        const px = w / 2 + Math.cos(a) * r, py = h / 2 + Math.sin(a) * r;
        ctx.translate(px, py); ctx.rotate(a);
        ctx.fillStyle = 'rgba(255,214,120,.85)';
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -7); ctx.lineTo(-2, 0); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }

  // ---------- end of run ----------

  /* Close the mode and return the run result in the /api/event/finish shape (without runId). */
  function finish(pl, time) {
    if (!run) return null;
    const r = run; run = null;
    return { info: r.info, result: { floors: r.cleared, gengar: r.cleared >= D().FINAL.floor, floorTime_s: r.cleared ? Math.min(r.floorTime, Math.floor(time)) : 0,
      time_s: Math.floor(time), kills: pl ? pl.kills : 0, level: pl ? pl.level : 1, bosses: r.bosses, noHeal: r.noHeal, lit: r.lit, mon: r.mon,
      // The event has its own rules version, sent in the state answer; the run board's version is the fallback.
      rules: (G.Event.state && Number.isSafeInteger(G.Event.state.rules)) ? G.Event.state.rules : G.RULES_VERSION } };
  }

  /* Run summary box: send a clean ranked result once and show the candles credited by the server. */
  async function afterRun(done, ok) {
    const box = document.getElementById('over-rank');
    if (!done || !box) return;
    const esc = s => G.OnlineUI.esc(s), res = done.result;
    const line = `<p class="sub">${esc(G.L('event.summary', res.floors, G.U.mmss(res.floorTime_s), res.lit))}</p>`;
    if (!done.info.ranked) { box.innerHTML = line + `<p class="sub">${esc(G.L('event.training'))}</p>`; return; }
    if (!ok) { box.innerHTML = line + `<p class="sub">${esc(G.L('event.notListed'))}</p>`; return; }
    box.innerHTML = line + `<p class="sub">${esc(G.L('online.loading'))}</p>`;
    const r = await G.Event.finishRun(Object.assign({ runId: done.info.runId }, res));
    // API v1.1: a run kept off the board for review still credits its candles ({listed:false, candles, total}).
    if (r.ok && !r.body.listed && Number.isFinite(r.body.candles)) {
      box.innerHTML = line + `<div class="on-rank gc-over"><b>${esc(G.L('event.candlesGot', r.body.candles | 0, r.body.total | 0))}</b><span>${esc(G.L('event.notListed'))}</span></div>`;
      G.Event.config(true);
      return;
    }
    if (!r.ok || !r.body.listed) {
      box.innerHTML = line + `<p class="sub">${esc(G.L(r.status === 200 ? (r.body && r.body.error === 'inactive' ? 'event.closed' : 'event.notListed') : 'online.offline'))}</p>`;
      return;
    }
    const b = r.body, best = b.best || {};
    const unlocked = (b.unlocked || []).map(id => { try { return G.L('event.ach.' + id); } catch (e) { return id; } });
    box.innerHTML = line + `<div class="on-rank gc-over"><b>${esc(G.L('event.candlesGot', b.candles | 0, b.total | 0))}</b>
      ${b.firstOfDay ? `<span class="gc-first">${esc(G.L('event.firstRunX2'))}</span>` : ''}
      ${best.rank ? `<span>${esc(G.L('event.bestPlace', best.rank, best.floors | 0))}</span>` : ''}
      ${unlocked.length ? `<span>${esc(G.L('event.achNew', unlocked.join(', ')))}</span>` : ''}</div>`;
    G.Event.config(true);
  }

  return {
    begin, update, drawables, drawDark, drawScreen, finish, afterRun,
    get active() { return !!run; }, get floor() { return run ? run.floor : 0; }, get wave() { return run ? run.wave : 0; },
    get run() { return run; },
    // Exposed for tests: pure helpers with no side effects.
    _test: { defOf, bossDef, bossDex, tierOf, floorT, endless, sightOf, poolOf }
  };
})();
