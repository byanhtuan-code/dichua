/* Gift campaign transport (owner P1 #6): one GET returns the campaigns that are open now and not claimed by this
 * account, plus the claimed ids so a fresh page can re-apply the stored token. One POST per claim; the server row is
 * the entitlement and the answer is safe to repeat. Every request is same-origin and never carries an account id.
 *
 * An answer belongs to the account and save line it was requested for. A cached or late answer from another owner is
 * never handed to the caller: `reset` and every response re-check the signed-in state and `save.created`, so an account
 * switch, a sign-out or a replaced save cannot adopt the previous owner's gift. */
G.Gift = (() => {
  const EMPTY = Object.freeze({ enabled: false, signedIn: false, gifts: [], owned: [] });
  let state = EMPTY, stateOwner = null, loading = null, loadingToken = null, generation = 0;

  function owner() {
    try {
      const save = G.DB && G.DB.save;
      const line = save && Number.isSafeInteger(save.created) ? save.created : 'none';
      const signed = (!!G.Cloud && G.Cloud.signedIn === true) || (!!G.Server && G.Server.on === true);
      return (signed ? 'in' : 'out') + ':' + line;
    } catch (e) { return 'unknown'; }
  }
  /* Drop the cache and any in-flight answer. The next load starts a new request for the current owner. */
  function reset() { generation++; state = EMPTY; stateOwner = null; loading = null; loadingToken = null; }
  function view(value) {
    if (!value || typeof value.enabled !== 'boolean') return null;
    const gifts = Array.isArray(value.gifts) ? value.gifts.filter(g => g && typeof g.id === 'string') : [];
    const owned = Array.isArray(value.owned) ? value.owned.filter(id => typeof id === 'string') : [];
    return Object.freeze({ enabled: value.enabled === true, signedIn: value.signedIn === true, gifts: Object.freeze(gifts), owned: Object.freeze(owned) });
  }
  async function call(path, init) {
    let res;
    try { res = await fetch('/api/gift' + path, { credentials: 'same-origin', cache: 'no-store', ...init }); }
    catch (e) { return { ok: false, error: 'gift-offline', status: 0 }; }
    let value = null; try { value = await res.json(); } catch { value = null; }
    if (!res.ok) return { ok: false, error: (value && value.error) || 'gift-unavailable', status: res.status };
    return { ok: true, value };
  }
  /* The state that belongs to the current owner; another owner's cache reads as empty. */
  function current() { return stateOwner !== null && stateOwner === owner() ? state : EMPTY; }
  /* The next window: the first unclaimed campaign in server order. */
  const pending = () => {
    const s = current();
    return s.enabled && s.signedIn && s.gifts.length ? s.gifts[0] : null;
  };
  async function load() {
    const at = owner();
    if (stateOwner !== at) { state = EMPTY; stateOwner = null; }   // never serve another owner's cache
    if (loading && loadingToken && loadingToken.at === at && loadingToken.gen === generation) return loading;
    const token = { at, gen: generation };
    loadingToken = token;
    loading = call('').then(r => {
      if (token.gen !== generation || owner() !== at) return current();
      const next = r.ok ? view(r.value) : null;
      if (next) { state = next; stateOwner = at; }
      return state;
    }).catch(() => (token.gen === generation && owner() === at ? state : current()))
      .finally(() => { if (loadingToken === token) { loading = null; loadingToken = null; } });
    return loading;
  }
  async function claim(id) {
    if (typeof id !== 'string' || !id) return { ok: false, error: 'gift-unknown' };
    const at = owner(), gen = generation;
    const r = await call('/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    // A late answer for another account or save line is not this page's entitlement.
    if (gen !== generation || owner() !== at) return { ok: false, error: 'gift-owner-changed', status: 0 };
    if (!r.ok) return r;
    // A duplicate answer is the same entitlement: keep going, never apply twice (the token id is deterministic).
    if (!r.value || r.value.ok !== true || !r.value.gift || typeof r.value.gift.id !== 'string') return { ok: false, error: 'gift-unavailable' };
    return { ok: true, first: r.value.first === true, gift: r.value.gift };
  }
  return { load, claim, pending, reset,
    get state() { return current(); },
    get enabled() { return current().enabled === true; },
    get known() { return stateOwner !== null && stateOwner === owner(); } };
})();
