/* Extraction hub tab state/navigation: Track, Achievements and Best hauls.
 * Headless contract for native UI wiring. The caller owns the data source (C9/server), the flag,
 * labels and CSS. This module never fetches, claims, writes rewards or invents thresholds.
 * Default flag is OFF; the hub stays disabled until enabled is explicitly true. Existing hub
 * classes are used for wiring only (gc/gc-head/gc-tabs/gen-tab/gc-body/gc-book/gc-ach/on-table). */
G.ExtractionHubTabs = (() => {
  const TABS = Object.freeze(['track', 'achievements', 'leaderboard']);
  const LABELS = Object.freeze({
    track: 'extraction.track.title',
    achievements: 'extraction.ach.title',
    leaderboard: 'extraction.board.title'
  });
  const STATUS = Object.freeze({
    disabled: 'extraction.hub.off',
    loading: 'online.loading',
    empty: 'extraction.hub.empty',
    error: 'extraction.hub.error',
    ready: 'extraction.hub.ready'
  });
  const isArray = Array.isArray;
  const say = (key, ...args) => {
    try { return typeof G.L === 'function' ? G.L(key, ...args) : key; } catch (error) { return key; }
  };
  function trackRows(data, state) {
    if (isArray(data)) return data.slice();
    const rules = state && state.rules && isArray(state.rules.track) ? state.rules.track : [];
    const earned = state && state.me && Number.isFinite(Number(state.me.earned)) ? Number(state.me.earned) : null;
    return rules.map(row => ({
      key: 'track:' + row.tier, tier: row.tier, target: row.at, reward: row.shards,
      progress: earned === null ? null : Math.min(earned, row.at)
    }));
  }
  function achRows(data, state) {
    if (isArray(data)) return data.slice();
    const rules = state && state.rules && state.rules.ach;
    if (!rules || typeof rules !== 'object') return [];
    return Object.keys(rules).map(id => ({ key: 'ach:' + id, id, reward: rules[id], progress: null, target: null }));
  }
  function boardRows(data, board) {
    if (isArray(data)) return data.slice();
    return board && isArray(board.rows) ? board.rows.slice() : [];
  }

  const errorText = value => value && value.message ? value.message : String(value || 'error');
  function create(options = {}) {
    let enabled = options.enabled === true;
    let readOnly = options.readOnly !== false;
    const showStatus = options.status !== false;
    let active = TABS.includes(options.active) ? options.active : 'track';
    let loading = false;
    let errors = Object.create(null);
    let generation = 0, destroyed = false;
    let state = null, board = null;
    const supplied = {};
    const listeners = new Set();
    let root = null, section = null, nodes = null;
    let docs = options.document || (typeof document !== 'undefined' ? document : null);

    const rowsFor = tab => tab === 'track' ? trackRows(supplied.track, state)
      : tab === 'achievements' ? achRows(supplied.achievements, state)
        : boardRows(supplied.leaderboard, board);
    function errorFor(tab) {
      if (errors[tab]) return errors[tab];
      if ((tab === 'track' || tab === 'achievements') && errors.state) return errors.state;
      if (tab === 'leaderboard' && errors.board) return errors.board;
      return null;
    }
    function status() {
      if (!enabled) return 'disabled';
      if (loading) return 'loading';
      if (errorFor(active)) return 'error';
      return rowsFor(active).length ? 'ready' : 'empty';
    }
    function view() {
      const current = status();
      const visibleErrors = {};
      for (const key of Object.keys(errors)) if (errors[key]) visibleErrors[key] = errorText(errors[key]);
      return {
        enabled, readOnly, active, status: current,
        phase: state && state.phase ? state.phase : null,
        tabs: TABS.map(id => ({ id, labelKey: LABELS[id], selected: id === active, disabled: !enabled })),
        rows: current === 'ready' ? rowsFor(active).slice() : [],
        empty: current === 'empty', loading: current === 'loading',
        error: current === 'error' ? errorText(errorFor(active)) : null,
        errors: visibleErrors,
        disabled: current === 'disabled'
      };
    }
    function notify() {
      const snapshot = view();
      for (const listener of listeners) { try { listener(snapshot); } catch (ignored) { /* caller listener */ } }
      if (section) render(snapshot);
    }
    function setEnabled(value) {
      generation++;
      enabled = value === true;
      loading = false;
      errors = Object.create(null);
      notify();
    }
    function setReadOnly(value) { readOnly = value !== false; notify(); }
    function setTab(name) {
      if (!TABS.includes(name)) throw new Error('Unknown Extraction hub tab: ' + name);
      if (!enabled || name === active) return false;
      active = name; notify(); return true;
    }
    function setData(payload = {}) {
      if ('state' in payload) state = payload.state || null;
      if ('board' in payload) board = payload.board || null;
      for (const key of TABS) if (key in payload) supplied[key] = isArray(payload[key]) ? payload[key] : null;
      if ('enabled' in payload) enabled = payload.enabled === true;
      if ('readOnly' in payload) readOnly = payload.readOnly !== false;
      errors = Object.create(null);
      if (payload.errors && typeof payload.errors === 'object') {
        for (const key of ['state', 'board', 'track', 'achievements', 'leaderboard']) {
          if (payload.errors[key]) errors[key] = errorText(payload.errors[key]);
        }
      } else {
        if (state && (state.ok === false || state.error)) errors.state = errorText(state.error || 'state');
        if (board && (board.ok === false || board.error)) errors.board = errorText(board.error || 'board');
      }
      loading = false; notify(); return view();
    }
    function setLoading() { loading = true; errors = Object.create(null); notify(); return view(); }
    function setError(value) { loading = false; errors[active] = errorText(value); notify(); return view(); }
    function subscribe(listener) {
      if (typeof listener !== 'function') throw new Error('Extraction hub listener must be a function');
      listeners.add(listener); return () => listeners.delete(listener);
    }
    async function load(provider = options.load) {
      if (!enabled || destroyed || typeof provider !== 'function') return view();
      const run = ++generation;
      setLoading();
      try {
        const payload = await provider({ tab: active, view: view() }) || {};
        if (destroyed || run !== generation || !enabled) return view();
        // Provider data can never reverse the caller-owned feature flag or read-only choice.
        const data = { ...payload };
        delete data.enabled;
        delete data.readOnly;
        return setData(data);
      } catch (failure) {
        if (destroyed || run !== generation || !enabled) return view();
        return setError(failure);
      }
    }

    const note = (panel, key) => { const p = docs.createElement('p'); p.className = 'sub'; p.textContent = say(key); panel.appendChild(p); };
    const cell = (tag, text, className) => { const node = docs.createElement(tag); if (className) node.className = className; node.textContent = String(text); return node; };
    function renderRows(panel, tab, rows) {
      if (tab === 'track') {
        const list = docs.createElement('ol'); list.className = 'gc-book';
        for (const row of rows) {
          const item = docs.createElement('li'); item.className = 'gc-tier';
          item.appendChild(cell('b', row.labelKey ? say(row.labelKey) : (row.tier != null ? '#' + row.tier : row.key)));
          item.appendChild(cell('small', row.progress != null && row.target != null ? row.progress + ' / ' + row.target : (row.target != null ? String(row.target) : '—')));
          if (row.reward != null) item.appendChild(cell('span', say('extraction.currency') + ': ' + row.reward));
          list.appendChild(item);
        }
        panel.appendChild(list);
      } else if (tab === 'achievements') {
        const list = docs.createElement('ul'); list.className = 'gc-ach';
        for (const row of rows) {
          const item = docs.createElement('li');
          item.appendChild(cell('b', row.labelKey ? say(row.labelKey) : (row.id || row.key)));
          item.appendChild(cell('small', row.progress != null && row.target != null ? row.progress + ' / ' + row.target : (row.target != null ? String(row.target) : '—')));
          if (row.reward != null) item.appendChild(cell('small', say('extraction.currency') + ': ' + row.reward));
          list.appendChild(item);
        }
        panel.appendChild(list);
      } else {
        const table = docs.createElement('table'); table.className = 'on-table gc-table';
        const head = docs.createElement('thead'), headRow = docs.createElement('tr');
        headRow.appendChild(cell('th', '#'));
        headRow.appendChild(cell('th', say('extraction.hub.player')));
        headRow.appendChild(cell('th', say('extraction.hub.value')));
        head.appendChild(headRow); table.appendChild(head);
        const body = docs.createElement('tbody');
        for (const row of rows) {
          const line = docs.createElement('tr');
          line.appendChild(cell('td', row.rank != null ? row.rank : '—', 'rk'));
          line.appendChild(cell('td', row.nick || row.name || '—', 'gc-nick'));
          line.appendChild(cell('td', row.value != null ? row.value : '—', 'num'));
          body.appendChild(line);
        }
        table.appendChild(body); panel.appendChild(table);
      }
    }
    function render(snapshot = view()) {
      if (!section || !nodes) return;
      const current = snapshot.status;
      section.hidden = current === 'disabled';
      nodes.title.textContent = say('extraction.hub.name');
      nodes.info.textContent = showStatus ? say(STATUS[current] || current) : '';
      nodes.info.hidden = !showStatus;
      for (const id of TABS) {
        const button = nodes.buttons.get(id);
        button.textContent = say(LABELS[id]);
        button.classList.toggle('on', id === active);
        button.setAttribute('aria-selected', String(id === active));
        button.disabled = !enabled;
      }
      nodes.panel.replaceChildren();
      if (current === 'ready') renderRows(nodes.panel, active, snapshot.rows);
      else if (showStatus) note(nodes.panel, STATUS[current]);
    }
    function onKey(event) {
      if (!enabled) return;
      const index = TABS.indexOf(active);
      let next = null;
      if (event.key === 'ArrowLeft') next = TABS[(index + TABS.length - 1) % TABS.length];
      else if (event.key === 'ArrowRight') next = TABS[(index + 1) % TABS.length];
      else if (event.key === 'Home') next = TABS[0];
      else if (event.key === 'End') next = TABS[TABS.length - 1];
      if (!next) return;
      if (event.preventDefault) event.preventDefault();
      if (setTab(next)) nodes.buttons.get(next).focus();
    }
    function mount(host, documentRef) {
      if (!host || typeof host.appendChild !== 'function') throw new Error('Extraction hub mount requires a host element');
      const doc = documentRef || docs || host.ownerDocument;
      if (!doc || typeof doc.createElement !== 'function') throw new Error('Extraction hub mount requires a document');
      if (section) destroy();
      docs = doc;
      destroyed = false;
      generation++;
      root = host;
      section = doc.createElement('section');
      section.className = 'gc extraction-hub';
      section.setAttribute('data-extraction-hub', '');
      const head = doc.createElement('div'); head.className = 'gc-head';
      const title = doc.createElement('b'), info = doc.createElement('small');
      head.appendChild(title); head.appendChild(info);
      const nav = doc.createElement('div'); nav.className = 'tabs gc-tabs'; nav.setAttribute('role', 'tablist');
      const panel = doc.createElement('div'); panel.className = 'gc-body'; panel.setAttribute('role', 'tabpanel');
      section.appendChild(head); section.appendChild(nav); section.appendChild(panel);
      const buttons = new Map();
      for (const id of TABS) {
        const button = doc.createElement('button'); button.type = 'button'; button.className = 'gen-tab';
        button.setAttribute('role', 'tab'); button.setAttribute('aria-selected', 'false');
        button.dataset.extractionTab = id;
        button.addEventListener('click', () => setTab(id));
        nav.appendChild(button); buttons.set(id, button);
      }
      nav.addEventListener('keydown', onKey);
      host.appendChild(section);
      nodes = { title, info, nav, panel, buttons };
      render();
      return api;
    }
    function destroy() {
      generation++;
      destroyed = true;
      loading = false;
      errors = Object.create(null);
      if (nodes && nodes.nav) nodes.nav.removeEventListener('keydown', onKey);
      if (section && section.parentNode) section.parentNode.removeChild(section);
      listeners.clear();
      section = null; nodes = null; root = null;
    }
    const api = {
      TABS, get active() { return active; }, get status() { return status(); }, get enabled() { return enabled; },
      get readOnly() { return readOnly; }, setEnabled, setReadOnly, setTab, setData, setLoading, setError,
      subscribe, load, view, mount, destroy
    };
    return api;
  }
  return Object.freeze({ TABS, create });
})();
