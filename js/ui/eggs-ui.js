G.EggsUI = (() => {
  function reveal(all) {
    if (G.DB.foreign) return;
    const state = G.Eggs.ensure(G.DB.save), pending = state.hatched.slice();
    if (!pending.length) return;
    // Ready results are taken one egg at a time; a batch reveal takes every ready egg exactly once and
    // still writes and renders a single summary, so no result is shown or persisted twice.
    const shown = [];
    for (let i = 0; i < pending.length && (all || !shown.length); i++) shown.push(pending[i]);
    state.hatched = pending.slice(shown.length);
    // A failed write must leave the unseen queue recoverable. Rewards are never touched.
    let saved = false;
    try { saved = G.DB.guest || G.DB.commit(); } catch (e) { /* Keep unseen results on storage failure. */ }
    if (saved !== true) { state.hatched = pending; return; }
    open(shown);
  }
  function open(revealed = []) {
    const state = G.Eggs.ensure(G.DB.save), box = document.getElementById('egg-slots');
    if (G.UI_V2_ENABLED === true) G.UIV2.paintEggs(state);
    box.replaceChildren();
    for (let i = 0; i < G.EGGS.slots; i++) {
      const egg = state.slots[i], card = document.createElement('div');
      card.className = 'panel egg-slot';
      if (egg) {
        const max = G.EGG_TIERS[egg.tier].steps;
        // Ghost Night Dark Egg (night calendar): its own look and name; the steps are those of its tier.
        const dark = egg.kind === 'dark';
        card.innerHTML = `<div class="egg-art ${egg.tier}${dark ? ' dark' + (egg.shinyX > 1 ? ' sparkle' : '') : ''}"></div><h3>${G.L(dark ? (egg.shinyX > 1 ? 'event.rw.darkEggShiny' : 'event.rw.darkEgg') : 'eggs.'+egg.tier)}</h3>`+
          (egg.fixedDex ? `<p class="egg-research">${G.L('research.tab')}</p>` : '')+
          `<progress max="${max}" value="${egg.steps}"></progress><p>${G.L('eggs.steps', Math.floor(egg.steps), max)}</p>`;
      } else card.innerHTML = `<div class="egg-empty">+</div><p>${G.L('eggs.empty')}</p>`;
      box.appendChild(card);
    }
    // Research eggs waiting for a free slot (1.1).
    const ready = state.ready || [];
    if (ready.length) {
      const row = document.createElement('div');row.className = 'egg-ready';
      row.innerHTML = `<b>${G.L('research.eggs')}</b> ` + ready.map(e => `<span class="egg-art mini ${e.tier}"></span>`).join('') + ` ${ready.length}/${G.RESEARCH.ready}`;
      box.appendChild(row);
    }
    const results = document.getElementById('egg-hatched');results.replaceChildren();
    // These results were already granted by Eggs.advance; rendering never grants rewards.
    results.style.display = 'grid';
    results.style.gridTemplateColumns = 'repeat(auto-fit,minmax(140px,1fr))';
    results.style.gap = '12px';
    let controls = document.getElementById('w3-1-egg-reveal');
    if (!controls) { controls = document.createElement('div');controls.id = 'w3-1-egg-reveal';results.before(controls); }
    controls.replaceChildren();
    const pendingCount = state.hatched.length;
    if (pendingCount) {
      const button = document.createElement('button');button.type = 'button';button.className = 'btn';
      button.textContent = G.L('eggs.showOne');button.disabled = !!G.DB.foreign;
      button.onclick = () => reveal(false);controls.appendChild(button);
    }
    // The batch button is offered only when more than one ready result is waiting.
    if (pendingCount >= 2) {
      const button = document.createElement('button');button.type = 'button';button.className = 'btn';
      button.textContent = `${G.L('eggs.showAll')} (×${pendingCount})`;button.disabled = !!G.DB.foreign;
      button.onclick = () => reveal(true);controls.appendChild(button);
    }
    for (const result of revealed) {
      const card = document.createElement('div');card.className = 'egg-hatched';
      card.classList.toggle('shiny', !!result.shiny);
      if (result.shiny) {
        card.style.outline = '2px solid #9ae6ff';
        card.style.borderRadius = '12px';
      }
      const label = document.createElement('h3');label.textContent = G.L('eggs.hatched');card.appendChild(label);
      if (result.shiny || result.isNew) {
        const badge = document.createElement('p');badge.className = 'egg-result-badge';
        badge.textContent = G.L(result.isNew ? (result.shiny ? 'ui.f6ed229a25' : 'ui.50f725b00f') : 'ui.d6446a5d7b');
        card.appendChild(badge);
      }
      card.appendChild(G.UI.spriteCanvas(result.dex,120,100,{shiny:result.shiny,lively:true,scale:2,hero:true}));
      const name = document.createElement('p');name.className='egg-name';name.insertAdjacentHTML('beforeend',G.UI.portrait(result.dex,result.shiny,40));name.append(G.DEX_BY[result.dex].name);card.appendChild(name);
      if(!result.isNew){const p=document.createElement('p');p.textContent=result.recycled?G.L('copies.recycled',result.refund):G.L('copies.copy',result.copies);card.appendChild(p);}
      results.appendChild(card);
    }
    document.getElementById('egg-ack').classList.toggle('hidden',!revealed.length);
    G.UI.show('scr-eggs');
  }
  function init() {
    document.getElementById('egg-back').onclick=()=>G.MenuUI.open();
    document.getElementById('egg-ack').onclick=()=>open();
  }
  return {init,open};
})();
