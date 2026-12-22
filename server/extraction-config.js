// Extraction (Amber Ebb) configuration and DRAFT numbers. The event is off unless EXTRACTION_ENABLED=true, so a
// deployment that copies these files shows no menu entry and every route answers 503 disabled. The window comes from
// EXTRACTION_START / EXTRACTION_END (epoch ms or ISO 8601 with an explicit zone); no backfill and no client clock.
// Every number below is DRAFT from DESIGN-EVENT-EXTRACTION-V1-20261107.md and is not a balance decision.
import { envStr } from './env.js';

export const EXTRACTION_EVENT = 'extraction';
export const EXTRACTION_RULES_VERSION = 1;
const DAY = 86400000, MAX_SPAN = 14 * DAY, CLAIM_GRACE = 7 * DAY;

// DRAFT. Grouped so a test can override one number without touching the rest (opts.rules).
export const EXTRACTION_DRAFT = Object.freeze({
  runMs: 20 * 60 * 1000 + 30 * 1000,
  windows: Object.freeze([3, 7, 11, 15, 18].map((minute, i) => Object.freeze({ n: i + 1, atMs: minute * 60000, ms: (i === 4 ? 60 : 45) * 1000 }))),
  holdMs: 5000, nightHoldMs: 8000, takeoffMs: 4000, networkMs: 2000, holdToleranceMs: 500,
  boxes: Object.freeze({ crate: 24, vault: 4, supply: 6, shard: 3 }),
  backpack: 12, boxGapMs: 2000,
  startGapMs: 20000, runsPerDay: 8,
  shardsPerValue: 1, valuePerMinute: 20000, opensPerMinute: 30, maxVaults: 4, maxValue: 60000,
  // AWAITING OWNER (rule #10): both tables ship EMPTY on purpose. No sale price exists, so a run sale and a hub sale are refused
  // ('price-unset'); no streak factor exists, so the finish payout is unchanged (a missing entry means x1000/1000).
  // salePricesByRarity: {rarity: tokens}; streakFactorPermille: [factor for s=1, s=2, ...] in thousandths.
  // Whether the streak factor also scales the run's sold balance is a reward-design choice AWAITING OWNER (rule #4); the draft
  // code scales only value * shardsPerValue and adds the sold balance unscaled.
  salePricesByRarity: Object.freeze({}), streakFactorPermille: Object.freeze([]),
  // Red night (SPEC v3.7): the end phase of every run, from the start of the FIFTH evacuation window (windows[4].atMs, an existing value,
  // not a new number) to the run deadline. lootMultiplierPermille scales the value of a box that is OPENED during the phase: 1000 = x1.0.
  // DRAFT PLACEHOLDER, AWAITING OWNER's playtests (rule #10): no 'better loot' number exists yet, so 1000 changes nothing.
  redNight: Object.freeze({ lootMultiplierPermille: 1000 }),
  // Rift reward (owner feedback 12.11 item 2: rifts give a chest instead of tickets). ECONOMY v1, team DRAFT: each won rift leaves one
  // deep-tier vault-roll item on the ground, at most riftRewards per run and at least riftGapMs apart (a rift fight alone takes longer).
  riftRewards: 3, riftGapMs: 60000,
  // Rift proof bounds (SPEC-EXTRACTION-RIFT-PROOF s3.5), server clock, net of pause, used only while EXTRACTION_RIFT_PROOF_ENABLED.
  // DRAFT PLACEHOLDERS, AWAITING OWNER's playtest (rule #10, the owner 19.11 Q2): riftMinFightMs is set from his fastest honest clear x 0.8,
  // one knob at a time. riftMaxFightMs covers the 120 s arena timer plus the intro card; riftSkewMs is client clock slack;
  // riftMinKillMs caps the reported kills at one per 100 ms of server fight time.
  riftMinFightMs: 20000, riftMaxFightMs: 180000, riftSkewMs: 5000, riftMinKillMs: 100,
  itemValue: Object.freeze({ 1: 10, 2: 25, 3: 60, 4: 150, 5: 400 }),
  depth: Object.freeze({ shore: 1, shallows: 1.8, deep: 3.2 }),
  track: Object.freeze([
    Object.freeze({ tier: 1, at: 40, shards: 20 }), Object.freeze({ tier: 2, at: 100, shards: 30 }),
    Object.freeze({ tier: 3, at: 200, shards: 40 }), Object.freeze({ tier: 4, at: 350, shards: 50 }),
    Object.freeze({ tier: 5, at: 550, shards: 60 }), Object.freeze({ tier: 6, at: 800, shards: 80 }),
    Object.freeze({ tier: 7, at: 1100, shards: 100 }), Object.freeze({ tier: 8, at: 1450, shards: 120 }),
    Object.freeze({ tier: 9, at: 1850, shards: 140 }), Object.freeze({ tier: 10, at: 2400, shards: 160 })
  ]),
  ach: Object.freeze({
    'first-evac': 20, 'ten-evacs': 50, 'hundred-boxes': 50, 'first-vault': 30, 'night-evac': 40,
    'epic-item': 40, 'big-run': 100, 'streak-3': 60
  }),
  prizes: Object.freeze([
    Object.freeze({ id: 'first', from: 1, to: 1, shards: 500 }), Object.freeze({ id: 'top10', from: 2, to: 10, shards: 300 }),
    Object.freeze({ id: 'top25', from: 11, to: 25, shards: 150 }), Object.freeze({ id: 'top100', from: 26, to: 100, shards: 50 })
  ]),
  market: Object.freeze({ offers: 5, refreshPrice: 60, refreshFactor: 1.5, refreshMax: 3,
    prices: Object.freeze({ 1: 40, 2: 90, 3: 220, 4: 520, 5: 1200 }) }),
  dupes: Object.freeze({ rates: Object.freeze({ 1: 5, 2: 10, 3: 25, 4: 60, 5: 150 }), shiny: 3, star: 0.25,
    qtyPerDeal: 5, perDay: 5, perEvent: 40, perSpeciesDay: 2, shardsDay: 1000, shardsEvent: 2000,
    rarityDay: Object.freeze({ 1: 5, 2: 4, 3: 3, 4: 2, 5: 1 }), rarityEvent5: 3, shinyDay: 2, shinyEvent: 6,
    cachesEvery: 10, cachesMax: 2, maxStars: 4 })
});

export function extractionEnabled(env = {}) {
  return envStr(env, 'EXTRACTION_ENABLED').toLowerCase() === 'true';
}

// Shore admission is independent of the seasonal calendar. A partial rollout is closed.
export const shoreRequested = env => envStr(env, 'EXTRACTION_SHORE_ENABLED').toLowerCase() === 'true';
export const shoreEnabled = env => shoreRequested(env) && extractionEnabled(env) &&
  ['TAKE', 'MOVE', 'PREP', 'STORAGE', 'PAYOUT'].every(part =>
    envStr(env, 'EXTRACTION_' + part + '_ENABLED').toLowerCase() === 'true');

export const SHORE_START_SQL = '(started_at - paused_total_ms)';
export const isShoreRun = run => JSON.parse(run.stats_json || '{}').route === 'shore';

/* Epoch milliseconds, or ISO 8601 with an explicit zone (a bare local time is refused, as in the event window). */
function when(text) {
  const s = String(text || '').trim();
  if (/^\d{12,15}$/.test(s)) return Number(s);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return NaN;
  return Date.parse(s);
}

/* The configured window, or null (no dates -> phase off). given: a window object or null from tests; undefined reads env. */
export function extractionWindow(env, given) {
  if (given !== undefined) return given;
  const start = when(envStr(env, 'EXTRACTION_START')), end = when(envStr(env, 'EXTRACTION_END'));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > MAX_SPAN) return null;
  const until = when(envStr(env, 'EXTRACTION_CLAIM_UNTIL'));
  const claimUntil = Number.isFinite(until) && until >= end && until - end <= CLAIM_GRACE ? until : end + CLAIM_GRACE;
  return { id: EXTRACTION_EVENT, start, end, claimUntil };
}

export function extractionPhase(window, now = Date.now()) {
  if (!window) return 'off';
  return now < window.start ? 'before' : now < window.end ? 'live' : 'after';
}

/* One shallow merge per group: a test overrides only the number it needs. */
export function extractionRules(overrides = null) {
  const base = EXTRACTION_DRAFT;
  if (!overrides || typeof overrides !== 'object') return base;
  const out = { ...base, ...overrides };
  for (const key of ['boxes', 'itemValue', 'depth', 'market', 'dupes', 'redNight']) {
    if (overrides[key] && typeof overrides[key] === 'object') out[key] = { ...base[key], ...overrides[key] };
  }
  if (overrides.dupes && typeof overrides.dupes === 'object') {
    out.dupes = { ...base.dupes, ...overrides.dupes };
    for (const key of ['rates', 'rarityDay']) {
      if (overrides.dupes[key] && typeof overrides.dupes[key] === 'object') out.dupes[key] = { ...base.dupes[key], ...overrides.dupes[key] };
    }
  }
  return out;
}

/* Absolute window bounds for a run, from its server start and the DRAFT minute offsets. */
export function windowBounds(startedAt, n, rules = EXTRACTION_DRAFT) {
  const w = rules.windows.find(x => x.n === n);
  if (!w) return null;
  return { n: w.n, startMs: startedAt + w.atMs, endMs: startedAt + w.atMs + w.ms };
}

/* Payout gate (wave split, owner batch 1 pending): with the event flag on but EXTRACTION_PAYOUT_ENABLED not exactly 'true',
   a finished run writes its receipt with shards 0 and touches neither the ledger nor the progress table. A flag, not a number. */
/* The Red night phase (SPEC v3.7): DERIVED from the server clock and the run row, never stored, never chosen by a client, no D1 write.
   'play' before redNightAt, 'red' from redNightAt up to and including the deadline, 'swarm' after it (the swarm trigger itself is not built;
   this is only the label). A resume shifts started_at and expires_at by the paused time (pt-extraction-pause.js), so redNightAt is on effective
   time; a paused run is evaluated at its pause instant, so a paused run never enters the Red night. */
export const redNightAt = (run, rules = EXTRACTION_DRAFT) => {
  const w = rules.windows.find(x => x.n === 5);
  return w ? Number(run.started_at) + w.atMs : null;
};
export function runPhase(run, now, rules = EXTRACTION_DRAFT) {
  const at = run.paused_since != null && run.status === 'active' ? Number(run.paused_since) : now, start = redNightAt(run, rules);
  if (start === null || !Number.isFinite(at)) return 'play';
  return at < start ? 'play' : at <= Number(run.expires_at) ? 'red' : 'swarm';
}

export function extractionPayoutEnabled(env = {}) {
  return envStr(env, 'EXTRACTION_PAYOUT_ENABLED').toLowerCase() === 'true';
}
