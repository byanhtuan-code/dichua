/* Read-only starter evolution hints. Hosts own mounting and teardown. */
G.EvolutionHint = (() => {
  let nextId = 0;

  // Player starts every selected species at stage zero and indexes by starterDex.
  function describe(starterDex) {
    if (!Number.isInteger(starterDex) || starterDex <= 0) return null;
    const line = G.EVOLUTIONS?.[starterDex];
    const levels = G.EVOLUTION?.levels;
    if (!Array.isArray(line) || line[0] !== starterDex || !Array.isArray(levels)) return null;
    let fromDex = starterDex;
    const steps = [];
    for (let stage = 0; stage < 2; stage++) {
      const toDex = line[stage + 1], level = levels[stage];
      if (!Number.isInteger(toDex) || !Number.isFinite(level) || level < 1) continue;
      // Player advances the stage even when the target data/sprite is unavailable.
      if (!G.DEX_BY?.[toDex] || !G.SPRITE_META?.[toDex]) continue;
      steps.push({ fromDex, toDex, level });
      fromDex = toDex;
    }
    return steps.length ? { starterDex, steps } : null;
  }

  function create(starterDex, options = {}) {
    const info = describe(starterDex);
    if (!info) return null;
    const doc = options.document || document, win = doc.defaultView;
    const translate = options.translate || ((key, ...args) => G.L(key, ...args));
    const nameOf = options.nameOf || (dex => G.DEX_BY[dex]?.name || String(dex));
    const title = translate('evolutionHint.title');
    const start = translate('evolutionHint.start', nameOf(starterDex));
    const conditions = info.steps.map(step => translate('evolutionHint.step', nameOf(step.fromDex), nameOf(step.toDex), step.level));
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'evolution-hint-marker';
    button.textContent = translate('evolutionHint.marker');
    button.setAttribute('aria-label', [title, start, ...conditions].join(' '));
    button.setAttribute('aria-expanded', 'false');
    Object.assign(button.style, {
      minWidth: '44px', minHeight: '44px', padding: '6px 10px', border: '2px solid #ffe08a',
      borderRadius: '8px', background: '#252939', color: '#fff3c4', font: '700 16px sans-serif', cursor: 'help'
    });
    const tooltip = doc.createElement('div');
    tooltip.id = `evolution-hint-${++nextId}`;
    tooltip.className = 'evolution-hint-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    Object.assign(tooltip.style, {
      position: 'fixed', zIndex: '10000', boxSizing: 'border-box', width: '320px', maxWidth: 'calc(100vw - 16px)',
      padding: '12px', border: '2px solid #ffe08a', borderRadius: '8px', background: '#181c29', color: '#fff3c4',
      font: '14px/1.45 sans-serif', overflowWrap: 'anywhere', maxHeight: 'calc(100vh - 16px)', overflowY: 'auto'
    });
    const heading = doc.createElement('strong');
    heading.textContent = title;
    const intro = doc.createElement('p');
    intro.textContent = start;
    const list = doc.createElement('ul');
    for (const text of conditions) {
      const item = doc.createElement('li');
      item.textContent = text;
      list.append(item);
    }
    tooltip.append(heading, intro, list);
    let open = false, pinned = false, focused = false, destroyed = false;
    let hideTimer;
    const listeners = [];
    function listen(target, type, fn, capture = false) {
      target.addEventListener(type, fn, capture);
      listeners.push(() => target.removeEventListener(type, fn, capture));
    }
    function position() {
      const rect = button.getBoundingClientRect();
      const width = win.innerWidth, height = win.innerHeight;
      tooltip.style.left = `${Math.max(8, Math.min(rect.left, width - tooltip.offsetWidth - 8))}px`;
      const below = rect.bottom + 4;
      const top = below + tooltip.offsetHeight <= height - 8 ? below : rect.top - tooltip.offsetHeight - 4;
      tooltip.style.top = `${Math.max(8, Math.min(top, height - tooltip.offsetHeight - 8))}px`;
    }
    function setOpen(value) {
      if (destroyed) return;
      win.clearTimeout(hideTimer);
      open = value;
      tooltip.hidden = !value;
      button.setAttribute('aria-expanded', String(value));
      if (value) {
        doc.body.append(tooltip);
        button.setAttribute('aria-describedby', tooltip.id);
        position();
      } else {
        button.removeAttribute('aria-describedby');
        tooltip.remove();
      }
    }
    function dismiss() { pinned = false; setOpen(false); }
    function leave() {
      // Allow crossing the small gap from the trigger into its hoverable tooltip.
      if (!pinned && !focused) hideTimer = win.setTimeout(() => setOpen(false), 140);
    }
    listen(button, 'pointerenter', event => { if (event.pointerType !== 'touch') setOpen(true); });
    listen(button, 'pointerleave', leave);
    listen(tooltip, 'pointerenter', () => win.clearTimeout(hideTimer));
    listen(tooltip, 'pointerleave', leave);
    listen(button, 'focus', () => { focused = true; setOpen(true); });
    listen(button, 'blur', () => { focused = false; dismiss(); });
    listen(button, 'click', event => { event.stopPropagation(); pinned = !pinned; setOpen(pinned); });
    listen(button, 'keydown', event => {
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); dismiss(); }
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    listen(doc, 'keydown', event => { if (event.key === 'Escape' && open) dismiss(); });
    listen(doc, 'pointerdown', event => {
      if (open && !button.contains(event.target) && !tooltip.contains(event.target)) dismiss();
    }, true);
    listen(win, 'resize', dismiss);
    listen(doc, 'scroll', event => {
      if (!open || tooltip.contains(event.target)) return;
      // Focusing a trigger can scroll its container after the focus event.
      if (button.isConnected) position(); else dismiss();
    }, true);
    return {
      element: button,
      destroy() {
        if (destroyed) return;
        dismiss();
        destroyed = true;
        listeners.forEach(remove => remove());
        button.remove();
      }
    };
  }
  return { describe, create };
})();
