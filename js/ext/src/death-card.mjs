// PKG-B6: result card for a fall (presentation only). Reads the authenticated run view and the sealed result receipt; writes nothing and
// calls no server action except the existing leave() of the full entry (the same call the Back button already makes).
// Not available in the run view (A6, in the spec drafts): kills and the meta reward; they are shown only when the receipt carries them.
import {itemLabel} from './item-label.mjs';
const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export function createDeathCard({G, document, window, api, onBack}) {
  const L = (k, ...a) => G.L(k, ...a);
  let disposed = false, timer = 0, card = null, startedMs = null, lastElapsed = null;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const view = () => { try { return api.transport.run(); } catch { return null; } };
  const result = () => { try { return api.run.readResult(); } catch { return null; } };
  // v24 (real death probe): after a real death the session is already closed (run phase 'idle', run view null, readResult unavailable). The settled state lives in inspect():
  // death.confirmed and cleanup.last = {status, receipt}. The last run view seen while the run was alive supplies the Saved/Lost lists.
  const inspect = () => { try { return api.inspect?.() || null; } catch { return null; } };
  let lastView = null;
  const name = r => itemLabel(G, r.itemKey);
  function list(title, items, cls) {
    const box = el('div', 'xc-sec ' + cls); box.append(el('div', 'xc-sub', title));
    const row = el('div', 'xc-items');
    if (!items.length) row.append(el('span', 'xc-none', L('extractionCard.none'))); else for (const it of items) row.append(el('span', 'xc-item', it));
    box.append(row); return box;
  }
  function show(v, res, elapsed) {
    const byBox = new Map((v.operationReceipts || []).map(r => [r.boxId, r]));
    const label = b => name(byBox.get(b.id) || {itemKey: b.boxType});
    const saved = v.boxes.filter(b => b.state === 'pocket').map(label), lost = v.boxes.filter(b => b.state === 'carried').map(label);
    card = el('div', 'xc-overlay'); card.id = 'extraction-fall-card'; card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', L('extractionCard.fallTitle'));
    const box = el('div', 'xc-card'), head = el('div', 'xc-head');
    const title = el('div', 'xc-titlebox'); title.append(el('div', 'xc-title', L('extractionCard.fallTitle')), el('div', 'xc-subtitle', L('extractionCard.fallSub')));
    const stats = el('div', 'xc-stats');
    const stat = (k, val) => { const s = el('div', 'xc-stat'); s.append(el('b', '', String(val)), el('span', '', L(k))); stats.append(s); };
    const shownMs = elapsed ?? startedMs; if (shownMs != null) stat('extractionCard.time', mmss(shownMs));
    if (Number.isFinite(res?.kills)) stat('extractionCard.kills', res.kills);
    // v25: never a fake 0. Loot is the summed value of the boxes the run view showed (carried + pocket) when every one of them has a known value; otherwise the line is hidden.
    const mine = v.boxes.filter(b => b.state === 'carried' || b.state === 'pocket'), known = mine.map(b => byBox.get(b.id)?.value), loot = mine.length && known.every(Number.isFinite) ? known.reduce((a, b) => a + b, 0) : null;
    if (loot !== null) stat('extractionCard.loot', loot);
    if (Number.isFinite(res?.dust)) stat('extractionCard.reward', '+' + res.dust);
    head.append(title, stats); box.append(head, list(L('extractionCard.saved'), saved, 'saved'), list(L('extractionCard.lost'), lost, 'lost'));
    const back = el('button', 'xc-btn', L('extractionCard.back')); back.type = 'button'; back.onclick = () => { try { onBack?.(); } catch { /* leave is idempotent */ } };
    box.append(back); card.append(box); (document.getElementById('extraction-full-runtime') || document.body).append(card);
  }
  function tick() {
    if (disposed || card) return;
    const v = view();
    if (v && Array.isArray(v.boxes)) { lastView = v; if (Number.isFinite(v.startedAt)) { startedMs = Date.now() - v.startedAt; lastElapsed = startedMs; } }
    let phase = null; try { phase = api.run.status().phase; } catch { /* inspect path below */ }
    if (phase === 'result' && v && Array.isArray(v.boxes)) { const res = result(); if (res && res.status === 'lost') show(v, res); return; }
    const i = inspect(); if (!i || !lastView) return;
    const last = i.cleanup?.last, fell = i.death?.confirmed === true || (i.closed === true && last?.status === 'lost');
    if (!fell) return;
    show(lastView, {status: 'lost', value: Number.isFinite(last?.receipt?.value) ? last.receipt.value : undefined}, lastElapsed);
  }
  timer = setInterval(tick, 250);
  function dispose() { if (disposed) return; disposed = true; clearInterval(timer); card?.remove(); card = null; }
  return Object.freeze({dispose, tick, preview: (v, res, ms) => { if (!card) { startedMs = ms ?? startedMs; show(v, res); } }});
}
