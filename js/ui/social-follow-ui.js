/* The server alone grants rewards; both surfaces share the open -> return -> claim state. */
G.SocialFollow = (() => {
  const platforms = ['instagram', 'youtube'], hosts = new Set();
  let listening = false, identity = '', generation = 0, loaded = false, wasSignedIn = false;
  const states = new Map();
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const post = payload => G.Cloud.api('/api/social-follow', { method: 'POST', body: JSON.stringify(payload), timeout: 8000 });
  const key = () => JSON.stringify([G.Cloud.socialFollow, G.Cloud.signedIn, G.DB.save?.created, G.Server?.me?.accountId]);
  function reset() { ++generation; loaded = false; states.clear(); }
  function paint() {
    if (!hosts.size) return;
    for (const host of hosts) {
      if (!host.isConnected) { hosts.delete(host); continue; }
      host.innerHTML = platforms.map(platform => {
        const s = states.get(platform) || {}, title = esc(G.L('socialFollow.' + platform));
        const hint = s.received ? 'received' : !s.url ? 'unavailable' : s.returned ? (G.Cloud.signedIn ? 'ready' : 'guestReady') : G.Cloud.signedIn ? 'reward' : 'guest';
        const icon = platform === 'instagram' ? '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/><path d="M17 6h1"/>' : '<rect x="2" y="4" width="20" height="16" rx="4"/><path d="m10 8 6 4-6 4z"/>';
        const visit = !s.received && s.url && !s.returned ? `<a class="social-follow-open" data-platform="${platform}" data-act="open" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(G.L('socialFollow.open'))}: ${title}">&#8599;</a>` : '';
        const claim = !s.received && s.url && s.returned ? `<button class="btn gold small" data-platform="${platform}" data-act="claim" ${s.busy || (G.Cloud.signedIn && !s.token) ? 'disabled' : ''}>${esc(G.L(G.Cloud.signedIn ? 'socialFollow.claim' : 'socialFollow.signIn'))}</button>` : '';
        return `<div class="social-follow-row" data-state="${s.received ? 'received' : s.returned ? 'claim' : G.Cloud.signedIn ? 'available' : 'guest'}"><svg class="social-follow-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${icon}</svg><div class="social-follow-copy"><b>${title}</b><small>${!s.received && s.url ? '<span class="social-follow-ticket" aria-hidden="true">' + G.Icons.html('ticket10', 18) + '</span>' : ''}${esc(G.L('socialFollow.' + hint))}</small></div><div class="social-follow-actions">${s.received ? '<span aria-hidden="true">&#10003;</span>' : visit + claim}</div></div>`;
      }).join('') + (platforms.every(platform => states.get(platform)?.received) ? '' : `<p class="social-follow-note">${esc(G.L('socialFollow.instructions'))}</p>`);
      host.querySelectorAll('[data-act=open]').forEach(button => { button.onclick = () => visit(button.dataset.platform); });
      host.querySelectorAll('[data-act=claim]').forEach(button => { button.onclick = () => claim(button.dataset.platform); });
    }
    // The existing fitter owns scrolling and the legal-footer clearance.
    window.dispatchEvent(new Event('resize'));
  }
  async function intent(platform) {
    const s = states.get(platform), turn = generation;
    if (!s || !G.Cloud.signedIn || s.received || !s.url) return;
    s.busy = true;
    let r;
    try { r = await post({ action: 'open', platform, created: G.DB.save?.created }); } catch { r = {}; }
    if (turn !== generation) return;
    s.busy = false;
    if (r.status === 200 && r.body?.url === s.url) s.token = r.body.token;
    else { s.returned = false; s.visited = false; s.departed = false; G.UI.toast(G.L('socialFollow.error'), 5000); }
    paint();
  }
  function visit(platform) {
    const s = states.get(platform);
    if (!s || s.busy || s.received) return;
    // Native anchor navigation stays synchronous with the user gesture.
    s.visited = true; s.departed = false; s.returned = false; s.token = '';
    void intent(platform);
  }
  async function claim(platform) {
    const s = states.get(platform), turn = generation;
    if (!s || s.busy || s.received || !s.returned) return;
    if (!G.Cloud.signedIn) { G.Cloud.signIn(); return; }
    if (!s.token) return;
    s.busy = true; paint();
    let r;
    try { r = await G.Cloud.c8Operation('/api/social-follow', { action: 'claim', platform, token: s.token }); } catch { r = { ok: false }; }
    if (turn !== generation) return;
    s.busy = false;
    if (r.ok && r.durableAdopted) { s.received = true; G.UI.toast(G.L(r.body.already ? 'socialFollow.received' : 'socialFollow.won'), 4000); }
    else { s.returned = false; s.token = ''; s.visited = false; s.departed = false; G.UI.toast(G.L('socialFollow.error'), 6000); }
    paint();
  }
  async function refresh() {
    const next = key();
    const guestVisits = !wasSignedIn && G.Cloud.signedIn ? platforms.filter(p => states.get(p)?.returned) : [];
    if (next !== identity) { identity = next; wasSignedIn = G.Cloud.signedIn; reset(); }
    if (!G.Cloud.socialFollow) { for (const host of hosts) host.remove(); hosts.clear(); return; }
    if (loaded) { paint(); return; }
    loaded = true; const turn = generation;
    let r;
    try { r = await G.Cloud.api('/api/social-follow', { timeout: 8000 }); } catch { r = {}; }
    if (turn !== generation) return;
    if (r.status !== 200) loaded = false;
    for (const platform of platforms) {
      const item = r.body?.items?.find(x => x.platform === platform);
      states.set(platform, { url: item?.url, received: item?.received === true, returned: guestVisits.includes(platform) });
    }
    paint();
    for (const platform of guestVisits) void intent(platform);
  }
  function listen() {
    if (listening) return;
    listening = true;
    G.Cloud.on(() => { mountMenu(); });
    const depart = () => { for (const s of states.values()) if (s.visited) s.departed = true; };
    const back = () => { for (const s of states.values()) if (s.departed) s.returned = true; paint(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) depart(); else back(); });
    window.addEventListener('blur', depart); window.addEventListener('focus', back);
  }
  function mountMenu() {
    listen();
    const discord = document.querySelector('#scr-menu [data-go=discord]');
    if (!discord) return;
    if (G.Cloud.socialFollow && !document.getElementById('social-follow-menu')) {
      const host = document.createElement('div'); host.id = 'social-follow-menu'; host.className = 'social-follow-block';
      discord.insertAdjacentElement('afterend', host); hosts.add(host);
    }
    void refresh();
  }
  function mountProfile(parent) {
    listen();
    if (!G.Cloud.socialFollow) return;
    const host = document.createElement('div'); host.className = 'menu-group social-follow-block social-follow-profile';
    parent.appendChild(host); hosts.add(host); void refresh();
  }
  return { mountMenu, mountProfile };
})();
