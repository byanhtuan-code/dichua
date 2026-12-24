// Bước đầu: danh sách từng việc nhỏ, tự đánh dấu hoàn thành, phát sáng nút mục tiêu + mũi tên vàng hổ phách.
// Đối thủ máy tạm ngủ yên cho tới bước cuối cùng.

import { $, el } from './util.js';
import { glyph } from './icons.js';

const MOUND = 0, CELL = 1, NECTARY = 2, PIT = 6, FORAGER = 0, BITER = 1;

const touch = () => matchMedia('(pointer: coarse)').matches || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const only = (d, icon) => d.sel?.icon === icon;
const picked = (d, unit) => only(d, `u${unit}`) || !!d.sel?.many?.some((u) => u[1] === unit);
const selCount = (d) => d.sel?.count ?? (d.sel ? 1 : 0);
const queued = (d, unit) => d.sel?.queue?.filter((q) => q.i === `u${unit}`).length ?? 0;
const moulting = (d) => d.top.moult != null || d.top.age >= 1;
const who = (d) => JSON.stringify(d.sel?.many?.map((u) => u[0]) ?? d.sel?.icon);
const orderModeOn = (root) => $('#mob-pad', root)?.dataset.tool === 'order';
const isPlacing = (d) => Boolean(d.state?.hint) && d.state?.cursor === 'build';
const cardItem = (d, act) => d.card?.find((c) => c.act === act) ?? null;

const homeTask = () => [
  touch()
    ? 'Chạm vào <b>Đại Ổ Kiến</b> (hoặc bấm nút <b>ngôi nhà</b> phát sáng góc dưới trái).'
    : 'Nhấp vào <b>Đại Ổ Kiến</b> hoặc bấm nút <b>ngôi nhà</b> phát sáng góc dưới trái (<kbd>H</kbd>).',
  (d) => only(d, 'b0'),
  'home',
  'Chọn Đại Ổ Kiến',
];

const workerTask = (doneFn) => [
  touch()
    ? 'Chọn 1 <b>Kiến Thợ</b> (chạm nút <b>zz</b> góc dưới trái hoặc chạm thẳng vào kiến).'
    : 'Nhấp chọn 1 <b>Kiến Thợ</b> (hoặc bấm nút <b>zz</b> chọn thợ rảnh).',
  doneFn,
  (d) => ((d.top?.idle ?? 0) > 0 ? 'idle' : null),
  'Chọn Kiến Thợ',
];

const buildTasks = (kind, name, page, wherePc, whereMob) => {
  const placed = (d, m) => (d.top.begun?.[kind] ?? 0) > 0 || (d.top.have?.[kind] ?? 0) > (m.have[kind] ?? 0);
  const cell = (d) => d.card?.some((c) => c.act === `build:${kind}`);
  const aim = (d) => isPlacing(d);
  return [
    workerTask((d, m) => placed(d, m) || picked(d, FORAGER)),
    [
      touch()
        ? `Bấm ô phát sáng <b>Xây: ${page ? 'Quân sự' : 'Kinh tế'}</b> ở góc dưới phải.`
        : `Bấm ô phát sáng <kbd>${page ? 'W' : 'Q'}</kbd> góc dưới phải: <b>Xây: ${page ? 'Quân sự' : 'Kinh tế'}</b>.`,
      (d, m) => placed(d, m) || cell(d) || aim(d),
      `page:${page}`,
      page ? 'Mở Xây: Quân sự' : 'Mở Xây: Kinh tế',
    ],
    [
      `Chọn ô <b>${name}</b> đang phát sáng (nếu đang mờ đỏ là chờ thợ nộp thêm Sợi Cỏ).`,
      (d, m) => placed(d, m) || aim(d),
      (d) => (cardItem(d, `build:${kind}`)?.ok ? `build:${kind}` : null),
      `Chọn ${name}`,
    ],
    [
      touch() ? whereMob : wherePc,
      placed,
      () => (touch() ? '#mob-action [data-mobact="place"]' : null),
      'Căn xanh rồi bấm Đặt',
    ],
    [
      touch()
        ? 'Chờ Kiến Thợ xây xong. Có thể chọn thêm thợ, bật <b>Lệnh</b> rồi chạm vào móng để xây nhanh hơn.'
        : 'Chờ xây xong. Muốn nhanh hơn: chọn thêm Kiến Thợ rồi chuột phải vào móng đang xây.',
      (d, m) => (d.top.have?.[kind] ?? 0) > (m.have[kind] ?? 0),
    ],
  ];
};

const STEPS = [
  {
    title: 'Quan sát sàn rừng',
    why: 'Cứ thong thả: đối thủ máy đang ngủ yên cho tới khi bạn học xong.',
    show: 'home',
    todo: () => [
      [touch() ? 'Kéo <b>1 ngón tay</b> trên bản đồ để di chuyển góc nhìn.' : 'Đưa chuột ra <b>mép màn hình</b> hoặc nhấn <b>phím mũi tên</b> để di chuyển.', (d, m) => m.moved],
      [touch() ? 'Dùng <b>2 ngón tay</b> chụm hoặc mở để phóng to, thu nhỏ.' : 'Lăn <b>con lăn chuột</b> để phóng to hoặc thu nhỏ.', (d, m) => m.zoomed],
    ],
  },
  {
    title: 'Ấp 3 Kiến Thợ',
    why: 'Kiến Thợ là nền móng kinh tế: thu thập mọi tài nguyên và xây dựng ổ.',
    show: 'home',
    count: (d, m) => [m.hatched, 3],
    todo: () => {
      const h = homeTask();
      return [
        [h[0], (d, m) => m.hatched >= 3 || h[1](d), h[2], h[3]],
        [
          touch() ? 'Chạm vào ô <b>Kiến Thợ</b> phát sáng góc dưới phải <b>3 lần</b>.' : 'Bấm ô <kbd>Q</kbd> (<b>Kiến Thợ</b>) góc dưới phải <b>3 lần</b>.',
          (d, m) => m.hatched >= 3,
          (d) => (cardItem(d, 'train:0')?.ok ? 'train:0' : null),
          'Ấp Kiến Thợ (3 lần)',
        ],
      ];
    },
  },
  {
    title: 'Thu thập Mật Hoa',
    why: 'Mật Hoa nuôi sống toàn đàn và dùng để ấp quân mới.',
    show: 'blossom',
    count: (d) => [d.top.crew[0], 3],
    todo: () => touch()
      ? [
          ['Bấm nút <b>Quét</b> bên mép phải rồi kéo khung chọn nhóm <b>Kiến Thợ</b> (hoặc bấm <b>zz</b>).', (d) => d.top.crew[0] >= 3 || picked(d, FORAGER), (d) => ((d.top?.idle ?? 0) > 0 ? 'idle' : '#mob-pad [data-mob="box"]'), 'Chọn Kiến Thợ'],
          ['Bật nút <b>Lệnh</b> bên mép phải để chạm không bị mất chọn quân.', (d, _m, root) => d.top.crew[0] >= 3 || orderModeOn(root), '#mob-pad [data-mob="order"]', 'Bật nút Lệnh'],
          ['Chạm vào <b>bông hoa rụng</b> lớn gần ổ (cần 3 Kiến Thợ cùng làm). Bấm "Chỉ vị trí" nếu chưa thấy.', (d) => d.top.crew[0] >= 3],
        ]
      : [
          ['Giữ <b>chuột trái</b> kéo khung chọn nhóm <b>Kiến Thợ</b>.', (d) => d.top.crew[0] >= 3 || picked(d, FORAGER)],
          ['<b>Chuột phải</b> vào <b>bông hoa rụng</b> lớn gần ổ để 3 Kiến Thợ cùng thu thập.', (d) => d.top.crew[0] >= 3],
        ],
  },
  {
    title: 'Cắt Sợi Cỏ',
    why: 'Hầu hết công trình đều cần Sợi Cỏ để dựng.',
    show: 'grass',
    todo: () => touch()
      ? [
          ['Bấm nút <b>zz</b> phát sáng cạnh bản đồ để chọn 1 Kiến Thợ đang rảnh.', (d, m) => d.top.crew[1] >= 1 || (picked(d, FORAGER) && who(d) !== m.who), (d) => ((d.top?.idle ?? 0) > 0 ? 'idle' : null), 'Chọn thợ rảnh'],
          ['Bật nút <b>Lệnh</b> rồi chạm vào <b>bụi cỏ cao</b> gần ổ (1 thợ là đủ lúc này).', (d) => d.top.crew[1] >= 1, (_d, _m, root) => (orderModeOn(root) ? null : '#mob-pad [data-mob="order"]'), 'Bật nút Lệnh'],
        ]
      : [
          ['Bấm nút <b>zz</b> phát sáng bên cạnh bản đồ mini để chọn Kiến Thợ rảnh.', (d, m) => d.top.crew[1] >= 1 || (picked(d, FORAGER) && who(d) !== m.who), 'idle', 'Chọn thợ rảnh'],
          ['<b>Chuột phải</b> vào <b>bụi cỏ cao</b> để cắt Sợi Cỏ.', (d) => d.top.crew[1] >= 1],
        ],
  },
  {
    title: 'Xây Buồng Ấp',
    why: 'Mỗi cá thể cần chỗ trú. Một Buồng Ấp tăng thêm 8 chỗ ở.',
    show: 'home',
    todo: () => buildTasks(
      CELL, 'Buồng Ấp', 0,
      '<b>Nhấp</b> vào khoảng đất trống (sáng xanh) gần Đại Ổ Kiến để đặt móng.',
      'Kéo bản đồ căn bóng nhà <b>sáng xanh</b> gần ổ rồi bấm <b>Đặt tại đây</b> (hoặc chạm đất).'
    ),
  },
  {
    title: 'Xây Kho Mật cạnh hoa',
    why: 'Kiến Thợ nộp Mật Hoa về Kho Mật gần nhất — quãng đường ngắn giúp giàu nhanh hơn.',
    show: 'blossom',
    todo: () => buildTasks(
      NECTARY, 'Kho Mật', 0,
      '<b>Nhấp</b> vào khoảng đất trống ngay sát <b>khóm hoa</b> để đặt Kho Mật.',
      'Kéo bản đồ căn bóng <b>sáng xanh</b> sát khóm hoa rồi bấm <b>Đặt tại đây</b>.'
    ),
  },
  {
    title: 'Xây Hố Luyện Hàm',
    why: 'Đây là trại lính nơi huấn luyện quân chiến đấu bảo vệ đàn.',
    show: 'home',
    todo: () => buildTasks(
      PIT, 'Hố Luyện Hàm', 1,
      '<b>Nhấp</b> vào khoảng đất trống gần ổ để đặt Hố Luyện Hàm.',
      'Kéo bản đồ căn bóng <b>sáng xanh</b> gần ổ rồi bấm <b>Đặt tại đây</b>.'
    ),
  },
  {
    title: 'Ấp 4 Kiến Cắn',
    why: 'Kiến Cắn là đội quân chiến đấu đầu tiên của bạn.',
    show: 'pit',
    count: (d, m) => [m.biters, 4],
    todo: () => [
      ['Chạm chọn công trình <b>Hố Luyện Hàm</b> vừa xây (bấm "Chỉ vị trí" để nhảy tới).', (d, m) => m.biters >= 4 || only(d, `b${PIT}`)],
      ['Bấm ô <b>Kiến Cắn</b> phát sáng <b>4 lần</b>. Nếu thiếu Mật Hoa, chờ vài giây để thợ mang về.', (d, m) => m.biters >= 4, (d) => (cardItem(d, `train:${BITER}`)?.ok ? `train:${BITER}` : null), 'Ấp Kiến Cắn (4 lần)'],
    ],
  },
  {
    title: 'Lột xác lên Thiếu Trùng',
    why: 'Cả đàn tiến hóa sang giai đoạn II, mở khóa công trình và quân mới.',
    show: 'home',
    todo: () => {
      const h = homeTask();
      return [
        ['Tích đủ <b>500 Mật Hoa</b> (số đầu tiên trên cùng). Bấm <b>zz</b> điều thêm thợ rảnh đi hái hoa cho nhanh.', (d) => moulting(d) || d.top.res[0] >= 500],
        [h[0], (d) => moulting(d) || h[1](d), h[2], h[3]],
        ['Bấm ô phát sáng <b>Lột xác: Thiếu Trùng</b> tại Đại Ổ Kiến.', (d) => moulting(d), (d) => (cardItem(d, 'tech:0')?.ok ? 'tech:0' : null), 'Lột xác: Thiếu Trùng'],
        ['Chờ quá trình lột xác hoàn tất. Nếu hoa cạn, bấm <b>zz</b> đưa thợ sang khóm hoa mới.', (d) => d.top.age >= 1],
      ];
    },
  },
  {
    title: 'Đánh bại đối thủ',
    why: 'Đối thủ máy đã tỉnh giấc! Bạn có thể ấp thêm 8–10 Kiến Cắn trước khi xuất kích.',
    show: 'rival',
    todo: () => touch()
      ? [
          ['Bấm nút <b>Quân</b> bên mép phải (hoặc nút <b>Quét</b>) để gom đội quân chiến đấu.', (d) => picked(d, BITER) && selCount(d) >= Math.min(3, Math.max(1, d.top.biters ?? 1)), '#mob-pad [data-mob="army"]', 'Chọn quân trên màn'],
          ['Bấm lệnh <b>Tiến công</b> rồi chạm vào căn cứ địch (bấm "Chỉ vị trí" để mở hướng địch).', (d) => d.state.winner != null, 'amove', 'Bật lệnh Tiến công'],
        ]
      : [
          ['Chọn đội quân: giữ <kbd>Ctrl</kbd> và bấm nút <b>Lính rảnh</b> phát sáng cạnh bản đồ.', (d) => picked(d, BITER) && selCount(d) >= Math.min(3, Math.max(1, d.top.biters ?? 1)), 'army', 'Chọn toàn bộ quân'],
          ['Bấm <kbd>Q</kbd> (<b>Tiến công</b>) rồi <b>nhấp</b> vào căn cứ đối thủ ("Chỉ vị trí" sẽ đưa bạn tới đó).', (d) => d.state.winner != null, 'amove', 'Bật lệnh Tiến công'],
        ],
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
  constructor(hud, game, sound) {
    Object.assign(this, { hud, game, sound });
    this.root = hud.root;
    this.collapsed = false;
    this.lastPosAt = 0;
    this.box = el('aside.plate', { id: 'steps', hidden: true });
    this.ring = el('div', { id: 'tut-ring', hidden: true });
    this.arrow = el('div', { id: 'tut-arrow', hidden: true },
      el('div.tut-bob', { html: ARROW_SVG }),
      el('span.tut-tag.plate'));
    this.tag = $('.tut-tag', this.arrow);
    this.root.append(this.box, this.ring, this.arrow);
    this.onResize = () => this.n != null && this.position(true);
  }

  begin() {
    clearTimeout(this.timer);
    this.n = 0;
    this.memo = null;
    this.done = false;
    this.collapsed = false;
    this.curTarget = null;
    this.curLabel = '';
    this.box.classList.remove('done', 'mini');
    this.box.hidden = false;
    this.root.classList.add('lesson');
    addEventListener('resize', this.onResize);
    this.draw();
  }

  end() {
    clearTimeout(this.timer);
    if (this.n != null) this.game.rouse();
    this.box.hidden = true;
    this.root.classList.remove('lesson');
    this.n = null;
    this.done = false;
    this.glow(null);
    this.clearPointer();
    removeEventListener('resize', this.onResize);
  }

  hideArrow() {
    this.ring.hidden = true;
    this.arrow.hidden = true;
  }

  clearPointer() {
    this.hideArrow();
    this.curTarget = null;
    this.curLabel = '';
  }

  toggleCollapse() {
    this.collapsed = !this.collapsed;
    this.box.classList.toggle('mini', this.collapsed);
    const btn = $('.step-fold', this.box);
    if (btn) btn.textContent = this.collapsed ? 'Mở ▾' : 'Thu gọn ▴';
  }

  draw() {
    const s = STEPS[this.n];
    const pct = Math.round(((this.n + 1) / STEPS.length) * 100);
    this.list = el('ol');
    this.now = '';
    this.tally = el('b.tally_');
    this.box.classList.toggle('mini', this.collapsed);
    this.box.replaceChildren(
      el('div.step-head', {},
        el('p.dim', {}, `Bước ${this.n + 1}/${STEPS.length}`),
        el('div.step-bar', {}, el('i', { style: { width: `${pct}%` } })),
        el('button.step-fold', { type: 'button', onclick: () => this.toggleCollapse() }, this.collapsed ? 'Mở ▾' : 'Thu gọn ▴')),
      el('h3', {}, el('span', {}, s.title), this.tally),
      el('div.step-body', {},
        el('p', {}, s.why),
        this.list,
        el('div.does', {},
          el('button.btn.gold.tiny', { type: 'button', onclick: () => this.game.show_spot(s.show) }, 'Chỉ vị trí'),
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
    if (this.n === STEPS.length - 1) this.game.rouse();
    this.memo = null;
    this.clearPointer();
    this.glow(null);
    this.draw();
    this.watch(this.last);
  }

  /** Theo dõi thao tác di chuyển và phóng to góc nhìn cho Bước 1. */
  look(game) {
    if (this.n !== 0 || !this.memo) return;
    const o = game.outline(), wide = Math.hypot(o[2] - o[0], o[3] - o[1]), x = (o[0] + o[4]) / 2, y = (o[1] + o[5]) / 2;
    const m = this.memo, was = m.eye;
    m.eye = { wide, x, y };
    m.wide ??= wide;
    m.zoomed ||= Math.abs(wide / m.wide - 1) > 0.04;
    if (was && Math.abs(wide / was.wide - 1) < 0.0005) m.way = (m.way ?? 0) + Math.hypot(x - was.x, y - was.y);
    m.moved ||= m.way > 2;
  }

  resolveTarget(target, label) {
    if (!target) return null;
    let node = null;
    let isMapBtn = false;
    if (target.startsWith('#') || target.startsWith('.')) {
      node = $(target, this.root);
      isMapBtn = target.startsWith('#mapbox');
    } else {
      const slot = this.hud.slots.find((s) => s.item && (s.item.act === target || s.item.name.startsWith(target)));
      if (slot) node = slot.b;
      else {
        node = $(`#mapbox [data-act="${target}"]`, this.root);
        isMapBtn = true;
      }
    }
    if ((!node || node.getBoundingClientRect().width < 4) && isMapBtn) {
      const tog = $('[data-toggle="map"]', this.root);
      if (tog && tog.getBoundingClientRect().width > 4) return { node: tog, label: 'Mở bản đồ mini' };
    }
    if (!node || node.getBoundingClientRect().width < 4) return null;
    return { node, label: label || '' };
  }

  position(force = false) {
    const now = performance.now();
    if (!force && now - this.lastPosAt < 180) return;
    this.lastPosAt = now;
    if (!this.curTarget) return this.hideArrow();
    const res = this.resolveTarget(this.curTarget, this.curLabel);
    if (!res) return this.hideArrow();
    const { node, label } = res;
    const r = node.getBoundingClientRect();
    const pad = 4;
    this.ring.hidden = false;
    this.ring.style.left = `${r.left - pad}px`;
    this.ring.style.top = `${r.top - pad}px`;
    this.ring.style.width = `${r.width + pad * 2}px`;
    this.ring.style.height = `${r.height + pad * 2}px`;
    this.ring.classList.toggle('hex', node.classList.contains('cell') || node.classList.contains('hexb') || node.parentElement?.id === 'tools' || node.parentElement?.id === 'mob-pad');

    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dir = 'down', x = cx, y = r.top - 8;
    if (node.parentElement?.id === 'mob-pad' && r.left > innerWidth * 0.6) {
      dir = 'right'; x = r.left - 8; y = cy;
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

    this.tag.style.setProperty('--tag-shift', '0px');
    if (label && (dir === 'down' || dir === 'up')) {
      const tr = this.tag.getBoundingClientRect();
      let shift = 0;
      if (tr.left < 10) shift = 10 - tr.left;
      else if (tr.right > innerWidth - 10) shift = (innerWidth - 10) - tr.right;
      if (shift) this.tag.style.setProperty('--tag-shift', `${Math.round(shift)}px`);
    }
  }

  watch(d) {
    if (this.n == null || !d?.top?.have) return;
    this.last = d;
    const s = STEPS[this.n];
    const m = this.memo ??= { have: [...d.top.have], who: who(d), foragers: d.top.foragers, hatched: 0, biters: 0 };
    m.hatched = Math.max(m.hatched, d.top.foragers - m.foragers + (only(d, `b${MOUND}`) ? queued(d, FORAGER) : 0));
    m.biters = Math.max(m.biters, (d.top.biters ?? 0) + (only(d, `b${PIT}`) ? queued(d, BITER) : 0));
    if (this.done) return;

    const todo = s.todo();
    const ticks = todo.map((t) => !!t[1](d, m, this.root));
    const at = ticks.indexOf(false);
    const c = s.count?.(d, m), tally = c ? `${Math.max(0, Math.min(c[0], c[1]))} / ${c[1]}` : '';
    const now = ticks.join() + tally;
    if (now !== this.now) {
      this.now = now;
      this.tally.textContent = tally;
      this.list.innerHTML = todo.map(([text], i) => `<li class="${ticks[i] ? 'ticked' : i === at ? 'next' : ''}"><i>${ticks[i] ? glyph('check') : i + 1}</i><span>${text.replace(/<kbd>([A-Z])<\/kbd>/g, (_, k) => `<kbd>${this.hud.label(k)}</kbd>`)}</span></li>`).join('');
    }

    const rawTarget = at < 0 ? null : (typeof todo[at][2] === 'function' ? todo[at][2](d, m, this.root) : todo[at][2]);
    const label = at < 0 ? '' : (todo[at][3] || '');
    const targetChanged = rawTarget !== this.curTarget || label !== this.curLabel;
    this.curTarget = rawTarget || null;
    this.curLabel = label;
    this.glow(this.curTarget && !this.curTarget.startsWith('#') && !this.curTarget.startsWith('.') ? this.curTarget : null);
    this.position(targetChanged);

    if (at >= 0) return;
    this.done = true;
    this.glow(null);
    this.clearPointer();
    this.sound('research_done');
    this.box.classList.add('done');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.n != null) this.next();
    }, 1250);
  }

  glow(what) {
    for (const { b, item } of this.hud.slots) b.classList.toggle('glow', !!what && !!item && (item.act === what || item.name.startsWith(what)));
    for (const b of this.hud.mapbox.querySelectorAll('.hexb')) b.classList.toggle('glow', !!what && b.dataset.act === what);
  }
}