/* Level-up cards, pause and run summary. */
G.RunUI = (() => {
  const $ = G.UI.$;
  // Typing into a text field must never pick a card.
  const editableKey = target => !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ''));
  let offers = null, offerCb = null, coopMode = false;

  /* @param coop Wait for the other players after choosing in group mode. */
  let openedAt = 0, closedAt = -1e9, shownLevel = 0;
  function showLevelUp(level, list, cb, coop = false, opts = null) {
    // UI v2 (T130): co-op and duel level-ups arrive under a local pause; Upcoming goes without reopening the pause menu.
    if (G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) G.MovesUI?.dropRun?.();
    cancelAuto();
    openedAt = performance.now();
    offerCb = cb; coopMode = coop; shownLevel = level;
    G.FXSheets?.preload('levelup');
    $('lvl-num').textContent = level;
    $('lvl-wait').textContent = '';
    $('lvl-wait').classList.toggle('hidden', !coop);
    $('cards').classList.remove('done');
    banMode = false;
    banNote('');
    renderCards(list);
    $('lvl-reroll').onclick = reroll;
    $('lvl-skip').onclick = skip;
    $('lvl-ban').onclick = toggleBan;
    G.UI.show('scr-levelup');
    // Auto pick is opt in: flag, player setting, solo, and not a restored or duel offer. Off changes nothing above.
    if (G.PROTO && G.PROTO.autoPick) autoSetup(list, coop, opts);
  }

  /* Auto pick (G.PROTO.autoPick). The choice goes through pick(), the same path as a click, so the card is applied once.
     The delay lets the player see the choice; any key or press on the screen cancels it, and so does reroll, skip, ban or a
     new offer (the timer only fires for the very list it was scheduled for). Rerolls, skips and bans are never spent. */
  const AUTO_MS = 700;
  let autoTimer = null, autoWired = false;
  function cancelAuto() { if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } }
  function autoWire() {
    if (autoWired) return;
    autoWired = true;
    addEventListener('keydown', cancelAuto, true);
    $('scr-levelup').addEventListener('pointerdown', cancelAuto, true);
  }
  function autoSetup(list, coop, opts) {
    const tools = document.querySelector('#scr-levelup .lvl-tools');
    let btn = $('lvl-auto');
    if (!btn && tools) {
      btn = document.createElement('button');
      btn.id = 'lvl-auto'; btn.className = 'btn small ghost'; btn.style.marginTop = '10px'; btn.dataset.sfx = 'none';
      btn.onclick = () => {
        const on = G.Settings.get('autoPickLevel') === 'off';
        G.Settings.set('autoPickLevel', on ? 'priority' : 'off');
        if (!on) cancelAuto();
        G.Audio.sfx('select');
        autoButton();
      };
      tools.appendChild(btn);
    }
    if (btn) btn.classList.toggle('hidden', !!coop);
    autoButton();
    const mode = G.Settings.get('autoPickLevel');
    if (coop || (opts && opts.noAuto) || mode === 'off' || banMode) return;
    const pl = G.Game.player;
    const at = G.AutoPick.chooseLevel(list, pl, { mode, preset: G.Settings.get('autoPickPreset') });
    if (at < 0) return;
    autoWire();
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (offers !== list || banMode || coopMode || !G.UI.isOpen('scr-levelup') || G.UI.isOpen('scr-pause') || G.Game?.megaEvolutionPaused) return;
      pick(at);
    }, AUTO_MS);
  }
  function autoButton() {
    const btn = $('lvl-auto');
    if (!btn) return;
    const on = G.Settings.get('autoPickLevel') !== 'off';
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = G.L('autopick.btn');
  }

  // 1.1: Skip (Lab skips, pays gold = 10 x level) and Ban (Lab bans: a banned card never shows again this run).
  let banMode = false;
  function skipsLeft() { const p = G.Game.player; return p ? Math.max(0, (p.skips || 0) - (p.skipsUsed || 0)) : 0; }
  function bansLeft() { const p = G.Game.player; return p ? Math.max(0, (p.cardBansMax || 0) - (p.cardBansUsed || 0)) : 0; }
  /* Name the move that a ban removed, so the empty card slot is not the only sign of it. */
  function banNote(text) {
    const el = $('lvl-ban-note');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
  }
  function skip() {
    cancelAuto();
    if (!offers || coopMode || skipsLeft() <= 0) return;
    const p = G.Game.player, cb = offerCb;
    p.skipsUsed = (p.skipsUsed || 0) + 1;
    const g = G.Balls.gold(p, 10 * p.level);
    offers = null; offerCb = null;
    closedAt = performance.now();
    G.UI.hide('scr-levelup');
    G.FX.dmgText(p.x, p.y - p.bodyH - 6, '+' + g, '#ffd23f', true);
    cb(null);
  }
  function toggleBan() {
    cancelAuto();
    if (!offers || coopMode || bansLeft() <= 0) return;
    banMode = !banMode;
    G.Audio.sfx('select');
    renderCards(offers);
  }
  function ban(i) {
    const p = G.Game.player, c = offers[i];
    if (!c || c.type === 'evo') return;
    p.cardBansUsed = (p.cardBansUsed || 0) + 1;
    p.cardBans = p.cardBans || new Set();
    if (c.type === 'new') p.banned.add(c.key.slice(4)); else p.cardBans.add(c.key);
    banMode = false;
    G.Audio.sfx('break');
    const keep = offers.filter((_, j) => j !== i);
    const more = G.LevelUp.offer(p, 1, keep.map(k => k.key).concat(c.key));
    renderCards(keep.slice(0, i).concat(more, keep.slice(i)));
    banNote(G.L('levelup.banned', c.title || c.key));
  }

  /* Rerolls include one free use per run plus the purchased allowance. */
  function rerollsLeft() {
    const p = G.Game.player;
    // One free reroll plus purchased upgrades.
    return p ? Math.max(0, 1 + (p.rerollBonus || 0) - (p.rerolls || 0)) : 0;
  }

  function reroll() {
    cancelAuto();
    if (!offers || rerollsLeft() <= 0) return;
    const p = G.Game.player;
    p.rerolls = (p.rerolls || 0) + 1;
    G.Audio.sfx('select');
    renderCards(G.LevelUp.offer(p));
  }

  function renderCards(list) {
    G.CardTip?.hide();
    offers = list;
    const left = rerollsLeft();
    $('lvl-rr-n').textContent = left;
    $('lvl-reroll').classList.toggle('hidden', left <= 0);
    $('lvl-skip-n').textContent = skipsLeft();
    $('lvl-skip-g').textContent = G.Game.player ? 10 * G.Game.player.level : 0;
    $('lvl-skip').classList.toggle('hidden', coopMode || skipsLeft() <= 0);
    $('lvl-ban-n').textContent = bansLeft();
    $('lvl-ban').classList.toggle('hidden', coopMode || bansLeft() <= 0);
    $('lvl-ban').classList.toggle('on', banMode);
    $('cards').classList.toggle('banning', banMode);
    const box = $('cards');
    box.innerHTML = '';
    list.forEach((c, i) => {
      const el = document.createElement('div');
      el.className = 'card';
      el.tabIndex = 0; el.setAttribute('role', 'button');
      const tag = c.type === 'new'
        ? G.L('ui.90d3ac55e3', c.color, c.tag)
        : c.type === 'up' || c.type === 'evo'
          ? `<span class="tag-chip" style="background:${c.color}">${c.tag}</span>`
          : `<span class="tag-chip" style="background:${c.color === '#ffd23f' ? '#ffd23f' : '#9fb1c9'}">${c.tag}</span>`;
      if (c.type === 'evo') el.classList.add('evo');
      // Ban mode is an action on the card itself: it is reachable by Tab and by controller focus, and names that action.
      if (banMode) {
        el.classList.add('ban');
        el.tabIndex = 0;
        el.setAttribute('aria-keyshortcuts', String(i + 1));
      }
      el.style.setProperty('--rc', c.color);
      const rows = (c.rows || []).slice(0, 4).map(r =>
        `<span class="delta"><span class="dl">${r.label}</span> <span class="dv">${r.from}</span> → <b class="dv to">${r.to}</b></span>`).join('');
      el.innerHTML =
        `<div class="ico" style="background:${c.color}33">${G.Icons.html(c.icon, 32)}</div>
         <div class="txt"><div class="nm">${c.title} ${tag}</div><div class="ds">${c.desc}</div>${rows ? `<div class="deltas">${rows}</div>` : ''}</div>
         <span class="key">${i + 1}</span>${banMode ? `<span class="ban-tag">${G.L('eco.ban')}</span>` : ''}`;
      el.dataset.sfx = 'none';             // The game plays its own selection sound.
      el.onclick = () => pick(i);
      el.onkeydown = e => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.preventDefault(); pick(i); }
      };
      const details = [c.desc, ...(c.details || c.rows || []).map(r => `${r.label}: ${r.from} \u2192 ${r.to}`)];
      const stat = c.type === 'stat' && G.LevelUp.STATS?.find(s => 'stat:' + s.id === c.key);
      if (stat?.max) details.push(G.L('eco.stacks', G.Game.player?.statsTaken?.[stat.id] || 0, stat.max));
      const moveId = /^(?:new|up|evo):(.+)$/.exec(c.key)?.[1];
      const moveDef = moveId && G.Moves?.BY_ID?.[moveId];
      if (moveDef?.maxLvl) details.push(G.L('eco.stacks', G.Game.player?.moves?.find(m => m.id === moveId)?.lvl || 0, moveDef.maxLvl));
      G.CardTip?.attach(el, c.title, details);
      box.appendChild(el);
    });
  }

  function pick(i) {
    cancelAuto();
    G.CardTip?.hide();
    if (!offers || !offers[i]) return;
    if (banMode) { ban(i); return; }
    const c = offers[i], cb = offerCb;
    offers = null; offerCb = null;
    closedAt = performance.now();
    $('lvl-reroll').classList.add('hidden');
    if (coopMode) {
      // Keep the selected card visible while others choose.
      $('cards').querySelectorAll('.card').forEach((el, j) => el.classList.toggle('picked', j === i));
      $('cards').classList.add('done');
    } else { G.UI.hide('scr-levelup'); levelBurst(); }
    cb(c);
  }

  // Number keys 1-9 choose the matching card while the level-up screen is open; in ban mode they ban it.
  addEventListener('keydown', e => {
    if (!offers || editableKey(e.target) || G.Game?.megaEvolutionPaused || !G.UI.isOpen('scr-levelup')) return;
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (!m || +m[1] > offers.length) return;
    e.preventDefault(); e.stopPropagation();
    // One press is one choice: the browser repeats the event while the key is held, and a repeat must not pick again.
    if (!e.repeat) pick(+m[1] - 1);
  }, true);

  /* Co-op players still choosing. */
  function setWaiting(names, selfNames) {
    // The caller may pass the names that mean this client; a reloaded guest can have no profile name yet.
    const mine = new Set([G.Social.me ? G.Social.me.name : '', ...(selfNames || [])].filter(Boolean));
    const me = names.find(n => mine.has(n)) ?? '';
    const others = names.filter(n => !mine.has(n));
    const list = a => a.length > 1 ? a.slice(0, -1).join(', ') + G.L('text.5fc6488d77') + a[a.length - 1] : a[0];
    $('lvl-wait').textContent = !names.length ? ''
      : !others.length ? G.L('ui.405d39d200')
      : names.includes(me) ? G.L('ui.0f17d32a8f') + list([...others, G.L('ui.044e993fbe')])
      : G.L('ui.7ce50ec278') + list(others) + '…';
  }

  function closeLevelUp() {
    cancelAuto();
    offers = null; offerCb = null;
    closedAt = performance.now();
    $('cards').classList.remove('done');
    banNote('');
    G.UI.hide('scr-levelup');
    levelBurst();
  }

  // The level-up burst plays round the partner as the run resumes, with the dictionary's "Level N!" above it. Like the
  // rift card, calm, reduced motion and the system's reduced-motion preference skip it.
  function levelBurst() {
    const pl = G.Game && G.Game.player, level = shownLevel;
    shownLevel = 0;
    const quiet = G.Settings.get('calm') || G.Settings.get('reduceMotion') || !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (level && pl && !pl.dead && !quiet)
      G.FX.sheet('levelup', pl.x, pl.y, { follow: pl, key: 'levelup', label: G.L('html.0cb4ecfe1e') + level + '!', labelDy: (pl.bodyH || 30) + 22 });
  }

  /* Legacy end-of-run support prompt: after a record or every ten runs, never on the first run and at most once daily. Closed with the close button. */


  /* 1.1 summary blocks: stardust lines, build, knockouts by species, upcoming items, region record. */
  function overEco(r) {
    const box = $('over-eco');
    if (!box) return;
    const sec = (t, body) => `<div class="panel oe-sec"><h4>${t}</h4>${body}</div>`;
    const out = [];
    if (r.dust) {
      const lines = Object.entries(r.dust.parts).filter(([, v]) => v)
        .map(([k, v]) => `<div class="oe-line"><span>${G.L('end.part.' + k)}</span><b><span class="dust-ic"></span> +${v}</b></div>`).join('');
      out.push(sec(G.L('end.dust'), lines + `<div class="oe-line oe-total"><span>${G.L('end.total')}</span><b><span class="dust-ic"></span> +${r.dust.dust}</b></div>`));
    }
    const tk = Object.entries(r.tkSrc || {}).filter(([, v]) => v.t1 || v.t10);
    if (G.PROTO.gacha && !r.noRewards) {   // T114: Endless tickets stay in the run and are never credited
      // Tickets by source and the run cap (G.TICKETS.capT1 / capT10); missions and achievements are not counted.
      const amt = v => [v.t1 ? `${G.Icons.html('ticket', 14)} +${v.t1}` : '', v.t10 ? `${G.Icons.html('ticket10', 14)} +${v.t10}` : ''].filter(Boolean).join(' ');
      const T = G.TICKETS, cap = `<div class="oe-line oe-total"><span>${G.L('end.tkCap')}</span><b>${G.Icons.html('ticket', 14)} ${r.t1 || 0}/${T.capT1} · ${G.Icons.html('ticket10', 14)} ${r.t10 || 0}/${T.capT10}</b></div>`;
      out.push(sec(G.L('end.tickets'), tk.map(([k, v]) => `<div class="oe-line"><span>${G.L('end.tk.' + k)}</span><b>${amt(v)}</b></div>`).join('') + cap));
    }
    const ids = Object.keys(r.items || {});
    const build = (ids.length ? `<div class="oe-items">${ids.map(id => `<span class="oe-item" title="${G.Items.name(id)}">${G.ItemIcons.html(id, 28)}<b>${r.items[id]}</b></span>`).join('')}</div>` : '')
      + `<div class="oe-moves">${(r.moves || []).map(m => `<span>${G.Icons.html(m.megaSignature ? 'type:' + m.type : 'move:' + m.id, 16)} ${m.name} <small>${G.L('stats.level', m.lvl)}</small></span>`).join('')}</div>`;
    out.push(sec(G.L('end.build'), build));
    const eco = r.eco || {};
    const koNew = eco.ko && eco.ko.some(k => k.isNew) ? ` <small class="oe-legend">${G.Icons.html('star', 10)} ${G.L('end.new')}</small>` : '';
    if (eco.ko && eco.ko.length) out.push(sec(G.L('end.ko') + koNew, `<div class="oe-ko">${eco.ko.map(k => {
      const m = G.DEX_BY[k.dex];
      // rc-1.1b: "new" is a small star on the portrait corner (with the word as its title), so long names and counts never collide.
      const isNew = k.isNew ? `<i class="oe-new" title="${G.L('end.new')}" aria-label="${G.L('end.new')}">${G.Icons.html('star', 12)}</i>` : '';
      return `<div class="oe-mon${k.isNew ? ' is-new' : ''}"><span class="oe-pic">${G.UI.portrait(k.dex, false, 32)}${isNew}</span><span class="oe-name">${m ? m.name : k.dex}</span><b>×${k.n}</b></div>`;
    }).join('')}</div>`));
    if (eco.upcoming && eco.upcoming.length) out.push(sec(G.L('end.upcoming'), eco.upcoming.map(u =>
      `<div class="oe-up">${G.ItemIcons.html(u.id, 24)}<div class="grow"><b>${G.Items.name(u.id)}</b><small>${u.met ? G.L('end.readyFor', u.dust) : G.L('lab.cond.' + u.stat, u.need)}</small>
        <div class="bar"><i style="width:${Math.round(u.have / u.need * 100)}%"></i></div></div><span>${u.have}/${u.need}</span></div>`).join('')));
    // Research (1.1): "Gastly 38/40 · Onix 100% — egg!".
    if (eco.research && eco.research.rows.length) {
      const parts = eco.research.rows.map(r => {
        const p = G.DEX_BY[r.dex], need = G.Research.need(r.dex), src = G.Research.source(r.dex);
        const val = r.p >= 1 ? '100%' : (src === 'wild' || src === 'boss') ? `${Math.round(r.p * need)}/${need}` : Math.floor(r.p * 100) + '%';
        const tail = r.done ? (r.done.egg ? ' — ' + G.L('research.eggShort') : r.done.copy ? ' — ' + G.L('research.copyShort') : '') : '';
        return `<span class="oe-res">${G.UI.portrait(r.dex, false, 20)} ${p.name} <b>${val}</b>${tail}</span>`;
      }).join(' · ');
      out.push(sec(G.L('research.tab'), `<div class="oe-research">${parts}</div>`));
    }
    if (eco.ev) out.push(sec(G.L('ivev.evTitle'), `<p>${G.L('ivev.evGems', eco.ev.gems, eco.ev.lines.map(l => G.L('ivev.line.' + l)).join(', '))}</p>`));
    // 1.6 species mastery: "Charmander mastery: 230/400 to silver" and any ribbon earned in this run.
    if (r.mastery && G.MasteryUI) out.push(sec(G.L('mastery.tab'), G.MasteryUI.runLine(r.mastery)));
    if (eco.rec) {
      const name = (G.Regions.BY[eco.rec.region] || {}).name || eco.rec.region;
      const d = Math.abs(eco.rec.time - eco.rec.prev);
      out.push(sec(G.L('end.region', name), eco.rec.record
        ? `<b class="oe-rec up">${eco.rec.prev ? G.L('end.recNew', G.U.mmss(d)) : G.L('end.recFirst', G.U.mmss(eco.rec.time))}</b>`
        : `<b class="oe-rec">${G.L('end.recLeft', G.U.mmss(d))}</b>`));
    }
    box.innerHTML = out.join('');
  }

  /* T040: the win-mark line of a finale victory, kept in step with js/net/region-final.js. */
  let finaleMarkOff = null;
  function finaleMark() {
    if (finaleMarkOff) finaleMarkOff();
    finaleMarkOff = G.RegionFinalNet?.onChange(paint) || null;
    function paint() {
      const el = $('over-rf-mark'), st = G.RegionFinalNet?.last;
      if (!el) { if (finaleMarkOff) finaleMarkOff(); finaleMarkOff = null; return; }
      el.textContent = '';
      if (!st) return;
      el.append(G.L(st.state === 'ok' ? 'end.markOk' : st.state === 'pending' ? 'end.markPending' : 'end.markError'));
      // A retry button only when the outbox holds a victory to resend.
      if (st.state !== 'ok' && G.RegionFinalNet.canRetry) {
        const b = document.createElement('button'); b.className = 'btn small'; b.textContent = G.L('end.markRetry');
        b.onclick = () => { b.disabled = true; G.RegionFinalNet.retry(); };
        el.append(' ', b);
      }
    }
    paint();
  }
  let overKeyListener = null, overKeyTimer = 0;
  function showOver(r, onBack, onAgain) {
    clearTimeout(overKeyTimer);
    if (overKeyListener) removeEventListener('keydown', overKeyListener, true);
    $('over-title').textContent = r.dead ? G.L('ui.974105d34c') : G.L('ui.5082ab0c35');
    $('over-stats').innerHTML = G.L('ui.8d9ad43de7', G.U.mmss(r.time), r.level, r.kills, r.bosses, r.judge ? G.L('ui.aecb973bbe', G.U.mmss(r.judge.time), r.judge.bosses, r.judge.bosses === 1 ? G.L('run.legend') : G.L('run.legends')) : '', r.coins, r.breakdown, G.PROTO.gacha && !r.noRewards && (r.t1 || r.t10) ? G.L('ui.628a676818', r.t1 ? G.Icons.html('ticket', 22) + ' +' + r.t1 + ' ' : '', r.t10 ? G.Icons.html('ticket10', 22) + ' +' + r.t10 + ' ×10' : '') : '', r.moves.map(m => G.L('ui.4294339de6', G.Icons.html(m.megaSignature ? 'type:' + m.type : 'move:' + m.id, 16), m.name, m.lvl)).join(' · ') || '—', r.caught && r.caught.length ? G.L('ui.0c2bc6ae49', G.Icons.html('shiny', 12)) : '', r.record ? G.L('ui.175ab7f201') : '', '');
    // T114: a run that credits nothing (Endless) shows no "earned" row: its dust/coins row would read +0 next to the run's real numbers.
    if (r.noRewards) $('over-stats').querySelector('b.gold')?.parentElement?.remove();
    // An ordinary run that reached the time limit finished, it did not stop short.
    if (r.timeUp) $('over-stats').insertAdjacentHTML('afterbegin', `<p><b>${G.L('end.timeUp')}</b></p>`);
    // T040: a regional finale victory ended the run; its server win mark shows as confirmed, or unconfirmed with a retry.
    if (r.victory) { $('over-stats').insertAdjacentHTML('afterbegin', `<p><b>${G.L('end.victory')}</b></p><p class="rf-over-mark" id="over-rf-mark"></p>`); finaleMark(); }
    if (r.stats) {
      $('over-runstats').innerHTML = G.RunStats.html(r.stats, r.portrait || '');
      if (G.DamageReport) G.DamageReport.mount($('over-runstats'), r.stats);
    } else $('over-runstats').innerHTML = '';
    const ask = $('over-ask');
    if (ask) ask.querySelector('.x').onclick = () => ask.remove();
    $('btn-again').onclick = onAgain || onBack;
    const menu = $('btn-over-menu');
    if (menu) menu.onclick = onBack;
    overEco(r);
    if (G.UI_V2_ENABLED === true && r.stats) {
      // Only the fixed-size sections stay in the narrow column; the rest goes under the run report as a wrapping row.
      const lists = document.createElement('div');
      lists.className = 'v2-over-lists';
      for (const section of Array.from($('over-eco').children)) {
        if (!section.querySelector('.oe-line, .oe-moves')) lists.appendChild(section);
      }
      if (lists.children.length) $('over-runstats').appendChild(lists);
    }
    // Let native focus navigation and focused buttons win over gameplay shortcuts.
    const keys = e => {
      const remove = () => removeEventListener('keydown', keys, true);
      if (!G.UI.isOpen('scr-over')) { remove(); return; }
      const focusedButton = e.target.closest?.('button, a, input, select, textarea');
      if (e.code === 'Tab' || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) ||
          ((e.code === 'Enter' || e.code === 'NumpadEnter') && focusedButton)) {
        e.stopImmediatePropagation();
        return;
      }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); remove(); (onAgain || onBack)(); }
      else if (e.code === 'Escape') { e.preventDefault(); remove(); onBack(); }
    };
    overKeyListener = keys;
    overKeyTimer = setTimeout(() => addEventListener('keydown', keys, true), 400);
    G.TG?.over(r);
    if (r.caught && r.caught.length) {
      const row = $('over-caught');
      for (const c of r.caught) {
        const w = document.createElement('div');
        w.appendChild(G.UI.spriteCanvas(c.dex, 90, 72, { shiny: true, lively: true, scale: 2 }));
        w.insertAdjacentHTML('beforeend', `<small>${G.DEX_BY[c.dex].name}${c.isNew ? G.L('ui.d2dddcda7e') : ''}</small>`);
        row.appendChild(w);
      }
    }
    G.UI.show('scr-over');
    // Each summary opens at its beginning, including consecutive runs.
    $('over-content').scrollTop = 0;
  }

  /* Choose between the held item and a newly found item; keys 1-2 choose the card. */
  let itemChoice = null;    // { list, cb, render }

  function focusChoice(card) {
    if (G.UI_V2_ENABLED !== true) return;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.onkeydown = e => {
      if (e.target !== card || e.repeat || !['Enter', 'NumpadEnter', 'Space'].includes(e.code)) return;
      e.preventDefault();
      card.click();
    };
  }

  function showItemChoice(cur, next, cb) {
    const offer = { list: [cur, next], cb, render: 1 };
    itemChoice = offer;
    const box = $('item-cards');
    box.innerHTML = '';
    [[cur, G.L('ui.8a1f6bf629')], [next, G.L('ui.2190bea4f5')]].forEach(([id, verb], i) => {
      const it = G.Items.BY[id];
      const el = document.createElement('div');
      el.className = 'card' + (i === 1 ? ' evo' : '');
      el.innerHTML = `<div class="ico">${G.Icons.html(id, 36)}</div>
        <div class="txt"><div class="nm">${verb} ${it.name}</div><div class="ds">${it.desc}</div></div>
        <span class="key">${i + 1}</span>
        `;
      el.setAttribute('aria-keyshortcuts', String(i + 1));
      el.dataset.sfx = 'none';
      const render = offer.render;
      el.onclick = () => pickItem(offer, i, render);
      focusChoice(el);
      box.appendChild(el);
    });
    G.UI.show('scr-item');
  }

  /* Accept the public numeric form pickItem(i) and the card form pickItem(offer, i, render). A card from a departed
     choice cannot answer a later one. */
  function pickItem(offerOrIndex, maybeIndex, maybeRender) {
    const offer = typeof offerOrIndex === 'number' ? itemChoice : offerOrIndex;
    const i = typeof offerOrIndex === 'number' ? offerOrIndex : maybeIndex;
    const render = typeof offerOrIndex === 'number' ? undefined : maybeRender;
    if (!offer || itemChoice !== offer || !offer.list[i]) return;
    if (render !== undefined && render !== offer.render) return;
    const cb = offer.cb, id = offer.list[i];
    itemChoice = null;
    G.UI.hide('scr-item');
    cb(id);
  }

  // Bond: choose moves to merge.

  let bond = null;          // { opt, cb, onSkip, first, list, render }

  /* @param opt pl.bondOptions(): add joins one move to a group; pair joins two moves in two steps. @param cb Receives
     the selected move list. @param onSkip Leaves the offer without fusing; the caller owns the unspent bond. */
  function showBond(opt, cb, onSkip) {
    // UI v2 (T131): co-op and duel bonds can arrive under Upcoming; it goes without reopening the pause menu (as in showLevelUp).
    if (G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) G.MovesUI?.dropRun?.();
    const offer = { opt, cb, onSkip, first: null, list: [], render: 0 };
    bond = offer;
    $('bond-back').onclick = () => bondBack(offer);
    const skip = $('bond-skip');
    if (skip) skip.onclick = () => skipBond(offer);
    renderBond(offer);
    G.UI.show('scr-bond');
  }

  function renderBond(offer = bond) {
    if (!offer || bond !== offer) return;
    const { opt, first } = offer;
    offer.render++;
    const names = ms => ms.map(m => m.name).join(' + ');
    const step2 = opt.mode === 'pair' && first;
    $('bond-sub').textContent = opt.mode === 'add' ? G.L('ui.a2c4b86232') + names(opt.group)
      : step2 ? G.L('ui.90bb01dda0') + first.name + '?' : G.L('ui.8455644f58');
    $('bond-back').classList.toggle('hidden', !step2);
    offer.list = step2 ? opt.loose.filter(m => m !== first) : opt.loose;
    const box = $('bond-cards');
    box.innerHTML = '';
    offer.list.forEach((m, i) => {
      const col = G.U.TYPE_COLOR[m.type];
      const desc = opt.mode === 'add' ? G.L('ui.3b2bdab69a') + names(opt.group) + '.'
        : step2 ? G.L('ui.3b2bdab69a') + first.name + G.L('ui.f782b7ca0e')
        : m.desc || '';
      const el = document.createElement('div');
      el.className = 'card' + (opt.mode === 'add' || step2 ? ' bond' : '');
      el.innerHTML =
        G.L('ui.3286b1c177', col, G.Icons.html('move:' + m.id, 32), m.name, col, m.lvl, desc) +
        `<span class="key" aria-hidden="true">${i + 1}</span>`;
      el.dataset.sfx = 'none';
      el.setAttribute('aria-keyshortcuts', String(i + 1));
      const render = offer.render;
      el.onclick = () => pickBond(offer, i, render);
      focusChoice(el);
      box.appendChild(el);
    });
  }

  /* Accept the public numeric form pickBond(i) and the card form pickBond(offer, i, render). A card from the first
     step cannot read the shorter second-step list. */
  function pickBond(offerOrIndex, maybeIndex, maybeRender) {
    const offer = typeof offerOrIndex === 'number' ? bond : offerOrIndex;
    const i = typeof offerOrIndex === 'number' ? offerOrIndex : maybeIndex;
    const render = typeof offerOrIndex === 'number' ? undefined : maybeRender;
    if (!offer || bond !== offer || !offer.list[i]) return;
    if (render !== undefined && render !== offer.render) return;   // A card from a departed step cannot read a new list.
    const m = offer.list[i];
    if (offer.opt.mode === 'pair' && !offer.first) {
      offer.first = m;
      G.Audio.sfx('select');
      renderBond(offer);
      return;
    }
    const picked = offer.opt.mode === 'add' ? [m] : [offer.first, m];
    const cb = offer.cb;
    bond = null;
    G.UI.hide('scr-bond');
    cb(picked);
  }

  function bondBack(offer = bond) {
    if (!offer || bond !== offer) return;
    offer.first = null;
    renderBond(offer);
  }

  /* Leave this offer without a fuse: no move changes and nothing is spent. The caller keeps the bond, restores the
     run state and continues the pending-choice queue. */
  function skipBond(offer = bond) {
    if (!offer || bond !== offer) return;
    const onSkip = offer.onSkip;
    bond = null;
    G.UI.hide('scr-bond');
    if (onSkip) onSkip();
  }

  /* Number keys 1-9 pick a card in the bond and item windows. The level-up listener above owns its own screen; this
     one keeps digits away from text fields and from the gameplay cast keys while a choice is open. Only a fresh press
     counts: a held key's auto-repeat cannot pick the second step of a pair, and a Mega pause keeps the choice. */
  addEventListener('keydown', e => {
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (!m || editableKey(e.target)) return;
    const i = +m[1] - 1;
    if (bond && G.UI.isOpen('scr-bond')) {
      if (i >= bond.list.length) return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat && !G.Game?.megaEvolutionPaused) pickBond(i);
    } else if (itemChoice && G.UI.isOpen('scr-item')) {
      if (i >= itemChoice.list.length) return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat && !G.Game?.megaEvolutionPaused) pickItem(i);
    }
  }, true);

  /* Partner portrait for the pause and summary headers. */
  function portraitHtml(pl) {
    return `<div class="rs-portrait">${G.UI.portrait(pl.dex, pl.shiny, 40)}<b>${pl.mon.name}</b><span>${G.L('stats.level', pl.level)}</span></div>`;
  }

  function showPause(coop = false) {
    const resumeLabel = $('btn-resume').querySelector('[data-i18n]');
    if (resumeLabel) {
      resumeLabel.dataset.i18n = G.MegaSequence?.hasSuspension(G.Game.player) ? 'mega.scene.return' : 'html.b8cb6f8bec';
      resumeLabel.textContent = G.L(resumeLabel.dataset.i18n);
    }
    G.UI.soundControls($('pause-sound'));
    if (G.Game.player) $('pause-stats').innerHTML = G.RunStats.html(G.RunStats.summary(G.Game.player), portraitHtml(G.Game.player));
    $('pause-coop').classList.toggle('hidden', !coop);
    G.CastUI.renderPause($('pause-cast'), G.Game.player);
    const pl = G.Game.player, ids = pl ? Object.keys(pl.items || {}) : [];
    $('pause-items').innerHTML = ids.length ? `<h4>${G.L('end.items')}</h4>` + ids.map(id =>
      `<div class="pi-row">${G.ItemIcons.html(id, 24)}<div class="grow"><b style="color:${G.Items.color(id)}">${G.Items.name(id)}</b> <span class="stk">${G.L('eco.stacks', pl.stacks(id), G.Items.BY[id].max)}</span><div class="ds">${G.Items.desc(id)}</div></div></div>`).join('') : '';
    $('btn-quit').textContent = coop ? G.L('ui.6f9caa4cd8') : G.L('ui.64d73db9fc');
    let saveQuit = $('btn-save-solo');
    if (!saveQuit && G.SoloRun?.running) {
      saveQuit=document.createElement('button'); saveQuit.id='btn-save-solo'; saveQuit.className='btn gold';
      saveQuit.textContent=G.L('soloSave.quit'); saveQuit.onclick=()=>G.SoloRun.saveAndQuit();
      $('btn-quit').before(saveQuit);
    }
    if(saveQuit) { saveQuit.hidden=!G.SoloRun?.running; saveQuit.disabled=!G.SoloRun?.canSave; }
    if (G.UI_V2_ENABLED === true) {
      let body = $('pause-body');
      if (!body) {
        body = document.createElement('div');
        body.id = 'pause-body';
        $('pause-stats').before(body);
        body.append($('pause-stats'), $('pause-cast'), $('pause-items'), $('pause-sound'));
      }
      body.scrollTop = 0;
    }
    G.UI.show('scr-pause');
  }

  function wirePause(onResume, onQuit) {
    $('btn-resume').onclick = onResume;
    $('btn-quit').onclick = onQuit;
  }

  return { duelCheckpoint: () => offers?.map(c => c.key) || [], openFor: () => (performance.now() - openedAt) / 1000, closedFor: () => (performance.now() - closedAt) / 1000, portraitHtml, showLevelUp, reroll, skip, toggleBan, showItemChoice, pickItem, showBond, pickBond, bondBack, skipBond, pick, setWaiting, closeLevelUp, showOver, wirePause, showPause };
})();
