/* C10: top-3 leaderboard badge.
   The place always comes from the server (board row `top3`, profile/me `top3Badge`, or /api/top3 by D1 account uid);
   this module never counts ranks, never joins a room display name to a D1 nickname and never trusts a client rank.
   A native Cloud notification can invalidate the Server epoch while its old `me` is still retained, so identity is
   read through G.Server.historyKey() (the verified accessor), not through me.historyKey.
   The painted frames top3-1..3 are the artist's work; online-ui.js lists them in FRAME_ART so the existing frame
   loader picks them up after the package, and the error handler falls back to the ring while a file is absent. */
G.Top3Badge = (() => {
  const PLACES = new Set([1, 2, 3]);
  const RING = { 1: '#ffd640', 2: '#c9d4e3', 3: '#d08a4e' };
  const ACCOUNT = /^(google_[a-f0-9]{64}|tg_[1-9]\d{0,19})$/;
  let serial = 0, identity = '', inflight = false, queued = null;
  // Failed frame URLs live outside the avatar DOM: a normal pool rebuild replaces the host, so a DOM marker alone
  // would lose the suppression and request the same missing file again. A new URL (rank change) or a page reload
  // is the only retry path; there is no timer.
  const failedFrameUrls = new Set();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const L = (key, ...args) => { try { return G.L(key, ...args); } catch (e) { return key; } };
  const norm = value => PLACES.has(Number(value)) ? Number(value) : 0;
  const accountUid = value => typeof value === 'string' && ACCOUNT.test(value) ? value : '';

  // The verified accessor returns null while a signed-in Cloud notification has invalidated meEpoch. It is the only
  // identity source here: a retained `me` is never consulted directly for the badge or for the async fence.
  function verifiedKey() {
    const server = G.Server;
    if (!server || !server.on || typeof server.historyKey !== 'function') return '';
    let key = null;
    try { key = server.historyKey(); } catch (e) { return ''; }
    return typeof key === 'string' && key ? key : '';
  }

  // A board row carries `top3`; a profile or /api/me carries `top3Badge.place`. Both are server fields.
  const place = row => norm(row && (row.top3 !== undefined ? row.top3 : row.top3Badge && row.top3Badge.place));
  const own = () => {
    const me = G.Server && G.Server.on && G.Server.me;
    if (!me || !me.player || !verifiedKey()) return null;
    const p = norm(me.top3Badge && me.top3Badge.place);
    return p ? { place: p, period: me.top3Badge.period || '', region: me.top3Badge.region || '' } : null;
  };

  function chip(value, extra = '', uid = '') {
    const p = norm(value);
    if (!p) return '';
    const label = L('online.place', p);
    const attrs = uid ? ` data-top3-chip="${esc(uid)}" data-top3-place="${p}"` : '';
    return `<span class="top3-chip top3-${p}${extra ? ' ' + extra : ''}"${attrs} title="${esc(label)}" aria-label="${esc(label)}">#${p}</span>`;
  }

  // The ring stands in for a painted frame only while the artist's file is absent. Unknown names keep the old ring.
  function ring(frame) {
    const m = /^top3-([123])$/.exec(String(frame || ''));
    return m ? RING[+m[1]] || '' : '';
  }
  const frame = value => { const p = norm(value); return p ? 'top3-' + p : ''; };
  const chipForMe = () => { const b = own(); return b ? chip(b.place) : ''; };

  // The same 48/32 frame art used by the board/profile avatar loader, wrapped around the 40 px co-op portrait
  // at 60 px (48 * 1.25 = 60; the 32 px window scales to exactly 40 px). Inline layout keeps this hook inside
  // the co-op module's file lease and out of the shared stylesheet.
  const frameImage = (p, uid) => `<img class="top3-frame" data-top3-frame="${esc(uid)}" data-top3-place="${p}"` +
    ` src="assets/ui/frames/top3-${p}.png" srcset="assets/ui/frames/top3-${p}@2x.png 2x" width="60" height="60"` +
    ` alt="" aria-hidden="true" draggable="false" style="position:absolute;inset:0;width:60px;height:60px;image-rendering:pixelated;pointer-events:none">`;

  /* Missing artist file: remember the exact asset URL outside this avatar host, drop the img and keep the native
     ring. A rebuilt roster then applies the ring immediately without inserting the same failed URL again. */
  function frameFallback(img) {
    if (!img || !img.classList || !img.classList.contains('top3-frame')) return;
    const host = img.parentElement, p = norm(img.dataset && img.dataset.top3Place);
    // Use the authored relative src, not the browser-resolved absolute currentSrc, so the key matches the
    // `assets/ui/frames/...` URL checked by reconcileFrames. Either 1x or 2x failure suppresses the pair.
    const url = (img.getAttribute && img.getAttribute('src')) || img.currentSrc || img.src;
    if (typeof url === 'string' && url) failedFrameUrls.add(url);
    if (host) {
      if (p) host.style.boxShadow = `0 0 0 3px ${RING[p]}`;
      if (host.classList) host.classList.add('top3-frame-fallback');
    }
    img.remove();
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('error', e => frameFallback(e.target), true);
  }

  function onServer() {
    const key = verifiedKey();
    if (key !== identity) {
      identity = key;
      serial++;
      // A different account or a native epoch invalidation must not leave the previous player's chip or frame behind.
      if (typeof document !== 'undefined' && document.querySelectorAll) {
        document.querySelectorAll('.top3-chip, .top3-frame').forEach(el => el.remove());
        document.querySelectorAll('[data-top3-avatar]').forEach(el => {
          if (el.style) el.style.boxShadow = '';
          if (el.dataset) delete el.dataset.top3Fallback;
        });
      }
    }
    G.UI?.refreshCoins?.();
  }
  if (G.Server && typeof G.Server.listen === 'function') G.Server.listen(onServer);

  /* Frame wrapper: add/replace/remove the painted frame around the co-op portrait, with the native ring fallback. */
  function reconcileFrames(root, places) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    for (const node of [...root.querySelectorAll('[data-top3-avatar]')]) {
      const uid = accountUid(node.dataset && node.dataset.top3Avatar);
      const old = node.querySelector && node.querySelector('.top3-frame');
      const p = uid ? places.get(uid) || 0 : 0;
      if (!p) {
        if (old) old.remove();
        if (node.classList) node.classList.remove('top3-frame-fallback');
        if (node.style) node.style.boxShadow = '';
        continue;
      }
      const src = `assets/ui/frames/top3-${p}.png`, src2 = `assets/ui/frames/top3-${p}@2x.png`;
      const failed = failedFrameUrls.has(src) || failedFrameUrls.has(src2);
      if (failed) {
        if (old) old.remove();
        if (node.classList) node.classList.add('top3-frame-fallback');
        if (node.style) node.style.boxShadow = `0 0 0 3px ${RING[p]}`;
        continue;
      }
      if (old && old.dataset && old.dataset.top3Frame === uid && norm(old.dataset.top3Place) === p) continue;
      if (old) old.remove();
      if (node.classList) node.classList.remove('top3-frame-fallback');
      if (node.style) node.style.boxShadow = '';
      node.insertAdjacentHTML('afterbegin', frameImage(p, uid));
    }
  }

  /* Reconcile every visible uid-keyed card against one authoritative answer: remove on null, replace on a changed
     place, leave an equal chip/frame alone. This works without a roster rebuild and never touches a name-keyed element. */
  function reconcile(root, places) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    for (const node of [...root.querySelectorAll('[data-top3-uid]')]) {
      const raw = node.dataset && node.dataset.top3Uid;
      const uid = accountUid(raw);
      const old = node.parentElement && node.parentElement.querySelector('.top3-chip[data-top3-chip]');
      if (!uid) { if (old) old.remove(); continue; }
      const p = places.get(uid) || 0;
      if (!p) { if (old) old.remove(); continue; }
      if (old && old.dataset && old.dataset.top3Chip === uid && norm(old.dataset.top3Place) === p) continue;
      if (old) old.remove();
      node.insertAdjacentHTML('afterend', chip(p, 'in-lobby', uid));
    }
    reconcileFrames(root, places);
  }

  /* Co-op lobby path: members carry a D1 account uid from the server room, never a Firebase display name.
     Called on every visible render (event-driven, no timer). One lookup is in flight at a time; a newer render is
     kept as a single trailing refresh, so rapid presence events do not fan out into parallel requests. */
  async function decorateUids(root, members) {
    if (!root || !Array.isArray(members) || !G.Server || typeof G.Server.top3Uids !== 'function') return;
    const key = verifiedKey();
    if (!key) { reconcile(root, new Map()); return; }
    const uids = [...new Set(members.map(m => accountUid(m && m.uid)).filter(Boolean))].slice(0, 8);
    if (!uids.length) { reconcile(root, new Map()); return; }
    if (inflight) { queued = { root, members }; return; }
    inflight = true;
    const seq = ++serial;
    try {
      let r = null;
      try { r = await G.Server.top3Uids(uids); } catch (e) { return; }
      if (seq !== serial || key !== verifiedKey()) return;
      const rows = r && r.status === 200 && r.body && Array.isArray(r.body.players) ? r.body.players : [];
      const places = new Map();
      for (const row of rows) {
        const uid = accountUid(row && row.uid);
        const p = norm(row && row.top3Badge && row.top3Badge.place);
        if (uid && p) places.set(uid, p);
      }
      reconcile(root, places);
    } finally {
      inflight = false;
      const next = queued;
      queued = null;
      if (next) void decorateUids(next.root, next.members);
    }
  }

  // Compatibility name: still uid-only, so a caller cannot accidentally reintroduce a display-name join.
  const decorateLobby = decorateUids;

  return { place, own, chip, chipForMe, ring, frame, frameFallback, decorateUids, decorateLobby };
})();
