// PKG-B11: quick-use bar [Q] healing, [R] boosters, [I] backpack (owner 13.11: Extraction keys Q and R; digits 1-4 stay with the move toggles and are never taken here) (presentation + input over EXISTING actions only).
// Reads api.consumables.snapshot() (the authenticated item list) and calls api.consumables.use(source), the same call the backpack panel uses.
// No new server action, no item rule, no number: the item class is a client-side mapping of the existing item keys (ration = healing; tonic, flare = boosters)
// and is a GUESS until the owner/A confirms the classes (Q18 answered the kinds, not the keys). Owner words: key 1 heals (no cooldown), key 2 boosters (cooldown, server side).
// Q/R are claimed only while Game.state==='playing' and the object pick screen is closed (R means reroll on the level-up cards and Refresh on the pick screen, both outside 'playing'); I toggles the backpack panel; phone: tap targets.
import {itemLabel} from './item-label.mjs';
export const CLASS_OF = Object.freeze({ ration: 'heal', tonic: 'boost', flare: 'boost' });
export function classOf(itemKey) { return CLASS_OF[String(itemKey || '').replace(/^consumable-/, '')] || null; }
export function sourceOf(row) {
  if (row && row.kind === 'box' && /^b[0-9]{1,3}$/.test(row.boxId || '')) return { kind: 'box', boxId: row.boxId };
  if (row && row.kind === 'stored' && Number.isSafeInteger(row.itemId) && row.itemId > 0) return { kind: 'stored', itemId: row.itemId };
  return null;
}
export function createQuickBar({ G, document, window, api }) {
  const L = (k, ...a) => G.L(k, ...a);
  let disposed = false, timer = 0, root = null, cells = {}, busy = false;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const snap = () => { try { return api.consumables?.snapshot?.() || null; } catch { return null; } };
  function rowsOf(cls) { const s = snap(); if (!s || s.closed || !Array.isArray(s.items)) return []; return s.items.filter(r => classOf(r.itemKey) === cls && sourceOf(r)); }
  async function use(cls) {
    if (busy || disposed) return; const rows = rowsOf(cls); if (!rows.length) return;
    const s = snap(); if (s?.pending || s?.busy) return;
    busy = true; try { await api.consumables.use(sourceOf(rows[0])); } catch { /* the panel/refresh shows the state; nothing to do here */ } finally { busy = false; render(); }
  }
  function cell(key, cls, label) {
    const b = el('button', 'xq-cell'); b.type = 'button'; b.dataset.slot = key; const keyLabel = L('extractionBar.key.' + key); b.title = L('extractionBar.shortcut', keyLabel, label); b.setAttribute('aria-label', b.title);
    b.append(el('span', 'xq-key', keyLabel), el('span', 'xq-name', ''), el('span', 'xq-count', '')); b.dataset.hint = label;
    b.onclick = () => { if (key === 'I') document.getElementById('extraction-backpack-open')?.click(); else void use(cls); };
    return b;
  }
  function build() {
    root = el('div', 'xq-bar'); root.id = 'extraction-quick-bar';
    cells = { Q: cell('Q', 'heal', L('extractionBar.heal')), R: cell('R', 'boost', L('extractionBar.boost')), I: cell('I', null, L('extractionBar.bag')) };
    root.title = L('extractionBar.legend'); root.setAttribute('role', 'group'); root.setAttribute('aria-label', L('extractionBar.legend'));
    root.append(cells.Q, cells.R, cells.I); (document.getElementById('extraction-full-runtime') || document.body).append(root);
  }
  function render() {
    if (!root) build();
    cells.I.querySelector('.xq-name').textContent = L('extractionBar.bag');
    const s = snap(), pend = !!(s && (s.pending || s.busy)) || busy;
    for (const [k, cls] of [['Q', 'heal'], ['R', 'boost']]) {
      const rows = rowsOf(cls), c = cells[k]; c.dataset.empty = rows.length ? '0' : '1'; c.disabled = !rows.length;
      c.querySelector('.xq-count').textContent = rows.length ? L('extractionBag.stackCount', rows.length) : ''; c.querySelector('.xq-name').textContent = rows.length ? itemLabel(G, rows[0].itemKey) : c.dataset.hint;
      c.title = L(rows.length ? 'extractionBar.shortcut' : 'extractionBar.emptyHint', L('extractionBar.key.' + k), c.querySelector('.xq-name').textContent); c.setAttribute('aria-label', c.title);
      c.dataset.pending = rows.length && pend ? '1' : '0';
    }
  }
  function onKey(e) {
    if (disposed || e.repeat || !G.Game || G.Game.state !== 'playing' || G.UI?.isOpen?.('scr-pick') || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
    // The key is consumed only when the bar has an item for it; an empty slot leaves the event to the rest of the game.
    const cls = e.code === 'KeyQ' ? 'heal' : e.code === 'KeyR' ? 'boost' : null; if (!cls || !rowsOf(cls).length) return;
    e.stopImmediatePropagation(); e.preventDefault(); void use(cls);
  }
  window.addEventListener('keydown', onKey, true); timer = setInterval(render, 300); render();
  function dispose() { if (disposed) return; disposed = true; clearInterval(timer); window.removeEventListener('keydown', onKey, true); root?.remove(); root = null; }
  return Object.freeze({ dispose, render });
}
