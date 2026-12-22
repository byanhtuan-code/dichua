/* T037 evolution branch choice (spec ops/specs/SPEC-EVOLUTION-BRANCH-145-20261117.md, owner OK).
   Flag G.PROTO.evolutionBranch, OFF by default: with it OFF nothing here runs and evolution is unchanged.
   Solo only. At the existing first evolution milestone (G.EVOLUTION.levels[0]) an approved branching family pauses the
   run and offers its eligible next forms. Confirm evolves once with the existing animation and the existing HP and damage
   bonus, and locks the step for this run. Later keeps the current form and leaves an Evolve prompt on screen.
   Free and run-only: no stones, no copies spent, no ownership, no seen/discovery or mastery credit (evolutionStage
   stays as it was). A branch whose sprite or species data is missing is not offered. Confirm is allowed only after the chosen
   form's battle sheets and portrait have actually loaded; a failed load keeps the current form and offers Retry or Later.
   While the sheet is shown the solo simulation tick stops (game.js asks holds()). */
G.EvoBranch = (() => {
  // Owner-approved roster only. Eevee first.
  const ROSTER = Object.freeze({ 133: Object.freeze([134, 135, 136, 196, 197, 470, 471, 700]) });
  const on = () => G.PROTO?.evolutionBranch === true;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ready = dex => !!(G.SPRITE_META?.[dex] && G.DEX_BY?.[dex]);
  let open = null, btn = null, poll = 0;
  // Asset loads per form and shiny variant: 'loading' | 'ok' | 'failed'. A failed entry is retried only on request.
  const loads = new Map(), waiters = new Map();
  const loadKey = (dex, shiny) => dex + (shiny ? '/s' : '');

  // The portrait the card shows: always the normal one, for every partner.
  const cardPortrait = dex => G.Sprites.portraitSrc(dex, false);
  /* Exactly what the player will see: the displayed card portrait and the battle sheets of the variant the run will use
     (shiny only when the partner is shiny and the form has shiny sheets, as Player.evolveTo decides). */
  function files(dex, shiny) {
    const sh = !!shiny && G.Sprites.hasShiny(dex), names = new Set();
    // Same name choice as sprites.js animName: the animation if this variant has it, else Idle, else Walk.
    const m = G.Sprites.meta(dex), has = n => !!m?.a?.[n] && !(sh && m.sm && m.sm.includes(n));
    if (m) for (const a of G.Sprites.ANIMS || []) names.add(has(a) ? a : has('Idle') ? 'Idle' : 'Walk');
    if (!names.size) return [];
    return [...names].map(n => `assets/pokemon/${dex}/${sh ? 's/' : ''}${n}.png`).concat(cardPortrait(dex));
  }
  /* Load files(dex, shiny). Resolves true only when every one loaded. */
  function defaultLoader(dex, shiny) {
    const img = src => new Promise(res => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0); i.onerror = () => res(false); i.src = src; });
    // Loaded directly, not through the bounded sheet cache, so a saturated cache never reads as a failure; the browser cache then serves the Animator.
    const list = files(dex, shiny);
    if (!list.length) return Promise.resolve(false);
    return Promise.all(list.map(img)).then(r => r.every(Boolean), () => false);
  }
  function status(dex, shiny) { return loads.get(loadKey(dex, shiny)) || 'none'; }
  /* Start (or retry) a load; onDone runs once when it settles. */
  function load(dex, shiny, onDone) {
    const k = loadKey(dex, shiny), st = loads.get(k);
    if (st === 'ok') { onDone?.(); return; }
    if (onDone) (waiters.get(k) || waiters.set(k, []).get(k)).push(onDone);
    if (st === 'loading') return;
    loads.set(k, 'loading');
    let p; try { p = Promise.resolve((api.loader || defaultLoader)(dex, shiny)); } catch (e) { p = Promise.resolve(false); }
    p.then(ok => !!ok, () => false).then(ok => {
      loads.set(k, ok ? 'ok' : 'failed');
      const list = waiters.get(k) || []; waiters.delete(k);
      for (const fn of list) { try { fn(); } catch (e) { /* screen gone */ } }
    });
  }
  /* True while this player's branch sheet is on screen: the solo tick stops for the rest of the frame. */
  const holds = pl => !!open && open.pl === pl && open.shown === true && !open.closed;

  /* The run this player is in may use a branch: flag ON, the local solo partner, an approved family. */
  function applies(pl) {
    if (!on() || !pl || !ROSTER[pl.starterDex] || pl !== G.Game?.player) return false;
    return !G.Coop?.active && !G.Game?.duel && !G.Game?.localExtractionActive && !G.MegaMode?.isPlayer?.(pl);
  }
  /* Eligible next forms and the roster entries skipped for missing assets or data. */
  function options(pl) {
    const all = ROSTER[pl && pl.starterDex] || [];
    return { forms: all.filter(ready), skipped: all.filter(d => !ready(d)) };
  }
  const reached = pl => pl.level >= G.EVOLUTION.levels[0];
  const pending = pl => applies(pl) && !pl.evoBranchDex && reached(pl) && !pl.dead;

  /* Called from Player.evolveStarter. true = this family is handled here (linear evolution skipped). */
  function handles(pl) {
    if (!applies(pl)) return false;
    start();
    if (!pl.evoBranchDex && reached(pl) && !pl.evoBranchAsked) { pl.evoBranchAsked = true; offer(pl); }
    return true;
  }

  function card(dex, i, sel) {
    const m = G.DEX_BY[dex], types = (m.types || []).map(t => `<span class="type" style="background:${G.U?.TYPE_COLOR?.[t] || '#888'}">${esc(G.L('type.' + t))}</span>`).join('');
    const bonus = G.L('evolution.bonus', Math.round((G.EVOLUTION.hp - 1) * 100), Math.round((G.EVOLUTION.damage - 1) * 100));
    return `<div class="ico evo-branch-ico"><img src="${esc(cardPortrait(dex))}" width="40" height="40" alt=""></div>
      <div class="txt"><div class="nm">${esc(m.name)}</div><div class="evo-branch-types">${types}</div><div class="ds">${esc(bonus)}</div></div>
      <span class="key">${i + 1}</span>${sel ? '<span class="evo-branch-tick">✓</span>' : ''}`;
  }

  /* Open the branch sheet through the run's choice queue (pauses the solo run like the other choice screens). */
  function offer(pl) {
    if (!pending(pl) || (open && open.pl === pl && !open.closed) || !G.Game?.openChoice) return false;
    const token = { pl };
    open = token; hidePrompt();
    G.Game.openChoice(done => {
      if (open !== token || !pending(pl)) { if (open === token) open = null; done(); return; }
      token.shown = true;
      let sel = -1;
      const shiny = !!pl.shiny;
      const { forms } = options(pl);
      G.Audio?.sfx?.('levelup');
      const finish = () => { if (token.closed) return; token.closed = true; if (open === token) open = null; document.getElementById('scr-pick')?.classList.remove('evo-branch'); G.PickUI.close(); done(); sync(); };
      const render = () => {
        const sub = forms.length ? G.L('evoBranch.sub', esc(pl.mon?.name || '')) : G.L('evoBranch.empty');
        const cards = forms.map((dex, i) => ({ html: card(dex, i, i === sel), onClick: () => { if (token.closed) return; sel = i; G.Audio?.sfx?.('select'); load(dex, shiny, refresh); render(); } }));
        const st = sel >= 0 ? status(forms[sel], shiny) : 'none', name = sel >= 0 ? G.DEX_BY[forms[sel]].name : '';
        const label = sel < 0 ? G.L('evoBranch.pick') : st === 'ok' ? G.L('evoBranch.confirm', name) : st === 'failed' ? G.L('evoBranch.retry') : G.L('evoBranch.loading');
        const subText = st === 'failed' ? G.L('evoBranch.failed', esc(pl.mon?.name || '')) : sub;
        G.PickUI.show(G.L('evoBranch.title'), subText, cards, [
          { label: esc(G.L('evoBranch.later')), key: 'Escape', onClick: () => { G.Audio?.sfx?.('select'); finish(); } },
          { label: esc(label), gold: true, key: 'Enter', disabled: sel < 0 || st === 'loading' || st === 'none',
            onClick: () => {
              if (sel < 0 || token.closed) return;
              const dex = forms[sel], now = status(dex, shiny);
              if (now === 'failed') { loads.delete(loadKey(dex, shiny)); load(dex, shiny, refresh); render(); return; }
              if (now !== 'ok') return;
              G.Audio?.sfx?.('confirm'); finish(); confirm(pl, dex);
            } }
        ]);
        document.getElementById('scr-pick')?.classList.add('evo-branch');
        if (sel >= 0) document.querySelectorAll('#pick-cards .card')[sel]?.classList.add('picked');
      };
      // A load that settles re-renders only while this sheet is still the open one.
      const refresh = () => { if (!token.closed && open === token) render(); };
      render();
    });
    return true;
  }

  /* Validated commit: exactly one evolution per run for this family. */
  function confirm(pl, dex) {
    if (!pending(pl) || pl.evolving || !options(pl).forms.includes(dex) || status(dex, !!pl.shiny) !== 'ok') return false;
    pl.evoBranchDex = dex;
    pl.evolveTo(dex, 1, false);
    sync();
    return true;
  }

  function hidePrompt() { if (btn) btn.classList.add('hidden'); }
  /* The Evolve prompt stays while a choice is pending and no screen is open (also after a run is resumed). */
  function sync() {
    const pl = G.Game?.player, show = !!pl && pending(pl) && !(open && open.pl === pl && !open.closed) && G.Game.state === 'playing' && !pl.evolving;
    if (show && !btn && typeof document !== 'undefined') {
      btn = document.createElement('button');
      btn.id = 'evo-branch-btn'; btn.type = 'button'; btn.className = 'btn small gold evo-branch-btn hidden';
      btn.dataset.sfx = 'none';
      btn.onclick = () => { const p = G.Game?.player; if (p) offer(p); };
      document.body.appendChild(btn);
    }
    if (!btn) return;
    btn.textContent = G.L('evoBranch.prompt');
    btn.classList.toggle('hidden', !show);
  }
  function start() { if (on() && !poll && typeof setInterval === 'function') poll = setInterval(sync, 400); }
  if (typeof addEventListener === 'function') addEventListener('DOMContentLoaded', start); else start();

  const api = { ROSTER, applies, options, pending, handles, offer, confirm, sync, start, holds, load, status, files, loader: null, get open() { return !!open; } };
  return api;
})();
