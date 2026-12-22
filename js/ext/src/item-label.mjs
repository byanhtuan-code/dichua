export function itemLabel(G, itemKey) {
  const stem = String(itemKey || '').replace(/-[1-5]$/, '');
  const identity = stem === 'key-vault' ? 'vault-key' : stem.replace(/^consumable-/, '');
  const key = 'extraction.item.' + identity + '.name';
  try {
    const label = G.L(key);
    if (typeof label === 'string' && label && label !== key) return label;
  } catch {}
  return G.L('extractionBag.unknown');
}
