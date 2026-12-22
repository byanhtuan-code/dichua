/* Presentation only. Reuse the Collection's existing discovery result without reading or writing progress. */
G.ResearchedBadge = (() => {
  const visible = (known, owned) => !!known && !owned;
  function create(known, owned) {
    if (!visible(known, owned)) return null;
    const badge = document.createElement('span');
    badge.className = 'w3-10-researched';
    badge.setAttribute('role', 'img');
    badge.setAttribute('aria-label', G.L('w3.researched.legend'));
    badge.title = G.L('w3.researched.legend');
    return badge;
  }
  return Object.freeze({ visible, create });
})();
