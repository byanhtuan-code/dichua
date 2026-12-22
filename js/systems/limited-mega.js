/* Limited Mega banner accounting. One lifetime pull counter carries every threshold: the 600th pull grants the
 * normal form of the Mega selected at that pull, the 1200th its shiny form, the 1500th a universal Mega stone (the
 * normal form of any collected-catalog form, kept while all are already open). Every 100, 200 and 500 pulls create a
 * free choice of a Rare, Epic or Legendary species from the banner pool; the choice itself is the exactly-once
 * receipt, so an unused choice and an unused stone survive the window and a replay cannot grant twice. No run
 * transformation or combat effect: ownership is a collection record, and the `limited` source is already reserved
 * by C3's ledger. `merge` keeps the counter and every receipt across two copies of one save, so another tab, another
 * device or an older client cannot erase paid progress or make the same pull pay twice. */
G.Limited = (() => {
  const C = () => G.LIMITED_MEGA;
  const blank = () => ({ v: 1, total: 0, receipts: {}, owned: {}, shiny: {}, windows: {}, selected: null, picks: {}, stones: {} });
  function data(save) {
    if (!save.limitedMega || typeof save.limitedMega !== 'object' || Array.isArray(save.limitedMega)) save.limitedMega = blank();
    const d = save.limitedMega;
    if (!Number.isSafeInteger(d.total) || d.total < 0) d.total = 0;
    for (const key of ['receipts', 'owned', 'shiny', 'windows', 'picks', 'stones']) {
      if (!d[key] || typeof d[key] !== 'object' || Array.isArray(d[key])) d[key] = {};
    }
    return d;
  }
  const forms = () => C().forms;
  const form = key => [...forms(), ...(C().legacyForms || [])].find(f => f.key === key) || null;
  /* The rule lives in js/systems/limited-merge.js, which the Pages Function imports too, so the browser and the
   * server cannot drift apart. */
  const merge = (older, newer) => (G.LimitedMerge ? G.LimitedMerge.mergeLimitedMega(older, newer) : null);
  const selected = save => form(data(save).selected) || forms()[0];
  function select(save, key) {
    if (!forms().some(f => f.key === key)) return false;
    data(save).selected = key;
    return true;
  }
  /* The banner draws from ordinary generation pools (I-II), preserving the existing rarity odds. */
  const inPool = mon => !!mon && C().poolGens.includes(mon.gen);
  /* C3 supplies the server clock. The gate is closed when the module is missing or has not answered `true`: a page
   * where js/systems/limited-clock.js failed to load must not open the banner outside its window. */
  const canPull = () => !!G.LimitedWindow && G.LimitedWindow.live() === true;
  const receiptKey = (save, kind, count) => 'limited:' + (save.created ?? 'na') + ':' + kind + ':' + count;
  const counter = (total, every) => ({ progress: total % every, to: every - (total % every) });
  // Read-only inventory for the collection view; opening that view must not normalize or write a save.
  const availableStones = save => Object.values(save?.limitedMega?.stones || {}).filter(s => s && s.used !== true).map(s => ({ ...s }));
  function progress(save) {
    const d = data(save), total = d.total;
    return {
      total,
      normal: counter(total, C().guarantee),
      shiny: counter(total, C().shinyGuarantee),
      stone: counter(total, C().universalStone),
      picks: C().picks.map(p => ({ every: p.every, rarity: p.rarity, ...counter(total, p.every) })),
      availablePicks: Object.values(d.picks).filter(p => p && p.used !== true).map(p => ({ ...p })),
      availableStones: availableStones(save),
      owned: { ...d.owned }, shinyOwned: { ...d.shiny }
    };
  }
  /* Form guarantees: the normal/shiny form of the target selected at that pull. */
  function grantForm(d, save, count, target, kind, windowId) {
    const id = receiptKey(save, kind, count);
    if (d.receipts[id]) return null;
    const receipt = { id, atPull: count, window: windowId, form: target.key, dex: target.dex, kind };
    if (kind === 'normal' && d.owned[target.key] === true) {
      const stoneType = 'regional:' + target.regionId;
      d.receipts[id] = receipt;
      d.stones[id] = { id, atPull: count, window: windowId, used: false, form: null, stoneType, quantity: 1, sourceForm: target.key };
      return { ...receipt, kind: 'regionalStone', stoneType, quantity: 1 };
    }
    d.receipts[id] = receipt;
    d.owned[target.key] = true;
    if (kind === 'shiny') d.shiny[target.key] = true;
    return receipt;
  }
  /* The universal stone stays as a stored token when every form is already open. */
  function grantStone(d, save, count, windowId) {
    const id = receiptKey(save, 'stone', count);
    if (d.stones[id]) return null;
    d.stones[id] = { id, atPull: count, window: windowId, used: false, form: null };
    return { id, atPull: count, kind: 'stone' };
  }
  function grantPick(d, save, count, rarity, windowId) {
    const id = receiptKey(save, 'pick' + rarity, count);
    if (d.picks[id]) return null;
    d.picks[id] = { id, atPull: count, window: windowId, rarity, used: false, dex: null };
    return { id, atPull: count, kind: 'pick', rarity };
  }
  /* Pay for n pulls on the banner and create every receipt the counter crosses, in threshold order. */
  function apply(save, n, use = 't1', windowId = '') {
    const d = data(save), before = d.total, target = selected(save);
    if (!target) return null;
    const results = G.Gacha.pullBanner(save, n, use, { key: C().banner, eligible: inPool, gate: canPull });
    if (!results) return null;
    const earned = [];
    for (let i = 1; i <= n; i++) {
      const count = before + i;
      if (count % C().universalStone === 0) { const r = grantStone(d, save, count, windowId); if (r) earned.push(r); }
      if (count % C().shinyGuarantee === 0) { const r = grantForm(d, save, count, target, 'shiny', windowId); if (r) earned.push(r); }
      if (count % C().guarantee === 0) { const r = grantForm(d, save, count, target, 'normal', windowId); if (r) earned.push(r); }
      for (const pick of C().picks) {
        if (count % pick.every !== 0) continue;
        const r = grantPick(d, save, count, pick.rarity, windowId);
        if (r) earned.push(r);
      }
    }
    d.total = before + n;
    d.selected = target.key;
    const row = d.windows[windowId] || (d.windows[windowId] = { pulls: 0 });
    row.pulls += n;
    return { results, earned, total: d.total, progress: progress(save) };
  }
  /* Why a free choice cannot be spent yet, or 'ok'. `cap` is decided before the choice is spent: a full stack would
   * be recycled into coins, so the choice would be lost for nothing. */
  function pickGate(save, id, dex) {
    const d = data(save), pick = d.picks[id], mon = (G.DEX_BY && G.DEX_BY[dex]) || G.DEX.find(p => p.dex === dex);
    if (!pick || pick.used === true) return 'pick';
    if (!mon || !inPool(mon)) return 'pool';
    if (mon.rarity !== pick.rarity) return 'rarity';
    if (G.Copies.canAdd && !G.Copies.canAdd(save, dex, false)) return 'cap';
    return 'ok';
  }
  /* Spend a free species choice: exactly once, only for a pending pick, only a species of that rarity from the pool,
   * and only while the copy it grants would be kept. */
  function choosePick(save, id, dex) {
    const d = data(save), pick = d.picks[id];
    if (pickGate(save, id, dex) !== 'ok') return false;
    pick.used = true; pick.dex = dex;
    d.receipts[receiptKey(save, 'pickUse' + pick.rarity, pick.atPull)] = { atPull: pick.atPull, dex, rarity: pick.rarity, kind: 'pick' };
    G.Copies.add(save, dex, false, 'limited-pick');
    return true;
  }
  /* Spend the universal stone on the normal form of any catalog form; an owned form is refused, so a stone earned
   * while all forms are open stays stored for later. */
  function chooseStone(save, id, formKey) {
    const d = data(save), stone = d.stones[id], target = form(formKey);
    if (!stone || stone.used === true || !target || d.owned[target.key]) return false;
    if (stone.stoneType && stone.stoneType !== 'regional:' + target.regionId) return false;
    stone.used = true; stone.form = target.key;
    // A gift stone is not a banner threshold: its receipt carries the gift id, so two campaigns never overwrite one
    // receipt. Normal universal stones keep the line/threshold key the proof already knows.
    // The receipt line is the stone's OWN line, never the current save line: an imported or merged save can carry a
    // younger/older `created` than the token was issued on, and a receipt written under the save line was then
    // orphaned — the token stayed spent while ownership could not be proved (Discord bug, 11.11.2026).
    // A gift token has no line: its receipt uses the fixed line 0 (the reader ignores the line for gifts), so an
    // unexpected `created` can never produce an unparseable `limited:na:…` receipt (C13 P2-1).
    const line = /^limited:(\d+):/.exec(id)?.[1];
    const receipt = stone.stoneType ? id.replace(':normal:', ':regionalUse:') : stone.gift
      ? 'limited:0:stoneUse:gift:' + stone.gift
      : 'limited:' + (line || String(save.created ?? 'na')) + ':stoneUse:' + stone.atPull;
    d.receipts[receipt] = { atPull: stone.atPull, form: target.key, kind: 'stone', ...(stone.stoneType ? { stoneType: stone.stoneType } : {}), ...(stone.gift ? { gift: stone.gift } : {}) };
    d.owned[target.key] = true;
    // Self-check: a spend must be provable from the token it came from. If the written receipt does not describe this
    // token and this form, the spend is rolled back instead of letting the stone disappear without a Mega. Stones are
    // never returned automatically: this guard only refuses to record an unprovable spend.
    if (!spendProvable(d, receipt, id, target.key)) {
      delete d.receipts[receipt];
      stone.used = false; stone.form = null;
      if (!Object.entries(d.receipts).some(([key, r]) => r?.form === target.key && ['normal', 'shiny', 'stone'].includes(r.kind))) delete d.owned[target.key];
      return false;
    }
    return true;
  }
  /* A recorded spend is provable when the token itself says it was spent on that form and the receipt agrees. This
   * catches a receipt that did not stick (the write was dropped) and a receipt written under a foreign line — the
   * original Discord bug. It cannot re-derive ownership from the age of the save: the receipt is built two lines above
   * from the same values, so the only real failure it guards is a write that did not persist. */
  function spendProvable(d, receipt, stoneId, formKey) {
    const stone = d.stones[stoneId], r = d.receipts[receipt];
    if (!stone || stone.used !== true || stone.form !== formKey || !r || r.form !== formKey || r.atPull !== stone.atPull) return false;
    const stoneLine = /^limited:(\d+):/.exec(stoneId)?.[1];
    const receiptLine = /^limited:(\d+):/.exec(receipt)?.[1];
    // Gift tokens carry no line of their own; their receipt must sit on the fixed gift line and name the same gift.
    if (!stoneLine) return stoneId === 'gift:' + stone.gift && receipt === 'limited:0:stoneUse:gift:' + stone.gift && receiptLine === '0';
    return !!receiptLine && receiptLine === stoneLine;
  }
  /* A campaign gift stores a universal stone token with a deterministic id, so two tabs, a reload, a replayed claim
   * or a re-applied entitlement cannot create a second stone; it spends through the same chooseStone rule. */
  function grantGiftStone(save, giftId) {
    if (typeof giftId !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(giftId)) return null;
    const d = data(save), id = 'gift:' + giftId;
    if (d.stones[id]) return null;
    d.stones[id] = { id, atPull: 0, window: 'gift:' + giftId, used: false, form: null, gift: giftId };
    return { id, kind: 'stone', gift: giftId };
  }
  /* Banner species of one rarity: the odds screen shows how many of them the player owns. */
  const pool = rarity => G.DEX.filter(p => inPool(p) && p.rarity === rarity);
  return { data, forms, form, selected, select, inPool, canPull, pool, progress, apply, merge, choosePick, pickGate, chooseStone, grantGiftStone, availableStones, receiptId: receiptKey };
})();
