/* Daily reward calendar: the menu tile, the window and the one claim a UTC day allows. It is dormant behind the server
   switch DAILY_CALENDAR_ENABLED: without G.Server.me.dailyCalendar the menu mounts no tile and the window is not
   reachable. The server decides the day, the reward and the exactly-once claim; the client asks and adopts the returned
   save through G.Cloud.c8Operation (cloud locks, identity and revision checks, local write and durable readback).

   The strip of the last seven UTC days uses the VFX tile set in assets/ui/calendar: four states, the crowned bonus-day
   overlay and the one-shot claim sparkle, which is drawn only after a confirmed claim and never on opening. */
G.DailyCalendarUI = (() => {
  const esc = value => G.OnlineUI.esc(String(value));
  const text = (key, ...args) => G.L('calendar.' + key, ...args);
  const enabled = () => G.Server?.me?.dailyCalendar === true;
  const left = ms => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
  };
  const ART = 'assets/ui/calendar/';
  // One source of truth for the sprite pair: every tile is 48 CSS px with an exact 2x file.
  const art = (name, size) => `src="${ART}${name}.png" srcset="${ART}${name}@2x.png 2x" width="${size}" height="${size}" alt=""`;
  const locale = () => { try { return G.I18n.locale(); } catch { return 'en-US'; } };
  // The strip shows the UTC date, the same boundary the server uses for the day.
  const dayLabel = day => {
    try { return new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z')); }
    catch { return day; }
  };
  let current = null, timer = null, busy = false, spark = null, listening = false;

  const active = view => view === current && !!view.host?.isConnected && G.OnlineUI.isOpen;
  const endOfDay = state => Date.parse(state.today + 'T00:00:00Z') + 86400000;

  /* The outcome of the last claim attempt, kept across later state refreshes. A successful GET must not make a refused
     claim look settled, and a day the server recorded but this device did not adopt must stay visible with a way to
     finish. The recovery itself is the same idempotent claim: the server answers a recorded day with the current save. */
  function outcomeOf(result) {
    if (result?.ok) return null;
    const recorded = result?.serverAccepted === true || result?.committed === true;
    // A lost answer is uncertain too: the day may be recorded even though the caller cannot know it.
    const uncertain = result?.uncertain === true || result?.status === 0;
    return recorded || uncertain ? { kind: 'recover', key: 'recoverNeeded' } : { kind: 'failed', key: 'claimError' };
  }

  /* OS preference and the game's own Calm / Less screen motion setting both suppress the animation. */
  function reducedMotion() {
    try { if (G.Settings?.get?.('reduceMotion') === true || G.Settings?.get?.('calm') === true) return true; } catch (e) { /* No settings module. */ }
    try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  /* Rendered from the same keys the reward windows already use, so C2 has only the calendar chrome to translate. */
  function rewardText(reward) {
    if (!reward) return '';
    const parts = [];
    if (reward.dust) parts.push(G.L('online.rw.dust', reward.dust));
    if (reward.t1) parts.push(G.L('online.rw.t1', reward.t1));
    if (reward.t10) parts.push(G.L('online.rw.t10', reward.t10));
    if (reward.egg) parts.push(G.L('online.rw.egg', G.L('eggs.' + reward.egg)));
    if (reward.stone) parts.push(G.L('campaignGift.item.universalMegaStone'));
    return parts.join(' · ');
  }

  /* State of one strip cell from the server facts only: claimed is recorded, today is open, a day after the first claim
     that stayed empty is missed, everything else is not counted (no penalty follows from this art). */
  function cellState(entry, state) {
    if (entry.claimed) return 'claimed';
    if (entry.day === state.today) return 'today';
    if (state.first && entry.day > state.first && entry.day < state.today) return 'missed';
    return 'ordinary';
  }

  /* One reward as small icons from the art the game already ships: stardust tile, drawn ticket icons, the egg sprite
     of the incubator and the Universal Mega Stone art. Text for assistive tech lives in the cell label, not here. */
  function prizeIcon(kind, tier) {
    const px = 16;
    try {
      if (kind === 'dust') return '<img class="dc-pi" src="assets/ui/stardust.png" width="' + px + '" height="' + px + '" alt="">';
      if (kind === 't1') return G.Icons.html('ticket', px);
      if (kind === 't10') return G.Icons.html('ticket10', px);
      if (kind === 'egg') return '<span class="egg-art mini ' + esc(tier) + '"></span>';
      if (kind === 'stone') { const src = G.MegaVisualAssets && G.MegaVisualAssets.universal(32); return src ? '<img class="dc-pi" src="' + esc(src) + '" width="16" height="16" alt="">' : ''; }
    } catch (e) { /* A missing icon leaves the amount; the label still carries the full text. */ }
    return '';
  }
  function prize(reward, amounts = true) {
    if (!reward) return '';
    const parts = [];
    if (reward.dust) parts.push(['dust', String(reward.dust)]);
    if (reward.t1) parts.push(['t1', '×' + reward.t1]);
    if (reward.t10) parts.push(['t10', '×' + reward.t10]);
    if (reward.egg) parts.push(['egg', '', reward.egg]);
    if (reward.stone) parts.push(['stone', '']);
    return parts.map(([kind, amount, tier]) => '<span class="dc-pz">' + prizeIcon(kind, tier) + (amount && amounts ? '<i>' + esc(amount) + '</i>' : '') + '</span>').join('');
  }

  /* Position inside the current 30-day cycle. Counted days never burn, so the grid is the cycle, not a date range.
     A finished day 30 stays on screen until the next claim opens the next cycle. */
  function cyclePosition(state) {
    const days = state.days || 30, total = state.total || 0;
    const done = state.claimedToday && total > 0 && total % days === 0 ? days : total % days;
    return { done, days };
  }

  function grid(state) {
    const { done, days } = cyclePosition(state);
    const cells = state.schedule.map((entry, index) => {
      const n = index + 1;
      const kind = n <= done ? 'claimed' : n === done + 1 && !state.claimedToday ? 'today' : 'ordinary';
      const next = n === done + 1 && done < days;
      const status = text('state.' + kind) + (next && kind !== 'today' ? ', ' + text('nextPrize') : '');
      const label = text('cell', text('dayN', n), status) + '. ' + rewardText(entry.reward);
      return `<div class="dc-cell dc-${kind}${next ? ' dc-next' : ''}" data-n="${n}" role="listitem" title="${esc(rewardText(entry.reward))}" aria-label="${esc(label)}">` +
        `<span class="dc-tile"><img class="dc-img" ${art('day-' + kind, 48)}>` +
        `<span class="dc-num" aria-hidden="true">${n}</span>` +
        (entry.major ? `<img class="dc-crown" ${art('day7-frame', 48)}>` : '') + `</span>` +
        `<span class="dc-prize" aria-hidden="true">${prize(entry.reward)}</span></div>`;
    }).join('');
    return `<div class="dc-grid${reducedMotion() ? ' dc-calm' : ''}" role="list" aria-label="${esc(text('cycleList'))}">${cells}</div>`;
  }

  /* Paid recovery of a missed day. The server contract (Mega7) is not here yet: the state may carry
     recovery = { missed: <count>, cost: <dust> } and G.Server.calendarRestore() performs the paid operation. Without
     them nothing is shown or called. Its outcome lives in view.restore, never in view.outcome, so the network
     Retry / Recover of the ordinary claim is never mixed with it. */
  function restoreBlock(state, view, busyNow) {
    const info = state.recovery;
    if (!info || !(info.missed > 0)) return '';
    const note = view.restore ? text(view.restore.key) : text('restoreLine', info.missed, info.cost);
    return `<div class="panel dc-restore" id="dc-restore-box"><p class="note" id="dc-restore-status" role="status">${esc(note)}</p>` +
      `<button class="btn" id="dc-restore" type="button" ${busyNow ? 'disabled' : ''}>${esc(text('restore', info.cost))}</button></div>`;
  }

  /* The next prize, always spelled out: its day, the cycle and every part of the reward with icons. */
  function nextCard(state) {
    const days = state.days || 30, icons = state.schedule ? prize(state.reward, false) : '';
    return `<div class="panel dc-next-card"><p><b>${esc(text('day', state.next, days))}${state.cycle > 1 ? ' · ' + esc(text('cycle', state.cycle)) : ''}</b></p>` +
      `<p id="dc-reward">${icons ? '<span class="dc-pzrow" aria-hidden="true">' + icons + '</span> ' : ''}${esc(rewardText(state.reward))}</p></div>`;
  }

  function strip(state) {
    if (!Array.isArray(state.recent) || !state.recent.length) return '';
    const cells = state.recent.map(entry => {
      const kind = cellState(entry, state);
      const label = text('cell', dayLabel(entry.day), text('state.' + kind));
      const crown = entry.major || (kind === 'today' && state.todayMajor === true);
      return `<div class="dc-cell dc-${kind}" data-day="${esc(entry.day)}" role="listitem" aria-label="${esc(label)}">` +
        `<img class="dc-img" ${art('day-' + kind, 48)}>` +
        `<span class="dc-num" aria-hidden="true">${esc(String(Number(entry.day.slice(8))))}</span>` +
        (crown ? `<img class="dc-crown" ${art('day7-frame', 48)}>` : '') + `</div>`;
    }).join('');
    return `<div class="dc-week" role="list" aria-label="${esc(text('week'))}">${cells}</div>`;
  }

  function paint(view) {
    if (!active(view)) return;
    clearInterval(timer); timer = null; spark = null;
    const state = view.state, host = view.host, error = view.error, outcome = view.outcome;
    const ready = !!state && !error;
    const claimed = !!state?.claimedToday;
    // settle: a claim of this account has succeeded and the state on screen is the pre-claim one until the refresh GET answers, so it is shown as busy, never as an open Claim.
    const hold = busy || !!view.settle;
    const status = hold ? text('busy') : outcome ? text(outcome.key) : error ? text(error)
      : !state ? G.L('online.loading') : claimed ? text('claimed', left(endOfDay(state) - Date.now())) : text('ready');
    // With an unfinished outcome the only useful control is the idempotent retry/recovery, never a silent Claim.
    const action = outcome
      ? `<button class="btn gold" id="dc-recover" type="button">${esc(text(outcome.kind === 'recover' ? 'recover' : 'retry'))}</button>`
      : hold || !ready ? '' : `<button class="btn gold" id="dc-claim" type="button" ${claimed ? 'disabled' : ''}>${esc(text('claim'))}</button>`;
    host.innerHTML =
      `<p class="note" id="dc-status" role="status">${esc(status)}</p>` +
      (ready ? nextCard(state) + (Array.isArray(state.schedule) && state.schedule.length ? grid(state) : strip(state)) +
        restoreBlock(state, view, busy) : '') +
      `<div class="dc-actions">${action}
        <button class="btn" id="dc-refresh" type="button" ${busy ? 'disabled' : ''}>${esc(text('refresh'))}</button></div>` +
      `<p class="sub">${esc(text('sub'))}</p>`;
    host.querySelector('#dc-refresh').onclick = () => load(view);
    const claim = host.querySelector('#dc-claim');
    if (claim) claim.onclick = () => take(view);
    const restore = host.querySelector('#dc-restore');
    if (restore) restore.onclick = () => restoreMissed(view);
    const recover = host.querySelector('#dc-recover');
    if (recover) recover.onclick = () => take(view);
    // The countdown is cosmetic: the server owns the day boundary, this only refreshes the sentence while the window stays open.
    // A recorded-but-unadopted day keeps its recovery message instead of counting down.
    if (ready && claimed && !outcome) timer = setInterval(() => {
      if (!active(view)) { clearInterval(timer); timer = null; return; }
      const line = view.host.querySelector('#dc-status');
      if (line) line.textContent = text('claimed', left(endOfDay(view.state) - Date.now()));
    }, 1000);
  }

  /* The sparkle is feedback for a confirmed claim only. Reduced motion gets the static end frame for the same 540 ms. */
  function sparkle(view, day, ordinal) {
    if (!active(view) || !day) return;
    const cell = (ordinal && view.host.querySelector('[data-n="' + ((ordinal - 1) % 30 + 1) + '"] .dc-tile'))
      || view.host.querySelector('[data-day="' + day + '"]');
    if (!cell) return;
    cancelSparkle();
    const calm = reducedMotion();
    const fx = document.createElement('span');
    fx.className = 'dc-spark' + (calm ? ' dc-static' : '');
    fx.setAttribute('aria-hidden', 'true');
    cell.append(fx);
    const stop = () => { if (fx.parentNode) fx.remove(); if (spark && spark.el === fx) spark = null; };
    if (calm) setTimeout(stop, 540);
    else {
      if (typeof fx.addEventListener === 'function') fx.addEventListener('animationend', stop, { once: true });
      // Safety net: a missed animationend must not leave the overlay in the cell.
      setTimeout(stop, 1200);
    }
    spark = { el: fx };
  }

  /* A preference change during playback cancels the animation and swaps the static frame in place. */
  function cancelSparkle() {
    if (!spark) return;
    spark.el.classList.add('dc-static');
    spark = null;
  }

  async function load(view) {
    if (!active(view) || view.work) return;
    view.work = true; paint(view);
    let response = null;
    try { response = await G.Server.calendar(); } catch { response = null; }
    view.work = false;
    if (!active(view)) return;
    if (response?.status === 200 && response.body?.ok && Number.isFinite(response.body.next)) {
      view.state = response.body; view.error = null;
    } else view.error = response?.status === 401 ? 'signedOut' : 'error';
    if (!view.again) view.settle = false;   // the last refresh of this settle has answered (or failed: the error state shows no Claim)
    paint(view);
    if (view.again && active(view)) { view.again = false; await load(view); }
  }

  /* A claim or restore that settles after its window was closed or replaced is not lost: the request itself always runs to its answer (closing never cancels it).
     The window that is open now (busy was shared with it) takes the answer over, but only for the SAME account: another account only gets a repaint. Same account:
     a failure shows the existing retry/recover control (the same idempotent claim, never re-sent automatically), a success toasts once and reloads the state with a
     read-only GET. Nothing here sends a claim or a restore. */
  function adoptLate(owner, kind, result, wasOutcome) {
    const open = current;
    if (!open || !active(open)) return;
    const here = G.Server?.historyKey?.() ?? null;
    if (here !== owner) { paint(open); return; }
    if (kind === 'claim') {
      open.outcome = outcomeOf(result);
      if (result?.ok) {
        const repeat = result.body?.repeat === true, key = repeat ? (wasOutcome ? 'recovered' : 'already') : 'granted';
        G.UI.toast(key === 'granted' ? text('granted', rewardText(result.body?.receipt?.reward)) : text(key), 3500);
        G.UI.refreshCoins();
      }
    } else {
      open.restore = result?.ok ? null : { key: 'restoreFailed' };
      if (result?.ok) { G.UI.toast(text('restored'), 3500); G.UI.refreshCoins(); }
    }
    if (result?.ok) { open.settle = true; if (open.work) open.again = true; else load(open); } else paint(open);
  }

  async function take(view) {
    if (busy || view.settle || !active(view) || (!view.state && !view.outcome)) return;
    const wasOutcome = !!view.outcome, owner = G.Server?.historyKey?.() ?? null;
    busy = true; paint(view);
    let result = null;
    try { result = await G.Cloud.c8Operation('/api/daily-calendar', {}); }
    catch { result = { ok: false, error: 'unavailable' }; }
    busy = false;
    if (!active(view)) { adoptLate(owner, 'claim', result, wasOutcome); return; }
    const repeat = result?.body?.repeat === true;
    view.outcome = outcomeOf(result);
    if (result?.ok) {
      const key = repeat ? (wasOutcome ? 'recovered' : 'already') : 'granted';
      G.UI.toast(key === 'granted' ? text('granted', rewardText(result.body?.receipt?.reward)) : text(key), 3500);
      G.UI.refreshCoins();
    }
    if (result?.ok) { view.settle = true; if (view.work) view.again = true; }
    if (!view.work) await load(view);
    if (result?.ok && !repeat) sparkle(view, result.body?.receipt?.day, result.body?.receipt?.ordinal);
  }

  /* Contract stub for the paid missed-day restore: the call is made only when the server module provides it. */
  async function restoreMissed(view) {
    if (busy || !active(view) || !view.state?.recovery) return;
    if (typeof G.Server?.calendarRestore !== 'function') { view.restore = { key: 'restoreUnavailable' }; paint(view); return; }
    busy = true; view.restore = null; paint(view);
    let result = null;
    const owner = G.Server?.historyKey?.() ?? null;
    try { result = await G.Server.calendarRestore(); } catch { result = null; }
    busy = false;
    if (!active(view)) { adoptLate(owner, 'restore', result, false); return; }
    // A failed restore only offers the same paid action again; it never touches the claim outcome.
    view.restore = result?.ok ? null : { key: 'restoreFailed' };
    if (result?.ok) { G.UI.toast(text('restored'), 3500); G.UI.refreshCoins(); }
    await load(view);
  }

  async function open() {
    // The window is reachable only while the server reports the switch on; a console call must not open it either.
    if (!enabled()) return;
    G.PanelSwitch?.enter('calendar', G.PanelSwitch.begin?.());   // hides the Clans / Chat view above this window (nothing in flight is cancelled)
    G.OnlineUI.open(text('title'), `<div id="dc-body"><p class="sub">${esc(G.L('online.loading'))}</p></div>`);
    const host = document.getElementById('dc-body');
    if (!host) return;
    const view = current = { host, state: null, error: null, outcome: null, work: false };
    await load(view);
  }

  /* The tile is in index.html (data-go="calendar", so js/ui/menu.js gives it its icon); it shows only while the server
     reports the switch on. The click is a listener, bound once, because menu.js assigns onclick after this runs. */
  function mountMenu() {
    const item = document.getElementById('daily-calendar-menu');
    if (!item) return;
    const on = enabled();
    // Signed in but the server answer is not in yet: keep the tile the way it was last time (shown at first paint, no late pop-in).
    const known = !(G.MenuTileCache && G.MenuTileCache.pending());
    const show = on || (!known && G.MenuTileCache.cachedVisible('calendar'));
    item.hidden = !show; item.style.display = show ? '' : 'none';
    if (known) G.MenuTileCache?.remember('calendar', on);
    if (!show) return;
    const caption = item.querySelector('.dc-cap'), sub = item.querySelector('.dc-sub');
    if (caption) caption.textContent = text('title');
    if (sub) sub.textContent = text('menuSub');
    if (!item.dataset.bound) { item.dataset.bound = '1'; item.addEventListener('click', () => { open().catch(() => {}); }); }
  }

  function init() {
    mountMenu();
    if (typeof G.Server?.listen === 'function') G.Server.listen(() => mountMenu());
    G.MenuTileCache?.onChange?.(() => mountMenu());   // another tab changed the account or its cached tiles: decide again
    if (!listening && typeof G.Settings?.on === 'function') {
      listening = true;
      G.Settings.on(key => { if (key === 'reduceMotion' || key === 'calm' || key === 'potato') cancelSparkle(); });
    }
  }

  G.PanelSwitch?.register('calendar', { isOpen: () => !!current && !!current.host?.isConnected && G.OnlineUI.isOpen, hide: () => G.OnlineUI.close() });
  return { init, open, mountMenu };
})();
