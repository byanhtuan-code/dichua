// Approved transparent icon URLs shared by menu, HUD and presentation. No entitlement or effect logic.
G.MegaVisualAssets = (() => {
  const kinds = Object.freeze({ universal: 'universal', 'regional:kanto': 'kanto', 'regional:johto': 'johto', 'regional:hoenn': 'hoenn', 'regional:sinnoh': 'sinnoh', 'regional:unova': 'unova', 'regional:kalos': 'kalos', 'regional:alola': 'alola', 'regional:galar': 'galar', 'regional:paldea': 'paldea' });
  const sizes = new Set([24, 32, 48]);
  const stone = (type, size = 32) => kinds[type] && sizes.has(size) ? `assets/mega/stones/${kinds[type]}-${size}.png` : null;
  return Object.freeze({ stone, universal: (size = 32) => stone('universal', size), arrow: 'assets/ui/mega-evolution-arrow.png' });
})();
