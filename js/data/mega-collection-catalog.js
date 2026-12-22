G.MEGA_COLLECTION_CATALOG = Object.freeze([
  ...(G.PLAYER_MEGAS || []).map(form => Object.freeze({ ...form, previewOnly: false })),
  ...(G.MEGA_PACK2?.forms || []).filter(form => !form.releaseReady).map(form => Object.freeze({ ...form, previewOnly: true }))
]);
