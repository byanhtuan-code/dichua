/* Rarity choice presentation (prototype, flag OFF: G.RARITY_CHOICE.enabled). A picker for one rarity tier of the EXISTING roster:
 * tier title + text badge + the existing rarity icon, one card per species with its sprite, name, generation and an explicit Owned / New
 * label, a persistent selected check, search, one selected-name summary, one primary confirm action and Back.
 * Read-only: it never writes the save, grants nothing and defines no thresholds, rates or classification - a tier is simply the species' existing
 * rarity number in G.DEX (3 Rare, 4 Epic, 5 Legendary), names and colours come from G.Gacha.RARITY_NAME / RARITY_COLOR.
 * A host (a later, separately coordinated hook) passes onConfirm(dex): it is called exactly once; Back/Escape call onCancel only, nothing is spent.
 * Without onConfirm the picker is a local preview and confirming only shows a note. */
G.RarityChoice = (() => {
  const TIERS = Object.freeze({ rare: 3, epic: 4, legendary: 5 });
  const enabled = () => G.RARITY_CHOICE?.enabled === true;
  const norm = s => String(s ?? '').toLocaleLowerCase('en').trim();

  // Pure model: no DOM. roster = [{ dex, name, gen, owned }] for one tier, sorted by dex.
  function createModel(tier, { remaining, save } = {}) {
    const rarity = TIERS[tier];
    if (!rarity) throw new Error('Unknown rarity tier: ' + tier);
    const own = (save ?? G.DB?.save)?.owned || {};
    const roster = G.DEX.filter(p => p.rarity === rarity).map(p => ({ dex: p.dex, name: p.name, gen: p.gen, owned: !!own[p.dex] })).sort((a, b) => a.dex - b.dex);
    let query = '', selected = null, done = false;
    const model = {
      tier, rarity, roster, remaining,
      get query() { return query; }, get selected() { return selected; }, get done() { return done; },
      setQuery(q) { query = String(q ?? ''); },
      // Search by name or Pokédex number; the selection is kept when the selected species is filtered out of view.
      filtered() { const q = norm(query); return q ? roster.filter(r => norm(r.name).includes(q) || String(r.dex) === q.replace(/^#/, '')) : roster.slice(); },
      markDone() { done = true; },
      select(dex) { if (done || !roster.some(r => r.dex === dex)) return false; selected = selected === dex ? null : dex; return true; },
      selectedEntry() { return roster.find(r => r.dex === selected) || null; },
      // Zero remaining (host-supplied entitlement count) disables confirming; the model never invents an entitlement.
      canConfirm() { return !done && selected != null && !(typeof remaining === 'number' && remaining <= 0); },
    };
    return model;
  }

  function open({ tier = 'rare', onConfirm, onCancel, remaining, save, root } = {}) {
    if (!enabled()) return null;
    const model = createModel(tier, { remaining, save }), preview = typeof onConfirm !== 'function', doc = (root || document.body).ownerDocument || document;
    const col = G.Gacha.RARITY_COLOR[model.rarity], name = G.Gacha.RARITY_NAME[model.rarity];
    const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const box = el('div', 'rc-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', G.L('rc.title', name)); box.style.setProperty('--rc-col', col);
    const head = el('div', 'rc-head'), badge = el('span', 'rc-badge', name), icon = el('span', 'rc-icon'); icon.innerHTML = G.Icons.rarity(model.rarity, 12);
    head.append(icon, el('h2', 'rc-title', G.L('rc.title', name)), badge);
    const search = el('input', 'rc-search'); search.type = 'search'; search.placeholder = G.L('rc.search'); search.setAttribute('aria-label', G.L('rc.search'));
    const list = el('div', 'rc-list'), empty = el('p', 'rc-empty', G.L('rc.empty')), summary = el('p', 'rc-summary'), note = el('p', 'rc-note');
    const back = el('button', 'rc-back', G.L('rc.back')), ok = el('button', 'rc-confirm', G.L('rc.confirm')); back.type = ok.type = 'button';
    const bar = el('div', 'rc-bar'); bar.append(summary, note, back, ok);
    const cards = new Map(), opener = doc.activeElement || null; let closed = false;
    function render() {
      const rows = model.filtered(), active = doc.activeElement, keep = active && active.dataset && active.dataset.dex != null && (list.contains ? list.contains(active) : active.parent === list) ? +active.dataset.dex : null;
      list.textContent = ''; cards.clear();
      for (const r of rows) {
        const c = el('div', 'rc-card' + (r.dex === model.selected ? ' sel' : '') + (r.owned ? ' own' : ' new')); c.setAttribute('role', 'button'); c.setAttribute('tabindex', '0'); c.dataset.dex = String(r.dex);
        c.setAttribute('aria-pressed', r.dex === model.selected ? 'true' : 'false');
        const sprite = el('span', 'rc-sprite'); try { sprite.append(G.UI.spriteCanvas(r.dex, 92, 80, { scale: 2, shadow: true })); } catch { /* sprite is cosmetic */ }
        c.append(sprite, el('b', 'rc-name', r.name), el('small', 'rc-gen', G.L('rc.gen', r.gen)), el('span', 'rc-own', G.L(r.owned ? 'rc.owned' : 'rc.new')), el('span', 'rc-check', r.dex === model.selected ? '✓' : ''));
        const pick = () => { if (model.select(r.dex)) render(); }; c.addEventListener('click', pick); c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); pick(); } });
        cards.set(r.dex, c); list.append(c);
      }
      empty.hidden = rows.length > 0;
      const s = model.selectedEntry();
      summary.textContent = s ? G.L('rc.selected', s.name) : G.L('rc.none');
      ok.disabled = !model.canConfirm();
      // The cards are rebuilt on every render: a focused card keeps keyboard focus when its species is still in view.
      if (keep != null && cards.has(keep)) cards.get(keep).focus?.();
    }
    function close() {
      if (closed) return; closed = true; doc.removeEventListener('keydown', onKey, true); box.remove();
      // Give focus back to whatever opened the picker, when it is still on the page.
      if (opener && opener !== doc.body && opener.isConnected !== false) opener.focus?.();
    }
    function cancel() { if (closed || model.done) return; close(); if (typeof onCancel === 'function') onCancel(); }
    function confirm() {
      if (closed || !model.canConfirm()) return false;
      if (preview) { note.textContent = G.L('rc.preview'); return false; }   // preview: nothing is claimed, nothing is closed
      const entry = model.selectedEntry(); model.markDone();
      ok.disabled = true; close(); onConfirm(entry.dex); return true;
    }
    // Escape belongs to the topmost dialog only: same rule as the existing gamepad root() - among visible [role=dialog] the highest z-index wins,
    // a later one in the document wins ties; hidden dialogs never count. A picker covered by another visible dialog ignores Escape. The handler is a document capture listener, so the owner uses stopImmediatePropagation (as the other panels do) to keep other document listeners from also closing something.
    // Same visibility test as the gamepad root() (js/ui/gamepad-ui.js visible()): hidden class, inert, no layout box, computed visibility/display/pointer-events.
    function visible(el) {
      if (!el || el.classList?.contains('hidden') || el.closest?.('.hidden') || el.closest?.('[inert]')) return false;
      if (el.getClientRects && !el.getClientRects().length) return false;
      const cs = doc.defaultView?.getComputedStyle?.(el);
      return !cs || (cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none');
    }
    function isTop() {
      const dialogs = Array.from(doc.querySelectorAll?.('[role=dialog]') || []).filter(visible);
      if (!dialogs.includes(box)) return true;
      const z = el => { const v = parseInt(doc.defaultView?.getComputedStyle?.(el)?.zIndex, 10); return Number.isFinite(v) ? v : 0; };
      let best = dialogs[0]; for (const d of dialogs) if (z(d) >= z(best)) best = d;
      return best === box;
    }
    function onKey(e) { if (e.key === 'Escape' && isTop()) { e.preventDefault?.(); e.stopImmediatePropagation?.(); cancel(); } }
    search.addEventListener('input', () => { model.setQuery(search.value); render(); });
    back.addEventListener('click', cancel); ok.addEventListener('click', confirm); doc.addEventListener('keydown', onKey, true);
    box.append(head, search, list, empty, bar); (root || doc.body).append(box); render();
    return { model, box, close, cancel, confirm, render, search, list, cards };
  }
  return { TIERS, enabled, createModel, open };
})();
