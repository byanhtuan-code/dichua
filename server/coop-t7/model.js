import { bad } from '../../workers/coop/common.js';

export const uint = (n, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= 0 && n <= max;
export const key = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s);
const counters = ['timeMs', 'kills', 'level', 'bosses', 'minis', 'megas', 't1', 't10'];
const eventKinds = new Set(['copy', 'shiny', 'egg', 'progress']);

// No client balance/dust delta is accepted. Preserve event identity, including unresolved events.
export function observation(input, elapsedMs) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad('observation');
  if (Object.keys(input).some(k => !['checkpoint', 'seq', 'final', 'counters', 'events'].includes(k))) bad('observation');
  if (!key(input.checkpoint) || !uint(input.seq) || input.seq < 1 || typeof input.final !== 'boolean') bad('observation');
  if (!input.counters || Object.keys(input.counters).length !== counters.length ||
      counters.some(k => !uint(input.counters[k]))) bad('counters');
  if (input.counters.timeMs > elapsedMs) bad('server-time', 409);
  if (!Array.isArray(input.events) || input.events.length > 128) bad('events');
  const seen = new Set();
  const events = input.events.map(e => {
    if (!e || Object.keys(e).some(k => !['id', 'kind', 'dex', 'value'].includes(k)) ||
        !key(e.id) || seen.has(e.id) || !eventKinds.has(e.kind) || !uint(e.dex, 10000) ||
        !uint(e.value)) bad('event');
    seen.add(e.id);
    return { id: e.id, kind: e.kind, dex: e.dex, value: e.value };
  }).sort((a, b) => a.id.localeCompare(b.id));
  return { checkpoint: input.checkpoint, seq: input.seq, final: input.final,
    counters: Object.fromEntries(counters.map(k => [k, input.counters[k]])), events };
}

export function monotone(prev, next) {
  if (prev.final || counters.some(k => next.counters[k] < prev.counters[k])) bad('regression', 409);
  const items = new Map(next.events.map(e => [e.id, JSON.stringify(e)]));
  if (prev.events.some(e => items.get(e.id) !== JSON.stringify(e))) bad('event-regression', 409);
}

const comparable = p => JSON.stringify({ checkpoint: p.checkpoint, final: p.final, counters: p.counters, events: p.events });
// An absent or disputed final remains pending. Never collapse a missing report to zero.
export function reconcile(rows, roster, subject) {
  const byCheckpoint = new Map();
  for (const row of rows) {
    if (row.subject !== subject || !roster.includes(row.reporter)) continue;
    const payload = JSON.parse(row.payload);
    let group = byCheckpoint.get(payload.checkpoint);
    if (!group) byCheckpoint.set(payload.checkpoint, group = new Map());
    group.set(row.reporter, payload);
  }
  const confirmed = [];
  for (const group of byCheckpoint.values()) {
    if (group.size !== roster.length) continue;
    const values = [...group.values()];
    if (values.every(p => comparable(p) === comparable(values[0]))) confirmed.push(values[0]);
  }
  confirmed.sort((a, b) => b.counters.timeMs - a.counters.timeMs || b.seq - a.seq);
  const final = confirmed.find(p => p.final);
  return { status: final ? 'confirmed' : 'pending', confirmed: final || confirmed[0] || null };
}
