/* Read-only canonical player-form collection. The C8 ledger and receipted limited-banner grants own entitlement;
 * defeated forms are not ownership. */
G.MegaForms = (() => {
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const sources = new Set(['stone', 'limited', 'legacy']);
  const catalog = () => {
    const seen = new Set();
    return Object.freeze((G.MEGA_COLLECTION_CATALOG || G.PLAYER_MEGAS || []).flatMap(m => {
    if (!Number.isSafeInteger(m.dex) || !/^\d{4}$/.test(m.form || '') || !G.DEX_BY[m.dex]) return [];
    const formKey = `${m.dex}/f/${m.form}`;
    if (seen.has(formKey)) return [];
    seen.add(formKey);
    const regions = (G.REGION_DEX?.regions || []).filter(r => r.dex.includes(m.dex));
    return [Object.freeze({ formKey, dex: m.dex, form: m.form, kind: m.kind, previewOnly: m.previewOnly === true,
      regionId: regions.length === 1 ? regions[0].id : null })];
  }));
  };
  let cachedKey = null, cached = Object.freeze([]);

  // In the Limited-only release a readable save is the complete source, including an empty collection.
  // A missing C8 read while C8 is enabled remains unknown; it must never be converted into a negative grant.
  function localReady() {
    const save = G.DB?.save, d = save?.limitedMega;
    const map = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const me = G.Server?.me;
    // Older signed-in /me responses omitted the disabled flag. No response is still unknown.
    const limitedOnly = me?.c8MegaEnabled === false || (me?.signedIn === true && !own(me, 'c8MegaEnabled'));
    return (G.DB?.guest === true || limitedOnly) && !G.DB?.foreign &&
      Number.isSafeInteger(save?.created) && save.created >= 0 && typeof G.Limited?.form === 'function' &&
      !!G.LIMITED_MEGA && (d == null || (map(d) && Number.isSafeInteger(d.total) && d.total >= 0 && map(d.receipts) && map(d.owned)));
  }

  // Limited banner (js/systems/limited-mega.js, read only when the module is loaded). A form counts only when its owned
  // flag is backed by the receipt that granted it: a form guarantee (normal/shiny) at a threshold the lifetime counter
  // has reached, or a spent universal stone. A receipt is checked against the save line written into its own id
  // (`limited:<created>:<kind>:<atPull>`), not against the current save.created: G.DB.merge keeps the older created, so
  // receipts from the younger copy must keep counting after an import. A bare owned/shiny flag and boss forms met in a
  // run (save.megaForms) are not ownership. Read only: never G.Limited.data(), which normalizes the save in place.
  // Returns formKey -> { shiny, receipts } (the receipts that confirm it), or null when the source is unavailable.
  function limitedGrants() {
    const L = G.Limited, cfg = G.LIMITED_MEGA, save = G.DB?.save;
    const map = v => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!L || typeof L.form !== 'function' || !map(cfg) || !map(save) || !map(save.limitedMega)) return null;
    const d = save.limitedMega, total = d.total;
    if (!Number.isSafeInteger(total) || total < 0 || !map(d.receipts) || !map(d.owned)) return null;
    const pulled = (at, every) => Number.isSafeInteger(at) && at > 0 && at <= total && Number.isSafeInteger(every) && every > 0 && at % every === 0;
    const parse = id => {
      const m = /^limited:(\d+):(normal|shiny|stoneUse|stone|regionalUse):(\d+)$/.exec(id);
      if (m && Number.isSafeInteger(+m[1])) return { line: m[1], kind: m[2], at: +m[3] };
      // A gift stone is not a banner threshold: its use receipt carries the campaign id and atPull 0.
      const gift = /^limited:(\d+):stoneUse:gift:([a-z0-9][a-z0-9-]{1,63})$/.exec(id);
      return gift ? { line: gift[1], kind: 'stoneUse', gift: gift[2], at: 0 } : null;
    };
    const out = new Map();
    // The token that proves a spend on this form, whatever save line its receipt was written under. Only used when the
    // receipt's own line does not resolve to a spent token (an older client, or an imported/merged save): the token's
    // own `used`/`form` is the evidence, so the fix is retroactive and writes nothing.
    const spentToken = (stones, r) => Object.values(stones).find(stone => map(stone) && stone.used === true &&
      stone.form === r.form && stone.atPull === r.atPull && typeof stone.gift !== 'string' &&
      !(typeof stone.stoneType === 'string' && stone.stoneType.startsWith('regional:'))) || null;
    const note = (formKey, id, r, shiny) => {
      const e = out.get(formKey) || { shiny: false, receipts: [] };
      e.receipts.push([id, r]); if (shiny) e.shiny = true; out.set(formKey, e);
    };
    for (const id of Object.keys(d.receipts)) {
      const r = own(d.receipts, id) && map(d.receipts[id]) ? d.receipts[id] : null, key = parse(id);
      if (!r || !key || typeof r.form !== 'string' || !L.form(r.form) || d.owned[r.form] !== true || r.atPull !== key.at) continue;
      if ((key.kind === 'normal' || key.kind === 'shiny') && r.id === id && r.kind === key.kind &&
          pulled(r.atPull, key.kind === 'shiny' ? cfg.shinyGuarantee : cfg.guarantee)) {
        note(r.form, id, r, key.kind === 'shiny' && map(d.shiny) && d.shiny[r.form] === true);
       } else if (key.kind === 'regionalUse' && r.kind === 'stone' && map(d.stones)) {
        const stoneId = 'limited:' + key.line + ':normal:' + key.at, stone = d.stones[stoneId];
        const target = L.form(r.form);
        if (pulled(key.at, cfg.guarantee) && map(stone) && stone.id === stoneId && stone.used === true &&
            stone.form === r.form && target && stone.stoneType === 'regional:' + target.regionId && r.stoneType === stone.stoneType) note(r.form, id, r, false);
      } else if (key.kind === 'stoneUse' && r.kind === 'stone' && map(d.stones)) {
        if (key.gift) {
          const stoneId = 'gift:' + key.gift, stone = own(d.stones, stoneId) ? d.stones[stoneId] : null;
          if (r.gift === key.gift && r.atPull === 0 && map(stone) && stone.id === stoneId && stone.gift === key.gift &&
              stone.used === true && stone.form === r.form) note(r.form, id, r, false);
        } else if (key.at === 0 && r.atPull === 0 && !r.gift) {
          // Production tabs used stoneUse:0 for Gift. Require the matching spent campaign token.
          const matched = Object.entries(d.stones).some(([stoneId, stone]) => map(stone) &&
            typeof stone.gift === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(stone.gift) &&
            stoneId === 'gift:' + stone.gift && stone.id === stoneId && stone.atPull === 0 &&
            stone.used === true && stone.form === r.form) || spentToken(d.stones, r);
          if (matched) note(r.form, id, r, false);
        } else if (pulled(r.atPull, cfg.universalStone)) {
          const stoneId = `limited:${key.line}:stone:${key.at}`, stone = own(d.stones, stoneId) ? d.stones[stoneId] : null;
          // The exact id first; otherwise the token that was actually spent on this form. A spend recorded by an older
          // client (or by this one before the receipt-line fix) names the save line, not the stone line, so a receipt
          // whose own line does not resolve must still be honoured when a spent token proves it. No migration, no write.
          const spent = map(stone) && stone.id === stoneId && stone.used === true && stone.form === r.form ? stone : spentToken(d.stones, r);
          if (map(spent) && spent.used === true && spent.form === r.form) note(r.form, id, r, false);
        }
      }
    }
    return out;
  }
  // Limited-banner forms with the receipts that confirm them, for the solo run proof (js/systems/mega.js).
  function limitedOwned() {
    let grants = null;
    try { grants = limitedGrants(); } catch { grants = null; }
    if (!grants) return Object.freeze([]);
    return Object.freeze(catalog().filter(form => grants.has(form.formKey)).map(form => {
      const g = grants.get(form.formKey);
      return Object.freeze({ formKey: form.formKey, dex: form.dex, shiny: g.shiny,
        receipts: Object.freeze(g.receipts.sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([id, r]) => JSON.stringify([id, r]))) });
    }));
  }

  function projection() {
    // The adapter's state getter fences account/save-line invalidation; do not retain a stale entitlement source.
    const state = G.MegaLedger?.state || null;
    const typed = !!state && (state.version === 2 || own(state, 'forms'));
    const owner = G.Server?.historyKey?.(), created = G.DB?.save?.created;
    const readable = /^[a-f0-9]{32}$/.test(owner || '') && Number.isSafeInteger(created) && !!state &&
      (!typed || (state.confirmed === true && state.owner === owner && state.created === created));
    const bought = new Map(limitedOwned().map(row => [row.formKey, row]));
    // Mega A2 (MEGA_REGION_POOLS on only): a form unlocked by a spent region stone; read only, never written here.
    let region = new Map();
    try { if (G.MegaRegionClient?.on?.() === true) region = G.MegaRegion.ownedForms(G.DB?.save); } catch { region = new Map(); }
    const rows = catalog().map(form => {
      if (form.previewOnly) return { ...form, owned: false, known: true, acquiredVia: null, shiny: false };
      let owned = localReady() ? false : null, acquiredVia = null;
      if (readable && form.regionId) {
        if (typed) {
          const matches = Array.isArray(state.forms) ? state.forms.filter(row => row?.formKey === form.formKey) : [];
          const valid = matches.length && matches.every(row => row.dex === form.dex && row.form === form.form &&
            row.regionId === form.regionId && typeof row.owned === 'boolean');
          if (valid && matches.every(row => row.owned === matches[0].owned)) {
            owned = matches[0].owned;
            const via = matches[0].acquiredVia;
            acquiredVia = owned && sources.has(via) && matches.every(row => row.acquiredVia === via) ? via : null;
          }
        } else if (Array.isArray(state.owned)) {
          // First seven contain one allowed player form per dex. Read projection only; no debit, migration or base copy.
          owned = state.owned.includes(form.dex);
          if (owned) acquiredVia = 'legacy';
        }
      }
      const banner = bought.get(form.formKey) || null;
      if (banner && owned !== true) { owned = true; acquiredVia = 'limited'; }
      const won = region.get(form.formKey);
      if (won && owned !== true) { owned = true; acquiredVia = 'region'; }
      return { ...form, owned, known: owned !== null, acquiredVia, shiny: !!banner?.shiny || won?.shiny === true };
    });
    const revision = typeof state?.revision === 'string' || Number.isSafeInteger(state?.revision) ? state.revision : null;
    const key = JSON.stringify([owner || null, created ?? null, readable, revision, rows]);
    if (key !== cachedKey) { cachedKey = key; cached = Object.freeze(rows.map(row => Object.freeze(row))); }
    return cached;
  }
  function list({ regionId } = {}) {
    const rows = projection();
    return regionId === undefined ? rows : Object.freeze(rows.filter(row => row.regionId === regionId));
  }
  /* Owner request (10.11): Primal Kyogre is not shown anywhere in the UI until it is introduced. Display filter only: the form, species
     data, saves, ownership and rewards are untouched; owns()/count()/list() keep reporting it. Every UI list and counter reads this one
     constant (set to [] to show it again). */
  const HIDDEN_FROM_LIST = Object.freeze(['382/f/0001']);
  const isHidden = formKey => HIDDEN_FROM_LIST.includes(formKey);
  const owns = formKey => projection().some(row => row.formKey === formKey && row.owned === true);
  const count = () => projection().filter(row => row.owned === true).length;
  const visibleCount = () => projection().filter(row => row.owned === true && !isHidden(row.formKey)).length;
  function collectionCount(baseCount) {
    const forms = visibleCount();
    return Number.isSafeInteger(baseCount) && baseCount >= 0 && Number.isSafeInteger(baseCount + forms) ? baseCount + forms : null;
  }
  return Object.freeze({ list, owns, count, visibleCount, isHidden, HIDDEN_FROM_LIST, collectionCount, limitedOwned, localReady });
})();
