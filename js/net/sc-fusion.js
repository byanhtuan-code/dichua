/* Dormant action-only Fusion transport. Claims adopt the authoritative server save through Cloud. */
G.SC_FORMS_ENABLED = false;
G.SCFusion = (() => {
  let capabilityRequest = 0, appearanceRequest = 0, canonical = null, canonicalScope = null, revisionFloor = 0;
  const invalidateAppearance = () => { appearanceRequest++; canonical = null; };
  const freeze = value => { if(value && typeof value === 'object' && !Object.isFrozen(value)){Object.values(value).forEach(freeze);Object.freeze(value);} return value; };
  // Only an identity change (account, save line) drops the capability; a same-identity sync status (upload, pending)
  // keeps it, because readCanonicalAppearance re-checks owner, campaign generation and save line on every read.
  if (typeof G.Cloud?.on === 'function') G.Cloud.on((status, change) => { if (change?.sameIdentity === true) return; capabilityRequest++; invalidateAppearance(); G.SC_FORMS_ENABLED = false; });
  // The server marks /api/me with scFusion:true only while its event window is valid; without it no event request is sent.
  const advertised = () => G.Server?.me?.scFusion === true;
  const enabled = () => G.SC_FORMS_ENABLED === true && G.Cloud?.signedIn === true && G.Server?.on === true;
  const off = () => ({ ok: false, error: 'sc-feature-off' });
  async function refreshCapability() {
    const ticket = ++capabilityRequest;
    G.SC_FORMS_ENABLED = false;
    if (G.Cloud?.signedIn !== true || G.Server?.on !== true || typeof G.Cloud.api !== 'function' || !advertised()) return off();
    const epoch = G.Server.campaignGeneration();
    const answer = await G.Cloud.api('/api/event/sc-state');
    const state = answer?.body;
    if (ticket !== capabilityRequest || G.Cloud?.signedIn !== true || G.Server?.on !== true || G.Server.campaignGeneration() !== epoch) return {ok:false,error:'identity'};
    G.SC_FORMS_ENABLED = answer.status === 200 && state?.ok === true && state.enabled === true && state.id === 'sc-fusion-1' && state.v === 1 && Number.isSafeInteger(state.start) && Number.isSafeInteger(state.end) && state.end > state.start;
    return answer;
  }
  async function read(path) {
    if (!enabled() || typeof G.Cloud.api !== 'function') return off();
    const epoch = G.Server.campaignGeneration();
    const result = await G.Cloud.api(path);
    if (!enabled() || G.Server.campaignGeneration() !== epoch) return { ok: false, error: 'identity' };
    return result;
  }
  function readCanonicalAppearance() {
    if (!enabled() || !canonical || G.Server.campaignGeneration() !== canonical.epoch || G.Server.historyKey() !== canonical.owner || G.DB?.save?.created !== canonical.created) return null;
    return canonical.value;
  }
  // The whole validated state?me=1 answer of the same refresh (event window, rules, charge, claims), under the same fences.
  function readState() { return readCanonicalAppearance() ? canonical.state : null; }
  async function refreshAppearance() {
    invalidateAppearance();
    if (!enabled()) return off();
    const ticket = appearanceRequest;
    await G.Server.refresh(true);
    if (!enabled() || ticket !== appearanceRequest) return {ok:false,error:'identity'};
    const epoch = G.Server.campaignGeneration(), owner = G.Server.historyKey(), created = G.DB?.save?.created;
    if (!owner || !Number.isSafeInteger(created)) return {ok:false,error:'identity'};
    const scope = epoch+':'+owner+':'+created;
    if (scope !== canonicalScope) { canonicalScope = scope; revisionFloor = 0; }
    const answer = await G.Cloud.api('/api/event/sc-state?me=1'), value = answer?.body?.me?.appearance;
    if (!enabled() || ticket !== appearanceRequest || G.Server.campaignGeneration() !== epoch || G.Server.historyKey() !== owner || G.DB?.save?.created !== created) return {ok:false,error:'identity'};
    if (answer.status !== 200 || answer.body?.signedIn !== true || value?.schema !== 'sc-canonical-appearance/1' || value.owner !== owner || value.created !== created || !Number.isSafeInteger(value.rev) || value.rev < 1 || value.rev < revisionFloor || !value.forms || !value.bases || !value.styles) return {ok:false,error:'canonical-appearance'};
    revisionFloor = value.rev;
    canonical = {epoch,owner,created,value:freeze(JSON.parse(JSON.stringify(value))),state:freeze(JSON.parse(JSON.stringify(answer.body)))};
    return {ok:true};
  }
  async function claim(kind, key, pick) {
    if (!enabled() || typeof G.Cloud.c8Operation !== 'function') return off();
    if (!['milestone', 'prize'].includes(kind) || typeof key !== 'string' || !key || (pick !== undefined && typeof pick !== 'string')) return { ok: false, error: 'claim-contract' };
    const owner = G.Server.historyKey(), created = G.DB?.save?.created;
    if (!owner || !Number.isSafeInteger(created)) return { ok: false, error: 'identity' };
    const payload = { kind, [kind === 'milestone' ? 'key' : 'id']: key, created, ...(pick === undefined ? {} : { pick }) };
    invalidateAppearance();
    return G.Cloud.c8Operation('/api/event/sc-claim', payload, { owner, created });
  }
  return Object.freeze({ get enabled() { return enabled(); }, get advertised() { return advertised(); }, refreshCapability, refreshAppearance, readCanonicalAppearance, readState, state: () => read('/api/event/sc-state?me=1'),
    board: () => read('/api/event/sc-board?me=1'), claim });
})();
