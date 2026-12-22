/* Player Mega forms that have no released player data yet: Mega Sceptile (254) and Mega Hawlucha (701), which have no boss form,
 * Mega Darkrai (491), until now a rift boss form only (its boss sprites in G.SPRITE_FORMS are reused, nothing is added for it), and
 * Mega Drampa (780), a boss-only form until now (its boss sheet in js/data/sprites-forms.js is reused unchanged), and Mega Zeraora (807),
 * the same way (its boss sheets are reused; its poolFlag keeps it out of every region list until the owner turns pools on).
 * Each row is gated on its own G.MEGA_FLAGS entry (js/data/mega-release-flags.js, default false). While the flag is not
 * exactly true nothing here is visible: PLAYER_MEGAS, MEGA_COLLECTION_CATALOG and SPRITE_FORMS read exactly as before.
 * Boss and rift lists (G.MEGAS) are never changed. No reward, price or pool number is set here (same as pack 3).
 * Sprites: assets/pokemon/<dex>/f/0001/ (shiny in s/), built from SpriteCollab Mega sheets, see CREDITS.md. The sheets are
 * hand-built, so tools/fetch_sprites.py --forms must not list these keys (it would replace them with upstream fallbacks).
 * poolFlag: how players get the form is the owner's call (rewards, pools). While a row's poolFlag is not exactly true the form is
 * left out of every region list of G.MEGA_REGION_POOLS, so its move flag alone never makes it drop from a banner.
 * art: owner art (T103, assets/mega/pack4); null = no owner art yet, so the Mega scene is skipped and the native Mega activates as before (mega-scene.js).
 * Mega Dragalge (691), a boss-only form until now (its boss sheet is reused unchanged), is listed in the Kalos stone pool already.
 * keepListing (691): the row keeps its pool listing (and "coming") exactly as before while its poolFlag is off; instead the form is held
 * out of the default playable set of js/systems/mega-region.js (G.MEGA_POOL_HELD), so its move flag alone never changes any pool and
 * a pool built from an explicitly passed catalog reads exactly as before. Only the poolFlag can add it to a drop pool.
 * Mega Tatsugiri (978), a boss-only form until now (boss sheet 978/f/0003 reused unchanged), is listed in the Paldea stone pool and
 * is held the same way as 691 (keepListing, poolFlag mega978PoolV1).
 * Mega Hawlucha (701) is listed in no stone pool; its poolFlag (mega701PoolV1, OFF) would keep it out of every region list if it
 * ever were, so its move flag alone never makes it drop.
 * 780 is listed in the Alola stone pool; js/systems/mega-region.js keeps it out of every drop pool (pools are the owner's decision).
 * T094 (owner: option A): every row has a poolFlag (254 and 780 added: mega254PoolV1, mega780PoolV1, OFF). 780 is held like 691
 * (keepListing) and its NO_DROP is lifted only for a catalog entry marked pool:true, which PLAYER_MEGAS carries only while both the
 * move flag and the poolFlag are exactly true. poolListed (254 hoenn, 701 kalos): the region list names the key, but the key is
 * taken out of it unless both flags are on, so with either flag off every list reads as before. The server grants the same forms
 * from the same rule (server/mega-new-forms-grant.js). No rate, reward or price is set here. */
(() => {
  const rows = Object.freeze([
    Object.freeze({ dex: 254, id: 'sceptile', form: '0001', key: '254/f/0001', kind: 'mega', regionId: 'hoenn',
      palette: 'grass', accent: 'dragon', art: 'assets/mega/pack4/sceptile-owner.png', balance: 'DRAFT', flag: 'mega254V1', poolFlag: 'mega254PoolV1', poolListed: true }),
    Object.freeze({ dex: 701, id: 'hawlucha', form: '0001', key: '701/f/0001', kind: 'mega', regionId: 'kalos',
      palette: 'fighting', accent: 'flying', art: 'assets/mega/pack4/hawlucha-owner.png', balance: 'DRAFT', flag: 'mega701V1', poolFlag: 'mega701PoolV1', poolListed: true }),
    Object.freeze({ dex: 491, id: 'darkrai', form: '0002', key: '491/f/0002', kind: 'mega', regionId: 'sinnoh',
      palette: 'dark', accent: 'dark', art: 'assets/mega/pack4/darkrai-owner.png', balance: 'DRAFT', flag: 'mega491V1', poolFlag: 'mega491PoolV1' }),
    Object.freeze({ dex: 780, id: 'drampa', form: '0001', key: '780/f/0001', kind: 'mega', regionId: 'alola',
      palette: 'normal', accent: 'dragon', art: 'assets/mega/pack4/drampa-owner.png', balance: 'DRAFT', flag: 'mega780V1', poolFlag: 'mega780PoolV1', keepListing: true }),
    Object.freeze({ dex: 807, id: 'zeraora', form: '0001', key: '807/f/0001', kind: 'mega', regionId: 'alola',
      palette: 'electric', accent: 'electric', art: 'assets/mega/pack4/zeraora-owner.png', balance: 'DRAFT', flag: 'mega807V1', poolFlag: 'mega807PoolV1' }),
    Object.freeze({ dex: 691, id: 'dragalge', form: '0001', key: '691/f/0001', kind: 'mega', regionId: 'kalos',
      palette: 'poison', accent: 'dragon', art: 'assets/mega/pack4/dragalge-owner.png', balance: 'DRAFT', flag: 'mega691V1', poolFlag: 'mega691PoolV1', keepListing: true }),
    Object.freeze({ dex: 978, id: 'tatsugiri', form: '0003', key: '978/f/0003', kind: 'mega', regionId: 'paldea',
      palette: 'dragon', accent: 'water', art: 'assets/mega/pack4/tatsugiri-owner.png', balance: 'DRAFT', flag: 'mega978V1', poolFlag: 'mega978PoolV1', keepListing: true })
  ]);
  const sprites = Object.freeze({
    '254/f/0001': Object.freeze({"s":1,"a":{"Idle":{"w":56,"h":48,"n":2,"r":8,"d":[40,30],"ax":27.5,"ay":27.5},"Walk":{"w":56,"h":48,"n":4,"r":8,"d":[10,8,10,8],"ax":27.5,"ay":27.5},"Attack":{"w":80,"h":104,"n":10,"r":8,"d":[2,6,1,1,1,2,2,2,2,2],"ax":39.5,"ay":51.5},"Shoot":{"w":56,"h":48,"n":9,"r":8,"d":[2,2,2,2,2,2,2,2,2],"ax":27.5,"ay":27.5},"Charge":{"w":56,"h":56,"n":10,"r":8,"d":[2,2,2,2,2,2,2,2,2,2],"ax":27.5,"ay":27.5},"Hurt":{"w":72,"h":64,"n":2,"r":8,"d":[2,8],"ax":35.5,"ay":31.5},"Faint":{"w":72,"h":64,"n":2,"r":8,"d":[2,8],"ax":35.5,"ay":31.5}},"sh":1}),
    '701/f/0001': Object.freeze({"s":1,"a":{"Idle":{"w":48,"h":56,"n":6,"r":8,"d":[30,2,3,4,3,2],"ax":23.5,"ay":31.5},"Walk":{"w":48,"h":56,"n":4,"r":8,"d":[8,10,8,10],"ax":23.5,"ay":31.5},"Attack":{"w":88,"h":96,"n":9,"r":8,"d":[2,1,2,2,3,2,2,1,1],"ax":43.5,"ay":51.5},"Shoot":{"w":72,"h":72,"n":16,"r":8,"d":[2,2,2,2,2,2,3,3,3,2,3,2,2,2,2,2],"ax":35.5,"ay":39.5},"Charge":{"w":48,"h":64,"n":10,"r":8,"d":[2,2,2,2,2,2,2,2,2,2],"ax":23.5,"ay":31.5},"Hurt":{"w":56,"h":64,"n":2,"r":8,"d":[2,8],"ax":27.5,"ay":31.5},"Faint":{"w":56,"h":64,"n":2,"r":8,"d":[2,8],"ax":27.5,"ay":31.5}},"sh":1})
  });
  G.MEGA_NEW_FORMS_RELEASE = rows;
  // T103: the owner art of a form (1248x1248 RGBA, assets/mega/pack4) joins G.MEGA_SCENE while the form's own move flag is exactly true,
  // so the picker, the collection, the drop card and the Mega scene show it; with the flag off MEGA_SCENE reads as before. The flags
  // are a frozen load-time object, so this is decided once, here, before js/ui/mega-evolution-fx.js builds its recipes.
  const sceneRows = rows.filter(row => row.art && G.MEGA_FLAGS?.[row.flag] === true && !G.MEGA_SCENE?.[row.dex]);
  if (sceneRows.length) G.MEGA_SCENE = Object.freeze({ ...G.MEGA_SCENE, ...Object.fromEntries(sceneRows.map(row => [row.dex, Object.freeze({
    dex: row.dex, form: row.form, kind: row.kind, titleKind: 'mega.' + row.kind, nameKey: row.dex,
    art: row.art, shinyArt: null, palette: row.palette, accent: row.accent,
    focus: Object.freeze([0.5, 0.4]), placeholder: false, releaseReady: true
  })])) });
  const active = () => rows.filter(row => G.MEGA_FLAGS?.[row.flag] === true);
  const pooled = row => G.MEGA_FLAGS?.[row.flag] === true && G.MEGA_FLAGS?.[row.poolFlag] === true;
  // Loaded before mega-extra-forms-client.js (dev.html), whose non-configurable getters read this layer once at load.
  const previous = key => {
    const d = Object.getOwnPropertyDescriptor(G, key);
    return d && d.get ? () => d.get.call(G) : () => d?.value;
  };
  const entry = row => ({ dex: row.dex, form: row.form, key: row.key, kind: row.kind });
  // pool:true (PLAYER_MEGAS only, both flags on) is what lets js/systems/mega-region.js lift a NO_DROP form (780).
  const poolMark = (key, row) => (key === 'PLAYER_MEGAS' && row.poolFlag && pooled(row) ? { pool: true } : {});
  const listKeys = ['PLAYER_MEGAS', 'MEGA_COLLECTION_CATALOG'];
  const added = {};
  for (const key of listKeys) {
    const prev = previous(key);
    added[key] = () => { const base = prev() || []; return active().filter(row => !base.some(m => m.key === row.key || m.dex === row.dex)); };
    let cachedBase = null, cachedOn = '', cached = null;
    Object.defineProperty(G, key, { enumerable: true, configurable: true, get() {
      const base = prev() || [], on = added[key]();
      if (!on.length) return base;
      const sig = on.map(row => row.dex + (pooled(row) ? 'p' : '')).join(',');
      if (base !== cachedBase || sig !== cachedOn) {
        cachedBase = base; cachedOn = sig;
        cached = Object.freeze(base.concat(on.map(row => Object.freeze({ ...entry(row),
          ...(key === 'MEGA_COLLECTION_CATALOG' ? { previewOnly: false } : {}), ...poolMark(key, row) }))));
      }
      return cached;
    } });
  }
  const prevPools = previous('MEGA_REGION_POOLS');
  let poolsBase = null, poolsOff = '', pools = null;
  // Release builds pin MEGA_REGION_POOLS to false, non-configurable (tools/release-region-pools-pin.cjs); with pools pinned off there
  // is nothing to filter, and redefining it would throw and blank the page (T098).
  if (Object.getOwnPropertyDescriptor(G, 'MEGA_REGION_POOLS')?.configurable !== false) Object.defineProperty(G, 'MEGA_REGION_POOLS', { enumerable: true, configurable: true, get() {
    const base = prevPools(), off = rows.filter(row => row.poolListed ? !pooled(row)
      : G.MEGA_FLAGS?.[row.flag] === true && row.poolFlag && !row.keepListing && G.MEGA_FLAGS?.[row.poolFlag] !== true).map(row => row.key);
    if (!base?.regions || !off.length) return base;
    const sig = off.join(',');
    if (base !== poolsBase || sig !== poolsOff) {
      poolsBase = base; poolsOff = sig;
      const regions = Object.freeze(Object.fromEntries(Object.entries(base.regions).map(([id, keys]) => [id, Object.freeze(keys.filter(key => !off.includes(key)))])));
      pools = Object.freeze({ ...base, regions });
    }
    return pools;
  } });
  // Keys a keepListing row's move flag alone made playable (its poolFlag off): mega-region.js leaves them out of the default playable
  // set. [] while those flags are off.
  Object.defineProperty(G, 'MEGA_POOL_HELD', { enumerable: false, configurable: true,
    get: () => Object.freeze(added.PLAYER_MEGAS().filter(row => row.keepListing && G.MEGA_FLAGS?.[row.poolFlag] !== true).map(row => row.key)) });
  const prevSprites = previous('SPRITE_FORMS');
  Object.defineProperty(G, 'SPRITE_FORMS', { enumerable: true, configurable: true, get() {
    const base = prevSprites(), on = active().filter(row => sprites[row.key]);
    return on.length ? { ...base, ...Object.fromEntries(on.map(row => [row.key, sprites[row.key]])) } : base;
  } });
})();
;
(function(){var P=G.MEGA_REGION_POOLS;if(!P||typeof P!=='object'||P.v!==1)throw Error('MEGA_REGION_POOLS config object missing');Object.defineProperty(G,'MEGA_REGION_POOLS',{value:P,enumerable:true,writable:false,configurable:false});})();
