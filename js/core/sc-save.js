(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (typeof G === 'object' && G ? G : (root.G = root.G || {})).SCSave = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  // Client-side save integration for the SC fusion event. The server applies claim rewards to the save
  // (rev CAS + receipt in one batch), so this module NEVER applies a reward: it only defaults the three
  // additive fields and merges two copies without losing an entitlement.
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function ensure(save) {
    if (!plain(save)) return null;
    if (!plain(save.scForms)) save.scForms = {};
    if (!plain(save.scStyle)) save.scStyle = {};
    if (!plain(save.scClaims)) save.scClaims = {};
    return { scForms: save.scForms, scStyle: save.scStyle, scClaims: save.scClaims };
  }
  // Entitlements and applied-claim markers are unioned (never lost); the appearance preference follows the
  // newer copy, the same rule db.js uses for megaStyle. No reward is re-applied here.
  function mergeSc(newer, older) {
    const n = plain(newer) ? newer : {}, o = plain(older) ? older : {};
    const pick = (key, preferNewer) => {
      const a = plain(n[key]) ? n[key] : {}, b = plain(o[key]) ? o[key] : {};
      return preferNewer ? { ...b, ...a } : { ...a, ...b };
    };
    return {
      scForms: pick('scForms', false),
      scStyle: pick('scStyle', true),
      scClaims: pick('scClaims', false)
    };
  }
  // A claim answer is final: the server already stored the reward. A caller that passes its fence
  // ({account, created, rev}) only adopts an answer for the same account and save line with a strictly newer
  // revision. P2-D1: an account fence fails closed when the answer carries no trusted account binding.
  function adopted(claimAnswer, fence = null) {
    if (!plain(claimAnswer) || !plain(claimAnswer.save)) return { ok: false, reason: 'no-save' };
    const rev = Number.isSafeInteger(claimAnswer.rev) ? claimAnswer.rev : null;
    if (!plain(fence)) return { ok: true, save: claimAnswer.save, rev, fenced: false };
    if (typeof fence.account === 'string') {
      if (typeof claimAnswer.account !== 'string') return { ok: false, reason: 'account-unbound' };
      if (claimAnswer.account !== fence.account) return { ok: false, reason: 'account' };
    }
    if (Number.isSafeInteger(fence.created) && claimAnswer.save.created !== fence.created) return { ok: false, reason: 'save-line' };
    if (rev === null) return { ok: false, reason: 'rev' };
    if (Number.isSafeInteger(fence.rev) && rev <= fence.rev) return { ok: false, reason: 'stale', save: claimAnswer.save, rev };
    return { ok: true, save: claimAnswer.save, rev, fenced: true };
  }
  return Object.freeze({ ensure, mergeSc, adopted });
});
