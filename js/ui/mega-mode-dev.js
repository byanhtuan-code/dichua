/* Stage 05: the local playtest switch for Mega mode. It is inert on the deployed site (loopback hosts only), it never
   writes the mode flag or a preset to storage, and it changes nothing but the one early-damage value from three listed
   presets. The production gate itself is the server answer in /api/config, so this switch never replaces it.
   Its interface text lives in the language dictionary (megaDev.* keys); it is a playtest aid for the owner. */
G.MegaModeDev = (() => {
  const HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1'];
  const active = () => { try { return HOSTS.includes(location.hostname); } catch (e) { return false; } };
  // Interface text comes from the English dictionary (megaDev.* keys) when it is read.
  const COPY = {};
  for (const key of ['open', 'close', 'title', 'steps', 'modeOn', 'modeOff', 'off', 'on', 'knobs', 'draft', 'soft', 'none', 'note']) Object.defineProperty(COPY, key, { enumerable: true, get: () => G.L('megaDev.' + key) });
  let host = null, box = null, opener = null, modeLine = null, toggle = null;
  const presetButtons = [];
  function makeButton(text) {
    const element = document.createElement('button');
    element.type = 'button'; element.textContent = text;
    return element;
  }
  function render() {
    if (!box) return;
    const mode = G.MEGA_MODE_ENABLED === true;
    modeLine.textContent = mode ? COPY.modeOn : COPY.modeOff;
    toggle.textContent = mode ? COPY.off : COPY.on;
    for (const preset of presetButtons) {
      const chosen = Math.abs(Number(preset.dataset.mmdDraft) - G.MegaMode.draft) < 1e-9;
      preset.setAttribute('aria-pressed', chosen ? 'true' : 'false');
      preset.className = chosen ? 'mmd-on' : '';
    }
  }
  function mount() {
    if (!active() || host) return false;
    G.MEGA_MODE_ENABLED = true;
    host = document.createElement('aside'); host.id = 'mega-mode-dev';
    opener = makeButton(COPY.open); opener.id = 'mega-mode-dev-open';
    box = document.createElement('section'); box.id = 'mega-mode-dev-panel'; box.hidden = true;
    const title = document.createElement('h2'); title.textContent = COPY.title;
    const steps = document.createElement('p'); steps.className = 'mmd-steps'; steps.textContent = COPY.steps;
    modeLine = document.createElement('p'); modeLine.className = 'mmd-mode';
    toggle = makeButton('');
    const knobs = document.createElement('p'); knobs.className = 'mmd-knobs'; knobs.textContent = COPY.knobs;
    const presets = document.createElement('div'); presets.className = 'mmd-presets';
    for (const [label, value] of [[COPY.draft, 0.9], [COPY.soft, 0.95], [COPY.none, 1]]) {
      const preset = makeButton(label);
      preset.dataset.mmdDraft = String(value);
      preset.onclick = () => { if (G.MegaMode.setDraft(value)) render(); };
      presetButtons.push(preset); presets.appendChild(preset);
    }
    const note = document.createElement('p'); note.className = 'mmd-note'; note.textContent = COPY.note;
    const closer = makeButton(COPY.close);
    opener.onclick = () => { box.hidden = false; render(); };
    closer.onclick = () => { box.hidden = true; };
    toggle.onclick = () => { G.MEGA_MODE_ENABLED = !(G.MEGA_MODE_ENABLED === true); G.MegaModeUI?.mountMenu(); render(); };
    box.append(title, steps, modeLine, toggle, knobs, presets, note, closer);
    host.append(opener, box);
    document.body.appendChild(host);
    G.MegaModeUI?.mountMenu();
    render();
    return true;
  }
  return { active, mount, render,
    get mounted() { return !!host; }, get panel() { return box; }, get presets() { return presetButtons.slice(); },
    get copy() { return COPY; }, available: () => G.MegaMode.presets.slice() };
})();
if (G.MegaModeDev.active()) G.MegaModeDev.mount();
