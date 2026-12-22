/* Region reward (server/pt-dex.js, DESIGN-C3-REGION-REWARD rev. 3): a fully collected region gives purple tickets once per
   account, plus its own title, frame and mark. The tickets come only from the server's record, applied once per save line
   under the key 'region:<id>' (save.regionRewards.applied); the title, frame and mark are derived from that key, so they
   can never part from the tickets. The regions and their species are G.REGION_DEX (js/data/region-dex.js), the same list
   the server checks. Mail shows one card per collected region without the key; a lost answer is restored from the server
   list on the next Mail open or menu visit. */
G.RegionRewards = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const regions = () => (G.REGION_DEX && G.REGION_DEX.regions) || [];
  const byId = id => regions().find(r => r.id === id) || null;
  const byGen = gen => regions().find(r => r.gen === gen) || null;
  const key = id => 'region:' + id;
  const nameOf = id => (G.Regions && G.Regions.BY[id] && G.Regions.BY[id].name) || id;
  const RECONCILE_GAP = 10 * 60 * 1000;
  let reconciling = null, reconciledAt = 0;

  /* The save's record, created on first write. Reading never changes the save. */
  function rec(save = G.DB && G.DB.save) {
    if (!save) return null;
    const r = save.regionRewards = save.regionRewards || {};
    for (const k of ['applied', 'noticed']) if (!Array.isArray(r[k])) r[k] = [];
    return r;
  }
  const has = (id, save = G.DB && G.DB.save) => {
    const r = save && save.regionRewards;
    return !!(r && Array.isArray(r.applied) && r.applied.includes(key(id)));
  };
  function progress(id, save = G.DB && G.DB.save) {
    const r = byId(id), owned = (save && save.owned) || {};
    return r ? { have: r.dex.filter(d => owned[d]).length, total: r.dex.length } : { have: 0, total: 0 };
  }
  const complete = (id, save) => { const p = progress(id, save); return p.total > 0 && p.have === p.total; };
  /* Collected regions whose reward this save has not applied yet. */
  const pending = (save = G.DB && G.DB.save) => save ? regions().filter(r => complete(r.id, save) && !has(r.id, save)).map(r => r.id) : [];

  /* Apply a region record once: only its purple tickets are read (not title, frame or catalog), never the event lists. */
  function apply(k, reward) {
    const r = rec();
    if (!r || !reward || typeof k !== 'string' || r.applied.includes(k)) return false;
    r.applied.push(k);
    const t10 = Number(reward.t10);
    if (Number.isSafeInteger(t10) && t10 > 0 && t10 <= 100) G.Rewards.apply(G.DB.save, { t10 });
    G.DB.commit(true);
    if (G.Cloud && G.Cloud.push) G.Cloud.push();
    if (G.UI && G.UI.refreshCoins) G.UI.refreshCoins();
    return true;
  }

  /* Records on the server but missing in this save (a lost answer, another device): apply each once, quietly. Every record
     counts, also of a region later left out of the list. */
  function reconcile() {
    if (!G.Server || !G.Server.on) return Promise.resolve(0);
    if (reconciling) return reconciling;
    reconciling = (async () => {
      const r = await G.Server.regions();
      let n = 0;
      if (r.ok && Array.isArray(r.body.regions))
        for (const x of r.body.regions) if (x && typeof x.region === 'string' && apply(key(x.region), x.reward)) n++;
      if (r.status === 200) reconciledAt = Date.now();
      return n;
    })().finally(() => { reconciling = null; });
    return reconciling;
  }

  /* Claim one collected region. The tickets come from the answer (ok, or claimed with the earlier record), once. */
  async function claim(id) {
    // The server checks the cloud copy: upload progress not sent yet (a species caught in the last run) before asking.
    if (G.Cloud && G.Cloud.flush) await G.Cloud.flush();
    if (G.Cloud && G.Cloud.freshen) await G.Cloud.freshen();
    const r = await G.Server.regionClaim(id), b = r.body || {};
    if (r.status === 200 && b.region === id && b.reward && (b.ok === true || b.error === 'claimed')) {
      const fresh = apply(key(id), b.reward);
      return { done: true, fresh, reward: b.reward };
    }
    return { done: false, error: r.archived ? 'archived' : (r.status === 429 || b.error === 'locked') ? 'sync' : 'offline' };
  }

  // ---------- what the player sees ----------
  const titleName = id => G.L('title.region.' + id);
  /* Profile titles of the applied regions, for G.Progress.titles. */
  const titles = (save = G.DB && G.DB.save) => regions().filter(r => has(r.id, save)).map(r => titleName(r.id));
  /* Frames for the notebook: one per region, open with the reward, with collection progress while locked. */
  const frames = (save = G.DB && G.DB.save) => regions().map(r => {
    const p = progress(r.id, save);
    return { id: 'region-' + r.id, label: G.L('online.fr.region', nameOf(r.id)), open: has(r.id, save), prog: p.have, need: p.total };
  });
  const frameRing = frame => { const r = G.Regions && G.Regions.BY[String(frame).replace(/^region-/, '')]; return r ? r.floor[0] : null; };

  /* The Collection tab of one generation: whether it is complete, and the reward status line. */
  function tabDone(gen, save = G.DB && G.DB.save) { const r = byGen(gen); return !!r && complete(r.id, save); }
  function dexNote(gen, save = G.DB && G.DB.save) {
    const r = byGen(gen);
    if (!r) return '';
    // Before the region is complete: how many species are still missing, by the same count that opens the reward.
    if (!complete(r.id, save)) { const p = progress(r.id, save); return p.total ? esc(G.L('dex.region.remaining', p.total - p.have)) : ''; }
    const status = has(r.id, save) ? 'dex.region.rewardClaimed' : !(G.Server && G.Server.on) ? 'dex.region.rewardSignIn' : 'dex.region.rewardMail';
    return `<b>${esc(G.L('dex.region.complete'))}</b> · ${esc(G.L(status))}`;
  }

  /* Mail: one card per collected region without its reward, above the gifts. */
  function intoMail(box, reopen) {
    const ids = pending();
    if (!box || !ids.length) return;
    const only = box.children.length === 1 && box.firstElementChild.matches('p.sub') ? box.firstElementChild : null;
    if (only) only.remove();   // "No mail" does not stand above a region card.
    box.insertAdjacentHTML('afterbegin', ids.map(id => `<div class="on-gift panel on-region"><div><b>${esc(G.L('dex.region.mailTitle', nameOf(id)))}</b>
      <p>${esc(titleName(id))} · ${esc(G.L('online.fr.region', nameOf(id)))}</p></div><button class="btn small gold" data-region="${esc(id)}">${esc(G.L('online.claim'))}</button></div>`).join(''));
    box.querySelectorAll('[data-region]').forEach(b => { b.onclick = async () => {
      b.disabled = true;
      const r = await claim(b.dataset.region);
      if (r.done && r.fresh) G.UI.toast(G.L('online.received', G.Rewards.text([{ kind: 't10', n: Number(r.reward.t10) || 0 }].filter(g => g.n > 0))), 4500);
      else if (!r.done && r.error === 'sync') G.UI.toast(G.L('dex.region.rewardSync'), 3500);
      else if (!r.done && r.error === 'offline') G.UI.toast(G.L('online.offline'), 3000);
      if (reopen) reopen();
    }; });
  }

  /* Menu visit: one toast for regions newly complete, and a quiet restore at most every few minutes. */
  async function atMenu() {
    const s = G.DB && G.DB.save;
    if (!s) return;
    const fresh = regions().filter(r => complete(r.id, s) && !(s.regionRewards && (s.regionRewards.noticed || []).includes(r.id)));
    if (fresh.length) {
      const r = rec(s);
      for (const x of fresh) r.noticed.push(x.id);
      G.DB.commit();
      if (!has(fresh[0].id, s)) G.UI.toast(G.Server && G.Server.on ? G.L('dex.region.toast', nameOf(fresh[0].id)) : G.L('dex.region.rewardSignIn'), 4500);
    }
    if (G.Server && G.Server.on && Date.now() - reconciledAt > RECONCILE_GAP) await reconcile();
  }

  return { key, has, progress, complete, pending, apply, reconcile, claim, titles, frames, frameRing, tabDone, dexNote, intoMail, atMenu };
})();
