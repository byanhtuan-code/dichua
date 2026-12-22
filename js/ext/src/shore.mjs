import {EVAC, METERS_PER_PIXEL} from './modules/implementation/ex-full-001-geometry-20261109/geometry.mjs';
import {itemLabel} from './item-label.mjs';

export function landing(player, windows, now) {
  const flight = windows.find(w => now <= w.endMs);
  if (!flight) return null;
  const dx = EVAC.x - player.x, dy = EVAC.y - player.y;
  const distance = Math.hypot(dx,dy), open = now >= flight.startMs;
  const arrow = ['→','↘','↓','↙','←','↖','↑','↗'][(Math.round(Math.atan2(dy,dx) / (Math.PI / 4)) + 8) % 8];
  const seconds = Math.ceil(((open ? flight.endMs : flight.startMs) - now) / 1000);
  return {arrow:distance <= EVAC.radius ? '◎' : arrow, meters:Math.round(distance * METERS_PER_PIXEL),
    clock:Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0'), open, inside:distance <= EVAC.radius};
}

export function createShoreUI({G,document}) {
  let hud, pointer, board, result, modes, modeButton;
  const node = (tag,cls,text) => {
    const element = document.createElement(tag); element.className = cls;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  function mountModes(grid, prepare) {
    const classic = grid.querySelector('[data-go="play"]');
    if (!classic || modeButton?.isConnected) return;
    modeButton = node('button','menu-item shore-modes',G.L('extractionShore.modes'));
    modeButton.type = 'button'; classic.before(modeButton);
    modeButton.onclick = () => {
      if (modes) return;
      modes = node('section','scr dim xp-overlay'); modes.setAttribute('role','dialog');
      modes.setAttribute('aria-label',G.L('extractionShore.modes'));
      const panel = node('div','box xp-panel');
      panel.append(node('h2','xp-head',G.L('extractionShore.modes')));
      for (const [label,go] of [['extractionShore.classic',()=>classic.click()],['extractionShore.title',prepare],['extractionFlow.back',()=>modeButton.focus()]]) {
        const b = node('button','btn',G.L(label)); b.type='button';
        b.onclick = () => { modes.remove(); modes=null; go(); }; panel.append(b);
      }
      modes.append(panel); document.body.append(modes); panel.querySelector('button').focus();
    };
  }
  function update(api) {
    if (result) return;
    if (!hud) {
      hud = node('div','shore-landing box'); pointer = node('span','');
      board = node('button','btn small gold',G.L('extractionShore.board')); board.type = 'button';
      board.onclick = () => api.run.board(); hud.append(pointer,board); document.body.append(hud);
    }
    const v = api.transport.run(), p = landing(G.Game.player,v.windows,api.transport.clock.read());
    const phase = api.run.status().phase;
    pointer.textContent = p ? G.L(p.open ? 'extractionShore.closes' : 'extractionShore.arrives',p.arrow,p.meters,p.clock) : G.L('extractionShore.last');
    board.hidden = !p?.open || !p.inside || phase !== 'idle';
  }
  function clear() { hud?.remove(); result?.remove(); hud = result = null; }
  function showResult(v, proceed) {
    if (result || !v?.receipt || v.status === 'active') return;
    hud?.remove(); hud = null;
    const receipt = v.receipt, items = [...receipt.items, ...receipt.brought.map(i => ({...i,outcome:v.status === 'lost' ? 'lost' : 'delivered'}))];
    result = node('section','scr dim xp-overlay shore-result'); result.setAttribute('role','dialog'); result.setAttribute('aria-modal','true');
    const panel = node('div','box xp-panel'), title = G.L(v.status === 'lost' ? 'extractionShore.loss' : 'extractionShore.success');
    result.setAttribute('aria-label',title); panel.append(node('h2','xp-title',title));
    const actions = node('div','xp-bar'), feedback = node('p','xp-hint');
    const action = (label,choice,cls) => {
      const b = node('button','btn ' + cls,label); b.type = 'button';
      b.onclick = async () => {
        for (const btn of panel.querySelectorAll('button')) btn.disabled = true;
        try { await proceed(choice); }
        catch { feedback.textContent = G.L('extractionShore.retry'); for (const btn of panel.querySelectorAll('button')) btn.disabled = false; }
      }; return b;
    };
    for (const outcome of ['delivered','saved','lost']) {
      const group = items.filter(i => i.outcome === outcome);
      if (!group.length) continue;
      panel.append(node('h3','',G.L('extractionShore.' + outcome)));
      for (const i of group) {
        const line = node('div','xp-gear',itemLabel(G,i.itemKey));
        if (i.itemId && i.outcome !== 'lost' && /^gear-/.test(i.itemKey))
          line.append(action(G.L('extractionShore.equip'),{again:true,itemId:i.itemId,accountId:v.accountId},'small gold'));
        panel.append(line);
      }
    }
    if (!items.length) panel.append(node('p','',G.L('extractionShore.noItems')));
    actions.append(action(G.L('extractionShore.next'),{again:true},'gold'),action(G.L('extractionFlow.back'),null,'ghost'));
    panel.append(feedback,actions); result.append(panel); document.body.append(result); panel.querySelector('button')?.focus();
  }
  return {update,showResult,clear,mountModes,dispose(){clear(); modes?.remove(); modeButton?.remove();}};
}
