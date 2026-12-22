/* Merging two copies of save.limitedMega, shared by the browser and the Pages Function. One implementation, two
 * loaders: `G.LimitedMerge` in the page and `globalThis.LimitedMerge` in the Worker, so the server can never keep a
 * second, drifting copy of the rule. The merge only raises: the lifetime counter takes the maximum, receipts,
 * choices and stones are united by id with `used: true` winning, and a spent grant keeps the species, form and pull
 * it was spent on. Nothing here can lower a counter or drop a receipt, so a copy that never opened the banner, or an
 * older client that does not know the field, cannot erase paid progress and the same pull cannot pay twice. */
(function (root) {
  const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = v => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  /* Union of two receipt maps by id: every id of both copies stays, the newer copy wins a field clash, except that a
   * spent grant (`used: true`) always wins. Two devices that spent the same choice offline on different species keep
   * both species in `owned`; the newer spend describes the receipt. */
  function unite(olderMap, newerMap) {
    const out = {};
    for (const src of [olderMap, newerMap]) {
      if (!isMap(src)) continue;
      for (const id of Object.keys(src)) {
        const entry = src[id], prev = out[id];
        if (!isMap(entry)) continue;
        out[id] = Object.assign({}, prev, entry);
        if (entry.used === true || (prev && prev.used === true)) {
          const spent = entry.used === true ? entry : prev;
          out[id].used = true;
          for (const field of ['dex', 'form', 'atPull']) if (spent[field] !== undefined) out[id][field] = spent[field];
        }
      }
    }
    return out;
  }
  function mergeLimitedMega(older, newer) {
    const a = isMap(older) ? older : null, b = isMap(newer) ? newer : null;
    if (!a) return b;
    if (!b) return a;
    const owned = {}, shiny = {}, windows = {};
    for (const src of [a.owned, b.owned]) if (isMap(src)) for (const key of Object.keys(src)) if (src[key]) owned[key] = true;
    for (const src of [a.shiny, b.shiny]) if (isMap(src)) for (const key of Object.keys(src)) if (src[key]) shiny[key] = true;
    for (const src of [a.windows, b.windows]) if (isMap(src)) for (const id of Object.keys(src)) {
      if (!isMap(src[id])) continue;
      const pulls = Math.max(num(src[id].pulls), num((windows[id] || {}).pulls));
      windows[id] = Object.assign({}, windows[id], src[id], { pulls });
    }
    const name = key => (typeof key === 'string' && key ? key : null);
    return {
      v: Math.max(num(a.v), num(b.v), 1),
      total: Math.max(num(a.total), num(b.total)),
      receipts: unite(a.receipts, b.receipts),
      owned, shiny, windows,
      selected: name(b.selected) || name(a.selected),
      picks: unite(a.picks, b.picks),
      stones: unite(a.stones, b.stones)
    };
  }
  /* A short fingerprint of the rules a page plays by: the three thresholds, the free-choice rungs, the pool and the
   * form order. The Worker answers with the fingerprint of its own copy, and a page whose rules differ refuses to
   * pull before anything is spent, so a tab left open across a rule change cannot play the old thresholds. */
  function rulesFingerprint(config) {
    const c = config || {};
    const parts = [num(c.guarantee), num(c.shinyGuarantee), num(c.universalStone), (c.poolGens || []).join('.'),
      (c.picks || []).map(pick => num(pick.every) + ':' + num(pick.rarity)).join(','),
      (c.forms || []).map(f => f.id + '=' + f.key).join(','), c.duplicateNormal || ''].join('|');
    let hash = 0x811c9dc5;
    for (let i = 0; i < parts.length; i++) { hash ^= parts.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
    return ('0000000' + hash.toString(16)).slice(-8);
  }
  /* Canonical save upload retains a complete receipted token and derives missing duplicate tokens.
   * The existing saves revision CAS commits it with the normal receipt, without a new D1 table.
   * Historical normal receipts are not converted: only newly crossed canonical thresholds can pay. */
  function mergeLimitedSave(older, incoming, created, config) {
    const merged = mergeLimitedMega(older, incoming);
    const out = isMap(merged) ? { ...merged } : merged;
    if (!out || !isMap(out)) return out;
    const cfg = config || {}, forms = new Map([...(cfg.forms || []), ...(cfg.legacyForms || [])].map(f => [f.key, f]));
    const regional = s => isMap(s) && typeof s.stoneType === 'string' && s.stoneType.startsWith('regional:');
    // Work on new maps, including when there was no previous Limited state.
    out.stones = { ...(out.stones || {}) }; out.receipts = { ...(out.receipts || {}) };
    // A first cloud load/guest merge can carry a complete token from another local save line.
    // Preserve that existing receipted token; do not convert historical normal receipts without one.
    function importedToken(id, stone) {
      const key = /^limited:(\d+):normal:(\d+)$/.exec(id), r = out.receipts[id], target = forms.get(stone?.sourceForm);
      if (!key || !target || stone.id !== id || stone.quantity !== 1 || stone.atPull !== +key[2] ||
          stone.stoneType !== 'regional:' + target.regionId || !r || r.id !== id || r.kind !== 'normal' ||
          r.form !== target.key || r.dex !== target.dex || r.atPull !== stone.atPull ||
          !Number.isSafeInteger(stone.atPull) || stone.atPull <= 0 || stone.atPull > num(out.total) || stone.atPull % cfg.guarantee !== 0) return false;
      if (stone.used === true) {
        const use = out.receipts[id.replace(':normal:', ':regionalUse:')], spentOn = forms.get(stone.form);
        if (!spentOn || stone.stoneType !== 'regional:' + spentOn.regionId || !use || use.kind !== 'stone' ||
            use.form !== stone.form || use.atPull !== stone.atPull || use.stoneType !== stone.stoneType) return false;
      }
      return true;
    }
    for (const [id, stone] of Object.entries(out.stones)) {
      if (regional(stone) && !older?.stones?.[id] && !importedToken(id, stone)) delete out.stones[id];
    }
    for (const [id, stone] of Object.entries(older?.stones || {})) {
      if (!regional(stone)) continue;
      const next = incoming?.stones?.[id];
      const kept = { ...stone };
      if (next?.used === true && stone.used !== true) {
        const target = forms.get(next.form), useId = id.replace(':normal:', ':regionalUse:');
        const use = incoming?.receipts?.[useId];
        if (!target || stone.stoneType !== 'regional:' + target.regionId || !use || use.form !== next.form ||
            use.kind !== 'stone' || use.atPull !== stone.atPull || use.stoneType !== stone.stoneType) throw Error('limited-regional-spend');
        kept.used = true; kept.form = next.form;
      }
      // A spent token keeps its first target/receipt; a stale competing spend cannot unlock another form.
      if (stone.used === true) {
        const useId = id.replace(':normal:', ':regionalUse:');
        if (older.receipts?.[useId]) out.receipts[useId] = { ...older.receipts[useId] };
        if (next?.form && next.form !== stone.form && !older.owned?.[next.form]) {
          const independentlyGranted = Object.entries(out.receipts).some(([key, r]) => key !== useId &&
            r?.form === next.form && ['normal', 'shiny', 'stone'].includes(r.kind));
          if (!independentlyGranted) delete out.owned[next.form];
        }
      }
      out.stones[id] = kept;
      if (older.receipts?.[id]) out.receipts[id] = { ...older.receipts[id] };
    }
    const oldTotal = num(older?.total), newTotal = num(out.total);
    const ownedBefore = { ...(older?.owned || {}) };
    for (const [id, receipt] of Object.entries(incoming?.receipts || {}).sort((a, b) => num(a[1]?.atPull) - num(b[1]?.atPull))) {
      if (!isMap(receipt) || receipt.kind !== 'normal' || receipt.id !== id || older?.receipts?.[id]) continue;
      const count = receipt.atPull, target = forms.get(receipt.form);
      if (!target || !target.regionId || receipt.dex !== target.dex ||
          !Number.isSafeInteger(count) || count <= oldTotal || count > newTotal || count % cfg.guarantee !== 0 ||
          id !== 'limited:' + created + ':normal:' + count) continue;
      const shinyId = 'limited:' + created + ':shiny:' + count, shiny = incoming?.receipts?.[shinyId];
      const simultaneousShiny = count % cfg.shinyGuarantee === 0 && shiny?.id === shinyId && shiny.kind === 'shiny' && shiny.form === target.key && shiny.atPull === count;
      const duplicate = ownedBefore[target.key] === true || simultaneousShiny;
      ownedBefore[target.key] = true;
      if (!duplicate) continue;
      out.stones[id] = { id, atPull: count, window: receipt.window, used: false, form: null,
        stoneType: 'regional:' + target.regionId, quantity: 1, sourceForm: target.key };
      const proposed = incoming?.stones?.[id];
      if (proposed?.used === true) {
        const spentOn = forms.get(proposed.form), useId = id.replace(':normal:', ':regionalUse:');
        const use = incoming?.receipts?.[useId];
        if (!spentOn || out.stones[id].stoneType !== 'regional:' + spentOn.regionId || !use || use.form !== proposed.form ||
            use.kind !== 'stone' || use.atPull !== count || use.stoneType !== out.stones[id].stoneType) throw Error('limited-regional-spend');
        out.stones[id].used = true; out.stones[id].form = proposed.form;
      }
    }
    // One stone, two forms: two copies of the same save spend the same token on different forms, so both write the
    // SAME receipt id (the id names the stone, not the form) with different `form` values. The union keeps one; the
    // other form keeps a bare `owned` flag that the collection already ignores but that would block buying it again
    // forever (C13 P2-2). Drop exactly that flag, leaving genuine legacy flags and the regional cleanup untouched.
    const spentFor = form => Object.values(out.stones || {}).some(stone => isMap(stone) && stone.used === true &&
      stone.form === form && typeof stone.gift !== 'string' &&
      !(typeof stone.stoneType === 'string' && stone.stoneType.startsWith('regional:')));
    for (const [id, receipt] of Object.entries(out.receipts)) {
      if (!isMap(receipt) || receipt.kind !== 'stone' || typeof receipt.form !== 'string') continue;
      for (const src of [older?.receipts, incoming?.receipts]) {
        const other = isMap(src) ? src[id] : null;
        if (!isMap(other) || other.kind !== 'stone' || typeof other.form !== 'string' || other.form === receipt.form) continue;
        const loser = other.form;
        if (spentFor(loser)) continue;
        const otherGrant = Object.entries(out.receipts).some(([key, r]) => key !== id && isMap(r) && r.form === loser &&
          ['normal', 'shiny', 'stone'].includes(r.kind));
        if (!otherGrant) delete out.owned[loser];
      }
    }
    return out;
  }
  root.LimitedMerge = Object.freeze({ mergeLimitedMega, mergeLimitedSave, rulesFingerprint });
})(typeof G !== 'undefined' ? G : globalThis);
