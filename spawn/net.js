// People who play together. INSTAR's own net.js looks for a way from browser to browser. On Spawn everybody in a room
// already hears of everybody else's things, so what one has to say to another is written on their own thing.
import { settings, secret, lastMatch } from "./store.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const lonely = () => false, roomless = () => false;
/** Spawn's Math.random is the same on every device, and this must not be. */
const any = () => (crypto.getRandomValues(new Uint32Array(1))[0] | 1) >>> 0;
/** Four letters as a number, and back. */
const number = (code) => [...code.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 65, 0) + 1;
const letters = (n) => { let s = ""; n--; for (let i = 0; i < 4; i++) { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); } return s; };
const words = (b) => { const w = new Uint32Array(Math.ceil(b.length / 4)); new Uint8Array(w.buffer).set(b); return w; };

// ------------------------------------------------------------ Letters
const OPEN = 1, YES = 2, SHUT = 3, DATA = 4, PART = 5, HEAD = 5;
/** As much as is on its way at once, in words, and the longest letter, in bytes. */
const WINDOW = 9000, LONG = 12000;
/**
 * A field is a state and not a stream: who looks late sees only the last one. So a letter stays on the thing until
 * the other side has written down that it was read. to, number, kind, line, length in bytes, and then the words.
 */
class Post {
  constructor() { this.me = any(); this.peers = new Map(); this.queue = []; this.soil = true; this.acks = ""; this.thing = null; }
  /** The thing of whoever plays here. Another room has another one. */
  own() { if (this.thing?.inpost && this.thing.player === me && !this.thing.gone) return this.thing.inpost; this.thing = null; for (const t of having("inpost")) if (t.player && t.player === me) { this.thing = t; this.soil = true; this.acks = "-"; return t.inpost; } return null; }
  send(to, kind, line, bytes = new Uint8Array(0)) {
    let p = this.peers.get(to); if (!p) this.peers.set(to, (p = { seen: 0, sent: 0, at: performance.now(), here: true }));
    let i = 0; do { const b = bytes.subarray(i, i + LONG); i += LONG; const w = words(b); this.queue.push({ to, n: ++p.sent, words: [to, p.sent, kind === DATA && i < bytes.length ? PART : kind, line, b.length, ...w], bytes: b.length }); } while (i < bytes.length);
    this.soil = true;
  }
  /** Reads what others have for us. `heard(from, kind, line, bytes)`, `lost(from)`. */
  read(heard, lost) {
    const now = performance.now(), found = [];
    for (const t of having("inpost")) if (t.player && t.player !== me && t.inpost.who) found.push([t.inpost.who, t.inpost]);
    for (const [who, p] of found) {
      let peer = this.peers.get(who); if (!peer) this.peers.set(who, (peer = { seen: 0, sent: 0, at: now, here: true })); peer.at = now; peer.here = true;
      const a = p.acks; for (let i = 0; i + 1 < a.length; i += 2) if (a[i] === this.me) { const n = this.queue.length; if (n) { this.queue = this.queue.filter((f) => f.to !== who || f.n > a[i + 1]); if (this.queue.length !== n) this.soil = true; } }
      const o = p.out, all = o.length; if (all < HEAD) continue;
      for (let i = 0; i + HEAD <= all; ) {
        const len = o[i + 4], n = Math.ceil(len / 4); if (i + HEAD + n > all) break;
        if (o[i] === this.me && o[i + 1] === peer.seen + 1) { const w = new Uint32Array(n); for (let k = 0; k < n; k++) w[k] = o[i + HEAD + k]; peer.seen++; heard(who, o[i + 2], o[i + 3], new Uint8Array(w.buffer, 0, len)); }
        i += HEAD + n;
      }
    }
    for (const [who, p] of this.peers) if (p.here && now - p.at > 4000) { p.here = false; this.queue = this.queue.filter((f) => f.to !== who); this.soil = true; lost(who); }
    for (const [who, p] of this.peers) if (!p.here && now - p.at > 60000) this.peers.delete(who);
  }
  write() {
    const t = this.own(); if (!t) return; if (t.who !== this.me) t.who = this.me;
    const acks = []; for (const [who, p] of this.peers) if (p.here && p.seen) acks.push(who, p.seen); const k = acks.join(); if (k !== this.acks) { this.acks = k; t.acks = acks; }
    if (this.soil) { this.soil = false; const l = []; for (const f of this.queue) { if (l.length && l.length + f.words.length > WINDOW) break; for (const w of f.words) l.push(w); } t.out = l; }
  }
}
// ------------------------------------------------------------ Lines
export class Wire {
  constructor(game) {
    Object.assign(this, { game, links: new Map(), next: 1, code: null, hosting: false, info: null, epoch: 0, meshing: new Map(), asked: new Map(), post: new Post(), at: "spawn" });
    /** Chat goes through Spawn's own, which looks at what people write. */
    on("chat", (l) => { if (l.text) this.chats?.({ name: l.name, text: l.text }); });
  }
  /** Everybody's thing but ours. */
  *others() { for (const t of having("inpost")) if (t.player && t.player !== me && t.inpost.who) yield t; }
  /** What our thing says of our table. */
  shows() { const t = this.post.own(); if (!t) return; const c = this.hosting && this.code ? number(this.code) : 0; if (t.code !== c) t.code = c; const i = c ? this.info : null, l = i ? [1, i.players, i.seats, i.map] : []; if (l.join() !== [...t.info].join()) t.info = l; }
  hostOf(code) { const n = number(code); for (const t of this.others()) if (t.inpost.code === n) return t; return null; }
  async host() {
    this.reset(); this.hosting = true; let c; do c = letters(1 + (any() >>> 1) % 456976); while (this.hostOf(c));
    this.code = c; this.shows(); return c;
  }
  /** Take over (or return to) the room with our code, once it is free. */
  async claim() { const e = this.epoch; for (let i = 0; i < 40 && this.hosting && e === this.epoch; i++) { if (this.code && !this.hostOf(this.code)) { this.shows(); return; } await sleep(1000); } }
  tell(info) { this.info = info; this.shows(); }
  async list() { const l = []; for (const t of this.others()) { const p = t.inpost; if (p.code && p.info.length > 3) l.push({ code: letters(p.code), info: { name: t.player.name || 'Open table', players: p.info[1], seats: p.info[2], map: p.info[3] } }); } return l; }
  async join(code) {
    this.hosting = false; const e = ++this.epoch; this.shows();
    const t = this.hostOf(code); if (!t) throw new Error("No room with this code here. Only those in the same Spawn room can find each other: ask for an invitation.");
    const line = any(), who = t.inpost.who, l = await new Promise((ok, no) => {
      const timer = setTimeout(() => { this.asked.delete(line); no(new Error("No answer from the host.")); }, 9000);
      this.asked.set(line, { ok: (l) => { clearTimeout(timer); ok(l); }, no: (w) => { clearTimeout(timer); no(new Error(w)); }, via: "host" }); this.post.send(who, OPEN, line, new Uint8Array(new Uint32Array([number(code)]).buffer)); this.post.write();
    });
    if (e !== this.epoch) { this.drop(l); throw new Error("Cancelled."); }
    this.code = code.toUpperCase(); this.enter(l);
  }
  enter(l) {
    for (const o of [...this.links.values()]) if (o !== l) this.drop(o);
    this.meshing.clear(); this.game.table_join(settings.get("name"), secret()); this.game.link_open(l.id, "host");
    const held = l.held; l.held = null; for (const b of held ?? []) this.game.link_data(l.id, b);
  }
  async rejoin(code = this.code, brief = false) {
    if (!code || this.knocking) return false; this.knocking = true; let gone = 0;
    try { for (let i = 0; i < 8 && !this.hosting; i++) { try { await this.join(code); return true; } catch (e) { if (/version/.test(e.message) || (brief && /No room/.test(e.message) && ++gone > 4)) break; await sleep(1500 + i * 500); } } return false; } finally { this.knocking = false; }
  }
  crowned() { this.hosting = true; this.epoch++; lastMatch.set(this.code); this.claim(); }
  // ---------------------------------------------------------- what comes and goes
  line(who, line, via, held) { const l = { id: this.next++, who, line, via, parts: [], held: held ? [] : null }; this.links.set(l.id, l); return l; }
  heard(who, kind, line, b) {
    if (kind === OPEN) {
      const n = b.length === 4 ? new DataView(b.buffer).getUint32(0, true) : 0;
      if (!this.hosting || !this.code || n !== number(this.code)) { this.post.send(who, SHUT, line); return; }
      const l = this.line(who, line, "guest"); this.post.send(who, YES, line); this.game.link_open(l.id, "guest"); return;
    }
    const a = this.asked.get(line);
    if (kind === YES) { if (!a) { this.post.send(who, SHUT, line); return; } this.asked.delete(line); const l = this.line(who, line, a.via, a.via === "host"); if (a.ok) a.ok(l); else this.game.link_open(l.id, l.via); return; }
    if (kind === SHUT && a) { this.asked.delete(line); a.no?.("The host has closed this room."); return; }
    const l = [...this.links.values()].find((x) => x.line === line && x.who === who); if (!l) return;
    if (kind === SHUT) { this.drop(l, true); return; }
    l.parts.push(b); if (kind === PART) return;
    let all = b; if (l.parts.length > 1) { all = new Uint8Array(l.parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of l.parts) { all.set(p, i); i += p.length; } } l.parts = [];
    this.watch(l, all);
    if (l.held) l.held.push(all); else this.game.link_data(l.id, all);
  }
  /**
   * Every fifty turns the game itself compares fingerprints, and the host sends its state to whoever differs. Only the
   * host is told, so notice here when that happens to us: a state (`Snap`, 13 in peer.rs) that follows no `Resume` (7).
   */
  watch(l, b) {
    const first = !l.more; l.more = b[0] === 1; if (!first || l.via === "guest") return;
    if (b[1] === 7) l.back = true;
    if (b[1] !== 13) return;
    let i = 2; while (b[i++] & 128); if (b[i] !== 0) return; // Not its first part.
    if (l.back) l.back = false; else this.fixed?.();
  }
  drop(l, quiet) { if (!this.links.delete(l.id)) return; if (!quiet) this.post.send(l.who, SHUT, l.line); if (!l.held) this.game.link_close(l.id); }
  /** Keep lines to the other guests, in case the host disappears. */
  weave(now) {
    if (now - (this.wove ?? 0) < 1000) return; this.wove = now; this.shows();
    for (const seat of this.game.mesh_wanted()) { if (now - (this.meshing.get(seat) ?? -1e9) < 20000) continue; this.meshing.set(seat, now); const line = any(); this.asked.set(line, { via: `mesh:${seat}` }); this.game.signal(seat, JSON.stringify({ who: this.post.me, line })); }
  }
  signal(seat, data) { const { who, line } = JSON.parse(data); if (!who || [...this.links.values()].some((l) => l.line === line)) return; const l = this.line(who, line, `mesh:${seat}`); this.post.send(who, YES, line); this.game.link_open(l.id, l.via); }
  cut() { for (const l of [...this.links.values()]) if (l.via === "host") this.drop(l); }
  flush() {
    this.post.read((...a) => this.heard(...a), (who) => { for (const l of [...this.links.values()]) if (l.who === who) this.drop(l, true); });
    const out = this.game.link_out(); for (let i = 0; i < out.length; i += 2) { const l = this.links.get(out[i]); if (l) this.post.send(l.who, DATA, l.line, out[i + 1]); }
    this.post.write();
  }
  reset() { this.epoch++; this.hosting = false; this.code = null; this.info = null; this.meshing.clear(); for (const l of [...this.links.values()]) this.drop(l); this.shows(); }
  leave() { this.game.table_leave(); this.flush(); this.reset(); this.game.table_forget(); lastMatch.clear(); }
  /** At a press: a line for everybody in this room. */
  async says(text) { const why = await chat.say(text); if (why) this.chats?.({ name: "Spawn", text: String(why) }); }
}
