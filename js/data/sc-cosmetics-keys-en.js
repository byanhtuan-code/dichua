(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (typeof G === 'object' && G ? G : (root.G = root.G || {})).SCCosmeticsKeysEN = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  // English base strings for the "Fusions" tab and the four-state switch. C2 owns the other locales;
  // this file is the source list so the key set cannot drift from the view. Nothing here is registered
  // in the game dictionaries while the SC flag is OFF.
  const KEYS = Object.freeze({
    'scTab.fusion': 'Fusions',
    'scToggle.normal': 'Normal',
    'scToggle.shiny': 'Shiny',
    'scToggle.fusion': 'Fusion',
    'scToggle.shinyFusion': 'Shiny fusion',
    'scLock.base': 'Own the base species first',
    'scLock.entitlement': 'Get this fusion in the event',
    'scLock.shiny': 'Shiny fusion not earned',
    'scLock.region': 'Region not unlocked yet',
    'scLock.form': 'Fusion unavailable',
    'scNote.english': 'English names for now'
  });
  const PENDING_LOCALES = Object.freeze(['ru', 'de', 'es', 'fr', 'it', 'pt', 'pl', 'tr', 'zh-Hans', 'zh-Hant', 'ja', 'ko']);
  return Object.freeze({ KEYS, PENDING_LOCALES });
});
