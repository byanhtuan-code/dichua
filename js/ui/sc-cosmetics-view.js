(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (typeof G === 'object' && G ? G : (root.G = root.G || {})).SCCosmeticsView = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  // Headless view projection for the "Fusions" tab and its four-state switch. No DOM, no mount and no
  // save write: the DOM mount belongs to the UI owner (C6) and stays off while G.SC_FORMS_ENABLED is false.
  const FEATURE_ENABLED = false;
  // O1 (Mega6): no hardcoded copy in exported metadata; the mount must resolve `labelKey` through the dictionary.
  const TAB = Object.freeze({ key: 'fusion', labelKey: 'scTab.fusion', position: 'after-mega' });
  const MODES = Object.freeze(['normal', 'shiny', 'fusion', 'shinyFusion']);
  const MODE_KEY = Object.freeze({ normal: 'scToggle.normal', shiny: 'scToggle.shiny', fusion: 'scToggle.fusion', shinyFusion: 'scToggle.shinyFusion' });
  const LOCK_KEY = Object.freeze({ base: 'scLock.base', entitlement: 'scLock.entitlement', shiny: 'scLock.shiny',
    'shiny-entitlement': 'scLock.shiny', region: 'scLock.region', form: 'scLock.form' });
  // buildView stays permanently disabled in this candidate: an OFF packet must not be able to enable itself.
  function buildView(save, model) {
    return Object.freeze({ enabled: false, tab: TAB, rows: Object.freeze([]), reason: 'sc-feature-off', source: 'sc-cosmetics-view/2' });
  }
  // plan() is an inspectable projection for review/tests: it is still NOT enabled and writes nothing.
  function plan(save, model) {
    if (!model || typeof model.rows !== 'function') return Object.freeze({ enabled: false, tab: TAB, rows: Object.freeze([]), reason: 'no-model' });
    const rows = model.rows(save).map(row => {
      const selectedMode = row.selected ? (row.selected.shiny ? 'shinyFusion' : 'fusion')
        : (save && save.partnerShiny && row.shinyOwned ? 'shiny' : 'normal');
      const toggle = MODES.map(mode => {
        const gate = modeGate(row, mode);
        return Object.freeze({ mode, labelKey: MODE_KEY[mode], enabled: gate === null, reason: gate });
      });
      return Object.freeze({ formKey: row.formKey, baseDex: row.baseDex, kind: row.kind, nameKey: row.nameKey,
        artKey: row.formKey, baseOwned: row.baseOwned, selectedMode, toggle: Object.freeze(toggle),
        lockedKey: row.lockedReason ? (LOCK_KEY[row.lockedReason] || null) : null,
        available: isAvailable(row) });
    });
    return Object.freeze({ enabled: false, previewOnly: true, tab: TAB, rows: Object.freeze(rows),
      labelsKeyFile: 'js/data/sc-cosmetics-keys-en.js', reason: 'sc-feature-off' });
  }
  // isAvailable: the card is showable when the base is owned; entitlement/region only decide the modes.
  function isAvailable(row) { return row.baseOwned === true; }
  // The switch gate. Returns null when the mode is allowed, otherwise the lock key suffix for the UI copy.
  function modeGate(row, mode) {
    if (!row) return 'form';
    if (mode === 'normal') return row.baseOwned ? null : 'base';
    if (mode === 'shiny') return row.shinyOwned ? null : 'shiny';
    if (mode === 'fusion') return !row.baseOwned ? 'base' : (row.fusionOwned ? (row.regionOpen ? null : 'region') : 'entitlement');
    if (mode === 'shinyFusion') return !row.baseOwned ? 'base' : (!row.fusionOwned ? 'entitlement' : (!row.shinyFusionOwned ? 'shiny-entitlement' : (row.regionOpen ? null : 'region')));
    return 'form';
  }
  // Toggle handler: validates through the model and returns only a patch; it never touches the save.
  function toggle(model, save, baseDex, mode, formKey = null) {
    if (FEATURE_ENABLED !== true) return Object.freeze({ ok: false, reason: 'sc-feature-off' });
    if (!model || typeof model.setStyle !== 'function') return Object.freeze({ ok: false, reason: 'no-model' });
    return model.setStyle(save, baseDex, mode, formKey);
  }
  function describe(row) {
    if (!row) return null;
    return Object.freeze({ formKey: row.formKey, baseDex: row.baseDex, selectedMode: row.selectedMode,
      lockedKey: row.lockedKey, toggle: row.toggle });
  }
  return Object.freeze({ FEATURE_ENABLED, TAB, MODES, MODE_KEY, LOCK_KEY, buildView, plan, toggle, describe, modeGate });
});
