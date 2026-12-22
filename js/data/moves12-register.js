/* Adapt the frozen original pack into the shared catalog before starters and UI initialize. */
(() => {
  const pack = G.Moves12Data.catalog(), mods = {};
  function text(key, move) {
    const params = G.Moves12Data.textParams(move);
    return G.L(key).replace(/\{(\w+)\}/g, (_, name) => {
      if (params[name] === undefined) throw Error('Missing move parameter: ' + name);
      return String(params[name]);
    });
  }
  G.Moves12Text = text;
  for (const move of pack.moves) {
    move.name = G.L(move.nameKey);move.desc = text(move.descKey, move);
    pack.ladders[move.kind] = move.ups.map(up => ({...up,t:G.L(up.key)}));
    const evolved = G.Moves12Data.resolve(move.id,{lvl:5,evolved:true});
    mods[move.kind] = {t:text(move.evoKey,evolved),m:{}};
  }
  G.Moves.NEED_NAME.crit = G.L('moves12.needCrit');
  G.Moves.registerPack({moves:pack.moves,ladders:pack.ladders,
    evolutions:Object.fromEntries(Object.entries(pack.evolutions).map(([id,e])=>[id,[G.L('moves12.'+id+'.evolutionName'),e.needs]])),
    evolutionMods:mods});
})();
