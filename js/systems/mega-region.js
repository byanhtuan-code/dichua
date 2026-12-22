/* Mega access A2 model: region Mega stones from region-banner pulls, one target per region with a pity, and Mega levels
 * from extra stones. One file, two loaders like js/systems/limited-merge.js: `G.MegaRegion` in the page and
 * `globalThis.MegaRegion` in the Worker, so the save route merges under exactly the client's rule.
 *
 * Save fields (both additive; an older client neither reads nor writes them):
 *   save.megaRegion = { v, target: {region: formKey|null}, miss: {region: n}, drops: {region: n},
 *                       stones: {id: {id, region, form, shiny, at, used, use}}, receipts: {id: {...}} }
 *   save.megaLevel  = { formKey: { r: [stoneId, ...] } }   level = min(levelMax, proven ids in r)
 *
 * Every stone is a receipt keyed by a unique id written in the same synchronous save change as the pull that paid for
 * it, so the existing single commit (gacha-ui commitPull) and the server's revision CAS make it atomic. A stone is
 * applied at once when it can be (unlock, shiny unlock, or +1 level); otherwise it stays stored with used:false.
 * Nothing is ever converted or deleted. Merge only unites: a stone or receipt seen by either copy survives, a spent
 * stone stays spent, and a level counts a stone id once however many copies list it. */
(function (root) {
  const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = v => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  const C = () => root.MEGA_REGION_POOLS;
  const USE_RANK = { unlock: 4, shiny: 3, dust: 2, level: 1 };
  const HIDDEN = ['382/f/0001'];
  // Boss-only forms made playable by a move flag (js/data/mega-new-forms.js) never drop, even while playable: pools are the
  // owner's decision. Before the flag these forms were not playable, so every pool is exactly as before.
  // T094: the lift is a catalog entry marked pool:true (page: PLAYER_MEGAS while the move flag and mega780PoolV1 are both on;
  // Worker: server/mega-new-forms-grant.js under the same rule). An unmarked entry, as in every catalog before, never drops.
  const NO_DROP = Object.freeze(['780/f/0001']);
  // The default playable set (no catalog passed): PLAYER_MEGAS minus the forms a move flag alone made playable (MEGA_POOL_HELD,
  // js/data/mega-new-forms.js), so such a flag never changes a pool. A passed catalog is used exactly as given. The Worker has no
  // held forms.
  const catalog = megas => megas || (root.PLAYER_MEGAS || []).filter(m => !(root.MEGA_POOL_HELD || []).includes(m.key));
  const playableKeys = megas => new Set(catalog(megas).map(m => m.key));
  const dropsFor = megas => { const lifted = new Set(catalog(megas).filter(m => m.pool === true).map(m => m.key));
    return key => !HIDDEN.includes(key) && (!NO_DROP.includes(key) || lifted.has(key)); };

  /* Forms of a region that can drop now: listed in the pool, a playable Mega, not hidden. The rest are "coming". */
  function ownPool(region, megas) {
    const listed = (C()?.regions?.[region]) || [];
    const playable = playableKeys(megas), drops = dropsFor(megas);
    return listed.filter(key => playable.has(key) && drops(key));
  }
  /* 1.46 banner Mega: `open` is true only while the banner's server flag is on (MEGA_BANNER_OPEN_POOL for an 'open'
   * banner, MEGA_LIMITED_DROPS for 'limited'); the caller passes it, the model never reads a flag. Off (or omitted),
   * every banner keeps exactly the A2 pool above. On: an 'open' banner draws from the union of the ready region pools,
   * the Limited banner from its featured forms, both filtered like any pool. */
  const bannerOf = region => C()?.banners?.[region] || null;
  function pool(region, megas, open) {
    const b = open === true ? bannerOf(region) : null;
    if (!b) return ownPool(region, megas);
    if (b.pool === 'open') return [...new Set((C().openFrom || []).flatMap(r => ownPool(r, megas)))];
    if (b.pool === 'limited') {
      const playable = playableKeys(megas), drops = dropsFor(megas);
      return [...new Set((root.LIMITED_MEGA?.forms || []).map(f => f.key))].filter(key => playable.has(key) && drops(key));
    }
    return [];
  }
  /* The drop table of one banner: its own draft row while its flag is on, else the approved A2 table. */
  function rates(region, open) {
    const b = open === true ? bannerOf(region) : null, c = C();
    return b ? { dropOneIn: b.dropOneIn, shinyOneIn: b.shinyOneIn, targetShare: b.targetShare, targetPityMisses: b.targetPityMisses, draft: b.draft === true }
      : { dropOneIn: c.dropOneIn, shinyOneIn: c.shinyOneIn, targetShare: c.targetShare, targetPityMisses: c.targetPityMisses, draft: false };
  }
  // A banner's own listed forms that are not ready yet (Alola/Paldea silhouettes); never the open pool.
  const coming = region => ((C()?.regions?.[region]) || []).filter(key => !ownPool(region).includes(key) && !HIDDEN.includes(key));
  const regionOfGen = gen => C()?.genRegion?.[gen] || null;

  const overflowDust = () => { const v = C()?.open?.overflowDust; return Number.isSafeInteger(v) && v > 0 ? v : 0; };
  function blank() { return { v: 1, target: {}, miss: {}, drops: {}, stones: {}, receipts: {} }; }
  /* Normalize in place for a write path only. Read paths use the pure helpers below and never write a save. */
  function data(save) {
    if (!isMap(save.megaRegion)) save.megaRegion = blank();
    const d = save.megaRegion;
    for (const k of ['target', 'miss', 'drops', 'stones', 'receipts']) if (!isMap(d[k])) d[k] = {};
    if (d.pulls !== undefined && !isMap(d.pulls)) d.pulls = {};
    if (!num(d.v)) d.v = 1;
    return d;
  }
  const levels = save => (isMap(save.megaLevel) ? save.megaLevel : (save.megaLevel = {}));

  /* Read only: form -> { shiny } owned through a spent region stone. */
  function ownedForms(save) {
    const out = new Map(), stones = isMap(save?.megaRegion?.stones) ? save.megaRegion.stones : {};
    for (const s of Object.values(stones)) {
      if (!isMap(s) || s.used !== true || typeof s.form !== 'string') continue;
      if (s.use === 'unlock') out.set(s.form, { shiny: (out.get(s.form)?.shiny) || s.shiny === true });
      if (s.use === 'shiny') out.set(s.form, { shiny: true });
    }
    return out;
  }
  /* Read only: proven level ids of one form. A region stone proves an id when it is spent as a level on that form.
   * Stored limited stones would prove one only after the owner answers open question 2 (oldStonesLevelUp). */
  function levelIds(save, formKey, withOld) {
    const row = isMap(save?.megaLevel) ? save.megaLevel[formKey] : null;
    if (!isMap(row) || !Array.isArray(row.r)) return [];
    const stones = isMap(save?.megaRegion?.stones) ? save.megaRegion.stones : {};
    // 'lim:<id>' names a limited universal stone (owner answer Q2). It proves a level only with MEGA_OLD_STONE_LEVELS
    // on (withOld) and only when the limited ledger itself holds that stone spent as a level on this form, so a stone
    // spent as an unlock there (merge: unlock wins) never counts. Regional and unspent tokens never count.
    const limited = isMap(save?.limitedMega?.stones) ? save.limitedMega.stones : {};
    const okOld = id => { const s = limited[id.slice(4)]; return withOld === true && isMap(s) && !s.stoneType && s.used === true && s.use === 'level' && s.form === formKey; };
    const ok = id => { if (id.startsWith('lim:')) return okOld(id); const s = stones[id]; return isMap(s) && s.used === true && s.use === 'level' && s.form === formKey; };
    return [...new Set(row.r.filter(id => typeof id === 'string' && ok(id)))];
  }
  const level = (save, formKey, withOld) => Math.min(num(C()?.levelMax), levelIds(save, formKey, withOld).length);
  /* Stat multipliers for a Mega form at activation. 1/1 when MEGA_LEVELS is off or the form has no level. */
  function bonus(save, formKey, levelsOn, withOld) {
    if (levelsOn !== true) return { attack: 1, hp: 1, level: 0 };
    const lv = level(save, formKey, withOld);
    return { attack: 1 + lv * C().levelDamage, hp: 1 + lv * C().levelHp, level: lv };
  }

  function levelRow(save, formKey) {
    const L = levels(save), row = isMap(L[formKey]) ? L[formKey] : (L[formKey] = { r: [] });
    if (!Array.isArray(row.r)) row.r = [];
    return row;
  }
  function target(save, region, megas, open) {
    const key = save?.megaRegion?.target?.[region];
    return typeof key === 'string' && pool(region, megas, open).includes(key) ? key : null;
  }
  function setTarget(save, region, key, open) {
    if (key !== null && !pool(region, undefined, open).includes(key)) return false;
    const d = data(save);
    // Spec 1.46 assumption 3: the per-region pity counter is kept when the target changes; the guaranteed stone goes to
    // the target selected at that moment (Review A F7).
    d.target[region] = key;
    return true;
  }
  /* Stones left before the target is guaranteed (1..misses+1), or null without a target. */
  function pityLeft(save, region, open) {
    if (!target(save, region, undefined, open)) return null;
    return Math.max(1, rates(region, open).targetPityMisses + 1 - num(save?.megaRegion?.miss?.[region]));
  }

  /* Apply one stored stone where it can go. `owns(form)` (true/false, or null when unknown) and `shinyOwns(form)`
   * include every ownership source.
   * Returns the use, or null when the stone stays stored (level max, levels off, or no rule yet). */
  function applyStone(save, stone, ctx) {
    if (stone.used === true) return stone.use || null;
    const owned = ctx.owns(stone.form), shinyOwned = ctx.shinyOwns(stone.form);
    // ctx.levelOf (server): the level proven by server spend rows, never the save's own level map (Review A F2).
    const levelNow = typeof ctx.levelOf === 'function' ? ctx.levelOf(stone.form) : level(save, stone.form, ctx.withOld);
    // Unknown ownership (the entitlement source has not answered) never guesses: the stone stays stored.
    if (owned !== true && owned !== false) return null;
    let use = null;
    if (!owned) use = 'unlock';
    else if (stone.shiny === true && !shinyOwned) use = 'shiny';
    else if (ctx.levels === true && levelNow < C().levelMax) use = 'level';
    else if (ctx.levels === true && overflowDust() > 0) use = 'dust';   // Owner answer Q1: level max -> dust.
    if (!use) return null;
    if (use === 'dust' && !(Number.isSafeInteger(save.coins) && save.coins >= 0 && Number.isSafeInteger(save.coins + overflowDust()))) return null;
    stone.used = true; stone.use = use;
    const receipt = { kind: use, form: stone.form, shiny: stone.shiny === true, at: stone.at };
    if (use === 'dust') { stone.dust = overflowDust(); receipt.dust = stone.dust; save.coins += stone.dust; }
    data(save).receipts['use:' + stone.id] = receipt;
    if (use === 'level') {
      const L = levels(save), row = isMap(L[stone.form]) ? L[stone.form] : (L[stone.form] = { r: [] });
      if (!Array.isArray(row.r)) row.r = [];
      if (!row.r.includes(stone.id)) row.r.push(stone.id);
    }
    return use;
  }

  /* Roll the Mega stone for n pulls on generation banner `gen`, after the ordinary pull succeeded and before its single
   * commit. ctx: { rng, nonce, owns, shinyOwns, levels }. Each pull is one independent roll (a ten-pull is ten). */
  function roll(save, gen, n, ctx) {
    // ctx.megas: the playable Mega list where no page global exists (the server roll, server/mega-region-server.js).
    // ctx.open: the banner's 1.46 flag (see pool); ctx.region names a banner without a generation ('limited').
    const region = typeof ctx.region === 'string' ? ctx.region : regionOfGen(gen), list = region ? pool(region, ctx.megas, ctx.open) : [];
    if (!list.length || !Number.isSafeInteger(n) || n <= 0) return [];
    const cfg = rates(region, ctx.open), rng = ctx.rng, out = [];
    for (let i = 0; i < n; i++) {
      if (!(rng() < 1 / cfg.dropOneIn)) continue;
      const d = data(save), goal = target(save, region, ctx.megas, ctx.open);
      const shiny = rng() < 1 / cfg.shinyOneIn;
      let form;
      if (goal) {
        const others = list.filter(k => k !== goal);
        const hit = !others.length || num(d.miss[region]) >= cfg.targetPityMisses || rng() < cfg.targetShare;
        form = hit ? goal : others[Math.floor(rng() * others.length)];
        d.miss[region] = hit ? 0 : num(d.miss[region]) + 1;
      } else form = list[Math.floor(rng() * list.length)];
      d.drops[region] = num(d.drops[region]) + 1;
      const at = d.drops[region];
      const id = 'mr:' + (save.created ?? 'na') + ':' + region + ':' + at + ':' + ctx.nonce();
      if (d.stones[id]) continue;                       // A nonce clash never overwrites a stone.
      const stone = { id, region, form, shiny, at, used: false, use: null, target: !!goal && form === goal };
      d.stones[id] = stone;
      d.receipts[id] = { kind: 'drop', region, form, shiny, at };
      const use = applyStone(save, stone, ctx);
      out.push({ id, region, form, shiny, target: stone.target, use, ...(use === 'dust' ? { dust: stone.dust } : {}) });
    }
    return out;
  }

  /* Server mode (the page never rolls): count n region pulls for the server to roll on the next save upload. */
  function countPulls(save, gen, n) {
    const region = regionOfGen(gen);
    if (!region || !pool(region).length || !Number.isSafeInteger(n) || n <= 0) return 0;
    const d = data(save);
    if (!isMap(d.pulls)) d.pulls = {};
    d.pulls[region] = num(d.pulls[region]) + n;
    return n;
  }

  /* Spend a stored stone by player choice (e.g. after MEGA_LEVELS turns on, or when a level frees up). */
  function spendStored(save, stoneId, ctx) {
    const s = save?.megaRegion?.stones?.[stoneId];
    if (!isMap(s) || s.used === true) return null;
    return applyStone(save, s, ctx);
  }
  const storedStones = save => Object.values(isMap(save?.megaRegion?.stones) ? save.megaRegion.stones : {})
    .filter(s => isMap(s) && s.used !== true).map(s => ({ ...s }));

  /* Union of two stone maps. A spent copy wins; between two different spends of one stone the use that keeps
   * ownership wins (unlock > shiny > level), so no merge can lose a form. */
  function uniteStones(a, b) {
    const out = {};
    for (const src of [a, b]) {
      if (!isMap(src)) continue;
      for (const [id, s] of Object.entries(src)) {
        if (!isMap(s)) continue;
        const prev = out[id];
        if (!prev) { out[id] = { ...s }; continue; }
        const pick = (x, y) => {
          if (x.used !== true) return y.used === true ? y : x;
          if (y.used !== true) return x;
          return (USE_RANK[y.use] || 0) > (USE_RANK[x.use] || 0) ? y : x;
        };
        out[id] = { ...pick(prev, s) };
        // Spend precedence cannot replace the original grant's immutable fields.
        for (const k of ['id', 'region', 'form', 'shiny', 'at', 'target'])
          if (Object.hasOwn(prev, k)) out[id][k] = prev[k];
      }
    }
    return out;
  }
  function mergeRegion(older, newer) {
    const a = isMap(older) ? older : null, b = isMap(newer) ? newer : null;
    if (!a) return b; if (!b) return a;
    const stones = uniteStones(a.stones, b.stones), receipts = {};
    for (const src of [a.receipts, b.receipts]) if (isMap(src)) for (const [id, r] of Object.entries(src)) if (isMap(r)) receipts[id] = receipts[id] || { ...r };
    // A use receipt follows the stone's winning use.
    for (const s of Object.values(stones)) if (s.used === true && receipts['use:' + s.id]) receipts['use:' + s.id] = { ...receipts['use:' + s.id], kind: s.use };
    const drops = {}, miss = {}, target = {};
    const regions = new Set([...Object.keys(isMap(a.drops) ? a.drops : {}), ...Object.keys(isMap(b.drops) ? b.drops : {}),
      ...Object.keys(isMap(a.miss) ? a.miss : {}), ...Object.keys(isMap(b.miss) ? b.miss : {})]);
    for (const r of regions) {
      const da = num(a.drops?.[r]), db = num(b.drops?.[r]);
      drops[r] = Math.max(da, db);
      // The pity comes from the copy that saw more drops; on a tie the lower count, so a merge never adds a guarantee.
      miss[r] = da > db ? num(a.miss?.[r]) : db > da ? num(b.miss?.[r]) : Math.min(num(a.miss?.[r]), num(b.miss?.[r]));
    }
    for (const src of [a.target, b.target]) if (isMap(src)) for (const [r, k] of Object.entries(src)) if (k === null || typeof k === 'string') target[r] = k;
    const out = { v: Math.max(num(a.v), num(b.v), 1), target, miss, drops, stones, receipts };
    // Server mode: region pulls the page counted and the server has to roll (lifetime, so a merge takes the max).
    if (isMap(a.pulls) || isMap(b.pulls)) {
      out.pulls = {};
      for (const src of [a.pulls, b.pulls]) if (isMap(src)) for (const [r, n] of Object.entries(src)) out.pulls[r] = Math.max(num(out.pulls[r]), num(n));
    }
    return out;
  }
  function mergeLevel(older, newer) {
    const a = isMap(older) ? older : null, b = isMap(newer) ? newer : null;
    if (!a) return b; if (!b) return a;
    const out = {};
    for (const src of [a, b]) for (const [form, row] of Object.entries(src)) {
      if (!isMap(row) || !Array.isArray(row.r)) continue;
      const prev = out[form]?.r || [];
      out[form] = { r: [...new Set([...prev, ...row.r.filter(id => typeof id === 'string')])] };
    }
    return out;
  }
  /* Merge both fields of `older` into `result` (the newer copy) in place. Absent on both sides: nothing is written,
   * so a save that never used A2 stays byte-identical. Absent on one side (an old tab): the other side is kept. */
  function mergeInto(result, older) {
    // 1.46 (Review A F1): no merge ever credits coins. Overflow dust is paid only by the server stone spend
    // (server/mega-region-spend.js), in the same D1 transaction that marks the stone spent; every copy that holds that
    // spend descends from the save it wrote, coins included. A copy's stone flags cannot prove whether its coins already
    // hold the payout, so a merge keeps the result's coins as they are and only unites stones, receipts and levels.
    // A contradictory dust/other spend of one stone is still fenced before either copy changes.
    const own = isMap(result?.megaRegion?.stones) ? result.megaRegion.stones : {};
    for (const [id, other] of Object.entries(isMap(older?.megaRegion?.stones) ? older.megaRegion.stones : {})) {
      const here = own[id];
      if (!isMap(here) || !isMap(other) || here.used !== true || other.used !== true) continue;
      if ((here.use === 'dust' || other.use === 'dust') && (here.use !== other.use || here.dust !== other.dust)) {
        const error = new Error('mega-region-spend-conflict');
        error.megaRegionConflict = 'mega-region-spend-conflict';
        throw error;
      }
    }
    const candidate = { ...result };
    for (const [field, fn] of [['megaRegion', mergeRegion], ['megaLevel', mergeLevel]]) {
      const has = o => !!o && Object.prototype.hasOwnProperty.call(o, field) && isMap(o[field]);
      if (!has(result) && !has(older)) continue;
      const merged = fn(has(older) ? older[field] : null, has(result) ? result[field] : null);
      if (merged) candidate[field] = merged;
    }
    // Two devices may each legitimately spend the last level slot. Refuse that automatic merge before changing
    // either copy: the authoritative save keeps the losing stone unspent for a subsequent max-level dust spend.
    // Include old universal tokens too when their post-window ledger proves them.
    for (const form of Object.keys(isMap(candidate.megaLevel) ? candidate.megaLevel : {})) {
      if (levelIds(candidate, form, true).length > num(C()?.levelMax)) {
        const error = new Error('mega-region-level-cap');
        error.megaRegionConflict = 'mega-region-level-cap';
        throw error;
      }
    }
    for (const field of ['megaRegion', 'megaLevel']) if (isMap(candidate[field])) result[field] = candidate[field];
    return result;
  }

  /* 1.46 Mega power, the one formula (owner 17.11: additive level): while Mega, damage and HP multipliers are
   * 1.20 + 0.06 x level (G.MEGA_PLAYER base plus levelDamage / levelHp per level, level 0..levelMax). Speed and the
   * KO buff never read it. Level 0 returns the base multipliers exactly. */
  const clampLevel = lv => Math.min(num(C()?.levelMax), num(lv));
  const power = Object.freeze({
    attack: lv => (root.MEGA_PLAYER?.attack ?? 1.2) + clampLevel(lv) * (C()?.levelDamage ?? 0),
    hp: lv => (root.MEGA_PLAYER?.hp ?? 1.2) + clampLevel(lv) * (C()?.levelHp ?? 0)
  });
  root.MegaPower = power;

  root.MegaRegion = Object.freeze({ power, pool, rates, coming, regionOfGen, data, target, setTarget, pityLeft, roll, applyStone,
    spendStored, storedStones, countPulls, levelRow, ownedForms, level, levelIds, bonus, mergeRegion, mergeLevel, mergeInto });
})(typeof G !== 'undefined' ? G : globalThis);
