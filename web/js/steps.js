// First steps: a few friendly tasks that tick themselves off.

import { el } from './util.js';
import { glyph } from './icons.js';

const STEPS = [
  ['Quan sát xung quanh', 'Đưa chuột ra mép màn hình hoặc dùng phím mũi tên để di chuyển. Lăn chuột để phóng sát tận râu kiến.', (d, m) => m.moved],
  ['Tìm Đại Ổ Kiến', 'Nhấp vào ổ hoặc nhấn phím H.', (d) => d.sel?.icon === 'b0'],
  ['Ấp thêm Kiến Thợ', 'Chọn Đại Ổ Kiến rồi nhấn Q vài lần. Duy trì ấp liên tục vì đây là nguồn sống của cả đàn.', (d) => (d.sel?.queue?.length ?? 0) >= 2 || d.top.foragers >= 9],
  ['Thu thập Mật Hoa', 'Quét chọn nhóm Kiến Thợ rồi chuột phải vào bông hoa rụng.', (d) => d.top.crew[0] >= 3],
  ['Cắt Sợi Cỏ', 'Điều hai hoặc ba Kiến Thợ tới bụi cỏ cao. Sợi Cỏ dùng để dựng hầu hết công trình.', (d) => d.top.crew[1] >= 2],
  ['Xây chỗ trú', 'Chọn một Kiến Thợ, nhấn Q mở mục kinh tế rồi chọn Buồng Ấp. Đặt gần Đại Ổ Kiến.', (d, m) => d.top.have[1] > m.start[1]],
  ['Rút ngắn đường đi', 'Xây Kho Mật ngay cạnh khóm hoa để Kiến Thợ đỡ tốn sức di chuyển.', (d) => d.top.have[2] > 0],
  ['Chiêu mộ quân đội', 'Mở mục quân sự (W), xây Hố Luyện Hàm rồi huấn luyện vài Kiến Cắn.', (d) => d.top.have[6] > 0],
  ['Lột xác', 'Khi đã xây xong hai công trình khác nhau của giai đoạn hiện tại và đủ tài nguyên, chọn Đại Ổ Kiến để lột xác lên Thiếu Trùng.', (d) => d.top.age >= 1],
  ['Tấn công đối thủ', 'Điều quân bằng lệnh Tiến công (nhấn Q rồi chọn điểm đến). San phẳng mọi công trình của kẻ địch.', (d) => d.state.winner != null],
];

export class Steps {
  constructor(root, sound) {
    this.box = el('aside.plate', { id: 'steps' });
    this.box.hidden = true;
    root.append(this.box);
    this.sound = sound;
  }
  begin() { this.n = 0; this.memo = null; this.box.hidden = false; this.draw(); }
  end() { this.box.hidden = true; this.n = null; }
  draw() {
    const [title, text] = STEPS[this.n];
    this.box.replaceChildren(el('p.dim', {}, `Bước đầu: ${this.n + 1} / ${STEPS.length}`), el('h3', {}, title), el('p', {}, text),
      el('div.row', {}, el('button.btn.tiny', { onclick: () => this.next() }, 'Bỏ qua'), el('button.btn.tiny', { onclick: () => this.end() }, 'Tôi tự chơi được')));
  }
  next() { if (++this.n >= STEPS.length) return this.end(); this.at = performance.now(); this.draw(); }
  /** Look at the latest report. */
  watch(d, outline) {
    if (this.n == null || !d.top?.have) return;
    this.memo ??= { start: [...d.top.have], from: [...outline] };
    this.memo.moved ||= Math.abs(outline[0] - this.memo.from[0]) + Math.abs(outline[5] - this.memo.from[5]) > 12;
    if (this.done || !STEPS[this.n][2](d, this.memo)) return;
    this.done = true;
    this.sound('research_done');
    this.box.querySelector('h3').insertAdjacentHTML('afterbegin', glyph('check'));
    this.box.classList.add('done');
    setTimeout(() => { this.done = false; this.box.classList.remove('done'); if (this.n != null) this.next(); }, 1300);
  }
}
