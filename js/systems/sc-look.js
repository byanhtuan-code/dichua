/* Fusion skin appearance (visual only). Reads the server-confirmed canonical appearance held by G.SCFusion and turns
   the chosen style of a base species into the sprite key to draw. It never grants, writes a save or changes combat
   data: hit radius, stats, moves and the base species stay what they were. Every failure (event OFF, signed out,
   stale identity, missing entitlement, missing sprite sheet) answers null, which means the ordinary sprite. */
G.SCLook = (() => {
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const FORMS = () => (plain(G.SPRITE_SC_FORMS) ? G.SPRITE_SC_FORMS : {});
  const BASE = Object.freeze({ '571/f/0001': 571, '646/f/0001': 646, '646/f/0002': 646 });

  /* The look for one base species from the canonical projection, or null. */
  function lookFor(dex) {
    if (!Number.isSafeInteger(dex) || G.SCFusion?.enabled !== true) return null;
    const canonical = G.SCFusion.readCanonicalAppearance();
    if (!plain(canonical) || !plain(canonical.styles) || !plain(canonical.forms) || !plain(canonical.bases)) return null;
    const style = canonical.styles[String(dex)];
    if (!plain(style) || typeof style.form !== 'string' || BASE[style.form] !== dex || canonical.bases[dex] !== true) return null;
    const right = canonical.forms[style.form], sheet = FORMS()[style.form];
    if (!plain(right) || !plain(sheet)) return null;
    const shiny = style.shiny === true && right.shiny === true && !!sheet.sh;
    return Object.freeze({ key: style.form, shiny });
  }

  /* Run admission: a frozen copy of every valid look. A style changed during the run waits for the next run. */
  function snapshot() {
    const out = {};
    for (const dex of new Set(Object.values(BASE))) { const look = lookFor(dex); if (look) out[dex] = look; }
    return Object.freeze(out);
  }

  /* Pins the looks on the local hero and redraws it when its current species has one. Co-op replicas never call it. */
  function pin(player) {
    if (!player || player.visualDisposed) return false;
    const looks = snapshot();
    player.scLooks = looks;
    if (!looks[player.dex]) return false;
    const old = player.anim;
    player.anim = player.makeVisualAnimator(player.dex, 1, player.shiny);
    if (old && old !== player.anim) old.dispose();
    G.Sprites.preload([looks[player.dex].key], 8000, looks[player.dex].shiny);
    return true;
  }

  /* What Player.makeVisualAnimator draws for a numeric species: the pinned look, otherwise the species itself. */
  function sheetFor(player, dex, shiny) {
    const look = player && plain(player.scLooks) && Number.isSafeInteger(dex) ? player.scLooks[dex] : null;
    return look ? { key: look.key, shiny: look.shiny } : { key: dex, shiny };
  }

  /* Co-op wire form of the local hero's pinned look for its current species: { sk, ss } or {} (nothing to send). */
  function wire(player) {
    const look = player && plain(player.scLooks) && Number.isSafeInteger(player.dex) ? player.scLooks[player.dex] : null;
    return look ? { sk: look.key, ss: look.shiny === true } : {};
  }
  /* Co-op receive side: a teammate's reported look is drawn only when it is an allowlisted form of that very species
     with a sprite sheet (and a shiny sheet for shiny); anything else is the ordinary sprite. Visual only. The peer's
     right to the skin is not provable on this client; the co-op contract decides whether admission validates it. */
  function fromPeer(dex, sk, ss) {
    const sheet = typeof sk === 'string' ? FORMS()[sk] : null;
    if (!Number.isSafeInteger(dex) || BASE[sk] !== dex || !plain(sheet)) return null;
    return Object.freeze({ key: sk, shiny: ss === true && !!sheet.sh });
  }
  /* Pins a teammate replica's look (or clears it with null) and redraws it. */
  function pinPeer(player, look) {
    if (!player || player.visualDisposed) return false;
    player.scLooks = Object.freeze(look ? { [player.dex]: look } : {});
    const old = player.anim;
    player.anim = player.makeVisualAnimator(player.dex, 1, player.shiny);
    if (old && old !== player.anim) old.dispose();
    if (look) G.Sprites.preload([look.key], 8000, look.shiny);
    return !!look;
  }

  return Object.freeze({ lookFor, snapshot, pin, sheetFor, wire, fromPeer, pinPeer, BASE });
})();
