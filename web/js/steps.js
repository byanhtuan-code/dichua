// Bước đầu: hướng dẫn trực quan với mũi tên vàng hổ phách chỉ đúng từng mục trên cả mobile và PC.

import { $, el } from './util.js';
import { glyph } from './icons.js';

const touch = () => matchMedia('(pointer: coarse)').matches || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const isPlacing = (d) => Boolean(d.state?.hint) && d.state?.cursor === 'build';
const isAttacking = (d) => Boolean(d.state?.hint) && d.state?.cursor === 'attack';
const pickWorker = (d, label, stepTip) => (d.top?.idle ?? 0) > 0
  ? { sel: '#mapbox [data-act="idle"]', label, tip: stepTip }
  : { sel: null, tip: 'Không còn Kiến Thợ rảnh: hãy chạm trực tiếp vào 1 Kiến Thợ đang làm việc trên bản đồ.' };
const hasForager = (d) => d.sel?.icon === 'u0' || d.sel?.many?.some((x) => x[1] === 0);
const orderModeOn = (root) => $('#mob-pad', root)?.dataset.tool === 'order';
const cardSlot = (d, act) => {
  const it = d.card?.find((c) => c.act === act);
  return it ? `#card .cell[data-slot="${it.slot}"]` : null;
};

const STEPS = [
  {
    title: 'Quan sát sàn rừng',
    text: () => touch()
      ? 'Kéo 1 ngón trên bản đồ để di chuyển góc nhìn. Dùng 2 ngón chụm hoặc mở để phóng to, thu nhỏ.'
      : 'Đưa chuột ra mép màn hình, dùng phím mũi tên hoặc giữ nút giữa để di chuyển. Lăn chuột để phóng to.',
    done: (d, m) => m.moved,
    guide: () => ({
      sel: null,
      tip: touch() ? 'Hãy thử kéo 1 ngón tay trên màn hình bản đồ để nhìn quanh ổ kiến.' : 'Di chuyển bản đồ một đoạn nhỏ để hoàn thành bước này.',
    }),
  },
  {
    title: 'Tìm Đại Ổ Kiến',
    text: () => touch()
      ? 'Đại Ổ Kiến là trung tâm của cả đàn. Chạm vào nút ngôi nhà trên góc bản đồ mini để chọn nhanh.'
      : 'Đại Ổ Kiến là trung tâm của cả đàn. Nhấn nút Đại Ổ Kiến bên bản đồ hoặc nhấn phím H.',
    done: (d) => d.sel?.icon === 'b0',
    guide: () => ({ sel: '#mapbox [data-act="home"]', label: 'Chọn Đại Ổ Kiến', tip: 'Nhấn vào biểu tượng ngôi nhà để chọn Đại Ổ Kiến.' }),
  },
  {
    title: 'Ấp thêm Kiến Thợ',
    text: () => touch()
      ? 'Chọn Đại Ổ Kiến rồi chạm 2–3 lần vào ô Kiến Thợ ở bảng lệnh góc dưới phải để xếp hàng ấp.'
      : 'Chọn Đại Ổ Kiến rồi nhấn ô Kiến Thợ (phím Q) 2–3 lần liên tiếp.',
    done: (d) => (d.sel?.queue?.length ?? 0) >= 2 || (d.top?.foragers ?? 0) >= 9,
    guide: (d) => {
      const slot = cardSlot(d, 'train:0');
      if (d.sel?.icon === 'b0' && slot) return { sel: slot, label: 'Ấp Kiến Thợ (2–3 lần)', tip: 'Bước 2/2: Chạm 2–3 lần vào ô Kiến Thợ.' };
      return { sel: '#mapbox [data-act="home"]', label: 'Chọn Đại Ổ Kiến', tip: 'Bước 1/2: Chọn lại Đại Ổ Kiến trước.' };
    },
  },
  {
    title: 'Thu thập Mật Hoa',
    text: () => touch()
      ? 'Chọn Kiến Thợ rảnh, bật nút Lệnh bên mép phải rồi chạm vào bông hoa rụng màu sáng gần ổ để lấy Mật Hoa.'
      : 'Chọn nhóm Kiến Thợ (hoặc bấm nút thợ rảnh) rồi chuột phải vào bông hoa rụng gần ổ.',
    done: (d) => (d.top?.crew?.[0] ?? 0) >= 3,
    guide: (d, root) => {
      const have = d.top?.crew?.[0] ?? 0;
      if (!hasForager(d)) return pickWorker(d, `Chọn Kiến Thợ (${have}/3)`, 'Bước 1/3: Chạm nút thợ rảnh để chọn Kiến Thợ.');
      if (touch() && !orderModeOn(root)) return { sel: '#mob-pad [data-mob="order"]', label: 'Bật nút Lệnh', tip: 'Bước 2/3: Bật chế độ Lệnh để chạm không bị mất chọn quân.' };
      return { sel: null, tip: touch() ? `Bước 3/3: Chạm vào bông hoa rụng sáng màu gần ổ (${have}/3 thợ).` : `Chuột phải vào bông hoa rụng gần ổ (${have}/3 thợ).` };
    },
  },
  {
    title: 'Cắt Sợi Cỏ',
    text: () => touch()
      ? 'Sợi Cỏ dùng để dựng công trình. Chọn Kiến Thợ rảnh, giữ bật nút Lệnh rồi chạm vào bụi cỏ cao xung quanh.'
      : 'Sợi Cỏ dùng để dựng hầu hết công trình. Chọn 2–3 Kiến Thợ rồi chuột phải vào bụi cỏ cao.',
    done: (d) => (d.top?.crew?.[1] ?? 0) >= 2,
    guide: (d, root) => {
      const have = d.top?.crew?.[1] ?? 0;
      if (!hasForager(d)) return pickWorker(d, `Chọn Kiến Thợ (${have}/2)`, 'Bước 1/2: Chọn Kiến Thợ đang rảnh.');
      if (touch() && !orderModeOn(root)) return { sel: '#mob-pad [data-mob="order"]', label: 'Bật nút Lệnh', tip: 'Bật nút Lệnh để chạm vào bụi cỏ chính xác hơn.' };
      return { sel: null, tip: touch() ? `Chạm vào bụi cỏ cao gần ổ để cắt Sợi Cỏ (${have}/2 thợ).` : `Chuột phải vào bụi cỏ cao gần ổ (${have}/2 thợ).` };
    },
  },
  {
    title: 'Xây Buồng Ấp tăng chỗ trú',
    text: () => 'Chọn Kiến Thợ → mở mục Xây: Kinh tế → chọn Buồng Ấp rồi đặt trên khoảng đất trống gần Đại Ổ Kiến.',
    done: (d, m) => (d.top?.have?.[1] ?? 0) > (m.start[1] ?? 0),
    guide: (d) => {
      if (isPlacing(d)) {
        return touch()
          ? { sel: '#mob-action [data-mobact="place"]', label: 'Căn xanh rồi bấm Đặt', tip: 'Bước 4/4: Kéo map cho bóng nhà sáng xanh rồi bấm Đặt tại đây (hoặc chạm đất).' }
          : { sel: null, tip: 'Bước 4/4: Nhấp vào khoảng đất sáng màu xanh gần ổ để đặt Buồng Ấp.' };
      }
      const b = cardSlot(d, 'build:1');
      if (b) return { sel: b, label: 'Chọn Buồng Ấp', tip: 'Bước 3/4: Chọn công trình Buồng Ấp.' };
      const p0 = cardSlot(d, 'page:0');
      if (p0) return { sel: p0, label: 'Mở Xây: Kinh tế', tip: 'Bước 2/4: Mở bảng công trình Kinh tế.' };
      return pickWorker(d, 'Chọn Kiến Thợ', 'Bước 1/4: Chọn một Kiến Thợ trước.');
    },
  },
  {
    title: 'Xây Kho Mật cạnh hoa',
    text: () => 'Xây Kho Mật ngay sát khóm hoa giúp Kiến Thợ nộp Mật Hoa nhanh hơn nhiều, đồng thời mở khóa Vườn Nấm.',
    done: (d) => (d.top?.have?.[2] ?? 0) > 0,
    guide: (d) => {
      if (isPlacing(d)) {
        return touch()
          ? { sel: '#mob-action [data-mobact="place"]', label: 'Đặt sát khóm hoa', tip: 'Bước 4/4: Căn bóng xanh sát khóm hoa rồi bấm Đặt tại đây.' }
          : { sel: null, tip: 'Bước 4/4: Đặt Kho Mật ngay sát khóm hoa để rút ngắn quãng đường.' };
      }
      const b = cardSlot(d, 'build:2');
      if (b) return { sel: b, label: 'Chọn Kho Mật', tip: 'Bước 3/4: Chọn Kho Mật.' };
      const p0 = cardSlot(d, 'page:0');
      if (p0) return { sel: p0, label: 'Mở Xây: Kinh tế', tip: 'Bước 2/4: Mở bảng công trình Kinh tế.' };
      return { sel: '#mapbox [data-act="idle"]', label: 'Chọn Kiến Thợ', tip: 'Bước 1/4: Chọn một Kiến Thợ.' };
    },
  },
  {
    title: 'Xây Hố Luyện Hàm chiêu quân',
    text: () => 'Mở mục Xây: Quân sự để dựng Hố Luyện Hàm. Xây xong bạn có thể huấn luyện Kiến Cắn bảo vệ đàn.',
    done: (d) => (d.top?.have?.[6] ?? 0) > 0,
    guide: (d) => {
      if (isPlacing(d)) {
        return touch()
          ? { sel: '#mob-action [data-mobact="place"]', label: 'Bấm Đặt tại đây', tip: 'Bước 4/4: Căn vị trí hướng ra ngoài căn cứ rồi bấm Đặt.' }
          : { sel: null, tip: 'Bước 4/4: Đặt Hố Luyện Hàm ở phía hướng ra ngoài căn cứ.' };
      }
      const b = cardSlot(d, 'build:6');
      if (b) return { sel: b, label: 'Chọn Hố Luyện Hàm', tip: 'Bước 3/4: Chọn Hố Luyện Hàm.' };
      const p1 = cardSlot(d, 'page:1');
      if (p1) return { sel: p1, label: 'Mở Xây: Quân sự', tip: 'Bước 2/4: Mở bảng công trình Quân sự.' };
      return { sel: '#mapbox [data-act="idle"]', label: 'Chọn Kiến Thợ', tip: 'Bước 1/4: Chọn một Kiến Thợ.' };
    },
  },
  {
    title: 'Lột xác lên Thiếu Trùng',
    text: () => 'Khi đã dựng xong 2 công trình khác nhau của giai đoạn này (vd: Kho Mật và Hố Luyện Hàm) cùng 500 Mật Hoa, chọn Đại Ổ Kiến để lột xác.',
    done: (d) => (d.top?.age ?? 0) >= 1,
    guide: (d) => {
      if ((d.top?.ready ?? 0) < 2) return { sel: null, tip: `Chờ xây xong 2 loại công trình khác nhau (${d.top?.ready ?? 0}/2), vd: Kho Mật và Hố Luyện Hàm.` };
      const t0 = cardSlot(d, 'tech:0');
      if (t0) return { sel: t0, label: 'Lột xác: Thiếu Trùng', tip: 'Bấm Lột xác để lên giai đoạn II và mở khóa quân mới.' };
      return { sel: '#mapbox [data-act="home"]', label: 'Chọn Đại Ổ Kiến', tip: 'Chọn Đại Ổ Kiến để mở lệnh Lột xác.' };
    },
  },
  {
    title: 'Xuất kích tiêu diệt đối thủ',
    text: () => touch()
      ? 'Bấm nút Quân bên mép phải (hoặc nút Quét) để gom quân chiến đấu, bật lệnh Tiến công rồi chạm hướng căn cứ địch.'
      : 'Chọn đội quân của bạn, bật lệnh Tiến công rồi chọn hướng căn cứ địch trên bản đồ để san phẳng toàn bộ công trình đối phương.',
    done: (d) => d.state?.winner != null,
    guide: (d) => {
      if (isAttacking(d)) return { sel: '#mapbox', label: 'Chọn hướng địch', tip: 'Chạm vào vùng tối trên bản đồ để điều quân tiến công.' };
      const am = cardSlot(d, 'amove');
      if (am) return { sel: am, label: 'Lệnh Tiến công', tip: 'Bấm Tiến công để quân tự đánh mọi kẻ địch gặp trên đường.' };
      if ((d.top?.army ?? 0) > 0) {
        return touch()
          ? { sel: '#mob-pad [data-mob="army"]', label: 'Chọn quân trên màn', tip: 'Bấm nút Quân để chọn nhanh toàn bộ quân chiến đấu trong khung hình.' }
          : { sel: '#mapbox [data-act="army"]', label: 'Chọn quân rảnh', tip: 'Bấm nút này để chọn nhanh lính đang rảnh.' };
      }
      return { sel: null, tip: 'Chọn Hố Luyện Hàm để huấn luyện thêm Kiến Cắn rồi xuất kích.' };
    },
  },
];

const ARROW_SVG = `<svg class="tut-svg" viewBox="0 0 64 64" aria-hidden="true">
  <defs>
    <linearGradient id="tutGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff4c4"/>
      <stop offset="48%" stop-color="#ffbe4f"/>
      <stop offset="100%" stop-color="#c96e14"/>
    </linearGradient>
    <linearGradient id="tutEdge" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff9df"/>
      <stop offset="100%" stop-color="#ffe08c" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <path d="M32 60 L10 34 H23 V10 C23 6.5 25.5 4 29 4 H35 C38.5 4 41 6.5 41 10 V34 H54 Z" fill="url(#tutGold)" stroke="#1b0d03" stroke-width="4" stroke-linejoin="round"/>
  <path d="M32 54 L16 36 H26 V10 H38 V36 H48 Z" fill="url(#tutEdge)" opacity="0.55"/>
  <circle cx="32" cy="18" r="2.6" fill="#fff7da" opacity="0.9"/>
</svg>`;

export class Steps {
  constructor(root, sound) {
    this.root = root;
    this.sound = sound;
    this.collapsed = false;
    this.lastPosAt = 0;
    this.box = el('aside.plate', { id: 'steps', hidden: true });
    this.ring = el('div', { id: 'tut-ring', hidden: true });
    this.arrow = el('div', { id: 'tut-arrow', hidden: true },
      el('div.tut-bob', { html: ARROW_SVG }),
      el('span.tut-tag.plate'));
    this.tag = $('.tut-tag', this.arrow);
    root.append(this.box, this.ring, this.arrow);
    this.onResize = () => this.n != null && this.position(true);
  }

  begin() {
    clearTimeout(this.timer);
    this.n = 0;
    this.done = false;
    this.collapsed = false;
    this.memo = null;
    this.lastGuide = '';
    this.curTarget = null;
    this.curLabel = '';
    this.box.hidden = false;
    this.box.classList.remove('mini', 'done');
    addEventListener('resize', this.onResize);
    this.draw();
  }

  end() {
    clearTimeout(this.timer);
    this.n = null;
    this.done = false;
    this.box.hidden = true;
    this.hidePointer();
    removeEventListener('resize', this.onResize);
  }

  hidePointer() {
    this.ring.hidden = true;
    this.arrow.hidden = true;
    this.curTarget = null;
  }

  toggleCollapse() {
    this.collapsed = !this.collapsed;
    this.box.classList.toggle('mini', this.collapsed);
    const btn = $('.step-fold', this.box);
    if (btn) btn.textContent = this.collapsed ? 'Mở ▾' : 'Thu gọn ▴';
  }

  draw(subTip = '') {
    const step = STEPS[this.n];
    const pct = Math.round(((this.n + 1) / STEPS.length) * 100);
    this.box.classList.toggle('mini', this.collapsed);
    this.box.replaceChildren(
      el('div.step-head', {},
        el('p.dim', {}, `Bước ${this.n + 1}/${STEPS.length}`),
        el('div.step-bar', {}, el('i', { style: { width: `${pct}%` } })),
        el('button.step-fold', { type: 'button', onclick: () => this.toggleCollapse() }, this.collapsed ? 'Mở ▾' : 'Thu gọn ▴')),
      el('h3', {}, step.title),
      el('div.step-body', {},
        el('p', {}, step.text()),
        el('p.step-sub', { hidden: !subTip }, subTip),
        el('div.row', {},
          el('button.btn.tiny', { type: 'button', onclick: () => this.next() }, 'Bỏ qua'),
          el('button.btn.tiny', { type: 'button', onclick: () => this.end() }, 'Tắt hướng dẫn'))),
    );
  }

  next() {
    clearTimeout(this.timer);
    this.done = false;
    this.box.classList.remove('done');
    if (this.n == null) return;
    if (++this.n >= STEPS.length) return this.end();
    this.lastGuide = '';
    this.hidePointer();
    this.draw();
  }

  resolveTarget(sel, label) {
    if (!sel) return null;
    let node = $(sel, this.root);
    if ((!node || node.getBoundingClientRect().width < 4) && sel.startsWith('#mapbox')) {
      const tog = $('[data-toggle="map"]', this.root);
      if (tog && tog.getBoundingClientRect().width > 4) {
        return { node: tog, label: 'Mở bản đồ mini' };
      }
    }
    if (!node || node.getBoundingClientRect().width < 4) return null;
    return { node, label: label || '' };
  }

  position(force = false) {
    const now = performance.now();
    if (!force && now - this.lastPosAt < 220) return;
    this.lastPosAt = now;
    if (!this.curTarget) return this.hidePointer();
    const res = this.resolveTarget(this.curTarget, this.curLabel);
    if (!res) return this.hidePointer();
    const { node, label } = res;
    const r = node.getBoundingClientRect();
    const pad = 4;
    this.ring.hidden = false;
    this.ring.style.left = `${r.left - pad}px`;
    this.ring.style.top = `${r.top - pad}px`;
    this.ring.style.width = `${r.width + pad * 2}px`;
    this.ring.style.height = `${r.height + pad * 2}px`;
    this.ring.classList.toggle('hex', node.classList.contains('cell') || node.classList.contains('hexb') || node.parentElement?.id === 'tools' || node.parentElement?.id === 'mob-pad');

    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dir = 'down';
    let x = cx, y = r.top - 8;

    if (node.parentElement?.id === 'mob-pad' && r.left > innerWidth * 0.6) {
      dir = 'right';
      x = r.left - 8;
      y = cy;
    } else if (r.top < 115) {
      if (r.left > innerWidth * 0.65 && r.top > 50) { dir = 'right'; x = r.left - 8; y = cy; }
      else { dir = 'up'; x = cx; y = r.bottom + 8; }
    } else {
      dir = 'down';
      x = Math.max(26, Math.min(innerWidth - 26, cx));
      y = r.top - 8;
    }

    this.arrow.hidden = false;
    this.arrow.dataset.dir = dir;
    this.arrow.style.left = `${x}px`;
    this.arrow.style.top = `${y}px`;
    this.tag.textContent = label;
    this.tag.hidden = !label;

    // Kep nhan chu vao trong man hinh de khong bao gio bi cat o mep dien thoai
    this.tag.style.setProperty('--tag-shift', '0px');
    if (label && (dir === 'down' || dir === 'up')) {
      const tr = this.tag.getBoundingClientRect();
      let shift = 0;
      if (tr.left < 10) shift = 10 - tr.left;
      else if (tr.right > innerWidth - 10) shift = (innerWidth - 10) - tr.right;
      if (shift) this.tag.style.setProperty('--tag-shift', `${Math.round(shift)}px`);
    }
  }

  watch(d, outline) {
    if (this.n == null || !d.top?.have) return;
    this.memo ??= { start: [...d.top.have], from: [...outline] };
    this.memo.moved ||= Math.abs(outline[0] - this.memo.from[0]) + Math.abs(outline[5] - this.memo.from[5]) > 12;

    const step = STEPS[this.n];
    if (!this.done) {
      const g = step.guide?.(d, this.root) ?? { sel: null, tip: '' };
      const key = `${this.n}|${g.sel ?? ''}|${g.label ?? ''}|${g.tip ?? ''}`;
      const changed = key !== this.lastGuide;
      if (changed) {
        this.lastGuide = key;
        const sub = $('.step-sub', this.box);
        if (sub) { sub.textContent = g.tip || ''; sub.hidden = !g.tip; }
        this.curTarget = g.sel;
        this.curLabel = g.label || '';
      }
      this.position(changed);
    }

    if (this.done || !step.done(d, this.memo)) return;
    this.done = true;
    this.hidePointer();
    this.sound('research_done');
    this.box.querySelector('h3')?.insertAdjacentHTML('afterbegin', glyph('check'));
    this.box.classList.add('done');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.n != null) this.next();
    }, 1250);
  }
}