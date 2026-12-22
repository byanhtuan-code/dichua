/* Species copies. Each entry of save.owned[dex] and save.shiny[dex] counts copies:
 * got = copies received and kept, out = copies given away (trading, later), used = copies invested in
 * partner stars (1.6, systems/stars.js); rec = manually recycled copies; copies = got - out - used - rec.
 * Old entries without the fields count as got 1, out 0. A new copy from any source is kept while
 * fewer than G.COPY_CAP copies exist; above the cap it is recycled into the old coin reward, unless
 * the player turned recycling off (save.settings.recycle === false), in which case got grows to 999. */
G.Copies = (() => {
  const MAX_GOT = 999;
  const integer = (v, fallback = 0) => Number.isSafeInteger(v) && v >= 0 ? v : fallback;
  const gotOf = e => integer(e && e.got, 1);
  const outOf = e => integer(e && e.out);
  const usedOf = e => integer(e && e.used);
  const recOf = e => integer(e && e.rec);
  function count(e) { return e ? Math.max(0, gotOf(e) - outOf(e) - usedOf(e) - recOf(e)) : 0; }
  function of(save, dex, shiny) { const c = save && (shiny ? save.shiny : save.owned); return count(c && c[dex]); }
  function recycleOn(save) { return !(save && save.settings && save.settings.recycle === false); }
  function setRecycle(save, on) {
    if (!save.settings || typeof save.settings !== 'object') save.settings = {};
    save.settings.recycle = !!on;
  }

  /* Whether add() would keep another copy instead of recycling it: the same rule as below, in one place, so a caller
     that has to decide before spending something (a free banner choice) asks instead of guessing. */
  function canAdd(save, dex, shiny) {
    const coll = save && (shiny ? save.shiny : save.owned), e = coll && coll[dex];
    if (!e) return true;
    return (count(e) < G.COPY_CAP || !recycleOn(save)) && gotOf(e) < MAX_GOT;
  }

  /* Record one copy of dex (shiny or normal). A shiny also grants the normal form when it is missing.
     Returns { isNew, copies, recycled }; the caller pays its usual reward only when recycled. */
  function add(save, dex, shiny, from) {
    save.owned = save.owned || {};
    save.shiny = save.shiny || {};
    const coll = shiny ? save.shiny : save.owned, newSpecies = !save.owned[dex];
    const iv = G.IvEv?.added(save, dex, newSpecies, from) ?? null;
    const result = iv === null ? {} : { iv };
    if (shiny && !save.owned[dex]) save.owned[dex] = { at: Date.now(), from, got: 1, out: 0, rec: 0 };
    const e = coll[dex];
    if (!e) { coll[dex] = { at: Date.now(), from, got: 1, out: 0, rec: 0 }; return { isNew: true, copies: 1, recycled: false, ...result }; }
    const n = count(e);
    if (canAdd(save, dex, shiny)) {
      e.got = gotOf(e) + 1;
      e.out = outOf(e);
      return { isNew: false, copies: n + 1, recycled: false, ...result };
    }
    return { isNew: false, copies: n, recycled: true, ...result };
  }

  /* Cloud merge: got, out, used and rec take maxima, so spent copies cannot return from another device.
     Entries without counters stay untouched. */
  function mergeEntry(merged, a, b) {
    if (!a || !b) return merged;
    if (['got', 'out', 'used', 'rec'].every(k => a[k] == null && b[k] == null)) return merged;
    const r = Object.assign({}, merged, { got: Math.max(gotOf(a), gotOf(b)), out: Math.max(outOf(a), outOf(b)) });
    const used = Math.max(usedOf(a), usedOf(b));
    if (used) r.used = used;
    if (a.rec != null || b.rec != null) r.rec = Math.max(recOf(a), recOf(b));
    return r;
  }

  /* One id form for every favorite entry: a legacy number (or numeric string) or the picker's { dex, shiny } object. The species is
     favorite regardless of the shiny flag. Anything else (null, other shapes, non-numeric) normalizes to 0 and matches nothing. */
  function favoriteId(entry) {
    const raw = entry !== null && typeof entry === 'object' ? entry.dex : entry;
    const n = typeof raw === 'string' && /^[0-9]{1,9}$/.test(raw) ? Number(raw) : raw;
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }
  /* Favorite by the PC heart or by a profile slot, either entry shape. Used for trade and recycle; the partner is NOT a favorite here. */
  function isFavorite(save, dex) {
    const id = favoriteId(dex);
    if (!id || !save) return false;
    return !!(save.fav && save.fav[id] && save.fav[id].on) ||
      !!(save.profile && Array.isArray(save.profile.favs) && save.profile.favs.some(f => favoriteId(f) === id));
  }
  function protectedSpecies(save, dex) {
    return !!save && (String(save.partner) === String(dex) || isFavorite(save, dex));
  }
  const recyclable = (save, dex, shiny) => protectedSpecies(save, dex) ? 0 : Math.max(0, of(save, dex, shiny) - 1);
  function mergeFav(a = {}, b = {}) {
    const r = {};
    for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = a[d], y = b[d];
      // Equal timestamps resolve to off on both devices, including explicit un-favorite tombstones.
      const v = !x ? y : !y ? x : x.at > y.at ? x : y.at > x.at ? y : { on: x.on && y.on, at: x.at };
      if (v && typeof v.on === 'boolean' && Number.isSafeInteger(v.at) && v.at >= 0) r[d] = { on: v.on, at: v.at };
    }
    return r;
  }
  function plan(save, requests) {
    if (!save || !Array.isArray(requests) || !requests.length) return { ok: false, reason: 'empty' };
    const items = [], seen = new Set(); let dust = 0, shiny = 0, total = 0;
    for (const x of requests) {
      const p = x && G.DEX_BY[x.dex], key = x && x.dex + ':' + !!x.shiny;
      if (!p || seen.has(key) || !Number.isSafeInteger(x.qty) || x.qty < 1 || x.qty > recyclable(save, x.dex, !!x.shiny)) return { ok: false, reason: 'copies' };
      const rate = G.Gacha && G.Gacha.REFUND[p.rarity];
      if (!Number.isSafeInteger(rate) || rate < 0) return { ok: false, reason: 'rate' };
      seen.add(key);
      const e = (x.shiny ? save.shiny : save.owned)[x.dex];
      items.push({ dex: +x.dex, shiny: !!x.shiny, qty: x.qty, stamp: JSON.stringify(e) });
      dust += rate * (x.shiny ? 3 : 1) * x.qty; total += x.qty; if (x.shiny) shiny += x.qty;
    }
    return { ok: true, items, dust, total, shiny };
  }
  // The caller stages this plan outside the save during the undo window; apply exactly once afterwards.
  function recycle(save, pending) {
    if (!pending || !pending.ok) return { ok: false, reason: 'empty' };
    const fresh = plan(save, pending.items);
    if (!fresh.ok || JSON.stringify(fresh) !== JSON.stringify(pending)) return { ok: false, reason: 'changed' };
    if (!Number.isSafeInteger(save.coins) || save.coins < 0 || !Number.isSafeInteger(save.coins + fresh.dust)) return { ok: false, reason: 'dust' };
    for (const x of fresh.items) {
      const e = (x.shiny ? save.shiny : save.owned)[x.dex]; e.rec = recOf(e) + x.qty;
    }
    save.coins += fresh.dust;
    save.pcVersion = 1;
    return { ok: true, dust: fresh.dust, total: fresh.total };
  }
  return { MAX_GOT, count, of, add, canAdd, recycleOn, setRecycle, mergeEntry, protectedSpecies, isFavorite, favoriteId, recyclable, mergeFav, plan, recycle };
})();
