/* Halloween night theme for the start screen and the main menu. On while the server's event window is live (G.Event phase
   'live'); a cached window from the last answer lets the theme show before the first request and expires at its own end.
   The look lives in css/event-halloween.css under html.ev-hw26, made only of the event art in assets/event-hw26:
   - the backdrop ground turns dark violet (GROUND, drawn by world.js after the terrain and before sprites and props), and a
     light tone with a vignette sits under the screen's own content, so text and buttons are never tinted;
   - only ghost and dark species walk the backdrop, Gengar more often (backdropCast, read by game.js);
   - pumpkins and candles from the artist's overlay, flickering map candles and a CSS fog;
   - the entrance of Gengar's Cave (a crop of hub-background.png) peeks in at the edge as decor;
   - a full-width "Gengar's Cave" banner above the Play group opens the cave; the Play group's own entry hides meanwhile.
   1.3.3: Ghost Night 2026 is over and the menu is green again; the night look is off even in a live window until the next
   event sets `enabled` (the art, styles and event data stay for that). The grey cave tile still follows every state. */
G.EventTheme = (() => {
  const CLS = 'ev-hw26';
  const GENGAR = 94, GENGAR_WEIGHT = 6;
  // Ground fills in order: take the violet hue keeping the terrain's light and shade, then darken it.
  const GROUND = [{ op: 'color', color: '#4a2f8f' }, { op: 'multiply', color: '#5e4a9c' }];
  let on = false, timer = 0, inited = false, cast = null, enabled = false;

  /* Ghost and dark species with sprites, no legendary or mythical ones; Gengar appears GENGAR_WEIGHT times. */
  function backdropCast() {
    if (!cast) {
      const ok = p => p.rarity < 5 && !p.leg && G.SPRITE_META[p.dex] && (p.types || []).some(t => t === 'ghost' || t === 'dark');
      const list = G.DEX.filter(ok).map(p => p.dex);
      cast = list.includes(GENGAR) ? list.concat(Array(GENGAR_WEIGHT - 1).fill(GENGAR)) : list;
    }
    return cast.length ? cast : null;
  }

  const CANDLES = '<i class="ev-candle c1"></i><i class="ev-candle c2"></i><i class="ev-candle c3"></i><i class="ev-candle c4"></i>';

  /* The night layers of one screen: tone and vignette, decor with candles and fog, and the cave at the edge. */
  function layers(host, show) {
    if (!host) return;
    for (const el of host.querySelectorAll(':scope > .ev-night, :scope > .ev-decor, :scope > .ev-cave')) if (!show) el.remove();
    if (!show || host.querySelector(':scope > .ev-night')) return;
    const night = document.createElement('div');
    night.className = 'ev-night';
    night.setAttribute('aria-hidden', 'true');
    const decor = document.createElement('div');
    decor.className = 'ev-decor';
    decor.setAttribute('aria-hidden', 'true');
    decor.innerHTML = '<i class="ev-fog"></i>' + CANDLES;
    const cave = document.createElement('div');
    cave.className = 'ev-cave';
    cave.setAttribute('aria-hidden', 'true');
    host.insertBefore(cave, host.firstChild);
    host.insertBefore(decor, host.firstChild);
    host.insertBefore(night, host.firstChild);
  }

  /* The banner above the Play group: a menu entry (gamepad focus finds .menu-item) that opens Gengar's Cave. */
  function banner(show) {
    const play = document.querySelector('#scr-menu .mg-play'), old = document.querySelector('#scr-menu .ev-banner');
    if (!show || !play) { if (old) old.remove(); return; }
    if (old) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-item ev-banner';
    b.dataset.sfx = 'click';
    b.innerHTML = `<i class="ev-banner-ico" aria-hidden="true"></i><span class="ev-banner-t"><b data-i18n="event.menu"></b><small data-i18n="event.menuSub"></small></span><i class="ev-banner-go" aria-hidden="true">›</i>`;
    b.querySelector('b').textContent = G.L('event.menu');
    b.querySelector('small').textContent = G.L('event.menuSub');
    b.onclick = () => { if (G.GengarCaveUI) G.GengarCaveUI.open(); };
    play.parentNode.insertBefore(b, play);
  }

  function decor(show) {
    layers(document.getElementById('scr-menu'), show);
    layers(document.getElementById('tap-start'), show);
    banner(show);
  }

  /* Switch on or off from a state answer (or the cached window) and schedule the next local switch at start or end. */
  function apply(s) {
    const phase = s ? G.Event.phaseOf(s) : 'off', was = on;
    on = enabled && phase === 'live';
    document.documentElement.classList.toggle(CLS, on);
    decor(on);
    // The plain menu entry turns grey with the same switch, including the local one at the end in a tab opened before it.
    if (G.GengarCaveUI && G.GengarCaveUI.tile) G.GengarCaveUI.tile(s);
    if (was !== on && G.Game && G.Game.backdropRecast) G.Game.backdropRecast();
    clearTimeout(timer);
    if (!s || phase === 'off' || phase === 'after') return on;
    const skew = Number.isFinite(s.now) && s._at ? s.now - s._at : 0;
    const at = (phase === 'live' ? s.end : s.start) - (Date.now() + skew);
    if (at > 0 && at < 0x7fffffff) timer = setTimeout(() => apply(s), at + 500);
    return on;
  }

  function init() {
    if (inited) return;
    inited = true;
    apply(G.Event.cached());
    G.Event.listen(apply);
    // The window is fetched once the cloud is known to be on (G.Server announces it); the cached window covers the wait.
    const fetch = () => { if (G.Cloud && G.Cloud.available) G.Event.config().catch(() => {}); };
    fetch();
    if (G.Server && G.Server.listen) G.Server.listen(fetch);
  }

  return { init, apply, backdropCast, GROUND, get on() { return on; }, get enabled() { return enabled; }, set enabled(v) { enabled = !!v; } };
})();
