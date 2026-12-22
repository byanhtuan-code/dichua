// Extraction pre-run flow (stand v2, owner feedback 12.11 item 1): partner -> briefing -> ready, then the valley.
// Display and local partner choice only; no run, reward or server call happens here. All text comes from the I18n dictionary
// (EN + RU written, every other language falls back to EN through the existing resolver). Numbers shown are the DRAFT rules.
// DRAFT rules mirrored from the server configuration for display only (server/native/extraction-config.js EXTRACTION_DRAFT).
import {itemLabel} from './item-label.mjs';
const RULES = Object.freeze({runMinutes: '20:30', windows: '3, 7, 11, 15, 18', crate: 24, vault: 4, supply: 6, shard: 3, backpack: 12});
export function createPrerun({G, document}) {
  let root = null, step = 0, picked = null, onGo = null;
  let pickerToken = null, shore = null, wake;
  const L = (k, ...a) => G.L(k, ...a);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  function style() {
    if (document.getElementById('extraction-prerun-css')) return;
    const link = document.createElement('link'); link.id = 'extraction-prerun-css'; link.rel = 'stylesheet'; link.href = 'css/extraction-prerun.css';
    document.head.append(link);
  }
  function owned() {
    const save = G.DB.save; if (!save?.owned) return [];
    return Object.keys(save.owned).map(Number).filter(d => G.DEX_BY[d]).sort((a, b) => a - b);
  }
  function close() {
    clearTimeout(wake); shore = null;
    root?.remove(); root = null; document.removeEventListener('keydown', onKey, true);
    if (pickerToken) { pickerToken = null; G.PCUI.close(false); }
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } }
  function commitPartner() {
    const save = G.DB.save;
    if (!G.DEX_BY[picked] || !save?.owned?.[picked]) return false;
    if (save.partner !== picked) { save.partner = picked; save.partnerShiny = false; G.DB.commit(); }
    return true;
  }
  function pickPartner() {
    const overlay = root, token = {};
    pickerToken = token;
    const current = () => root === overlay && pickerToken === token;
    const resume = next => {
      if (!current()) return;
      pickerToken = null; root.hidden = false; step = next; render();
    };
    root.hidden = true;
    const opened = G.PCUI?.openPicker({ dex: picked,
      onBack: () => resume(0),
      onDismiss: () => { if (current()) { pickerToken = null; close(); } },
      onConfirm: dex => {
        if (!current()) return;
        if (!G.DEX_BY[dex] || !G.DB.save?.owned?.[dex]) { resume(0); return; }
        picked = dex; resume(1);
      }
    });
    if (!opened) resume(0);
  }
  function render() {
    clearTimeout(wake); root.replaceChildren();
    const panel = el('div', 'xp-panel box'), steps = shore ? 2 : 3;
    // Kit header: title and step on the left, Cancel as the small ghost close button on the right.
    const head = el('div', 'row between xp-headrow'), titles = el('div', 'xp-titles');
    titles.append(el('h2', 'xp-title', L('extractionFlow.title')), el('div', 'xp-step sub', L('extractionFlow.step', step + 1, steps)));
    const cancel = el('button', 'btn small ghost xp-cancel', L('extractionFlow.cancel')); cancel.type = 'button'; cancel.onclick = close;
    head.append(titles, cancel); panel.append(head);
    const body = el('div', 'xp-body');
    if (step === 0) {
      body.append(el('h2', 'xp-head', L('extractionFlow.partner.head')), el('p', 'xp-hint', L('extractionFlow.partner.hint')));
      const list = owned();
      if (shore?.prep?.lastRun && shore.showResult) {
        const last = el('button','btn small',L('extractionShore.lastResult'));
        last.type = 'button'; last.onclick = () => { const {prep,showResult} = shore; close(); showResult(prep.lastRun); };
        body.append(last);
      }
      if (!list.length) body.append(el('p', 'xp-hint', L('extractionFlow.partner.none')));
    } else if (shore) {
      body.append(el('h2','xp-head',L('extractionShore.route')), el('p','xp-hint',L('extractionShore.firstFlight')));
      if (shore.error === 'AUTHENTICATED_TRANSPORT_401') {
        const login = el('button','btn',L('extractionShore.signIn'));
        login.type='button'; login.onclick=()=>{close();G.Flow.toLogin();}; body.append(login);
      } else if (shore.error) body.append(el('p','xp-hint',L('extractionShore.prepFailed')));
      else if (!shore.prep) body.append(el('p','xp-hint',L('extractionShore.loading')));
      else {
        const risk = [];
        for (const slot of shore.prep.slots) {
          const items = shore.prep.items.filter(i => i.slot === slot && i.state === 'stored');
          const chosen = items.find(i => i.itemId === shore.selected[slot]);
          if (chosen) risk.push(itemLabel(G,chosen.itemKey));
          if (!items.length) continue;
          const label = el('label','xp-gear',L('extractionShore.slot.' + slot)), select = el('select');
          const empty = el('option','',L('extractionShore.noGear')); empty.value = ''; select.append(empty);
          for (const i of items) {
            const option = el('option','',itemLabel(G,i.itemKey) + ' · ' + L('extractionBag.rarity',i.rarity));
            option.value = String(i.itemId); select.append(option);
          }
          select.value = chosen ? String(chosen.itemId) : '';
          select.onchange = () => { shore.selected[slot] = Number(select.value); render(); };
          label.append(select); body.append(label);
        }
        body.append(el('p','',risk.length ? L('extractionShore.risk',risk.join(', ')) : L('extractionShore.empty')));
      }
    } else if (step === 1) {
      body.append(el('h2', 'xp-head', L('extractionFlow.brief.head')));
      const ul = el('ul', 'xp-list');
      for (const t of [L('extractionFlow.brief.run', RULES.runMinutes), L('extractionFlow.brief.windows', RULES.windows),
        L('extractionFlow.brief.chests', RULES.crate, RULES.vault, RULES.supply, RULES.shard), L('extractionFlow.brief.bag', RULES.backpack),
        L('extractionFlow.brief.risk')]) ul.append(el('li', '', t));
      body.append(ul, el('p', 'xp-draft', L('extractionFlow.brief.draft')));
    } else {
      body.append(el('h2', 'xp-head', L('extractionFlow.ready.head')));
      const ul = el('ul', 'xp-list');
      ul.append(el('li', '', L('extractionFlow.ready.partner', G.DEX_BY[picked]?.name || '—')), el('li', '', L('extractionFlow.ready.bag', RULES.backpack)), el('li', '', L('extractionFlow.ready.tip')));
      body.append(ul);
    }
    const bar = el('div', 'xp-bar');
    if (step > 0) { const back = el('button', 'btn xp-btn', L('extractionFlow.back')); back.type = 'button'; back.onclick = () => { step--; render(); }; bar.append(back); }
    const next = el('button', 'btn gold xp-btn go', L(step === 2 || (shore && step === 1) ? 'extractionFlow.enter' : 'extractionFlow.next')); next.type = 'button';
    next.disabled = (step === 0 && (!G.PCUI?.openPicker || !owned().length)) || (shore && step > 0 && !shore.prep);
    if (shore?.prep && step > 0) {
      const showWait = () => {
        const wait = Math.max(0, Math.ceil((shore.unlock - performance.now()) / 1000));
        next.disabled = wait > 0;
        if (!wait) { next.textContent = L('extractionFlow.enter'); return; }
        const minutes = Math.floor(wait / 60), seconds = String(wait % 60).padStart(2,'0');
        next.textContent = L('extractionShore.wait',minutes + ':' + seconds);
        wake = setTimeout(showWait,1000);
      };
      showWait();
    }
    next.onclick = () => {
      if (step === 0) pickPartner();
      else if (shore && commitPartner()) {
        const gear = shore.prep.items.filter(i => i.itemId === shore.selected[i.slot]).map(({slot,itemId,version}) => ({slot,itemId,version}));
        const choice = {accountId:shore.accountId,args:{route:'shore',gear,revision:shore.prep.revision,operationId:crypto.randomUUID()}};
        const go = onGo; close(); go(choice);
      } else if (step === 1 && !shore) { step++; render(); }
      else if (commitPartner()) { const go = onGo; close(); go?.(); }
      else { step = 0; render(); }
    };
    bar.append(next);
    panel.append(body, bar); root.append(panel);
  }
  function open(go, options) {
    style(); if (root) return;
    onGo = go; step = 0; picked = G.DB.save?.partner && G.DEX_BY[G.DB.save.partner] ? G.DB.save.partner : null;
    if (options) {
      const pending = shore = {selected:{},prep:null,showResult:options.showResult};
      if (options.again && picked) step = 1;
      void options.read(options.itemId).then(({prep,accountId}) => {
        if (shore !== pending) return;
        if (!prep?.ok) throw Error('PREP_UNAVAILABLE');
        const item = prep.items.find(i => i.itemId === options.itemId && i.state === 'stored');
        if (options.itemId && (!item || accountId !== options.accountId)) throw Error('GEAR_UNAVAILABLE');
        if (item) pending.selected[item.slot] = item.itemId;
        Object.assign(pending,{prep,accountId,unlock:performance.now() + prep.waitMs}); render();
      }).catch(error => { if (shore === pending) { pending.error = error.message || 'PREP_UNAVAILABLE'; render(); } });
    }
    root = el('div', 'scr dim xp-overlay'); root.id = 'extraction-prerun'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
    document.body.append(root); document.addEventListener('keydown', onKey, true); render();
  }
  // Server answered no-nick: the account has no nickname yet. A kit notice with one action that opens the EXISTING nickname field (the caller passes G.NickUI.open); nothing is sent or saved here.
  // isCurrent is asked at publication time, after the caller's awaited cleanup: a disposed, superseded or hidden owner publishes nothing. Returns true when the notice was published.
  function nick(setNick, isCurrent) {
    if (typeof isCurrent === 'function' && !isCurrent()) return false;
    style(); if (root) return false;
    root = el('div', 'scr dim xp-overlay'); root.id = 'extraction-nick'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
    const panel = el('div', 'xp-panel box'), bar = el('div', 'xp-bar');
    const cancel = el('button', 'btn xp-btn', L('extractionFlow.cancel')); cancel.type = 'button'; cancel.onclick = close;
    const set = el('button', 'btn gold xp-btn go', L('extractionFlow.nickSet')); set.type = 'button'; set.id = 'extraction-nick-set';
    set.onclick = () => { close(); setNick?.(); };
    bar.append(cancel, set); panel.append(el('h2', 'xp-head', L('extractionFlow.nickNeed')), bar); root.append(panel);
    document.body.append(root); document.addEventListener('keydown', onKey, true);
    return true;
  }
  // Teardown of THIS entry: closes only its own nickname notice (never the pre-run flow overlay).
  function closeNick() { if (root && root.id === 'extraction-nick') close(); }
  return Object.freeze({open, close, style, nick, closeNick});
}
