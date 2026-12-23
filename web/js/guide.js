// The field guide: every insect, mound and study, and how to play.

import { el, clock } from './util.js';
import { glyph, pic, emblem } from './icons.js';

const ico = (html) => el('span', { html }).firstChild;
const HOW = [
  ['Mục tiêu', ['Phát triển đàn từ một ổ nhỏ, lột xác qua bốn giai đoạn và là phe cuối cùng còn trụ vững.', 'Nếu phòng chơi cho phép, bạn cũng có thể thắng bằng cách giữ vững Đài Hổ Phách trong 10 phút, hoặc giữ toàn bộ Trái Tim Hổ Phách trong Đền Ánh Sáng đủ 8 phút.']],
  ['Những phút đầu', ['Chọn Đại Ổ Kiến (phím H) và liên tục ấp Kiến Thợ để duy trì kinh tế.', 'Ưu tiên đa số thợ lấy Mật Hoa trước, một ít lấy Sợi Cỏ. Xây Kho Mật sát khóm hoa và Bãi Sợi cạnh bụi cỏ để rút ngắn quãng đường.', 'Mỗi cá thể đều cần chỗ trú. Xây thêm Buồng Ấp trước khi bộ đếm dân số ở trên cùng chuyển đỏ.', 'Lột xác tại Đại Ổ Kiến khi đã có hai công trình khác nhau của giai đoạn hiện tại và đủ tài nguyên. Mỗi giai đoạn mở ra nhà, quân và nghiên cứu mới.']],
  ['Tương khắc quân chủng', ['Bọ Kẹp khắc Bọ cánh cứng. Bọ cánh cứng áp sát nhanh hạ Kiến Phun Axit. Xạ thủ bào mòn bộ binh chậm chạp. Kiến Cắn giá rẻ, phá nhà và trị Mối Phun Keo tốt.', 'Địa thế cao giúp quân đánh xa bắn mạnh hơn. Rêu và cỏ cao chỉ che tầm nhìn.', 'Đơn vị công thành phá tường và ổ rất nhanh nhưng cực yếu khi bị áp sát.', 'Đom Đóm Pháp Sư trị thương đồng minh, mê hoặc kẻ địch và là đơn vị duy nhất mang được Trái Tim Hổ Phách.']],
  ['Điều khiển quân', ['Chuột trái: chọn đơn vị. Kéo khung chọn nhiều con, nhấp đúp chọn tất cả cùng loại, giữ Shift để chọn thêm.', 'Chuột phải: thực hiện thao tác thông minh (di chuyển, thu thập, tấn công, xây, vào ổ, chữa trị).', 'Giữ Shift khi ra lệnh để xếp hàng đợi. Ctrl + số để tạo nhóm, nhấn số để gọi nhóm, nhấn hai lần để đưa góc nhìn tới nhóm.', 'Chữ cái trên ô lục giác là phím tắt sắp xếp giống bàn phím. Esc để quay lại một bước.']],
  ['Góc nhìn & phím tắt', ['Dùng phím mũi tên hoặc đưa chuột ra mép màn hình để cuộn. Giữ nút giữa chuột để kéo bản đồ.', 'Lăn chuột để phóng to cận cảnh. Alt + nút giữa để xoay góc nhìn, Backspace để xoay thẳng lại.', 'Phím chấm (.) tìm Kiến Thợ rảnh, phím phẩy (,) tìm lính rảnh (giữ Shift chọn hết, Ctrl + , chọn cả quân). Space nhảy tới chỗ báo động gần nhất.', 'Phím P tạm dừng, +/- chỉnh tốc độ khi đấu máy. F10 mở menu, Enter mở khung chat.']],
];

export function guide(codex, start) {
  const list = el('div.index'), page = el('article');
  const name = (id) => codex.buildings[id].name;
  const cost = (c) => el('div.cost', { html: c.map((n, i) => (n ? `<span>${pic(`r${i}`)}${n}</span>` : '')).join('') });
  const stat = (i, label, v) => el('li', { title: label }, ico(glyph(i)), el('span', {}, label), el('b', {}, v));
  const tabs = {
    'Bộ tộc': () => codex.factions.map((f) => [emblem(f.id), f.name, () => [
      el('div.hero', { html: emblem(f.id) }), el('h2', {}, f.name, el('i', {}, f.people)), el('p', {}, f.blurb), el('ul.perks', {}, f.perks.map((p) => el('li', {}, p))),
      el('h3', {}, 'Đơn vị tinh nhuệ'), line('u', codex.units[f.unique]), el('h3', {}, 'Nghiên cứu bí truyền'), line('t', codex.techs[f.tech])]]),
    'Côn trùng': () => codex.units.map((u) => [pic(`u${u.id}`), u.name, () => [
      el('div.hero', { html: pic(`u${u.id}`) }), el('h2', {}, u.name, el('i', {}, u.class)), el('p', {}, u.desc), u.cost.some(Boolean) ? cost(u.cost) : '',
      el('ul.stats', {}, stat('hp', 'Máu', u.hp), u.attack ? stat('attack', 'Tấn công', u.attack) : '', stat('armor', 'Giáp cận chiến / bắn', u.armor.join(' / ')), u.range > 1 ? stat('range', 'Tầm đánh', +u.range.toFixed(1)) : '', stat('speed', 'Ô / giây', u.speed.toFixed(1)), u.at != null ? stat('clock', 'Thời gian ấp', clock(u.time)) : ''),
      u.at != null ? el('p.dim', {}, `Từ ${name(u.at)}, giai đoạn ${codex.ages[u.age]}.`) : el('p.dim', {}, 'Xuất hiện ngoài tự nhiên.'),
      u.tiers.length ? el('p', {}, `Tiến hóa thành: ${u.tiers.join(' → ')}.`) : '']]),
    'Công trình': () => codex.buildings.map((b) => [pic(`b${b.id}`), b.name, () => [
      el('div.hero', { html: pic(`b${b.id}`) }), el('h2', {}, b.name), el('p', {}, b.desc), cost(b.cost),
      el('ul.stats', {}, stat('hp', 'Độ bền', b.hp), stat('clock', '1 Kiến Thợ xây mất', clock(b.time)), stat('box', 'Kích thước', b.size.join(' × '))),
      el('p.dim', {}, `Giai đoạn ${codex.ages[b.age]}${b.needs != null ? `, sau khi có ${name(b.needs)}` : ''}.`),
      ...group('Huấn luyện', codex.units.filter((u) => u.at === b.id).map((u) => line('u', u))), ...group('Nghiên cứu', codex.techs.filter((t) => t.at === b.id).map((t) => line('t', t)))]]),
    'Nghiên cứu': () => codex.techs.map((t) => [pic(`t${t.id}`), t.name, () => [
      el('div.hero', { html: pic(`t${t.id}`) }), el('h2', {}, t.name), el('p', {}, t.desc), cost(t.cost), el('ul.stats', {}, stat('clock', 'Thời gian', clock(t.time))),
      el('p.dim', {}, `Tại ${name(t.at)}, giai đoạn ${codex.ages[t.age]}${t.needs != null ? `, sau ${codex.techs[t.needs].name}` : ''}${t.faction != null ? `. Chỉ dành cho ${codex.factions[t.faction].name}` : ''}.`)]]),
    'Cách chơi': () => HOW.map(([h, ps], i) => [glyph(['crown', 'home', 'attack', 'rally', 'eye'][i]), h, () => [el('h2', {}, h), ...ps.map((p) => el('p', {}, p))]]),
  };
  const line = (k, x) => el('button.line', { onclick: () => open(k === 'u' ? 'Côn trùng' : 'Nghiên cứu', codex[k === 'u' ? 'units' : 'techs'].indexOf(x)) }, ico(pic(k + x.id)), el('b', {}, x.name), el('span', {}, x.desc));
  const group = (title, rows) => (rows.length ? [el('h3', {}, title), ...rows] : []);
  const bar = el('div.tabs', {}, Object.keys(tabs).map((t) => el('button', { onclick: () => open(t, 0) }, t)));
  function open(tab, n) {
    [...bar.children].forEach((b) => b.setAttribute('aria-pressed', b.textContent === tab));
    const items = tabs[tab]();
    list.replaceChildren(...items.map(([i, t, f], k) => el('button', { onclick: () => choose(k), 'aria-pressed': k === n }, ico(i), el('span', {}, t))));
    const choose = (k) => { [...list.children].forEach((b, j) => b.setAttribute('aria-pressed', j === k)); page.replaceChildren(...items[k][2]().filter(Boolean)); page.scrollTop = 0; };
    choose(n);
    list.children[n]?.scrollIntoView({ block: 'nearest' });
  }
  open(start ?? 'Cách chơi', start ? 0 : 1);
  return [bar, el('div.guide', {}, list, page)];
}
