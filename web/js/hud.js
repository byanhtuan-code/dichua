// The interface during a match. Draws what the game reports, sends back
// action names. All sizes are in em, so one font size scales everything.

import { $, el, clock, mods, roman } from './util.js';
import { glyph, pic, emblem } from './icons.js';
import { settings } from './store.js';

const RES = ['Mật Hoa', 'Sợi Cỏ', 'Nhựa Cây', 'Sỏi Thạch'];
const RES_TIP = [
  'Nuôi sống toàn đàn. Lấy từ hoa rụng, rệp sữa, xác côn trùng và Vườn Nấm.',
  'Cắn từ thân cỏ cao. Dùng cho hầu hết mọi công trình.',
  'Nhựa cô đặc cho đơn vị tinh nhuệ và nghiên cứu. Lấy từ giọt nhựa hoặc Chợ Trao Đổi.',
  'Hạt thạch anh để xây tường, tháp và Tháp Đỉnh.',
];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Hud {
  constructor(root, game, codex, hooks) {
    Object.assign(this, { root, game, codex, hooks });
    this.colors = codex.colors.map((c) => `rgb(${c.rgb.join(' ')})`);
    this.keys = {};
    this.pings = [];
    navigator.keyboard?.getLayoutMap?.().then((m) => { for (const [k, v] of m) if (k.startsWith('Key')) this.keys[k.slice(3)] = v.toUpperCase(); }).catch(() => {});
    this.build();
    this.clear();
  }
  color(i) { return this.colors[i] ?? '#a59474'; }

  build() {
    const res = RES.map((r, i) => `<div class="res" data-tip="res${i}">${pic(`r${i}`)}<b></b><i class="crew"></i></div>`).join('');
    this.root.innerHTML = `
      <header id="top" class="plate">
        ${res}
        <div class="res pop" data-tip="pop">${pic('pop')}<b></b></div>
        <div class="age" data-tip="age"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.900"/><circle class="arc" cx="18" cy="18" r="15.900" pathLength="100"/></svg><b></b><span></span></div>
        <div class="time" data-tip="time"></div>
      </header>
      <nav id="tools">
        <button data-do="pause" data-tip="pause">${glyph('pause')}</button>
        <button data-do="speed" data-tip="speed" class="speed"></button>
        <button data-do="chat" data-tip="chat">${glyph('chat')}</button>
        <button class="mob-only" data-toggle="scores" data-tip="scores_tog">${glyph('crown')}</button>
        <button class="mob-only" data-toggle="map" data-tip="map_tog">${glyph('eye')}</button>
        <button data-do="menu" data-tip="menu">${glyph('menu')}</button>
      </nav>
      <div id="race"></div>
      <aside id="scores"></aside>
      <div id="state"></div>
      <div id="feed"></div>
      <form id="say" hidden><button type="button" data-tip="Nhấn Tab để chuyển giữa Mọi người và Đồng minh"></button><input maxlength="200" autocomplete="off" spellcheck="false" aria-label="Tin nhắn"></form>
      <div id="mapbox">
        <div class="frame"></div><canvas id="mini"></canvas>
        <button class="hexb nw" data-act="idle" data-tip="idle">${glyph('idle')}<b></b></button>
        <button class="hexb ne" data-act="army" data-tip="army">${glyph('army')}<b></b></button>
        <button class="hexb sw" data-act="home" data-tip="home">${glyph('home')}</button>
        <button class="hexb se" data-act="ping" data-tip="ping">${glyph('ping')}</button>
      </div>
      <section id="panel" class="plate"></section>
      <div id="hint"></div>
      <div id="card"></div>
      <div id="tip" class="plate" hidden></div>`;
    for (const k of ['top', 'scores', 'feed', 'panel', 'card', 'tip', 'hint', 'state', 'race', 'mini', 'say', 'tools', 'mapbox']) this[k] = $(`#${k}`, this.root);
    this.resEls = [...this.top.querySelectorAll('.res')].slice(0, 4).map((e) => ({ e, n: $('b', e), c: $('.crew', e) }));
    this.btnSpeed = $('[data-do=speed]', this.tools);
    this.btnPause = $('[data-do=pause]', this.tools);
    this.btnChat = $('[data-do=chat]', this.tools);
    this.slots = Array.from({ length: 15 }, (_, i) => {
      const row = Math.floor(i / 5);
      const b = el('button.cell', { data: { slot: i }, style: { '--c': (i % 5) + row * 0.5, '--r': row }, tabIndex: -1 });
      this.card.append(b);
      return { b, key: '', item: null };
    });
    this.root.addEventListener('pointerdown', (e) => this.press(e));
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.root.addEventListener('pointerover', (e) => this.over(e));
    this.root.addEventListener('pointerleave', () => this.hide());
    this.feed.addEventListener('click', (e) => { const at = e.target.closest('p')?.at; if (at) this.game.look(at[0], at[1]); });
    this.wireMap();
    this.wireChat();
    this.initMobileToggles();
  }

  initMobileToggles() {
    const get = (k, def) => { try { const v = localStorage.getItem('instar.mob.' + k); return v == null ? def : v === '1'; } catch { return def; } };
    this.setToggle('scores', get('scores', true), false);
    this.setToggle('map', get('map', false), false);
  }
  setToggle(kind, hide, save = true) {
    this.root.classList.toggle('hide-' + kind, hide);
    const b = $('[data-toggle=' + kind + ']', this.tools);
    if (b) b.classList.toggle('off', hide);
    if (save) { try { localStorage.setItem('instar.mob.' + kind, hide ? '1' : '0'); } catch {} }
  }

  clear() {
    this.d = { top: null, sel: null, card: [], score: [], state: {} };
    this.feed.replaceChildren();
    this.pings.length = 0;
    this.mapAt = -1e9;
    this.hide();
    this.draw_card([]);
    this.draw_sel(null);
    this.race.replaceChildren();
    this.say.hidden = true;
    this.scoreKey = this.stateBarKey = '';
    this.tipNow = this.hintNow = this.raceNow = this.selKey = '';
    this.mapDrawAt = -1e9;
    this.miniCssW = 0;
    this.miniSizeAt = -1e9;
    this.bandOn = false;
    this.pauseShown = this.onlineShown = null;
    this.speedShown = "";
  }

  /** New values for some sections. */
  update(p) {
    Object.assign(this.d, p);
    if (p.top) this.draw_top(p.top);
    if ('sel' in p) this.draw_sel(p.sel);
    if (p.card) this.draw_card(p.card);
    if (p.score) this.draw_scores(p.score);
    if (p.state) this.draw_state(p.state);
    if (this.tipFor) this.show(this.tipFor);
  }

  // ---------------------------------------------------------- top

  draw_top(t) {
    this.root.classList.toggle('watching', !!t.watch);
    $('.time', this.top).textContent = clock(t.time);
    if (t.watch) return;
    t.res.forEach((v, i) => { this.resEls[i].n.textContent = v; this.resEls[i].c.textContent = t.crew[i] || ''; });
    const pop = $('.pop', this.top);
    $('b', pop).textContent = `${t.pop}/${t.room}`;
    pop.classList.toggle('full', t.pop >= t.room && t.room < t.cap);
    const age = $('.age', this.top);
    $('b', age).textContent = roman(t.age);
    $('span', age).textContent = t.ageName;
    age.classList.toggle('moulting', t.moult != null);
    $('.arc', age).style.strokeDasharray = `${t.moult ?? 0} 100`;
    for (const [act, n] of [['idle', t.idle], ['army', t.army]]) {
      const b = $(`[data-act=${act}]`, this.mapbox);
      $('b', b).textContent = n || '';
      b.classList.toggle('some', n > 0);
    }
  }

  draw_scores(list) {
    const sk = JSON.stringify(list);
    if (sk === this.scoreKey) return;
    this.scoreKey = sk;
    const me = this.me?.();
    this.scores.replaceChildren(...list.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score).map((p) =>
      el('button.row' + (p.alive ? '' : '.dead') + (p.i === me ? '.me' : ''), { data: { player: p.i, tip: 'player' }, style: { '--pc': this.color(p.color) } },
        el('i.chip'), el('span.who', {}, p.name), p.hearts ? el('i.hearts', { html: glyph('heart') + p.hearts }) : '', el('i.instar', {}, roman(p.age)), el('b', {}, p.score))));
  }

  draw_state(s) {
    this.root.dataset.cursor = s.cursor;
    document.getElementById('view').dataset.cursor = s.cursor;
    const spd = `${+s.speed.toFixed(2)}×`;
    if (s.online !== this.onlineShown) {
      this.onlineShown = s.online;
      this.btnPause.hidden = false;
      this.btnSpeed.hidden = s.online;
      this.btnChat.hidden = !s.online;
    }
    if (spd !== this.speedShown) { this.speedShown = spd; this.btnSpeed.textContent = spd; }
    if (s.paused !== this.pauseShown) { this.pauseShown = s.paused; this.btnPause.innerHTML = glyph(s.paused ? 'play' : 'pause'); }
    const hint = s.hint || (s.hover ? `<b style="color:${this.color(s.hover[2])}">${esc(s.hover[0])}</b> ${esc(s.hover[1])}` : '');
    if (hint !== this.hintNow) { this.hintNow = hint; this.hint.innerHTML = hint; this.hint.classList.toggle('soft', !s.hint); }
    const words = s.settling ? 'Chủ phòng đã rời đi. Đang bầu người tiếp quản…'
      : s.waiting?.length ? `Đang chờ ${s.waiting.join(' và ')}…`
        : s.paused ? 'Tạm dừng' : '';
    this.state.textContent = words;
    this.state.hidden = !words;
    const races = s.races ?? [];
    const key = JSON.stringify(races);
    if (key !== this.raceNow) {
      this.raceNow = key;
      this.race.innerHTML = races.map((r) => `<div>${r.heart ? glyph('heart') : pic('b20')}<span><b style="color:${this.color(r.color)}">${esc(r.who)}</b> ${r.heart ? 'đang giữ toàn bộ Trái Tim Hổ Phách' : 'đang bảo vệ Đài Hổ Phách'}</span><b>${clock(r.left)}</b></div>`).join('');
    }
  }

  // ---------------------------------------------------------- selection

  draw_sel(s) {
    const selKey = s ? JSON.stringify(s) : '';
    if (selKey === this.selKey) return;
    this.selKey = selKey;
    this.panel.classList.toggle('none', !s);
    if (!s) { this.panel.innerHTML = ''; return; }
    if (s.many) {
      const row = Math.max(8, Math.ceil(s.many.length / 4));
      this.panel.innerHTML = `<div class="many${s.many.length > 32 ? ' lots' : ''}" style="--pc:${this.color(s.color)}">${s.many.map(([i, k, hp], n) => {
        const r = s.many.length > 32 ? Math.floor(n / row) : Math.floor(n / 11), c = s.many.length > 32 ? n % row : n % 11;
        return `<button class="cell unit" data-act="one:${i}" style="--c:${c + (r % 2) * 0.5};--r:${r};--hp:${hp}" data-tip="one" data-kind="${k}">${pic(`u${k}`)}<i class="hp"></i></button>`;
      }).join('')}</div><div class="count">${s.count}</div>`;
      return;
    }
    const hp = s.max ? `<div class="hpbar${s.hp * 3 < s.max ? ' low' : ''}"><i style="width:${(s.hp / s.max) * 100}%"></i><span>${s.hp} / ${s.max}</span></div>` : '';
    const facts = (s.facts ?? []).map((f) => `<li data-tip="${esc(f.k)}">${/^r\d/.test(f.i) ? pic(f.i) : glyph(f.i)}${esc(f.v)}</li>`).join('');
    let more = '';
    if (s.queue?.length) {
      more = `<div class="queue${s.stalled ? ' stalled' : ''}">${s.queue.map((q, i) =>
        `<button class="cell" data-act="unq:${i}" data-tip="queue" data-n="${i}" style="--c:${i};--r:0">${pic(q.i)}${i ? '' : `<i class="fill" style="--p:${q.p}"></i>`}</button>`).join('')}
        <p>${s.stalled ? 'Hết chỗ trú: hãy xây thêm Buồng Ấp' : `${esc(s.queue[0].n)} <b>${clock(s.queue[0].left)}</b>`}</p></div>`;
    } else if (s.inside?.length) {
      const n = s.inside.reduce((a, x) => a + x[1], 0);
      more = `<div class="inside"><p>Đang trú ${n} / ${s.room}</p>${s.inside.map(([k, c]) => `<span>${pic(`u${k}`)}${c}</span>`).join('')}</div>`;
    } else if (s.built === false) {
      more = `<div class="work"><p>Đang xây dựng</p><div class="hpbar build"><i style="width:${s.done}%"></i><span>${s.done}%</span></div></div>`;
    }
    const also = s.also > 1 ? `<i class="also">×${s.also}</i>` : '';
    this.panel.innerHTML = `
      <div class="portrait" style="--pc:${this.color(s.who?.color ?? 9)}">${pic(s.icon)}${s.heart ? `<i class="carry">${glyph('heart')}</i>` : ''}</div>
      <div class="about"><h2>${esc(s.name)}${also}</h2>
        <p class="who" style="color:${this.color(s.who?.color ?? 9)}">${esc(s.who?.name ?? '')}${s.who?.faction ? `<i>${esc(s.who.faction)}</i>` : ''}</p>
        ${hp}<ul class="facts">${facts}</ul></div>
      <div class="extra">${more || `<p class="desc">${esc(s.desc ?? '')}</p>`}${s.doing ? `<p class="doing">${esc(s.doing)}</p>` : ''}</div>`;
  }

  // ---------------------------------------------------------- orders

  draw_card(items) {
    const by = [];
    for (const it of items) by[it.slot] = it;
    this.slots.forEach((s, i) => {
      const it = by[i], key = it ? JSON.stringify([it.act, it.icon, it.ok, it.locked, it.active, it.key, it.badge]) : '';
      s.item = it;
      if (key === s.key) return;
      s.key = key;
      s.b.className = 'cell' + (it ? ` on ${it.kind}` + (it.ok ? '' : ' short') + (it.locked ? ' locked' : '') + (it.active ? ' active' : '') : '');
      s.b.innerHTML = it ? `${it.kind === 'cmd' ? glyph(it.icon) : pic(it.icon)}<kbd>${this.label(it.key)}</kbd>${it.badge != null ? `<i class="price">${it.badge}</i>` : ''}${it.locked ? `<i class="shut">${glyph('lock')}</i>` : ''}` : '';
      s.b.disabled = !it;
    });
    this.root.classList.toggle('nocard', !items.length);
  }
  label(k) { return this.keys[k] ?? k; }

  // ---------------------------------------------------------- pressing

  press(e) {
    const t = e.target.closest('[data-slot],[data-act],[data-do],[data-player],[data-toggle]');
    if (!t || e.button) return;
    if (t.dataset.slot) {
      const it = this.slots[t.dataset.slot].item;
      if (!it) return;
      this.hooks.sound(it.ok ? 'click' : 'error');
      this.game.act(it.act, mods(e));
      if (e.pointerType === 'touch' && (!it.ok || it.locked)) {
        this.tipFor = t; this.show(t);
        clearTimeout(this.tipHide);
        this.tipHide = setTimeout(() => this.hide(), 2800);
      }
      t.classList.add('hit');
      setTimeout(() => t.classList.remove('hit'), 90);
    } else if (t.dataset.act) {
      this.hooks.sound('click');
      this.game.act(t.dataset.act, mods(e));
    } else if (t.dataset.do) {
      this.hooks.sound('click');
      this.hooks[t.dataset.do]();
    } else if (t.dataset.toggle) {
      this.hooks.sound('click');
      const k = t.dataset.toggle;
      this.setToggle(k, !this.root.classList.contains('hide-' + k));
    } else this.hooks.player(+t.dataset.player);
    e.preventDefault();
  }

  // ---------------------------------------------------------- explanations

  over(e) {
    if (e.pointerType === 'touch') return;
    const t = e.target.closest('[data-tip],[data-slot]');
    if (t === this.tipFor) return;
    if (!t || (t.dataset.slot && !this.slots[t.dataset.slot].item)) return this.hide();
    this.tipFor = t;
    this.show(t);
  }
  hide() { this.tipFor = null; this.tip.hidden = true; }

  show(t) {
    if (!t.isConnected) return this.hide();
    const html = t.dataset.slot ? this.tip_card(this.slots[t.dataset.slot].item) : this.tip_for(t);
    if (!html) return this.hide();
    if (html !== this.tipNow) { this.tip.innerHTML = this.tipNow = html; }
    this.tip.hidden = false;
    const a = t.getBoundingClientRect(), b = this.tip.getBoundingClientRect(), gap = 10;
    // The command card explains itself above, never under the pointer.
    const anchorTop = !this.panel.classList.contains('none') ? Math.min(this.card.getBoundingClientRect().top, this.panel.getBoundingClientRect().top) : this.card.getBoundingClientRect().top;
    const top = t.dataset.slot ? anchorTop - b.height - gap : a.top > innerHeight / 2 ? a.top - b.height - gap : a.bottom + gap;
    const mid = t.dataset.slot ? innerWidth : a.left + a.width / 2 - b.width / 2;
    this.tip.style.left = `${Math.max(8, Math.min(innerWidth - b.width - 12, mid))}px`;
    this.tip.style.top = `${Math.max(8, top)}px`;
  }

  cost(cost) {
    const have = this.d.top?.res ?? [];
    return cost.map((c, i) => (c ? `<span class="${have[i] < c ? 'lack' : ''}">${pic(`r${i}`)}${c}</span>` : '')).join('');
  }
  tip_card(it) {
    if (!it) return '';
    const cost = it.cost ? `<div class="cost">${this.cost(it.cost)}${it.time ? `<span>${glyph('clock')}${clock(it.time)}</span>` : ''}</div>` : '';
    let stats = '';
    const id = +it.act.split(':')[1];
    if (it.kind === 'unit') {
      const u = this.codex.units[id];
      stats = `<div class="stats"><span>${glyph('hp')}${u.hp}</span>${u.attack ? `<span>${glyph('attack')}${u.attack}</span>` : ''}<span>${glyph('armor')}${u.armor.join('/')}</span>${u.range > 1 ? `<span>${glyph('range')}${+u.range.toFixed(1)}</span>` : ''}<span>${glyph('speed')}${u.speed.toFixed(1)}</span></div>`;
    }
    const tail = { unit: 'Giữ Shift để ấp 5 con.', building: 'Giữ Shift để xây liên tiếp.' }[it.kind];
    return `<h3>${esc(it.name)}<kbd>${this.label(it.key)}</kbd></h3>${cost}${stats}<p>${esc(it.desc)}</p>${it.why ? `<p class="why">${esc(it.why)}</p>` : tail ? `<p class="aside">${tail}</p>` : ''}`;
  }
  tip_for(t) {
    const k = t.dataset.tip, d = this.d, top = d.top ?? {};
    const box = (h, p, key) => `<h3>${h}${key ? `<kbd>${key}</kbd>` : ''}</h3>${p ? `<p>${p}</p>` : ''}`;
    if (/^res\d$/.test(k)) { const i = +k[3]; return box(`${RES[i]}${top.crew ? `<i>${top.crew[i]} đang làm</i>` : ''}`, RES_TIP[i]); }
    switch (k) {
      case 'pop': return box('Quân số đàn', `${top.pop} cá thể, sức chứa ${top.room}. Tối đa ${top.cap}.<br>Có ${top.foragers ?? 0} Kiến Thợ. Xây Buồng Ấp và Đại Ổ Kiến để tăng chỗ trú.`);
      case 'age': return box(`${roman(top.age ?? 0)}. ${top.ageName ?? ''}`, top.moult != null ? `Đang lột xác: ${top.moult}%` : top.age < 3 ? `Lột xác tại Đại Ổ Kiến. Cần hai công trình khác nhau của giai đoạn này (${top.ready ?? 0}/2) và đủ tài nguyên.` : 'Giai đoạn cuối cùng. Đã mở khóa toàn bộ.');
      case 'time': return box('Thời gian trận đấu', '');
      case 'idle': return box(`Kiến Thợ rảnh<i>${top.idle ?? 0}</i>`, 'Chuyển tới thợ tiếp theo. Giữ Shift để chọn tất cả.', '.');
      case 'army': return box(`Lính rảnh<i>${top.army ?? 0}</i>`, 'Chuyển tới lính tiếp theo. Shift chọn tất cả lính rảnh, Ctrl chọn cả quân.', ',');
      case 'home': return box('Đại Ổ Kiến', 'Chọn và đưa góc nhìn về Đại Ổ Kiến.', this.label('H'));
      case 'ping': return box('Báo hiệu', 'Đánh dấu vị trí cho đồng minh.');
      case 'pause': return box(d.state.paused ? 'Tiếp tục' : 'Tạm dừng', d.state.online ? 'Tạm dừng trận cho tất cả mọi người.' : 'Vẫn có thể quan sát và ra lệnh khi tạm dừng.', this.label('P'));
      case 'speed': return box('Tốc độ', 'Nhấp để đổi nấc tốc độ.', '+ −');
      case 'chat': return box('Trò chuyện', 'Nhắn tin cho người chơi khác.', 'Enter');
      case 'scores_tog': return box('Bảng điểm', 'Thu gọn hoặc mở rộng bảng xếp hạng.');
      case 'map_tog': return box('Bản đồ mini', 'Thu gọn hoặc mở rộng bản đồ góc dưới.');
      case 'menu': return box('Menu', 'Lưu trận, cài đặt, cẩm nang, rời trận.', 'F10');
      case 'queue': { const q = d.sel?.queue?.[t.dataset.n]; return q ? box(q.n, 'Nhấp để hủy. Hoàn lại toàn bộ tài nguyên.') : ''; }
      case 'one': return box(this.codex.units[t.dataset.kind].name, 'Nhấp để chỉ chọn con này, Shift + nhấp để bỏ ra khỏi nhóm.');
      case 'player': {
        const p = d.score[t.dataset.player];
        if (!p) return '';
        const mine = +t.dataset.player === this.me?.();
        return box(`${esc(p.name)}${p.ai ? '<i>máy</i>' : ''}`, `Đội ${p.team + 1}, giai đoạn ${this.codex.ages[p.age]}.${p.alive ? '' : ' Đã bại trận.'}${!mine && p.alive && d.state.alive ? '<br>Nhấp để gửi cống nạp.' : ''}`);
      }
      default: return box(esc(k), '');
    }
  }

  // ---------------------------------------------------------- messages

  line(node, at, stay = 9000) {
    node.at = at;
    if (at) node.classList.add('go');
    this.feed.append(node);
    while (this.feed.childElementCount > 9) this.feed.firstChild.remove();
    setTimeout(() => node.classList.add('old'), stay);
    setTimeout(() => node.remove(), stay + 1200);
  }
  note(n) {
    // The same complaint twice in a row says nothing new.
    const last = this.feed.lastElementChild;
    if (last && last.textContent === n.text && !last.classList.contains('old')) { last.classList.remove('bump'); void last.offsetWidth; last.classList.add('bump'); return; }
    this.line(el(`p.${n.kind}`, {}, n.text), n.at, n.kind === 'great' ? 14000 : 9000);
    if (n.kind === 'alarm' && n.at) this.pings.push({ x: n.at[0], y: n.at[1], t: performance.now(), color: '255 70 40' });
  }
  heard(m) { this.line(el('p.chat', {}, el('b', { style: { color: this.color(m.color) } }, m.name), m.team ? el('i', {}, ' (đồng minh)') : '', ` ${m.text}`), null, 16000); }
  spot(m) { this.pings.push({ x: m.x, y: m.y, t: performance.now(), color: '255 214 70' }); }

  wireChat() {
    const [to, input] = this.say.children;
    const show = () => { const a = settings.get('chat') === 'allies'; to.textContent = a ? 'Đồng minh' : 'Mọi người'; to.classList.toggle('allies', a); };
    const flip = () => { settings.set('chat', settings.get('chat') === 'allies' ? 'all' : 'allies'); show(); input.focus(); };
    to.onclick = flip;
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Tab') { e.preventDefault(); flip(); }
      if (e.key === 'Escape') this.talk(false);
      if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) this.game.chat(settings.get('chat') === 'allies', input.value); this.talk(false); }
    };
    this.showTo = show;
  }
  talk(on) {
    const input = $('input', this.say);
    this.say.hidden = !on;
    input.value = '';
    if (on) { this.showTo(); input.focus(); } else { input.blur(); document.getElementById('view').focus({ preventScroll: true }); }
  }

  // ---------------------------------------------------------- little map

  wireMap() {
    const c = this.mini;
    this.g = c.getContext('2d');
    this.low = document.createElement('canvas');
    this.lg = this.low.getContext('2d');
    const at = (e) => {
      const b = c.getBoundingClientRect(), n = this.game.map_size();
      const u = ((e.clientX - b.left) / b.width - 0.5) * n, v = ((e.clientY - b.top) / b.height) * n;
      return [v + u, v - u];
    };
    const inside = ([x, y]) => { const n = this.game.map_size(); return x >= 0 && y >= 0 && x <= n && y <= n; };
    let held = false;
    c.addEventListener('pointerdown', (e) => {
      const [x, y] = at(e);
      if (!inside([x, y])) return;
      e.preventDefault(); e.stopPropagation();
      if (e.button === 2) { this.game.map_order(x, y, false, mods(e)); return; }
      if (e.button || this.game.map_order(x, y, true, mods(e))) return;
      held = true;
      try { c.setPointerCapture(e.pointerId); } catch {}
      this.game.look(x, y);
    });
    c.addEventListener('pointermove', (e) => { if (held) this.game.look(...at(e)); });
    for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, () => { held = false; });
  }
  draw_map(now) {
    if (this.root.classList.contains('hide-map')) return;
    const step = this.pings.length ? 50 : 85;
    if (now - this.mapDrawAt < step && now - this.mapAt < 200) return;
    this.mapDrawAt = now;
    const c = this.mini, g = this.g;
    if (!this.miniCssW || now - this.miniSizeAt > 800) {
      this.miniCssW = c.clientWidth;
      this.miniSizeAt = now;
    }
    const S = Math.round(this.miniCssW * Math.min(devicePixelRatio || 1, 2));
    if (!S) return;
    const n = this.game.map_size();
    if (now - this.mapAt > 220) {
      this.mapAt = now;
      if (this.low.width !== n) this.low.width = this.low.height = n;
      const px = this.game.minimap();
      this.lg.putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, px.length), n, n), 0, 0);
    }
    if (c.width !== S) c.width = c.height = S;
    const k = S / (2 * n);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S, S);
    g.setTransform(k, k, -k, k, S / 2, 0);
    g.beginPath(); g.rect(0, 0, n, n); g.save(); g.clip();
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low';
    g.drawImage(this.low, 0, 0);
    const o = this.game.outline();
    g.beginPath();
    for (let i = 0; i < 8; i += 2) g.lineTo(o[i], o[i + 1]);
    g.closePath();
    g.lineWidth = (Math.min(devicePixelRatio || 1, 2) * 1.4) / (k * Math.SQRT2);
    g.strokeStyle = 'rgb(255 244 214 / .85)';
    g.stroke();
    const real = performance.now();
    this.pings = this.pings.filter((p) => real - p.t < 4000);
    for (const p of this.pings) {
      const a = (real - p.t) / 4000, r = (((real - p.t) / 900) % 1) * 9 + 1;
      g.beginPath(); g.arc(p.x, p.y, r, 0, 7);
      g.strokeStyle = `rgb(${p.color} / ${1 - a})`; g.lineWidth = 2.2 / k / 2; g.stroke();
    }
    g.restore();
  }

  /** Every picture: map, rubber band. */
  frame(now) {
    this.draw_map(now);
    const b = this.game.band(), band = (this.band ??= document.getElementById('band'));
    band.hidden = !b.length;
    if (b.length) {
      band.style.transform = `translate(${Math.min(b[0], b[2])}px,${Math.min(b[1], b[3])}px)`;
      band.style.width = `${Math.abs(b[2] - b[0])}px`;
      band.style.height = `${Math.abs(b[3] - b[1])}px`;
    }
  }
}
