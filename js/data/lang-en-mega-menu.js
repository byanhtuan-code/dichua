// Additive English fallback; species and region names use the native dictionaries.
G.I18n.register('en', {
  'megaMenu.comingSoon': 'Coming soon',
  'megaMenu.preview': 'Preview',
  'megaMenu.universalShort': 'Universal', 'megaMenu.backToForms': 'Back to forms',
  'megaMenu.title': 'Mega Evolutions', 'megaMenu.entryNote': 'Forms, stones and permanent unlocks',
  'megaMenu.collection': 'Special · Megas', 'megaMenu.regions': 'By region', 'megaMenu.all': 'All regions',
  'megaMenu.count': '{0} / {1} Mega forms collected', 'megaMenu.close': 'Back', 'megaMenu.refresh': 'Refresh',
  'megaMenu.shinyChoiceHelp': 'Choose your Mega appearance here. It does not depend on whether your partner is Shiny.',
  'megaMenu.normal': 'Normal', 'megaMenu.form': 'Mega form', 'megaMenu.locked': 'Locked', 'megaMenu.owned': 'Unlocked',
  'megaMenu.unknownOwnership': 'Ownership unconfirmed',
  'megaMenu.baseMissing': 'Not in your normal collection', 'megaMenu.universal': 'Universal Mega Stone',
  'megaMenu.regional': '{0} Mega Stone', 'megaMenu.balance': '{0}: {1}', 'megaMenu.chooseStone': 'Choose the stone to spend',
  'megaMenu.unlock': 'Use 1 {0}', 'megaMenu.unlockHint': 'Permanently unlocks this form. Evolving in a run does not spend another stone.',
  'megaMenu.collectionHint': 'One unlocked form adds one Pokémon to your collection. Both views show the same form.',
  'megaMenu.activation': 'Unlock this form permanently. In an eligible solo run, Mega Evolve becomes available at 30:00.',
  'megaMenu.loading': 'Loading confirmed collection…', 'megaMenu.ready': 'Collection up to date',
  'megaMenu.error': 'Could not refresh. Your balances have not been changed here. Try Refresh.',
  'megaMenu.unavailable': 'Mega collection is unavailable. Refresh after the collection and stone services are ready.',
  'megaMenu.typedUnavailable': 'Typed stone spending is not available yet. Existing unlocked forms remain visible.',
  'megaMenu.busy': 'Waiting for confirmed readback…', 'megaMenu.pending': 'Unlock outcome unconfirmed. Check the original operation before spending again.',
  'megaMenu.check': 'Check unlock', 'megaMenu.retry': 'Retry original unlock',
  'megaMenu.retryHint': 'Retry only resends the original unlock. It does not select a new stone or form.',
  'megaMenu.confirmed': 'Confirmed: this form is unlocked.', 'megaMenu.insufficient': 'No eligible stone available',
  'megaMenu.empty': 'No Mega forms in this view', 'megaMenu.modelLoading': 'Loading model',
  'megaMenu.modelError': 'Model unavailable', 'megaMenu.select': 'Select {0}',
  'megaMenu.calendarBanner': 'Calendar & limited banner', 'megaMenu.unknownRegion': 'Region unavailable',
  // Preview 9 R2: the subtitle of the Other group's Mega Evolve tile. The 11 translations travel with the C2 sidecar
  // (docs/c2-mega-scene-i18n/glue/mega-menu.json), like every other megaMenu.* key. Kept under 190 px at 1366: the
  // 30-character draft was 208 px and clipped with an ellipsis.
  'megaMenu.entrySub': 'Forms, stones and boosts'
});

G.I18n.register('ru', { 'megaMenu.comingSoon': '\u0421\u043a\u043e\u0440\u043e' });
G.I18n.register('en', { 'megaMenu.testMasked': 'Test silhouette · unlock preserved', 'megaMenu.testRestore': 'Test: restore colors', 'megaMenu.testSilhouettes': 'Test: show 3 silhouettes' });
G.I18n.register('ru', { 'megaMenu.testMasked': 'Тестовый силуэт · открытие сохранено', 'megaMenu.testRestore': 'Тест: вернуть цвет', 'megaMenu.testSilhouettes': 'Тест: показать 3 силуэта' });
