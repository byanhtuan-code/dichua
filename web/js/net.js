// Connections between browsers. A room on the server is only used to find each
// other; everything after that travels over WebRTC data channels. Without a
// server, two people can swap invitation texts by hand.

import { settings, secret, lastMatch } from './store.js';
import { hex } from './util.js';

const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (host) => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])|\.local$/.test(host);
const local = () => near(location.hostname) && !settings.get('meet');
/** Only this very computer can open the page we are on. */
export const lonely = () => /^(localhost|127\.|\[::1\])/.test(location.hostname);

/** Some hosts only hand out files, so nobody there keeps rooms. tools/site.py says so in the page. */
export const roomless = () => document.querySelector('meta[name=rooms]')?.content === 'none' && !settings.get('meet').trim();

/** Where rooms are kept: beside this page, or at the address in the settings. */
function meeting() {
  const at = settings.get('meet').trim();
  let u;
  try { u = at ? new URL(/^\w+:\/\//.test(at) ? at : `${near(at) ? 'ws' : 'wss'}://${at}`) : new URL('signal', document.baseURI); } catch { throw new Error('Địa chỉ máy chủ phòng trong Cài đặt không hợp lệ.'); }
  u.protocol = /^(https|wss):$/.test(u.protocol) ? 'wss:' : 'ws:';
  if (u.pathname === '/') u.pathname = '/signal';
  return u;
}

function servers(manual) {
  const list = [];
  // On a home network the browsers find each other without outside help.
  if (settings.get('stun') && (manual || !local())) list.push({ urls: STUN });
  for (const line of settings.get('ice').split(/\s*[\n,]\s*/).filter(Boolean)) {
    const [urls, username, credential] = line.split(/\s+/);
    if (/^(stun|turns?):/.test(urls)) list.push(credential ? { urls, username, credential } : { urls });
  }
  return list;
}

// Invitation texts: the session description, squeezed.
const squeeze = async (text, Stream) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new Stream('deflate-raw'))).arrayBuffer());
async function pack(o) {
  const b = await squeeze(JSON.stringify(o), CompressionStream);
  return 'INSTAR-' + btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
async function unpack(text) {
  const m = /INSTAR-([\w-]+)/.exec(text.replace(/\s+/g, ''));
  if (!m) throw new Error('Chuỗi này không phải mã mời hợp lệ.');
  try {
    const b = Uint8Array.from(atob(m[1].replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    const s = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    return JSON.parse(s);
  } catch { throw new Error('Mã mời bị hỏng hoặc thiếu. Hãy sao chép lại đầy đủ.'); }
}

export class Wire {
  constructor(game) {
    this.game = game;
    this.links = new Map();
    this.next = 1;
    this.code = null;
    this.hosting = false;
    this.ws = null;
    this.meshing = new Map();
    this.info = null;
    this.epoch = 0;
    setInterval(() => this.ws?.readyState === 1 && this.ws.send('{"t":"hi"}'), 25_000);
    settings.watch((k) => k === 'meet' && this.ws?.close());
  }

  // ---------------------------------------------------------- the room

  socket() {
    if (this.ws?.readyState === 1) return Promise.resolve(this.ws);
    return new Promise((ok, no) => {
      const ws = new WebSocket(meeting());
      const timer = setTimeout(() => ws.close(), 6000);
      ws.onopen = () => { clearTimeout(timer); this.ws = ws; ok(ws); };
      ws.onclose = () => {
        clearTimeout(timer);
        no(new Error('Không kết nối được máy chủ phòng. Bạn vẫn có thể mời thủ công.'));
        if (this.ws === ws) { this.ws = null; if (this.hosting) this.claim(); }
      };
      ws.onmessage = (e) => this.heard(JSON.parse(e.data));
    });
  }
  async ask(msg, ...answers) {
    const ws = await this.socket();
    return new Promise((ok, no) => {
      const timer = setTimeout(() => { this.asked = null; no(new Error('Máy chủ phòng không phản hồi.')); }, 6000);
      this.asked = { answers, done: (m) => { clearTimeout(timer); this.asked = null; m.t === 'error' ? no(Object.assign(new Error(m.why), { taken: m.taken })) : ok(m); } };
      ws.send(JSON.stringify(msg));
    });
  }
  heard(m) {
    if (this.asked && (m.t === 'error' || this.asked.answers.includes(m.t))) return this.asked.done(m);
    if (m.t === 'from') this.shake(`p${m.id}`, m.d, (d) => this.post(m.id, d), 'guest');
  }
  post(id, d) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'to', id, d })); }

  /** Open a room. Resolves to its code, or to nothing where there are no rooms. */
  async host() {
    this.reset();
    this.hosting = true;
    if (roomless()) return null;
    const m = await this.ask({ t: 'host' }, 'room');
    this.code = m.code;
    this.at = m.at;
    this.you = m.you;
    return m.code;
  }
  /** Take over (or return to) the room with our code, once it is free. */
  async claim() {
    if (!this.code) return;
    const e = this.epoch;
    for (let i = 0; i < 40 && this.hosting && e === this.epoch; i++) {
      try {
        const m = await this.ask({ t: 'host', code: this.code }, 'room');
        this.code = m.code;
        this.you = m.you;
        this.tell(this.info);
        return;
      } catch { await sleep(3000); }
    }
  }
  /** What strangers see in the list of rooms; null hides the room. */
  tell(info) {
    this.info = info;
    if (this.hosting && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'info', d: info }));
  }
  async list() { return (await this.ask({ t: 'list' }, 'rooms')).rooms; }

  /** Join by code. Resolves once a direct line to the host is open. */
  async join(code) {
    this.hosting = false;
    const e = ++this.epoch;
    const m = await this.ask({ t: 'join', code }, 'joined');
    this.code = code.toUpperCase();
    this.you = m.you;
    const l = await this.call(`p${m.host}`, (d) => this.post(m.host, d), 'host');
    if (e !== this.epoch) { this.drop(l); throw new Error('Đã hủy.'); }
    this.enter(l);
    // The room has served its purpose.
    setTimeout(() => { if (!this.hosting && e === this.epoch) this.ws?.close(); }, 4000);
  }
  enter(l) {
    // Lines of an earlier attempt are finished.
    for (const o of [...this.links.values()]) if (o !== l) this.drop(o);
    this.meshing.clear();
    this.game.table_join(settings.get('name'), secret());
    this.game.link_open(l.id, 'host');
  }
  /** Knock again after our line to the host broke. `brief`: not for long once the room has closed. */
  async rejoin(code = this.code, brief = false) {
    if (!code || this.knocking) return false;
    this.knocking = true;
    let gone = 0;
    try {
      for (let i = 0; i < 8 && !this.hosting; i++) {
        try { await this.join(code); return true; } catch (e) {
          if (/version|phiên bản/i.test(e.message) || (brief && /No room|Không có phòng/i.test(e.message) && ++gone > 2)) break;
          await sleep(1500 + i * 500);
        }
      }
      return false;
    } finally { this.knocking = false; }
  }
  /** We are the host now, after the old one has gone. */
  crowned() {
    this.hosting = true;
    this.epoch++;
    lastMatch.set(this.code);
    this.claim();
  }

  // ---------------------------------------------------------- lines

  make(key, k, send, via, manual) {
    const pc = new RTCPeerConnection({ iceServers: servers(manual) });
    const l = { id: this.next++, pc, via, key: `${key}:${k}`, open: false, chain: Promise.resolve(), early: [] };
    this.links.set(l.id, l);
    pc.onicecandidate = (e) => { if (e.candidate && !manual) for (const ice of this.plain(e.candidate.toJSON())) send({ k, ice }); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.drop(l); };
    pc.ondatachannel = (e) => this.use(l, e.channel);
    l.ready = new Promise((ok, no) => { l.ok = ok; l.no = no; });
    l.ready.catch(() => {});
    return l;
  }
  /** Browsers hide our address behind a .local name, which some routers do not pass on.
      At home the room server has told us the real one, so that goes along as well. */
  plain(ice) {
    const bare = this.you && ice.candidate.replace(/\S+\.local(?= )/, this.you);
    return bare && bare !== ice.candidate ? [ice, { ...ice, candidate: bare }] : [ice];
  }
  use(l, ch) {
    l.ch = ch;
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => {
      l.open = true;
      l.ok(l);
      if (l.via !== 'host') this.game.link_open(l.id, l.via);
    };
    ch.onclose = () => this.drop(l);
    ch.onmessage = (e) => this.game.link_data(l.id, new Uint8Array(e.data));
  }
  drop(l) {
    if (!this.links.delete(l.id)) return;
    l.no(new Error('Không thể thiết lập kết nối. Có thể tường lửa đang chặn.'));
    l.pc.onconnectionstatechange = null;
    // Let a farewell get through before closing.
    setTimeout(() => l.pc.close(), 300);
    if (l.open) this.game.link_close(l.id);
  }
  async call(key, send, via, patience = 14_000) {
    const k = hex(4), l = this.make(key, k, send, via);
    this.use(l, l.pc.createDataChannel('instar', { ordered: true }));
    await l.pc.setLocalDescription();
    send({ k, sdp: l.pc.localDescription.toJSON() });
    const timer = setTimeout(() => !l.open && this.drop(l), patience);
    return l.ready.finally(() => clearTimeout(timer));
  }
  /** An offer, an answer or a route from the other side. */
  shake(key, d, send, via) {
    let l = [...this.links.values()].find((x) => x.key === `${key}:${d.k}`);
    if (d.sdp?.type === 'offer' && !l) {
      l = this.make(key, d.k, send, via);
      l.chain = l.chain.then(async () => {
        await l.pc.setRemoteDescription(d.sdp);
        await l.pc.setLocalDescription();
        send({ k: d.k, sdp: l.pc.localDescription.toJSON() });
      });
      setTimeout(() => !l.open && this.drop(l), 20_000);
    } else if (l && d.sdp) {
      l.chain = l.chain.then(() => l.pc.setRemoteDescription(d.sdp));
    } else if (l && d.ice) {
      l.chain = l.chain.then(() => (l.pc.remoteDescription ? l.pc.addIceCandidate(d.ice) : l.early.push(d.ice)));
    } else return;
    l.chain = l.chain.then(async () => { if (l.pc.remoteDescription) for (const c of l.early.splice(0)) await l.pc.addIceCandidate(c); }).catch((e) => console.warn('line', e));
  }

  // ---------------------------------------------------------- lines between guests

  /** Keep direct lines to the other guests, in case the host disappears. */
  weave(now) {
    if (now - (this.wove ?? 0) < 1000) return;
    this.wove = now;
    for (const seat of this.game.mesh_wanted()) {
      if (now - (this.meshing.get(seat) ?? -1e9) < 20_000) continue;
      this.meshing.set(seat, now);
      this.call(`m${seat}`, (d) => this.game.signal(seat, JSON.stringify(d)), `mesh:${seat}`).catch(() => {});
    }
  }
  signal(seat, data) {
    this.shake(`m${seat}`, JSON.parse(data), (d) => this.game.signal(seat, JSON.stringify(d)), `mesh:${seat}`);
  }
  /** The line to the host is of no use any more. */
  cut() { for (const l of [...this.links.values()]) if (l.via === 'host') this.drop(l); }

  // ---------------------------------------------------------- by hand

  async gathered(pc) {
    if (pc.iceGatheringState !== 'complete') {
      await Promise.race([sleep(3500), new Promise((ok) => pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && ok()))]);
    }
    return pc.localDescription.sdp.replace(/^a=(candidate:.* )\S+\.local( .*)$/gm, (l, a, b) => (this.you ? `${l}\r\na=${a}${this.you}${b}` : l));
  }
  /** Host: a text to send to one friend. */
  async invite() {
    const k = hex(4), l = this.make('hand', k, () => {}, 'guest', true);
    this.use(l, l.pc.createDataChannel('instar', { ordered: true }));
    await l.pc.setLocalDescription();
    return pack({ k, o: await this.gathered(l.pc) });
  }
  /** Guest: turn an invitation into the reply to send back. */
  async answer(text) {
    const { k, o } = await unpack(text);
    if (!o) throw new Error('Đây là mã phản hồi, không phải mã mời.');
    this.hosting = false;
    const e = ++this.epoch, l = this.make('hand', k, () => {}, 'host', true);
    await l.pc.setRemoteDescription({ type: 'offer', sdp: o });
    await l.pc.setLocalDescription();
    const reply = await pack({ k, a: await this.gathered(l.pc) });
    this.code = null;
    return { reply, joined: l.ready.then(() => { if (e === this.epoch) this.enter(l); }) };
  }
  /** Host: the reply that came back. */
  async finish(text) {
    const { k, a } = await unpack(text);
    const l = [...this.links.values()].find((x) => x.key === `hand:${k}`);
    if (!a || !l) throw new Error('Mã phản hồi này không khớp với mã mời hiện tại.');
    await l.pc.setRemoteDescription({ type: 'answer', sdp: a });
    return l.ready;
  }

  // ---------------------------------------------------------- traffic

  flush() {
    const out = this.game.link_out();
    for (let i = 0; i < out.length; i += 2) {
      const l = this.links.get(out[i]);
      if (l?.ch?.readyState === 'open') l.ch.send(out[i + 1]);
    }
  }
  reset() {
    this.epoch++;
    this.hosting = false;
    this.code = null;
    this.info = null;
    this.meshing.clear();
    for (const l of [...this.links.values()]) this.drop(l);
  }
  /** Say goodbye and close everything. */
  leave() {
    this.game.table_leave();
    this.flush();
    this.reset();
    this.ws?.close();
    this.game.table_forget();
    lastMatch.clear();
  }
}
