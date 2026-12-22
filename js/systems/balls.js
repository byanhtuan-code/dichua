/* Run gold and Pokeballs. Gold pickups use the gold multiplier; paid Pokeballs cost
 * G.Eco.ballPrice(opened) and every open shows a 1-of-3 item choice (4 with Honey). */
G.Balls = (() => {
  let opened = 0, frac = 0;
  function reset() { opened = 0; frac = 0; }
  /* Add gold with the player's gold multiplier; fractions carry over. Returns the whole gold added. */
  function gold(pl, v) {
    const g = v * (pl.coinMul || 1) + frac, n = Math.floor(g);
    frac = g - n;
    pl.coins += n;
    pl.goldTotal = (pl.goldTotal || 0) + n;
    return n;
  }
  function price(pl) { return G.Eco.ballPrice(opened, pl && pl.S ? pl.S.ballCost : 1); }
  /* Pay for a paid ball. Returns false when gold is short. */
  function pay(pl) {
    const p = price(pl);
    if (pl.coins < p) return false;
    pl.coins -= p;
    opened++;
    return true;
  }

  /* Open a ball: { boost, title }. Rolls when the choice screen opens (after any queued screens). */
  function open(spec = {}, restored = null) {
    const pl = G.Game.player;
    if (!pl) return;
    if (!restored) G.Eco.tally('ballsOpened');
    const recipe = restored || { kind: 'ball', spec, ids: null };
    G.Game.openChoice(done => {
      const ids = recipe.ids || (recipe.ids = G.RunItems.roll(pl, G.Items.BASE_CHOICES + Math.round(pl.S.choices), { boost: spec.boost || 0 }));
      if (!ids.length) {
        // Everything at its max: a bag of gold instead.
        const g = gold(pl, price(pl));
        G.FX.dmgText(pl.x, pl.y - pl.bodyH - 6, '+' + g, '#ffd23f', true);
        done();
        return;
      }
      G.Audio.sfx('legend');
      G.PickUI.items({ title: spec.title || G.L('obj.ballTitle'), ids, pl, noAuto: !!restored || G.Coop?.active || !!G.Game?.duel }, id => {
        if (G.RunItems.add(pl, id)) {
          G.Spawner.say(G.L('obj.got', G.Items.name(id), pl.stacks(id)), 2.2, true);
          G.Progress.event('item', { id });
        }
        done();
      });
    }, recipe);
  }

  return { captureSolo() { return {opened,frac}; },
    restoreSolo(s) { ({opened,frac}=s); },  duelCheckpoint(s) { if (s) ({ opened, frac } = s); return { opened, frac }; },  reset, gold, price, pay, open, get opened() { return opened; } };
})();
