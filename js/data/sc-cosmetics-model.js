(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (typeof G === 'object' && G ? G : (root.G = root.G || {})).SCCosmeticsModel = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  // Read-only projections plus two pure patch builders (setStyle, applyClaim). Nothing here writes a save,
  // enables the feature or touches the runtime: the caller merges a returned patch itself.
  const data = (typeof module === 'object' && module.exports) ? require('./sc-cosmetics-data.js') : (typeof G === 'object' && G ? G : globalThis.G).SCCosmeticsData;
  const FEATURE_ENABLED = false;
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const count = v => (Number.isSafeInteger(v) && v >= 1 && v <= 99) ? v : 0;
  const tierCount = v => (Number.isSafeInteger(v) && v > 0) ? Math.min(9999, v) : 0;
  function create(deps = {}) {
    const forms = (deps.forms || data.SC_FORMS).map(f => Object.freeze({ ...f }));
    const byKey = new Map(forms.map(f => [f.formKey, f]));
    const byBase = new Map();
    for (const f of forms) { if (!byBase.has(f.baseDex)) byBase.set(f.baseDex, []); byBase.get(f.baseDex).push(f); }
    const regionOf = typeof deps.regionOf === 'function' ? deps.regionOf : f => f.baseRegion || 'unknown';
    const regionOpen = typeof deps.regionOpen === 'function' ? deps.regionOpen : () => false;
    const ownsShiny = typeof deps.ownsShiny === 'function' ? deps.ownsShiny : () => false;
    const spriteShiny = typeof deps.spriteShiny === 'function' ? deps.spriteShiny : () => false;
    function owned(save, dex) { return !!(plain(save) && plain(save.owned) && has(save.owned, String(dex))); }
    // O3 (accepted R5 closure): a grant instant is a whole safe integer; anything else grants nothing.
    function entitlements(save) {
      const out = Object.create(null);
      if (!plain(save) || !plain(save.scForms)) return out;
      for (const key of Object.keys(save.scForms)) {
        const form = byKey.get(key), value = save.scForms[key];
        if (!form || !plain(value) || !Number.isSafeInteger(value.at) || value.at < 0 || typeof value.shiny !== 'boolean') continue;
        if (value.from != null && typeof value.from !== 'string') continue;
        out[key] = Object.freeze({ at: value.at, shiny: value.shiny, from: value.from ?? null });
      }
      return out;
    }
    function normalizeStyles(save, requireOwned, requireValid = false) {
      const out = Object.create(null);
      if (!plain(save) || !plain(save.scStyle)) return out;
      const ents = requireValid ? entitlements(save) : null;
      for (const key of Object.keys(save.scStyle)) {
        if (!/^[1-9]\d{0,3}$/.test(key)) continue;
        const value = save.scStyle[key];
        if (!plain(value) || typeof value.form !== 'string' || typeof value.shiny !== 'boolean') continue;
        const form = byKey.get(value.form);
        if (!form || String(form.baseDex) !== key || (requireOwned && !owned(save, form.baseDex))) continue;
        // O2 (accepted R5 closure): a preference is valid only with a real entitlement for the form and,
        // for a shiny selection, a shiny entitlement. Invalid entries are dropped from this map only.
        if (requireValid) {
          const ent = ents[form.formKey];
          if (!ent || (value.shiny && !ent.shiny)) continue;
        }
        out[key] = Object.freeze({ form: form.formKey, shiny: value.shiny });
      }
      return out;
    }
    function styles(save) { return normalizeStyles(save, true, true); }
    function baseAppearance(save, dex, lockedReason = null) {
      const shiny = !!save.partnerShiny && ownsShiny(save, dex) === true;
      return Object.freeze({ key: String(dex), shiny, mode: shiny ? 'shiny' : 'normal', lockedReason });
    }
    function appearanceFor(save, dex) {
      if (!owned(save, dex)) return null;
      const style = styles(save)[String(dex)];
      if (!style) return baseAppearance(save, dex);
      const form = byKey.get(style.form);
      if (!form || form.baseDex !== dex) return baseAppearance(save, dex, 'form');
      const entitlement = entitlements(save)[form.formKey];
      if (!entitlement) return baseAppearance(save, dex, 'entitlement');
      const region = regionOf(form);
      if (regionOpen(save, region) !== true) return baseAppearance(save, dex, 'region');
      if (style.shiny) {
        if (!entitlement.shiny || spriteShiny(form.formKey) !== true)
          return Object.freeze({ key: form.formKey, shiny: false, mode: 'fusion', lockedReason: 'shiny' });
        return Object.freeze({ key: form.formKey, shiny: true, mode: 'shiny-fusion', lockedReason: null });
      }
      return Object.freeze({ key: form.formKey, shiny: false, mode: 'fusion', lockedReason: null });
    }
    function rowFor(save, formOrKey) {
      const form = typeof formOrKey === 'string' ? byKey.get(formOrKey) : formOrKey;
      if (!form || !byKey.has(form.formKey)) return null;
      const ent = entitlements(save)[form.formKey] || null;
      const selected = styles(save)[String(form.baseDex)];
      const appearance = appearanceFor(save, form.baseDex);
      const region = regionOf(form);
      return Object.freeze({
        formKey: form.formKey, baseDex: form.baseDex, kind: form.kind, nameKey: form.nameKey,
        baseRegion: form.baseRegion || null, regionId: region,
        baseOwned: owned(save, form.baseDex), shinyOwned: ownsShiny(save, form.baseDex) === true,
        fusionOwned: !!ent, shinyFusionOwned: !!(ent && ent.shiny), regionOpen: regionOpen(save, region) === true,
        selected: selected && selected.form === form.formKey ? selected : null, appearance,
        modes: Object.freeze({ normal: owned(save, form.baseDex), shiny: ownsShiny(save, form.baseDex) === true,
          fusion: !!ent, shinyFusion: !!(ent && ent.shiny) }),
        lockedReason: (appearance && appearance.lockedReason) || (!owned(save, form.baseDex) ? 'base' : null)
      });
    }
    function rows(save) { return Object.freeze(forms.map(f => rowFor(save, f)).filter(Boolean)); }
    /* Mode switch (the skin style switch): returns the next scStyle map, never mutates the save.
       Modes: normal | shiny | fusion | shinyFusion. A fusion mode needs its formKey (646 has two skins). */
    function setStyle(save, baseDex, mode, formKey = null) {
      const list = byBase.get(Number(baseDex)) || [];
      if (!list.length) return Object.freeze({ ok: false, reason: 'unknown-base' });
      if (!owned(save, baseDex)) return Object.freeze({ ok: false, reason: 'base' });
      const current = styles(save)[String(baseDex)] || null;
      const wanted = mode === 'shinyFusion' ? 'shinyFusion' : mode;
      const next = { ...(plain(save.scStyle) ? save.scStyle : {}) };
      if (wanted === 'normal') { delete next[String(baseDex)]; return Object.freeze({ ok: true, mode: 'normal', form: null, partnerShiny: false, scStyle: Object.freeze(next) }); }
      if (wanted === 'shiny') {
        if (ownsShiny(save, baseDex) !== true) return Object.freeze({ ok: false, reason: 'shiny' });
        delete next[String(baseDex)];
        return Object.freeze({ ok: true, mode: 'shiny', form: null, partnerShiny: true, scStyle: Object.freeze(next) });
      }
      if (wanted !== 'fusion' && wanted !== 'shinyFusion') return Object.freeze({ ok: false, reason: 'mode' });
      const form = formKey ? byKey.get(formKey) : (current ? byKey.get(current.form) : list[0]);
      if (!form || Number(form.baseDex) !== Number(baseDex)) return Object.freeze({ ok: false, reason: 'form' });
      const ent = entitlements(save)[form.formKey];
      if (!ent) return Object.freeze({ ok: false, reason: 'entitlement' });
      if (regionOpen(save, regionOf(form)) !== true) return Object.freeze({ ok: false, reason: 'region' });
      const shiny = wanted === 'shinyFusion';
      if (shiny && (!ent.shiny || spriteShiny(form.formKey) !== true)) return Object.freeze({ ok: false, reason: 'shiny-entitlement' });
      next[String(baseDex)] = { form: form.formKey, shiny };
      return Object.freeze({ ok: true, mode: shiny ? 'shinyFusion' : 'fusion', form: form.formKey, partnerShiny: false, scStyle: Object.freeze(next) });
    }
    /* Exactly-once client apply of a server claim answer (R6 section 4). `claim` is
       { kind, key, reward, event? }; the applied key lives in save.scClaims, so a repeated answer or a
       recovered state?me=1 cannot pay twice. Returns a patch the caller merges into its own save. */
    function applyClaim(save, claim, opts = {}) {
      const now = Number.isSafeInteger(opts.now) ? opts.now : Date.now();
      if (!plain(claim) || typeof claim.kind !== 'string' || typeof claim.key !== 'string') return Object.freeze({ applied: false, reason: 'bad-claim' });
      const eventId = typeof claim.event === 'string' && claim.event ? claim.event : data.EVENT.id;
      const marker = 'sc:' + claim.kind + ':' + claim.key;
      const applied = plain(save.scClaims) ? save.scClaims : {};
      if (has(applied, marker)) return Object.freeze({ applied: false, reason: 'applied' });
      const reward = plain(claim.reward) ? claim.reward : null;
      if (!reward) return Object.freeze({ applied: false, reason: 'bad-reward' });
      const patch = { scClaims: { ...applied, [marker]: { at: now, event: eventId } } };
      let paid = false;
      if (plain(reward.tickets)) {
        const held = plain(save.tickets) ? save.tickets : {};
        const next = { t1: tierCount(held.t1), t10: tierCount(held.t10) };
        for (const tier of ['t1', 't10']) {
          const add = count(reward.tickets[tier]);
          if (add) { next[tier] = tierCount(next[tier] + add); paid = true; }
        }
        patch.tickets = next;
      }
      if (plain(reward.megaStone)) {
        const tone = reward.megaStone.tone === 'regional' ? 'regional' : (reward.megaStone.tone === 'universal' ? 'universal' : null);
        if (!tone) return Object.freeze({ applied: false, reason: 'stone-tone' });
        const region = reward.megaStone.regionId;
        if (tone === 'regional' && !/^[a-z]{3,12}$/.test(String(region || ''))) return Object.freeze({ applied: false, reason: 'stone-region' });
        const stoneId = 'event:' + eventId + ':' + claim.kind + ':' + claim.key;
        const stones = plain(save.limitedMega) && plain(save.limitedMega.stones) ? save.limitedMega.stones : {};
        if (has(stones, stoneId)) return Object.freeze({ applied: false, reason: 'stone-owned' });
        const stone = { id: stoneId, atPull: 0, window: 'event:' + eventId, used: false, form: null };
        if (tone === 'regional') stone.stoneType = 'regional:' + region;
        patch.limitedMega = { ...(plain(save.limitedMega) ? save.limitedMega : {}), stones: { ...stones, [stoneId]: stone } };
        paid = true;
      }
      if (plain(reward.skin)) {
        const formKey = reward.skin.formKey;
        if (!byKey.has(formKey)) return Object.freeze({ applied: false, reason: 'skin-form' });
        patch.scForms = { ...(plain(save.scForms) ? save.scForms : {}) };
        if (!has(patch.scForms, formKey)) {
          patch.scForms[formKey] = { at: now, from: 'event', shiny: false };
          paid = true;
        }
      }
      if (!paid) return Object.freeze({ applied: false, reason: 'unknown-reward' });
      return Object.freeze({ applied: true, reason: null, patch: Object.freeze(patch) });
    }
    function mergeEntitlements(a, b) {
      const left = entitlements({ scForms: a }), right = entitlements({ scForms: b }), out = Object.create(null);
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        const x = left[key], y = right[key];
        if (!x) out[key] = y; else if (!y) out[key] = x;
        else out[key] = Object.freeze({ at: Math.min(x.at, y.at), shiny: x.shiny || y.shiny, from: x.at <= y.at ? x.from : y.from });
      }
      return Object.freeze(out);
    }
    function mergeStyles(newer, older) {
      const n = normalizeStyles({ scStyle: newer }, false), o = normalizeStyles({ scStyle: older }, false), out = Object.create(null);
      for (const key of new Set([...Object.keys(o), ...Object.keys(n)])) out[key] = n[key] || o[key];
      return Object.freeze(out);
    }
    function book() { return data.SC_BOOK; }
    function prizes() { return data.SC_PRIZES; }
    function chargeRules() { return Object.freeze({ rules: data.CHARGE_RULES, limits: data.CHARGE_LIMITS }); }
    function nativePlan() { return Object.freeze({ enabled: false, appearanceKey: null, reason: 'native-seam-open' }); }
    function applyNative() { throw Object.assign(Error('SC_NATIVE_SEAM_OPEN'), { code: 'SC_NATIVE_SEAM_OPEN' }); }
    function lobbyPayload() { return null; }
    function canMount() { return Object.freeze({ mounted: false, reason: 'sc-feature-off' }); }
    return Object.freeze({ FEATURE_ENABLED, forms: Object.freeze(forms), entitlements, styles, appearanceFor, rowFor, rows,
      setStyle, applyClaim, mergeEntitlements, mergeStyles, book, prizes, chargeRules,
      nativePlan, applyNative, lobbyPayload, canMount, baseAppearance });
  }
  return Object.freeze({ create, FEATURE_ENABLED, data });
});
