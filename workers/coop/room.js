import { reply, bad, readBody, validId, directoryValue, size, signalData, partner, MAX_MESSAGE, MAX_QUEUE_BYTES, HOST_MS } from './common.js';
import { megaRoomOperation } from './c7-mega-state.js';

/* T025 co-op A1: this object keeps the last confirmed world of an A1 run (key 'a1:<runId>'), written only by the
   current leader of the current leader generation with a growing sequence, and hands it to the next leader. Leadership
   itself is decided by the Directory (a1-handoff). A world is plain data the leader validates again before using it. */
const A1_WORLD_MAX = 15000;
export function a1World(s) {
  return !!s && typeof s === 'object' && !Array.isArray(s) && s.v === 1 && typeof s.runKey === 'string' && s.runKey.length <= 128 &&
    Number.isFinite(s.clock) && s.clock >= 0 && Array.isArray(s.en) && Array.isArray(s.pk) && size(s) <= A1_WORLD_MAX;
}
export class CoopRoom {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.db = ctx.storage; }
  async state() { const room = await this.db.get('id'); return directoryValue(this.env, 'state', { room }); }
  send(ws, value) { try { ws.send(JSON.stringify(value)); return true; } catch { return false; } }
  attach(ws, a) { if (size(a) > 16384) throw Error('attachment-limit'); ws.serializeAttachment(a); }
  async fetch(request) {
    try {
      // Private DO routes: only the authenticated server handler selects the namespace and actor.
      const url = new URL(request.url);
      if (['/mega-state','/mega-commit','/mega-revoke','/mega-finish-stage'].includes(url.pathname)) return await megaRoomOperation(this,request,directoryValue);
      if (url.pathname === '/reward-checkpoint' && request.method === 'GET') {
        const run = url.searchParams.get('run'); if (!validId(run)) bad('run');
        return reply(200, { checkpoint: await this.db.get('reward:' + run) || null });
      }
      if (url.pathname === '/reward-checkpoint' && request.method === 'POST') {
        const b = await readBody(request);
        return await this.ctx.blockConcurrencyWhile(async () => {
          const room = await directoryValue(this.env, 'check', { room: b.room, uid: b.uid });
          if (room.host !== b.uid || room.run?.id !== b.runId || room.phase !== 'playing') bad('run-mismatch', 409);
          if (!Number.isSafeInteger(b.seq) || b.seq < 1 || !b.payload || typeof b.payload !== 'object') bad('checkpoint');
          const old = await this.db.get('reward:' + b.runId);
          if (old && (b.seq < old.seq || (b.seq === old.seq && JSON.stringify(b.payload) !== JSON.stringify(old.payload)))) bad('checkpoint-conflict', 409);
          if (!old || b.seq > old.seq) await this.db.put('reward:' + b.runId, {
            seq: b.seq, payload: b.payload, receivedAt: Date.now()
          });
          return reply(200, { durable: true, seq: b.seq });
        });
      }
      if (new URL(request.url).pathname === '/refresh') { await this.broadcast(); return reply(200, { ok: true }); }
      // Only the authenticated Worker can reach this namespace; no client headers are forwarded.
      const ticket = JSON.parse(request.headers.get('X-Coop-Ticket') || 'null');
      if (!ticket?.self || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reply(403, { error: 'membership-required' });
      const { self, room } = ticket;
      await directoryValue(this.env, 'check', { room, uid: self.uid, token: self.token, epoch: self.epoch });
      await this.db.put('id', room);
      const pair = new WebSocketPair(), client = pair[0], server = pair[1];
      for (const old of this.ctx.getWebSockets()) { const a = old.deserializeAttachment(); if (a?.uid === self.uid) old.close(4001, 'replaced'); }
      this.ctx.acceptWebSocket(server);
      this.attach(server, { room, uid: self.uid, token: self.token, epoch: self.epoch, at: Date.now(), count: 0, bytes: 0 });
      await directoryValue(this.env, 'online', { room, uid: self.uid, token: self.token, epoch: self.epoch });
      this.send(server, { t: 'hello', uid: self.uid, host: ticket.host, epoch: self.epoch, v: ticket.v, p: ticket.p });
      const queue = await this.db.get('queue:' + self.uid) || [];
      await this.db.delete('queue:' + self.uid);
      for (const q of queue) if (q.until > Date.now() && ticket.m.some(m => m.uid === q.f)) this.send(server, { t: 'sig', f: q.f, d: q.d });
      await this.broadcast(); await this.db.setAlarm(Date.now() + 30000);
      return new Response(null, { status: 101, webSocket: client });
    } catch (e) { return reply(e.status || 503, { error: e.code || 'room-unavailable' }); }
  }
  async broadcast() {
    let room;
    try { room = await this.state(); } catch (e) {
      if (![403, 404].includes(e.status)) throw e;
      this.closeAll('no-room'); await this.db.delete('id');
      for (const key of (await this.db.list({ prefix: 'queue:' })).keys()) await this.db.delete(key);
      for (const key of (await this.db.list({ prefix: 'a1:' })).keys()) await this.db.delete(key);
      // Reward checkpoints survive room expiry/host loss and remain recoverable by the server.
      return null;
    }
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment(), m = room.m.find(m => m.uid === a?.uid && m.token === a.token && m.epoch === a.epoch && m.released !== true);
      if (!m) { this.send(ws, { t: 'closed', why: 'not-member' }); try { ws.close(4003, 'not-member'); } catch { /* Already closed. */ } }
      else this.send(ws, { t: 'members', host: room.host, revision: room.revision, capacity: room.capacity,
        phase: room.phase, mode: room.mode, region: room.region, difficulty: room.difficulty, public: room.public, run: room.run,
        m: room.m.map(({ uid, name, dex, shiny, until, ready }) => ({ uid, name, dex, shiny, on: until === null, ready: ready === true })) });
    }
    return room;
  }
  closeAll(why) { for (const ws of this.ctx.getWebSockets()) { this.send(ws, { t: 'closed', why }); try { ws.close(4000, why); } catch { /* Already closed. */ } } }
  webSocketMessage(ws, raw) { return this.ctx.blockConcurrencyWhile(() => this.message(ws, raw)); }
  async message(ws, raw) {
    const a = ws.deserializeAttachment(); if (!a) { ws.close(4003, 'membership-required'); return; }
    const now = Date.now(), bytes = typeof raw === 'string' ? size(raw) : raw.byteLength;
    if (now - a.at >= 60000) { a.at = now; a.count = 0; a.bytes = 0; }
    a.count++; a.bytes += bytes; this.attach(ws, a);
    if (bytes > MAX_MESSAGE || a.count > 240 || a.bytes > 512 * 1024 || typeof raw !== 'string') { ws.close(4008, 'rate-limit'); return; }
    try {
      const room = await directoryValue(this.env, 'check', a);
      let m; try { m = JSON.parse(raw); } catch { this.send(ws, { t: 'error', why: 'bad-message' }); return; }
      if (!m || typeof m !== 'object' || Array.isArray(m)) return;
      if (m.t === 'ping') { this.send(ws, { t: 'pong', at: Number.isFinite(m.at) ? m.at : 0 }); return; }
      if (m.t === 'leave') { await directoryValue(this.env, 'leave', a); await this.broadcast(); return; }
      // A1 messages exist only for a run that carries run.a1; any other room answers them exactly as before (bad-target).
      if ((m.t === 'a1-snap' || m.t === 'a1-get' || m.t === 'a1-leave' || m.t === 'a1-stop' || m.t === 'a1-enc') && room.run?.a1) { await this.a1Message(ws, a, room, m); return; }
      if (m.t === 'info') { await directoryValue(this.env, 'info', { ...a, ...partner(m) }); await this.broadcast(); return; }
      if (m.t !== 'sig' || typeof m.to !== 'string' || m.to === a.uid || !room.m.some(p => p.uid === m.to)) { this.send(ws, { t: 'error', why: 'bad-target' }); return; }
      const d = signalData(m.d);
      if (!d || (d.rq === 'state-rebuild' && (a.uid === room.host || m.to !== room.host)) ||
          (d.sdp?.type === 'offer' && a.uid !== room.host) || (d.sdp?.type === 'answer' && m.to !== room.host)) { this.send(ws, { t: 'error', why: 'bad-signal' }); return; }
      const target = this.ctx.getWebSockets().find(w => { const t = w.deserializeAttachment(); return t?.uid === m.to && t.epoch === room.epochs.find(p => p.uid === m.to)?.epoch; });
      if (target && this.send(target, { t: 'sig', f: a.uid, d })) return;
      const key = 'queue:' + m.to, queue = (await this.db.get(key) || []).filter(q => q.until > now);
      queue.push({ f: a.uid, d, until: now + 60000 });
      while (queue.length > 256 || size(queue) > MAX_QUEUE_BYTES) queue.shift();
      await this.db.put(key, queue);
    } catch (e) { if (e.status === 403 || e.status === 404) { this.send(ws, { t: 'closed', why: e.code }); ws.close(4003, e.code); } else this.send(ws, { t: 'error', why: 'room-unavailable' }); }
  }
  async a1Message(ws, a, room, m) {
    const run = room.run, a1 = run && run.a1;
    if (room.phase !== 'playing' || !a1 || typeof m.runId !== 'string' || m.runId !== run.id) { this.send(ws, { t: 'a1-error', why: 'run' }); return; }
    const key = 'a1:' + run.id;
    if (m.t === 'a1-snap') {
      if (a.uid !== room.host || m.gen !== a1.gen || !Number.isSafeInteger(m.seq) || m.seq < 1 || !a1World(m.s)) { this.send(ws, { t: 'a1-error', why: 'snap', seq: Number.isSafeInteger(m.seq) ? m.seq : 0 }); return; }
      const old = await this.db.get(key);
      // An older generation, or an equal or lower sequence of the same generation, never replaces the stored world.
      if (old && (old.gen > m.gen || (old.gen === m.gen && old.seq >= m.seq))) { this.send(ws, { t: 'a1-error', why: 'stale', seq: m.seq }); return; }
      await this.db.put(key, { runId: run.id, gen: m.gen, seq: m.seq, by: a.uid, at: Date.now(), s: m.s });
      this.send(ws, { t: 'a1-ack', runId: run.id, gen: m.gen, seq: m.seq });
      return;
    }
    if (m.t === 'a1-get') {
      if (a.uid !== room.host) { this.send(ws, { t: 'a1-error', why: 'leader' }); return; }
      const w = await this.db.get(key);
      this.send(ws, { t: 'a1-world', runId: run.id, gen: a1.gen, world: w ? { gen: w.gen, seq: w.seq, by: w.by, age: Math.max(0, Date.now() - w.at), s: w.s } : null });
      return;
    }
    if (m.t === 'a1-enc') {
      try {
        const r = await directoryValue(this.env, 'a1-enc', { room: a.room, runId: run.id, uid: a.uid, gen: m.gen, on: m.on, attempt: m.attempt });
        // The answer names the attempt it answers; the leader acts only on the answer to its current attempt.
        this.send(ws, { t: 'a1-enc-ack', runId: run.id, gen: m.gen, on: m.on, attempt: m.attempt, current: r.current === true, enc: r.enc ? 1 : 0, entered: r.entered ? 1 : 0 });
      }
      catch (e) { if (e.status === 409 || e.status === 400) { this.send(ws, { t: 'a1-error', why: e.code }); return; } throw e; }
      return;
    }
    if (m.t === 'a1-stop') {
      try { await directoryValue(this.env, 'a1-stop', { room: a.room, runId: run.id, uid: a.uid, why: m.why }); }
      catch (e) { if (e.status === 409) { this.send(ws, { t: 'a1-error', why: e.code }); return; } throw e; }
      await this.broadcast();
      return;
    }
    await directoryValue(this.env, 'a1-handoff', { room: a.room, runId: run.id, uid: a.uid, reason: 'leave', snapshot: !!await this.db.get(key) });
    await this.broadcast();
  }
  /* A1: an absent leader is replaced once its slot window ran out; the Directory decides and is a no-op otherwise. It
     reads the room view the broadcast already fetched, so a run without run.a1 costs no extra call. */
  async a1Check(room) {
    if (!room || room.phase !== 'playing' || !room.run?.a1 || room.run.a1.stopped) return false;
    const snapshot = !!await this.db.get('a1:' + room.run.id);
    try { return (await directoryValue(this.env, 'a1-handoff', { room: room.room, runId: room.run.id, reason: 'absent', snapshot })).changed === true; }
    catch { return false; /* the next alarm repeats it */ }
  }
  async webSocketClose(ws, code, reason, clean) {
    try { ws.close(code === 1006 ? 1000 : code, reason); } catch { /* Already closed. */ }
    await this.offline(ws);
  }
  webSocketError(ws) { return this.offline(ws); }
  async offline(ws) {
    const a = ws.deserializeAttachment(); if (!a) return;
    try { await directoryValue(this.env, 'offline', a); } catch { /* A replaced socket or a closed room cannot reclaim a slot. */ }
    const room = await this.broadcast();
    if (await this.db.get('id')) {
      // A1: wake right after the leader slot window, so a lost leader is replaced well inside the members' link grace.
      const a1 = !!room && room.phase === 'playing' && !!room.run?.a1 && room.host === a.uid;
      await this.db.setAlarm(Date.now() + (a1 ? HOST_MS + 1000 : 30000));
    }
  }
  async alarm() {
    if (await this.a1Check(await this.broadcast())) await this.broadcast();
    for (const [key, queue] of await this.db.list({ prefix: 'queue:' })) {
      const alive = queue.filter(q => q.until > Date.now()); if (alive.length) await this.db.put(key, alive); else await this.db.delete(key);
    }
    if (await this.db.get('id')) await this.db.setAlarm(Date.now() + 30000);
  }
}
