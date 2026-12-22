// Extraction in-run backpack panel and loot reveal (stand v2, owner feedback 12.11 items 4 and 5).
// Presentation over the authenticated run view only: carried boxes come from transport.run() (server view), discard goes through the existing
// authenticated drop port (api.drop). No local item mutation. All text comes from the I18n dictionary (EN + RU written, others fall back to EN).
// One chest open = exactly one item (the server grants one container per open), so the reveal shows that single item without a choice.
import {itemLabel} from './item-label.mjs';
export function createBackpack({G, document, window, api}) {
  const L = (k, ...a) => G.L(k, ...a);
  let panel = null, reveal = null, button = null, poll = 0, revealTimer = 0, armed = null, armTimer = 0, status = '', disposed = false;
  const seen = new Set();
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  function view() { try { return api.transport.run(); } catch { return null; } }
  const itemName = key => itemLabel(G, key);
  function typeName(t) { try { const k = 'extractionBag.type.' + t, s = L(k); return s && s !== k ? s : L('extractionBag.unknown'); } catch { return L('extractionBag.unknown'); } }
  function rows() {
    const v = view(); if (!v || !Array.isArray(v.boxes)) return {carried: [], pocket: [], max: 0};
    const byBox = new Map((v.operationReceipts || []).map(r => [r.boxId, r]));
    const mk = b => { const r = byBox.get(b.id) || {}; return {id: b.id, key: r.itemKey || b.itemKey, name: itemName(r.itemKey || b.itemKey), type: typeName(r.boxType || b.boxType), rarity: r.rarity, value: r.value}; };
    return {carried: v.boxes.filter(b => b.state === 'carried').map(mk), pocket: v.boxes.filter(b => b.state === 'pocket').map(mk), max: v.backpackMax || 0};
  }
  // v28 B11 visual layer (artist inventory art): backpack grid, read-only gear row and Saved pocket, detail strip with the EXISTING Discard / Use actions. No move, equip or unequip action exists here.
  const ART = 'art/b11/', GEAR = ['head', 'body', 'feet', 'tool']; // DRAFT gear list (owner has not defined it); the overlay file name is the only thing to swap
  let sel = null;
  let renderedInventory = null;
  function consumables() { try { return api.consumables?.snapshot?.(); } catch { return null; } }
  // v30: the game ships real art for these items (assets/extraction/items/*-32.png): the three consumables and the vault key. Other item keys (gear, salvage, shard cache) have none: they keep the 2-letter glyph.
  const ICONS = {'consumable-ration': 'ration', 'consumable-tonic': 'tonic', 'consumable-flare': 'flare'};
  const iconOf = key => { const k = String(key || '').replace(/-[1-5]$/, ''); return ICONS[k] || (k === 'key-vault' ? 'vault-key' : null); };
  const x2 = () => (window.devicePixelRatio || 1) >= 2 ? '@2x' : '';
  const glyph = name => String(name || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  function cell(kind, state, row, extra) {
    const b = el('button', 'xi-cell xi-' + kind); b.type = 'button'; b.dataset.state = state; b.style.backgroundImage = 'url(' + ART + (kind === 'pocket' ? 'pocket-slot-44x44-n2' : kind === 'gear' ? 'gear-cell-44x44-n2' : 'inv-slot-44x44-n3') + x2() + '.png)';
    if (row) { b.title = row.name; b.setAttribute('aria-label', row.name); const ic = iconOf(row.key); if (ic) { const im = el('img', 'xi-icon'); im.src = 'assets/extraction/items/' + ic + '-32.png'; im.alt = ''; im.width = 32; im.height = 32; b.append(im); } else b.append(el('span', 'xi-glyph', glyph(row.name))); if (row.n > 1) b.append(el('span', 'xi-count', L('extractionBag.stackCount', row.n))); }
    if (extra) extra(b); return b;
  }
  function discardAction(r) {
    const b = el('button', 'btn small xb-btn' + (armed === r.id ? ' danger warn' : ''), L(armed === r.id ? 'extractionBag.confirm' : 'extractionBag.discard')); b.type = 'button'; b.dataset.box = r.id; b.dataset.bagFocus = 'discard-' + r.id;
    b.title = L(armed === r.id ? 'extractionBag.confirmHint' : 'extractionBag.discardHint', r.name); b.setAttribute('aria-label', b.title);
    b.onclick = async () => {
      if (armed !== r.id) { armed = r.id; clearTimeout(armTimer); armTimer = setTimeout(() => { armed = null; render(); }, 3000); render(); return; }
      armed = null; clearTimeout(armTimer); b.disabled = true;
      const res = await api.drop(r.id);
      status = res?.ok === true ? L('extractionBag.dropped') : res?.error === 'pickup-cap' ? L('extractionBag.pickupCap') : L('extractionBag.failed'); sel = null; render();
    };
    return b;
  }
  function render() {
    if (!panel) return;
    const keepScroll = panel.querySelector('.xb-panel')?.scrollTop || 0;
    const focusKey = document.activeElement?.dataset?.bagFocus;
    const d = rows(), cons = consumables(); renderedInventory = JSON.stringify([d, cons?.closed, cons?.pending, cons?.busy, cons?.items]); panel.replaceChildren();
    const fx = x2(), box = el('div', 'xb-panel xi-panel'); box.style.borderImage = 'url(' + ART + 'inv-panel-frame-9slice-48x48' + fx + '.png) ' + (fx ? 24 : 12) + ' / 12px stretch';
    const head = el('div', 'xi-head'); head.append(el('div', 'xb-title', L('extractionBag.title') + '  ' + L('extractionBag.count', d.carried.length, d.max)));
    const close = el('button', 'btn small ghost xb-btn xi-close', L('extractionBag.close')); close.type = 'button'; close.dataset.close = ''; close.dataset.bagFocus = 'close'; close.onclick = toggle; head.append(close); box.append(head);
    if (status) box.append(el('div', 'xb-status top', status));
    // Saved pocket (read-only) + gear row (read-only; nothing can be worn yet, so every cell is empty with its silhouette)
    const top = el('div', 'xi-top'), pk = el('div', 'xi-group'); pk.append(el('div', 'xb-sub', L('extractionBag.pocket')));
    const pr = el('div', 'xi-cells'); const pocketN = Math.max(1, d.pocket.length);
    for (let i = 0; i < pocketN; i++) { const r = d.pocket[i]; pr.append(cell('pocket', r ? 'filled' : 'empty', r ? {name: r.name, key: r.key, n: 1} : null, c => { c.dataset.readonly = '1'; c.setAttribute('aria-disabled', 'true'); c.append(Object.assign(el('img', 'xi-shield'), {src: ART + 'shield-icon-12x12' + fx + '.png', alt: '', width: 12, height: 12})); c.title = r ? L('extractionBag.savedItem', r.name) : L('extractionBag.pocketEmpty'); c.setAttribute('aria-label', c.title); })); }
    pk.append(pr); const gr = el('div', 'xi-group'); gr.append(el('div', 'xb-sub', L('extractionBag.gear')));
    const gc = el('div', 'xi-cells');
    if (view()?.route === 'shore') {
      for (const slot of ['tool','boots','charm','lantern']) {
        const gear = view().loadout?.find(i => i.slot === slot);
        const name = gear && itemName(gear.itemKey);
        gc.append(cell('gear',gear ? 'filled' : 'empty',gear && {name,key:gear.itemKey},c => {
          c.disabled = true; c.title = L('extractionShore.slot.' + slot) + (name ? ' · ' + name : '');
          c.setAttribute('aria-label',c.title);
        }));
      }
    } else for (const g of GEAR) gc.append(cell('gear', 'empty', null, c => { c.dataset.readonly = '1'; c.disabled = true; c.title = L('extractionBag.gearReadOnly', L('extractionBag.gear.' + g)); c.setAttribute('aria-label', c.title); const o = el('span', 'xi-sil'); o.style.backgroundImage = 'url(' + ART + 'gear-silhouette-' + g + '-44x44' + fx + '.png)'; c.append(o); }));
    gr.append(gc); top.append(pk, gr); box.append(top);
    // Backpack grid: carried boxes fill the first cells, the rest are empty up to the backpack size
    box.append(el('div', 'xb-sub', L('extractionBag.title'))); const grid = el('div', 'xi-grid'), slots = Math.max(d.max || 0, d.carried.length);
    for (let i = 0; i < slots; i++) { const r = d.carried[i]; if (!r) { grid.append(cell('slot', 'empty', null, c => { c.disabled = true; c.title = L('extractionBag.emptySlot', i + 1); c.setAttribute('aria-label', c.title); })); continue; } grid.append(cell('slot', sel === 'b:' + r.id ? 'selected' : 'filled', {name: r.name, key: r.key, n: 1}, c => { c.dataset.bagFocus = 'b:' + r.id; c.setAttribute('aria-pressed', String(sel === 'b:' + r.id)); c.onclick = () => { sel = sel === 'b:' + r.id ? null : 'b:' + r.id; render(); }; })); }
    box.append(grid); if (!slots) box.append(el('div', 'xb-empty', L('extractionBag.empty'))); else if (!d.carried.length) box.append(el('div', 'xb-empty', L('extractionBag.empty')));
    // Consumables (existing stored-item list): one cell per stack, Use on selection
    const stacks = [];
    if (cons && !cons.closed && Array.isArray(cons.items) && cons.items.length) {
      const seen = new Map(); for (const it of cons.items) { const k = it.itemKey || it.boxId || it.itemId; if (!seen.has(k)) seen.set(k, {it, n: 0}); seen.get(k).n++; }
      for (const {it, n} of seen.values()) { const source = it.kind === 'box' && /^b[0-9]{1,3}$/.test(it.boxId || '') ? {kind: 'box', boxId: it.boxId} : it.kind === 'stored' && Number.isSafeInteger(it.itemId) && it.itemId > 0 ? {kind: 'stored', itemId: it.itemId} : null; if (source) stacks.push({it, n, source, key: 'c:' + (it.itemKey || source.boxId || source.itemId)}); }
    }
    if (stacks.length) { box.append(el('div', 'xb-sub', L('extractionBag.consumables'))); const cg = el('div', 'xi-grid'); for (const s of stacks) cg.append(cell('slot', sel === s.key ? 'selected' : 'filled', {name: itemName(s.it.itemKey), key: s.it.itemKey, n: s.n}, c => { c.dataset.bagFocus = s.key; c.setAttribute('aria-pressed', String(sel === s.key)); c.dataset.use = s.source.kind === 'box' ? s.source.boxId : String(s.source.itemId); c.onclick = () => { sel = sel === s.key ? null : s.key; render(); }; })); box.append(cg); }
    // Detail strip for the selected cell: name/meta and the existing action
    const bsel = sel && sel.startsWith('b:') ? d.carried.find(r => 'b:' + r.id === sel) : null, csel = sel && sel.startsWith('c:') ? stacks.find(s => s.key === sel) : null;
    const det = el('div', 'xi-detail');
    if (bsel) { const m = el('div', 'xb-main'); m.append(el('span', 'xb-name', bsel.name), el('span', 'xb-meta', [bsel.type, bsel.rarity != null ? L('extractionBag.rarity', bsel.rarity) : '', bsel.value != null ? L('extractionBag.value', bsel.value) : ''].filter(Boolean).join(' · '))); det.append(m, discardAction(bsel));
      if (view()?.route === 'shore' && !d.pocket.length) {
        const save = el('button','btn small',L('extractionShore.protect')); save.type = 'button';
        save.onclick = async () => {
          save.disabled = true;
          try {
            const v = view(), source = v.boxes.find(b => b.id === bsel.id);
            const e = await api.transport.call('move',{runId:v.runId,itemId:bsel.id,
              from:{zone:'backpack',slot:source.slot},to:{zone:'pocket'},version:source.version,operationId:crypto.randomUUID()});
            if (!e.reply?.ok) throw Error('MOVE_REFUSED');
            await api.run.refresh(); sel = null;
          } catch { status = L('extractionBag.failed'); }
          render();
        };
        det.append(save);
      } }
    else if (csel) { const m = el('div', 'xb-main'); m.append(el('span', 'xb-name', itemName(csel.it.itemKey)), el('span', 'xb-meta', L('extractionBag.stackCount', csel.n))); const ub = el('button', 'btn small gold xb-btn go', L('extractionBag.use')); ub.type = 'button'; ub.disabled = !!(cons.pending || cons.busy); ub.dataset.bagFocus = 'use-' + csel.key; ub.dataset.useBtn = csel.source.kind === 'box' ? csel.source.boxId : String(csel.source.itemId); ub.title = L('extractionBag.useHint', itemName(csel.it.itemKey)); ub.setAttribute('aria-label', ub.title);
      ub.onclick = async () => { ub.disabled = true; try { const res = await api.consumables.use(csel.source); status = res?.ok === true ? L('extractionBag.used') : L('extractionBag.useFailed'); } catch { status = L('extractionBag.useFailed'); } render(); }; det.append(m, ub); }
    else det.append(el('div', 'xb-meta', L('extractionBag.select')));
    box.append(det, el('div', 'xb-hint', L('extractionBag.hint')));
    panel.append(box); box.scrollTop = keepScroll;
    if (focusKey) {
      const control = [...panel.querySelectorAll('[data-bag-focus]')].find(button => button.dataset.bagFocus === focusKey && !button.disabled);
      (control || close).focus?.({preventScroll: true});
    } else if (!panel.contains?.(document.activeElement)) close.focus?.({preventScroll: true});
    const mark = () => { const m = box.scrollHeight - box.clientHeight; box.dataset.more = m <= 2 ? 'none' : box.scrollTop <= 2 ? 'down' : box.scrollTop >= m - 2 ? 'up' : 'both'; };
    box.addEventListener('scroll', mark, {passive: true}); mark(); requestAnimationFrame(mark);
  }
  function onKey(e) {
    if (!panel) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); toggle(); }
  }
  function toggle() {
    if (disposed) return;
    if (panel) { panel.remove(); panel = null; status = ''; armed = null; clearTimeout(armTimer); window.removeEventListener('keydown', onKey, true); button?.focus?.(); return; }
    reveal?.remove(); reveal = null; clearTimeout(revealTimer);
    panel = el('div', 'scr dim xb-overlay'); panel.id = 'extraction-backpack'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', L('extractionBag.title')); document.body.append(panel);
    window.addEventListener('keydown', onKey, true); render();
  }
  function onHotkey(e) {
    if ((e.code !== 'KeyB' && e.code !== 'KeyI') || e.repeat || G.Game?.state !== 'playing' || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
    e.stopImmediatePropagation(); toggle();
  }
  function showReveal(r) {
    if (panel) return;
    reveal?.remove(); clearTimeout(revealTimer);
    reveal = el('div', 'xb-reveal'); reveal.setAttribute('role', 'status');
    reveal.append(el('div', 'xb-found', L('extractionBag.found', itemName(r.itemKey))), el('div', 'xb-meta', [typeName(r.boxType), r.rarity != null ? L('extractionBag.rarity', r.rarity) : '', r.value != null ? L('extractionBag.value', r.value) : ''].filter(Boolean).join(' · ')));
    if (view()?.route === 'shore' && r.itemKey?.startsWith('gear-')) {
      reveal.append(el('div','xb-meta',L('extractionShore.find',L('extractionShore.slot.' + r.itemKey.split('-')[1]))));
    }
    document.body.append(reveal); revealTimer = setTimeout(() => { reveal?.remove(); reveal = null; }, 3800);
  }
  function tick() {
    if (disposed) return;
    const v = view(); if (!v) return;
    for (const r of v.operationReceipts || []) { if (!seen.has(r.eventId)) { if (seen.size || true) showReveal(r); seen.add(r.eventId); } }
    if (button) button.textContent = L('extractionBag.openLabel', L('extractionBag.button'), v.backpackCount ?? 0, v.backpackMax ?? 0);
    if (panel && !armed) {
      const cons = consumables();
      if (JSON.stringify([rows(), cons?.closed, cons?.pending, cons?.busy, cons?.items]) !== renderedInventory) render();
    }
  }
  button = el('button', 'btn small xb-open', L('extractionBag.button')); button.type = 'button'; button.id = 'extraction-backpack-open'; button.title = L('extractionBag.openHint'); button.setAttribute('aria-label', button.title); button.onclick = toggle; document.body.append(button);
  window.addEventListener('keydown', onHotkey, true); poll = setInterval(tick, 300); tick();
  function dispose() {
    if (disposed) return; disposed = true; clearInterval(poll); clearTimeout(revealTimer); clearTimeout(armTimer);
    window.removeEventListener('keydown', onHotkey, true); window.removeEventListener('keydown', onKey, true);
    panel?.remove(); reveal?.remove(); button?.remove(); panel = reveal = button = null;
  }
  return Object.freeze({toggle, dispose});
}
