// Everything that is not the match itself: title, table, guide, settings, saves,
// the closing account.

import { $, el, clock, pick, roman } from './util.js';
import { glyph, pic, emblem, POINTERS } from './icons.js';
import { settings, saves, lastMatch, secret } from './store.js';
import { lonely, roomless } from './net.js';
import { lines } from './chart.js';
import { guide } from './guide.js';

const icon = (name, cls) => el('span.ico', { html: glyph(name, cls) });
const select = (value, options, onchange, props = {}) => {
  const s = el('select', { onchange: () => onchange(s.value), ...props }, options.map(([v, t, off]) => el('option', { value: v, disabled: !!off }, t)));
  s.value = value;
  return s;
};
const button = (text, onclick, cls = '', ico) => el(`button.btn${cls}`, { onclick }, ico ? icon(ico) : '', text);

const LEVELS = [['ai0', 'Máy (Dễ)'], ['ai1', 'Máy (Thường)'], ['ai2', 'Máy (Khó)'], ['ai3', 'Máy (Tàn khốc)']];

export class Menu {
  /** hooks: start, resume, quit, save, load, sound, stats */
  constructor(root, game, codex, wire, hooks) {
    Object.assign(this, { root, game, codex, wire, hooks });
    this.colors = codex.colors.map((c) => `rgb(${c.rgb.join(' ')})`);
    this.name = null;
    root.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && e.target.closest('.btn,.entry') && !e.target.closest('.btn,.entry').contains(e.relatedTarget)) hooks.sound('hover'); });
    root.addEventListener('click', (e) => { if (e.target.closest('button')) hooks.sound('click'); });
  }

  /** Show a screen, or nothing. */
  show(name, arg) {
    this.name = name;
    this.root.hidden = !name;
    this.root.dataset.screen = name ?? '';
    this.popup?.remove();
    if (!name) { this.root.replaceChildren(); return; }
    this.root.replaceChildren(this[`page_${name}`](arg));
    $('[autofocus]', this.root)?.focus();
  }
  back() { this.hooks.inGame() ? this.show('pause') : this.show('main'); }

  frame(title, body, { foot, wide, onback = () => this.back() } = {}) {
    return el(`section.sheet.plate${wide ? '.wide' : ''}`, {},
      el('header', {}, el('button.btn.round', { onclick: onback, title: 'Quay lại', 'aria-label': 'Quay lại' }, icon('back')), el('h1', {}, title)),
      el('div.body', {}, body), foot ? el('footer', {}, foot) : '');
  }

  // ---------------------------------------------------------- title

  page_main() {
    const entry = (title, sub, f, cls = '') => el(`button.entry${cls}`, { onclick: f }, el('b', {}, title), el('span', {}, sub));
    const steps = (cls) => entry('Bước đầu', 'Trận hướng dẫn ngắn, dễ hiểu cho người mới', () => this.hooks.tutorial(), cls);
    const last = lastMatch.get();
    const page = el('div.main', {},
      el('h1.logo', {}, el('img', { src: 'assets/ui/title.avif', alt: 'INSTAR', onerror: (e) => e.target.replaceWith('INSTAR') }), el('span', {}, 'Vương Quốc Thảm Lá')),
      el('nav', {},
        last?.code ? entry('Quay lại trận cũ', `Phòng ${last.code} có thể vẫn đang diễn ra`, () => this.rejoin(last.code), '.hot') : '',
        entry('Đấu với máy', 'Dẫn dắt đàn đối đầu trí tuệ nhân tạo', () => this.openTable(false)),
        entry('Chơi mạng', 'Kết nối trực tiếp 2–8 người chơi', () => this.show('online')),
        entry('Tải trận đã lưu', 'Tiếp tục ván đấu dang dở', () => this.show('load')),
        settings.get('first') ? '' : steps(),
        entry('Cẩm nang', 'Côn trùng, công trình, nghiên cứu và cách chơi', () => this.show('guide')),
        entry('Cài đặt', 'Đồ họa, âm thanh và điều khiển', () => this.show('settings'))),
      el('p.foot', {}, 'Mọi mô hình côn trùng, âm thanh và bản nhạc đều được tạo bằng mã nguồn.'));
    if (settings.get('first')) $('nav', page).prepend(steps('.hot'));
    return page;
  }

  // ---------------------------------------------------------- multiplayer

  page_online(arg = {}) {
    const code = el('input.code', { maxlength: 4, placeholder: 'MÃ', autocomplete: 'off', spellcheck: false, value: arg.code ?? '', 'aria-label': 'Mã phòng', autofocus: true, oninput: () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); go.disabled = code.value.length !== 4; }, onkeydown: (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); } });
    const go = button('Vào phòng', () => this.join(code.value), '.gold');
    go.disabled = code.value.length !== 4;
    const list = el('div.rooms', {}, el('p.dim', {}, 'Đang tìm phòng đang mở…')), alone = roomless();
    const fill = async () => {
      if (!list.isConnected && list.childElementCount > 1) return;
      try {
        const rooms = await this.wire.list();
        list.replaceChildren(...(rooms.length ? rooms.map((r) => el('button.room', { onclick: () => this.join(r.code) }, el('b', {}, String(r.info.name ?? '')), el('span', {}, `${r.info.players}/${r.info.seats} người, ${this.codex.maps[r.info.map]?.name ?? ''}`), el('kbd', {}, r.code))) : [el('p.dim', {}, 'Chưa có phòng công khai nào. Hãy tạo phòng và mời bạn bè.')]));
      } catch (e) { list.replaceChildren(el('p.dim', {}, e.message)); }
      this.later = setTimeout(() => this.name === 'online' && fill(), 4000);
    };
    clearTimeout(this.later);
    if (!alone) fill();
    const name = el('input', { value: settings.get('name'), maxlength: 20, spellcheck: false, 'aria-label': 'Tên của bạn', onchange: () => settings.set('name', name.value.trim() || settings.get('name')) });
    const note = el('textarea', { rows: 3, placeholder: 'Dán mã mời vào đây', spellcheck: false, value: arg.invitation ?? '', 'aria-label': 'Mã mời' });
    const reply = el('div.reply');
    const answer = async () => {
      reply.replaceChildren(el('p.dim', {}, 'Đang tạo mã phản hồi…'));
      try {
        const { reply: text, joined } = await this.wire.answer(note.value);
        reply.replaceChildren(el('p', {}, 'Gửi mã phản hồi này lại cho chủ phòng. Bàn chơi sẽ mở ngay khi họ dán vào.'), this.copyBox(text));
        joined.then(() => this.show('table', { online: true })).catch((e) => this.name === 'online' && this.trouble(e.message));
      } catch (e) { reply.replaceChildren(el('p.bad', {}, e.message)); }
    };
    const byHand = [note, button('Tạo mã phản hồi', answer, alone ? '.gold' : ''), reply];
    if (arg.invitation) answer();
    const you = el('div.card', {}, el('h2', {}, 'Tên của bạn'), name, el('h2', {}, 'Tạo phòng mới'),
      el('p.dim', {}, `Bạn thiết lập bàn chơi rồi ${alone ? 'gửi mã mời cho từng người' : 'gửi mã phòng cho bạn bè'}. Trận đấu kết nối trực tiếp giữa các trình duyệt.`), button('Tạo phòng', () => this.openTable(true), '.gold'));
    if (alone) return this.frame('Chơi mạng', [el('div.cols', {}, you, el('div.card', {}, el('h2', {}, 'Vào phòng bạn bè'), el('p.dim', {}, 'Mở liên kết mời bạn bè gửi, hoặc dán mã mời vào đây rồi gửi lại mã phản hồi.'), byHand))]);
    return this.frame('Chơi mạng', [
      el('div.cols', {}, you,
        el('div.card', {}, el('h2', {}, 'Vào bằng mã phòng'), el('div.joinrow', {}, code, go), el('h2', {}, 'Phòng đang mở'), list)),
      el('details', { open: !!arg.invitation }, el('summary', {}, 'Được mời thủ công bằng mã (không qua phòng)?'), el('p.dim', {}, 'Dán mã mời của bạn bè vào đây, sau đó gửi mã phản hồi lại cho họ.'), byHand)]);
  }
  copyBox(text) {
    const t = el('textarea.copy', { rows: 4, readOnly: true, value: text, onfocus: () => t.select() });
    const b = button('Sao chép', async () => { try { await navigator.clipboard.writeText(text); } catch { t.select(); document.execCommand('copy'); } b.lastChild.textContent = 'Đã chép'; setTimeout(() => (b.lastChild.textContent = 'Sao chép'), 1500); }, '', 'copy');
    return el('div.copybox', {}, t, b);
  }

  async join(code) {
    this.busy(`Đang vào phòng ${code}…`, () => { this.wire.reset(); this.show('online', { code }); });
    try {
      await this.wire.join(code);
      this.show('table', { online: true });
    } catch (e) {
      if (this.name !== 'busy') return;
      this.show('online', { code });
      this.trouble(e.message);
    }
  }
  async rejoin(code) {
    this.busy('Đang tìm lại đàn của bạn…', () => { this.wire.reset(); lastMatch.clear(); this.show('main'); });
    if (!(await this.wire.rejoin(code)) && this.name === 'busy') {
      lastMatch.clear();
      this.show('main');
      this.trouble('Trận đấu đó đã kết thúc hoặc không còn ai trong phòng.');
    }
  }
  busy(text, cancel) {
    this.waiting = { text, cancel };
    this.show('busy');
  }
  page_busy() {
    return el('section.sheet.plate.small', {}, el('div.spin', { html: emblem(0) }), el('p', {}, this.waiting.text), button('Hủy', this.waiting.cancel));
  }
  trouble(text, sound = 'error') {
    if (sound) this.hooks.sound(sound);
    const p = el('div.toast.plate', { role: 'alert' }, text);
    this.toast?.remove();
    this.toast = p;
    document.body.append(p);
    setTimeout(() => p.remove(), 7000);
  }
  ask(text, yes, f, no = 'Hủy') {
    const d = el('dialog.plate', { onclose: () => d.remove() }, el('p', {}, text), el('div.row', {}, button(no, () => d.close()), button(yes, () => { d.close(); f(); }, '.gold')));
    document.body.append(d);
    d.showModal();
  }

  // ---------------------------------------------------------- the table

  async openTable(online) {
    this.game.table_open(settings.get('name'), secret(), Math.floor(Math.random() * 2 ** 31));
    if (online) {
      // Whoever has the code finds a seat; those left over do not take part.
      for (let i = 1; i < 8; i++) this.set('kind', 'open', i);
      this.show('table', { online });
      try { await this.wire.host(); } catch (e) { this.trouble(e.message); }
      if (this.name === 'table') this.draw_table();
    } else {
      this.show('table', { online });
    }
  }
  set(k, v, seat) { this.game.table_edit(JSON.stringify({ k, v, seat })); }

  page_table({ online }) {
    this.online = online;
    this.tableKey = '';
    this.log ??= [];
    if (!online) this.log = [];
    const box = el('div');
    this.tableBox = box;
    queueMicrotask(() => this.draw_table());
    return box;
  }
  /** The table changed, or we did. */
  draw_table() {
    if (this.name !== 'table') return;
    const t = JSON.parse(this.game.table());
    if (!t) return;
    const typed = $('.talk input', this.tableBox)?.value ?? '', talking = document.activeElement === $('.talk input', this.tableBox);
    if (this.online && this.wire.hosting) this.publish(t);
    const { isHost } = t, humans = t.seats.filter((s) => s.kind === 'human').length;
    const taken = new Set(t.seats.filter((s) => s.kind === 'human' || s.kind.startsWith('ai')).map((s) => s.color));
    const rows = t.seats.map((s, i) => {
      const here = s.kind === 'human' || s.kind.startsWith('ai'), mine = i === t.me, may = mine || (isHost && s.kind.startsWith('ai'));
      if (!here && !isHost && s.kind === 'closed') return '';
      const kinds = [...(this.online ? [['open', 'Ghế trống']] : []), ['closed', 'Đóng'], ...LEVELS];
      const who = mine && !this.online ? select(this.hooks.watching() ? 1 : 0, [[0, s.name], [1, 'Máy (chỉ xem)']], (v) => this.hooks.watching(+v === 1), { 'aria-label': 'Người điều khiển' })
        : s.kind === 'human' ? el('span.name', {}, s.name, i === t.host && this.online ? el('span.tag', { title: 'Chủ phòng', html: glyph('crown') }) : '')
        : isHost ? select(s.kind, kinds, (v) => this.set('kind', v, i), { 'aria-label': `Ghế ${i + 1}` })
          : el('span.name.dim', {}, here ? s.name : 'Ghế trống');
      const kick = s.kind === 'human' && isHost && !mine ? el('button.btn.round.tiny', { title: 'Đóng ghế này', onclick: () => this.set('kind', 'open', i) }, icon('delete')) : '';
      return el(`div.seat${here ? '' : '.empty'}${mine ? '.mine' : ''}`, { style: { '--pc': this.colors[s.color] } },
        el('i.no', {}, i + 1), el('div.who', {}, who, kick),
        here ? select(s.faction, [[-1, 'Ngẫu nhiên'], ...this.codex.factions.map((f) => [f.id, f.name])], (v) => this.set('faction', +v, i), { disabled: !may, 'aria-label': 'Bộ tộc' }) : el('span'),
        here ? el('button.swatch', { disabled: !may, title: this.codex.colors[s.color].name, 'aria-label': `Màu: ${this.codex.colors[s.color].name}`, onclick: (e) => this.palette(e.currentTarget, taken, (c) => this.set('color', c, i)) }) : el('span'),
        here ? select(s.team, t.seats.map((_, k) => [k, `Đội ${k + 1}`]), (v) => this.set('team', +v, i), { disabled: !may, 'aria-label': 'Đội' }) : el('span'),
        s.kind === 'human' && this.online ? (i === t.host ? el('span.dim', {}, 'Chủ phòng') : el(`span.ready${s.ready ? '.yes' : ''}`, { title: `${s.ping} ms` }, s.ready ? icon('check') : `${s.ping || '…'} ms`)) : el('span'));
    });
    const f = this.codex.factions[t.seats[t.me]?.faction];
    const u = f && this.codex.units[f.unique];
    const about = f ? el('div.colony', {}, el('div.crest', { html: emblem(f.id) }), el('div', {}, el('h2', {}, f.name, el('i', {}, f.people)), el('p', {}, f.blurb), el('ul', {}, f.perks.map((p) => el('li', {}, p)))), el('div.unique', { html: pic(`u${f.unique}`), title: u.desc }, ''))
      : el('div.colony', {}, el('div.crest', { html: emblem(9) }), el('div', {}, el('h2', {}, 'Bộ tộc ngẫu nhiên'), el('p', {}, 'Hệ thống sẽ chọn ngẫu nhiên một bộ tộc khi bắt đầu. Chọn một bộ tộc cụ thể để xem đặc điểm.')));
    const opt = (label, node) => el('label.opt', {}, el('span', {}, label), node);
    const sel = (k, v, list, num = true) => select(v, list, (x) => this.set(k, num ? +x : x), { disabled: !isHost });
    const flag = (k, v) => el('input', { type: 'checkbox', checked: v, disabled: !isHost, onchange: (e) => this.set(k, e.target.checked) });
    const map = this.codex.maps[t.map];
    const rules = el('div.rules', {},
      this.sample(t.map),
      opt('Bản đồ', sel('map', t.map, this.codex.maps.map((m) => [m.id, m.name]))),
      el('p.dim', {}, map.desc),
      opt('Kích cỡ', sel('size', t.size, [[0, 'Tự động'], [96, 'Rất nhỏ'], [120, 'Nhỏ'], [144, 'Vừa'], [168, 'Lớn'], [200, 'Khổng lồ']])),
      opt('Tài nguyên đầu', sel('start', t.start, [[0, 'Ít'], [1, 'Dồi dào'], [2, 'Ngập tràn']])),
      opt('Giai đoạn đầu', sel('startAge', t.startAge, this.codex.ages.map((a, i) => [i, `${roman(i)}. ${a}`]))),
      opt('Giới hạn quân số', sel('popCap', t.popCap, [75, 100, 150, 200, 250, 300].map((n) => [n, n]))),
      opt('Tốc độ', sel('speed', t.speed, [[10, 'Chậm, 1×'], [15, 'Thường, 1.5×'], [17, 'Nhanh vừa, 1.7×'], [20, 'Nhanh, 2×']])),
      opt('Thắng bằng Trái Tim hoặc Đài Hổ Phách', flag('standard', t.standard)),
      opt('Mở sáng bản đồ ngay từ đầu', flag('explored', t.explored)));
    const chat = this.online ? el('div.talk', {}, el('div.log', {}, this.log.map((m) => el('p', {}, el('b', { style: { color: this.colors[m.color] } }, m.name), ` ${m.text}`))),
      el('input', { maxlength: 200, placeholder: 'Nhắn gì đó…', 'aria-label': 'Tin nhắn', value: typed, onkeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { const v = e.target.value; e.target.value = ''; this.game.chat(false, v); } } })) : '';
    const code = this.wire.code;
    const room = !this.online ? '' : el('div.roombar', {},
      code ? [el('span', {}, 'Phòng'), el('b.big', {}, code), button('Chép liên kết', (e) => this.copyLink(e.currentTarget), '', 'copy')] : isHost ? el('span.dim', {}, roomless() ? 'Mỗi người bạn sẽ có một mã mời riêng.' : 'Không có mã phòng: mời thủ công.') : '',
      isHost ? button(roomless() ? 'Mời bạn bè' : 'Mời thủ công', () => this.inviteByHand(), roomless() ? '.gold' : '', 'chat') : '',
      isHost && code ? el('label.opt.inline', {}, el('input', { type: 'checkbox', checked: !!this.public, onchange: (e) => { this.public = e.target.checked; this.publish(JSON.parse(this.game.table())); } }), el('span', {}, 'Hiện trong danh sách phòng công khai')) : '',
      isHost && lonely() && !this.wire.at && !settings.get('meet') ? el('p.dim', {}, 'Trang này hiện chỉ chạy nội bộ trên máy bạn. Chạy server kèm --lan để người trong mạng LAN truy cập, hoặc mời thủ công.') : '');
    const me = t.seats[t.me];
    const go = isHost ? button(this.online ? 'Bắt đầu trận' : 'Vào trận', () => { const why = this.game.table_start(); if (why) this.trouble(why); }, '.gold.big')
      : button(me?.ready ? 'Hủy sẵn sàng' : 'Sẵn sàng', () => this.set('ready', !me.ready, t.me), me?.ready ? '.big' : '.gold.big', me?.ready ? null : 'check');
    if (isHost) go.disabled = !!t.why;
    const leave = () => { const f = () => { this.wire.leave(); this.log = []; this.show(this.online ? 'online' : 'main'); }; this.online && humans > 1 ? this.ask(isHost ? 'Đóng phòng này? Mọi người sẽ bị đưa ra ngoài.' : 'Rời khỏi phòng này?', 'Rời', f) : f(); };
    const page = this.frame(this.online ? 'Bàn chờ' : 'Đấu với máy', [room, el('div.table', {}, el('div', {}, el('div.seats', {}, rows), about, chat), rules)],
      { wide: true, onback: leave, foot: [el('span.why', {}, isHost ? t.why ?? '' : 'Chủ phòng sẽ bắt đầu khi tất cả đã sẵn sàng.'), go] });
    const scroll = $('.body', this.tableBox)?.scrollTop ?? 0;
    this.tableBox.replaceChildren(page);
    $('.body', page).scrollTop = scroll;
    const log = $('.talk .log', page);
    if (log) log.scrollTop = 1e6;
    if (talking) $('.talk input', page).focus();
  }
  palette(anchor, taken, f) {
    this.popup?.remove();
    const b = anchor.getBoundingClientRect();
    this.popup = el('div.palette.plate', { style: { left: `${b.left}px`, top: `${b.bottom + 6}px` } }, this.codex.colors.map((c, i) => el(`button.swatch${taken.has(i) ? '.taken' : ''}`, { title: c.name + (taken.has(i) ? ' (đổi chỗ)' : ''), style: { '--pc': this.colors[i] }, onclick: () => { this.popup.remove(); f(i); } })));
    document.body.append(this.popup);
    setTimeout(() => addEventListener('pointerdown', (e) => { if (!e.target.closest('.palette')) this.popup?.remove(); }, { once: true }));
  }
  /** An example of the chosen ground, not the one that will be played. */
  sample(kind) {
    this.samples ??= new Map();
    let c = this.samples.get(kind);
    if (!c) {
      const px = this.hooks.sample(kind), n = Math.sqrt(px.length / 4), low = el('canvas', { width: n, height: n });
      low.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, px.length), n, n), 0, 0);
      c = el('canvas.sample', { width: 360, height: 360, title: 'Bản đồ minh họa cho địa hình này' });
      const g = c.getContext('2d'), k = 360 / (2 * n);
      g.setTransform(k, k, -k, k, 180, 0);
      g.imageSmoothingQuality = 'high';
      g.drawImage(low, 0, 0);
      this.samples.set(kind, c);
    }
    return c;
  }
  publish(t) {
    const seats = t.seats.filter((s) => s.kind !== 'closed');
    const info = this.public && !t.started ? { name: t.seats[t.host].name, players: seats.filter((s) => s.kind !== 'open').length, seats: seats.length, map: t.map } : null;
    const key = JSON.stringify(info);
    if (key !== this.told) { this.told = key; this.wire.tell(info); }
  }
  link() { return `${(lonely() && this.wire.at) || location.origin + location.pathname}#${this.wire.code}`; }
  async copyLink(b) {
    try { await navigator.clipboard.writeText(this.link()); b.lastChild.textContent = 'Đã chép'; } catch { prompt('Gửi liên kết này cho bạn bè:', this.link()); }
    setTimeout(() => { if (b.isConnected) b.lastChild.textContent = 'Chép liên kết'; }, 1500);
  }
  async inviteByHand() {
    const head = () => el('h2', {}, roomless() ? 'Mời bạn bè' : 'Mời thủ công');
    const d = el('dialog.plate.hand', { onclose: () => d.remove() }, head(), el('p', {}, 'Đang tạo mã mời…'));
    document.body.append(d);
    d.showModal();
    const text = await this.wire.invite();
    const back = el('textarea', { rows: 3, spellcheck: false, placeholder: 'Dán mã phản hồi vào đây', 'aria-label': 'Mã phản hồi' });
    const say = el('p.bad');
    // Nobody else can open a page that only this computer sees, so there the bare text has to do.
    const [what, box] = lonely() ? ['1. Gửi đoạn mã này cho bạn. Họ mở Chơi mạng và dán vào mục mời thủ công.', text]
      : ['1. Gửi liên kết này cho một người bạn. Khi mở game họ sẽ nhận được mã phản hồi để gửi lại.', `${location.origin + location.pathname}#${text}`];
    d.replaceChildren(head(), el('p', {}, what), this.copyBox(box),
      el('p', {}, '2. Dán mã phản hồi mà họ gửi lại.'), back, say,
      el('div.row', {}, button('Đóng', () => d.close()), button('Kết nối', async () => { say.textContent = 'Đang kết nối…'; try { await this.wire.finish(back.value); d.close(); } catch (e) { say.textContent = e.message; } }, '.gold')));
  }
  heard(m) { this.log ??= []; this.log.push(m); if (this.log.length > 60) this.log.shift(); this.draw_table(); }

  // ---------------------------------------------------------- guide, settings, saves

  page_guide(arg) { return this.frame('Cẩm nang', guide(this.codex, arg), { wide: true }); }

  page_settings() {
    this.settingsTab ??= 0;
    const row = (label, node, hint, cls = '', isLabel = false) =>
      el(`${isLabel ? 'label' : 'div'}.opt${cls}`, {}, el('span.opt-lbl', {}, el('b', {}, label), hint ? el('small', {}, hint) : ''), node);
    const choice = (k, list) => select(settings.get(k), list, (v) => settings.set(k, isNaN(+v) ? v : +v));
    const slide = (k, max = 1, min = 0, fmt = (v) => `${Math.round(v * 100)}%`) => {
      const val = Number(settings.get(k));
      const out = el('output.range-val', {}, fmt(val));
      const inp = el('input', {
        type: 'range', min, max, step: 0.05, value: val,
        oninput: () => { const v = +inp.value; out.textContent = fmt(v); settings.set(k, v); },
      });
      return el('div.range-wrap', {}, inp, out);
    };
    const seg = (k, list) => {
      const cur = Number(settings.get(k));
      let bestIdx = 0, bestDiff = Infinity;
      list.forEach(([v], i) => { const d = Math.abs(v - cur); if (d < bestDiff) { bestDiff = d; bestIdx = i; } });
      const wrap = el('div.seg');
      const btns = list.map(([v, text], i) => {
        const b = el('button', {
          type: 'button',
          'aria-pressed': i === bestIdx,
          onclick: () => {
            settings.set(k, v);
            btns.forEach((x, j) => x.setAttribute('aria-pressed', j === i));
          },
        }, text);
        return b;
      });
      wrap.append(...btns);
      return wrap;
    };
    const tick = (k) => {
      const inp = el('input', { type: 'checkbox', checked: !!settings.get(k), onchange: () => settings.set(k, inp.checked) });
      return el('span.switch', {}, inp, el('i'));
    };

    const name = el('input', { value: settings.get('name'), maxlength: 20, placeholder: 'Nhập tên đàn của bạn', onchange: () => settings.set('name', name.value.trim() || settings.get('name')) });
    const canFull = !!(document.fullscreenEnabled && document.documentElement.requestFullscreen);
    const full = canFull ? button(document.fullscreenElement ? 'Thoát toàn màn hình' : 'Toàn màn hình', async () => {
      try {
        document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen();
        full.lastChild.textContent = document.fullscreenElement ? 'Thoát toàn màn hình' : 'Toàn màn hình';
      } catch {}
    }, '', 'full') : '';
    const meet = el('input', { spellcheck: false, value: settings.get('meet'), placeholder: 'example.org hoặc 192.168.1.5:8790', onchange: () => settings.set('meet', meet.value.trim()) });
    const ice = el('textarea', { rows: 2, spellcheck: false, value: settings.get('ice'), placeholder: 'turn:example.org name password', onchange: () => settings.set('ice', ice.value) });

    const panes = [
      ['Đồ họa', () => [
        row('Chất lượng', choice('quality', [[-1, 'Tự động'], [0, 'Thấp'], [1, 'Trung bình'], [2, 'Cao'], [3, 'Tối đa']]), this.hooks.hw?.(), '.stack-mob'),
        row('Độ phân giải', choice('res', [[0, 'Tự động (tối ưu theo máy)'], [1, 'Ưu tiên mượt'], [2, 'Cân bằng & nét'], [3, 'Siêu nét (Native)']]), 'Chỉnh độ nét hiển thị 3D trên màn hình', '.stack-mob'),
        row('Độ nét bề mặt', choice('textures', [[-1, 'Tự động'], [0, 'Đầy đủ (nặng VRAM)'], [1024, 'Nét vừa (1024px)'], [512, 'Nhẹ & nét (512px)'], [256, 'Rất nhẹ (256px)']]), 'Có hiệu lực sau khi tải lại trang', '.stack-mob'),
        row('Ánh sáng', choice('mood', this.codex.moods.map((m, i) => [i, m])), '', '.stack-mob'),
        row('Cỡ giao diện HUD', seg('scale', [[0.8, '80%'], [0.9, '90%'], [1, '100%'], [1.15, '115%'], [1.3, '130%']]), 'Chỉnh cỡ thanh tài nguyên, bản đồ và bảng lệnh trong trận', '.stack-mob'),
        row('Luôn hiện thanh máu', tick('bars'), 'Hiện thanh máu trên mọi đơn vị và công trình', '.tog', true),
        row('Hiện bộ đếm FPS & GPU', tick('fps'), 'Theo dõi độ mượt và thời gian xử lý GPU góc màn hình', '.tog', true),
        row('Hiển thị nhện thật', tick('spiders'), 'Tắt để thay bằng mô hình bọ thân thiện hơn', '.tog', true),
        row('Hiệu chỉnh tự động', button('Đo lại cấu hình máy', () => { this.hooks.recalibrate?.(); this.show('settings'); this.trouble('Đang tự đo lại độ nét tối ưu cho thiết bị…', 'click'); }), 'Xóa hồ sơ tự động cũ để game tự đo lại từ đầu', '.act-row'),
        full ? row('Chế độ màn hình', full, '', '.act-row') : '',
      ]],
      ['Âm thanh', () => [
        row('Hiệu ứng', slide('sound'), 'Tiếng bước chân, chiến đấu, xây dựng và thông báo', '.stack-mob'),
        row('Nhạc nền', slide('music'), 'Âm nhạc thay đổi theo nhịp độ trận đấu', '.stack-mob'),
        row('Âm thanh thiên nhiên', slide('nature'), 'Tiếng gió, suối nước và sàn rừng xung quanh', '.stack-mob'),
      ]],
      ['Điều khiển', () => [
        row('Tên của bạn', name, 'Hiển thị trong bảng điểm và phòng chơi mạng', '.stack-mob'),
        row('Con trỏ chuột', choice('pointer', Object.entries(POINTERS).map(([k, [n]]) => [k, n])), 'Áp dụng khi chơi bằng chuột trên máy tính', '.stack-mob'),
        row('Cỡ con trỏ', choice('pointersize', [[0.75, 'Nhỏ'], [1, 'Bình thường'], [1.5, 'Lớn'], [2, 'Rất lớn']]), 'Không áp dụng với con trỏ mặc định máy tính', '.stack-mob'),
        row('Cuộn khi chạm mép màn hình', tick('edge'), 'Đưa chuột sát viền màn hình để di chuyển góc nhìn', '.tog', true),
        row('Tốc độ cuộn', slide('pace', 2, 0.4, (v) => `${+v.toFixed(2)}×`), 'Tốc độ di chuyển camera bằng phím mũi tên hoặc mép màn hình', '.stack-mob'),
      ]],
      ['Kết nối mạng', () => [
        row('Dùng máy chủ STUN công khai', tick('stun'), 'Cần bật khi chơi qua Internet. Máy chủ chỉ thấy địa chỉ IP để bắt cầu.', '.tog', true),
        row('Máy chủ phòng', meet, 'Nơi tạo mã phòng. Để trống sẽ dùng chính địa chỉ trang này.', '.tall'),
        row('Máy chủ bổ sung (TURN/ICE)', ice, 'Mỗi dòng một máy chủ (dùng khi tường lửa chặn kết nối trực tiếp)', '.tall'),
      ]],
    ];

    const body = el('div.settings-pane');
    const tabBtns = panes.map(([title], i) => el('button', { type: 'button', onclick: () => openTab(i) }, title));
    const tabs = el('div.tabs.settings-tabs', {}, tabBtns);
    const openTab = (i) => {
      this.settingsTab = i;
      tabBtns.forEach((b, k) => b.setAttribute('aria-pressed', k === i));
      body.replaceChildren(...panes[i][1]().filter(Boolean));
    };
    openTab(Math.min(this.settingsTab, panes.length - 1));

    const resetDefaults = () => this.ask(
      'Khôi phục Đồ họa, Âm thanh và Điều khiển về mặc định? (Tên của bạn và cài đặt mạng sẽ được giữ nguyên)',
      'Khôi phục',
      () => {
        const def = {
          quality: -1, res: 0, textures: -1, mood: 0, spiders: true, bars: false, fps: false,
          scale: 1, edge: true, pace: 1, sound: 0.8, music: 0.5, nature: 0.7,
          pointer: 'amber', pointersize: 1,
        };
        for (const [k, v] of Object.entries(def)) settings.set(k, v);
        this.hooks.recalibrate?.();
        this.show('settings');
        this.trouble('Đã khôi phục cài đặt mặc định.', 'click');
      },
    );

    const sheet = this.frame('Cài đặt', [tabs, body], {
      foot: [button('Mặc định', resetDefaults), button('Xong', () => this.back(), '.gold')],
    });
    sheet.classList.add('settings-sheet');
    return sheet;
  }
  page_load() {
    const list = el('div.saves', {}, el('p.dim', {}, 'Đang tìm…'));
    const fill = async () => {
      const all = await saves.list();
      list.replaceChildren(...(all.length ? all.map((s) => el('div.save', {},
        el('button.room', { onclick: async () => { try { this.hooks.load(await saves.get(s.id)); } catch (e) { this.trouble(String(e.message ?? e)); } } }, el('b', {}, s.title), el('span', {}, `${s.map}, đã chơi ${clock(s.time)}`), el('time', {}, new Date(s.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))),
        el('button.btn.round.tiny', { title: 'Xóa', 'aria-label': 'Xóa', onclick: () => this.ask(`Xóa bản lưu "${s.title}"?`, 'Xóa', async () => { await saves.drop(s.id); fill(); }) }, icon('delete')))) : [el('p.dim', {}, 'Chưa có bản lưu nào. Trận đấu với máy tự lưu sau vài phút hoặc khi bạn nhấn Lưu.')]));
    };
    fill();
    return this.frame('Tải trận đã lưu', list);
  }

  // ---------------------------------------------------------- during a match

  page_pause() {
    const on = this.hooks.online(), over = this.hooks.over();
    const leave = () => this.ask(on ? 'Rời trận đấu? Máy sẽ tiếp quản đàn của bạn.' : 'Rời trận đấu? Hãy lưu trước nếu muốn chơi tiếp sau.', 'Rời trận', () => this.hooks.quit());
    return el('section.sheet.plate.small', {}, el('h1', {}, 'INSTAR'), el('nav.stack', {},
      button(this.game.who() < 255 ? 'Quay lại trận' : 'Tiếp tục xem', () => this.hooks.resume(), '.gold'),
      !on && !over ? button('Lưu trận', async () => { await this.hooks.save(); this.trouble('Đã lưu.', 'click'); }) : '',
      button('Cẩm nang', () => this.show('guide')), button('Cài đặt', () => this.show('settings')),
      !over && this.game.who() < 255 ? button('Đầu hàng', () => this.ask('Đầu hàng trận này?', 'Đầu hàng', () => { this.hooks.resume(); this.game.resign(); })) : over ? button('Xem tổng kết', () => this.show('end')) : '',
      button('Rời trận', leave)));
  }

  tribute(to, player, may) {
    const d = el('dialog.plate', { onclose: () => d.remove() }, el('h2', {}, `Gửi cống nạp tới ${player.name}`),
      el('p.dim', {}, may ? 'Sẽ tốn thêm 25% hao hụt vận chuyển.' : 'Cần xây Chợ Trao Đổi trước khi gửi cống nạp.'),
      el('div.gifts', {}, this.codex.res.map((r, i) => el('div', {}, el('span', { html: pic(`r${i}`) }, r), [100, 500].map((n) => { const b = button(String(n), () => this.game.tribute(to, i, n)); b.disabled = !may; return b; })))),
      el('div.row', {}, button('Xong', () => d.close(), '.gold')));
    document.body.append(d);
    d.showModal();
  }

  // ---------------------------------------------------------- the end

  page_end() {
    const r = JSON.parse(this.game.result()), me = r.players[r.me];
    const won = me && r.winner === me.team, done = r.winner != null;
    const title = !me ? 'Trận đấu kết thúc' : won ? 'Chiến thắng' : done || !me.alive ? 'Thất bại' : 'Tạm tính';
    const list = [...r.players].sort((a, b) => b.score - a.score);
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    const best = (f) => Math.max(...r.players.map(f));
    const cols = [
      ['Điểm', (p) => p.score], ['Thu thập', (p) => sum(p.gathered)], ['Đã tạo', (p) => p.made], ['Thiệt hại', (p) => p.lost, true], ['Hạ gục', (p) => p.kills], ['Phá hủy', (p) => p.razed],
      ['Nghiên cứu', (p) => p.techs], ['Thợ cao nhất', (p) => p.peakForagers], ['Quân cao nhất', (p) => p.peakArmy], ['Mở bản đồ', (p) => p.explored, false, '%'],
    ];
    const table = el('table.tally', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Bộ tộc'), cols.map((c) => el('th', {}, c[0])))),
      el('tbody', {}, list.map((p) => el(`tr${p === me ? '.me' : ''}`, { style: { '--pc': this.colors[p.color] } }, el('th', {}, el('i.chip'), p.name, p.won ? el('span.tag', { html: glyph('crown') }) : ''),
        cols.map(([, f, low, unit = '']) => { const v = f(p); return el(!low && v && v === best(f) ? 'td.top' : 'td', {}, v + unit); })))));
    const what = [['Điểm', 0], ['Kiến Thợ', 1], ['Quân đội', 2]];
    const plot = el('div');
    const tabs = el('div.tabs', {}, what.map(([t, i]) => el('button', { onclick: () => draw(i) }, t)));
    const draw = (i) => {
      [...tabs.children].forEach((b, k) => b.setAttribute('aria-pressed', k === i));
      const series = r.players.map((p) => ({ name: p.name, color: this.colors[p.color], me: p === me, values: p.timeline.map((x) => x[i]) }));
      plot.replaceChildren(series.some((s) => s.values.length > 1) ? lines(series, 20, what[i][0]) : el('p.dim', {}, 'Trận đấu quá ngắn để vẽ biểu đồ.'));
    };
    draw(0);
    return el('section.sheet.plate.wide.end', { data: { won: won ? 1 : 0 } }, el('header', {}, el('h1', {}, title), el('p.dim', {}, `${r.map}, ${clock(r.time)}`)),
      el('div.body', {}, el('div.scroll', {}, table), tabs, plot),
      el('footer', {}, button('Tiếp tục xem', () => this.hooks.resume()), button('Về màn hình chính', () => this.hooks.quit(), '.gold')));
  }
}
