// Plausibility check for submitted runs, shared by POST /api/run and the unit tests. A run that fails is stored with
// flags='suspect' and kept off the leaderboard; the player is not told.
//
// Ceilings come from tools/stand-runs-v2.cjs on the rc-1.1b balance (21.10): an invincible partner with 400x damage, every
// experience multiplier at once and all three difficulty altars (+45% enemies) from the first second, Kanto, 40 minutes of
// game time; the higher of two starters at each point (raw rows in tools/stand-runs-v2-d4.json, -d7.json), with a margin
// (KILL_MARGIN for kills, MARGIN 1.5x for levels). Ordinary spawning stops at 30:00 (the final event), so kills flatten
// after 1800 s; the table keeps the last slope beyond its end, which only loosens the check. Earlier tables (1.2 balance,
// no altars) were 30-50% lower.

export const RULES_VERSION = 1;
export const MAX_TIME_S = 3600;
export const MIN_GAP_MS = 60 * 1000;
export const MARGIN = 1.5;
// Q37 (28.10): the kill-rate check alone gets a wider margin. Strong honest builds reach 35-44k kills by the 30:00 final
// event on the current balance, above 1.5x of the 21.10 stand (79 honest runs flagged on 28.10); the level check keeps
// MARGIN. ASSUMPTION: 2.25 until the owner picks the value (2.0 also clears all 79, with less room); a quick measure until
// STAND_KILLS is measured again on the current balance.
export const KILL_MARGIN = 2.25;

// [time_s, kills on the stand by then]; linear between points, the last slope beyond the table.
export const STAND_KILLS = [[0, 0], [60, 102], [120, 271], [180, 505], [300, 1197], [450, 2539], [600, 4287], [900, 8910], [1200, 13261], [1500, 17701], [1800, 22209]];
// [kills, level reached on the stand with that many kills].
export const STAND_LEVEL = [[0, 1], [34, 7], [242, 14], [599, 30], [1177, 38], [1929, 43], [3061, 50], [3877, 56], [5194, 62], [6883, 70], [9092, 76], [10487, 79], [13090, 82], [15265, 85], [18681, 88], [22232, 91], [22290, 92]];

function interp(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i], [x0, y0] = table[i - 1];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  const [xa, ya] = table[table.length - 2], [xb, yb] = table[table.length - 1];
  return yb + (yb - ya) / (xb - xa) * (x - xb);
}

export const killCeiling = t => Math.ceil(interp(STAND_KILLS, t) * KILL_MARGIN) + 30;
export const levelCeiling = kills => Math.ceil(interp(STAND_LEVEL, kills) * MARGIN) + 2;

/* Returns the list of reasons a run is implausible; empty means it can go on the board. lastAt: previous run time (ms) of this account. */
export function plausible(run, { now = Date.now(), lastAt = 0 } = {}) {
  const why = [];
  const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (!int(run.time_s, 1, MAX_TIME_S)) why.push('time');
  if (!int(run.kills, 0, 10_000_000)) why.push('kills-format');
  if (!int(run.level, 1, 10_000)) why.push('level-format');
  if (run.rules !== RULES_VERSION) why.push('rules');
  if (lastAt && now - lastAt < MIN_GAP_MS) why.push('too-often');
  if (!why.includes('time') && !why.includes('kills-format') && run.kills > killCeiling(run.time_s)) why.push('kill-rate');
  if (!why.includes('kills-format') && !why.includes('level-format') && run.level > levelCeiling(run.kills)) why.push('level');
  return why;
}

// ---------- 1.15 event scope ----------
// The Halloween event run (server/pt-event.js) has its own rules version and limits; the checks above are unchanged.
// A floor is two ordinary waves and a boss wave; the server re-derives what a cleared floor costs and refuses a report
// that skips it (owner decision 23.10: anti-fraud only, numbers from the bench with a margin, never loosened for a PASS).
export const EVENT_RULES_VERSION = 1;
export const EVENT_MAX_TIME_S = 7200;          // the finish window (real time since start, pauses included) is built on this
// Game time of one event run: the client ends it at 3540 s (js/data/event-halloween.js maxTimeS; a test keeps them in line).
export const EVENT_RUN_MAX_S = 3600;
export const EVENT_MAX_FLOORS = 999;
// The floor pace is anti-fraud, not balance (owner rule, 22.10): 60% of the fastest honest floor measured by the event client
// on a strong debug build (floors 1-7 and 10-15), rounded down and never above 40 s; 0 would mean not measured (40 s).
export const EVENT_FASTEST_FLOOR_S = 15.9;   // coder 5, 22.10: floor 1, partner 7, seed 777, 6 runs (tests/event-pace.spec.js)
export const EVENT_PACE_MARGIN = 0.6;
export const minFloorSeconds = fastest => (fastest > 0 ? Math.min(40, Math.floor(EVENT_PACE_MARGIN * fastest)) : 40);
export const EVENT_MIN_FLOOR_S = minFloorSeconds(EVENT_FASTEST_FLOOR_S);
// Fastest honest time of each floor on the same bench (minimum of 6 runs, game seconds). Floors 8-9 were not measured and
// take the faster neighbour (floor 7); every floor past the table takes the fastest endless floor (49.2 s, floor 11).
export const EVENT_FLOOR_PACE_S = Object.freeze([15.9, 19.4, 20.7, 29.3, 31.2, 39.3, 45.7, 45.7, 45.7, 51.6, 49.2, 63.6, 59.1, 57.8, 63.4]);
export const EVENT_ENDLESS_PACE_S = 49.2;
const PACE_SUM = [0];
for (let f = 1; f <= EVENT_MAX_FLOORS; f++) PACE_SUM.push(PACE_SUM[f - 1] + minFloorSeconds(EVENT_FLOOR_PACE_S[f - 1] || EVENT_ENDLESS_PACE_S));
/* Least game time (s) in which floors 1..n can be cleared: the sum of each floor's minimum. */
export const minEventFloorTime = n => PACE_SUM[Math.max(0, Math.min(EVENT_MAX_FLOORS, n | 0))];
/* Most floors a run of t seconds can have cleared. */
export function maxEventFloors(t) { let n = 0; while (n < EVENT_MAX_FLOORS && PACE_SUM[n + 1] <= t) n++; return n; }

// Waves: keep equal to js/data/event-halloween.js `wave` (a test compares them). An ordinary wave ends when every enemy of
// it is down or after `timeout` seconds; the boss wave ends when the boss is down.
export const EVENT_WAVE = Object.freeze({ waves: 3, base: 10, perFloor: 3, max: 40, timeout: 75 });
export const EVENT_KILL_MARGIN = 0.5;
/* Least kills for n cleared floors in floorTime_s seconds: every boss, plus half the enemies of every ordinary wave that
   cannot have ended by its timeout (each timed-out wave takes `timeout` seconds; the largest waves are assumed timed out). */
export function minEventKills(n, floorTime_s) {
  const sizes = [];
  for (let f = 1; f <= n; f++) for (let w = 1; w < EVENT_WAVE.waves; w++) sizes.push(Math.min(EVENT_WAVE.max, EVENT_WAVE.base + EVENT_WAVE.perFloor * (f - 1)));
  sizes.sort((a, b) => a - b);
  const timedOut = Math.min(sizes.length, Math.floor(Math.max(0, floorTime_s) / EVENT_WAVE.timeout));
  let cleared = 0; for (let i = 0; i < sizes.length - timedOut; i++) cleared += sizes[i];
  return n + Math.floor(cleared * EVENT_KILL_MARGIN);
}
/* Least level for n cleared floors: a level for every second floor. Far below any honest run (bosses past floor 3 need dozens
   of levels); it only refuses a level-1 report of a deep run. */
export const minEventLevel = n => 1 + Math.floor(Math.max(0, n) / 2);
export const EVENT_CANDLES_PER_FLOOR_MAP = 6;   // js/data/event-halloween.js candle.perFloor

/* Returns the reasons an event run is implausible; empty means it may earn candles and go on the event board. bosses and
   gengar are required: every cleared floor ends with its boss, and floor 7 is Gengar. */
export function plausibleEvent(run) {
  const why = [];
  const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (!int(run.time_s, 1, EVENT_RUN_MAX_S)) why.push('time');
  if (!int(run.floors, 0, EVENT_MAX_FLOORS)) why.push('floors-format');
  if (!int(run.kills, 0, 10_000_000)) why.push('kills-format');
  if (!int(run.level, 1, 10_000)) why.push('level-format');
  if (run.rules !== EVENT_RULES_VERSION) why.push('rules');
  if (why.length) return why;
  if (!int(run.floorTime_s, 0, run.time_s) || (run.floors === 0) !== (run.floorTime_s === 0)) why.push('floor-time');
  else if (minEventFloorTime(run.floors) > run.floorTime_s) why.push('floor-pace');
  if (run.floors > maxEventFloors(run.time_s)) why.push('floor-cap');
  if (run.gengar !== (run.floors >= 7)) why.push('gengar');
  if (run.bosses !== run.floors) why.push('bosses');
  if (!int(run.noHeal === undefined ? 0 : run.noHeal, 0, run.floors)) why.push('no-heal');
  if (!int(run.lit === undefined ? 0 : run.lit, 0, EVENT_CANDLES_PER_FLOOR_MAP * (run.floors + 1))) why.push('lit');
  if (run.kills < minEventKills(run.floors, Number.isSafeInteger(run.floorTime_s) ? run.floorTime_s : 0)) why.push('kills-low');
  if (run.level < minEventLevel(run.floors)) why.push('level-low');
  if (run.kills > killCeiling(run.time_s)) why.push('kill-rate');
  if (run.level > levelCeiling(run.kills)) why.push('level');
  return why;
}

/* ---------- Extraction (Amber Ebb) ---------- */
/* DRAFT sanity caps for a run the server itself built. The mode is 20 minutes with 37 boxes (24 crates, 4 vaults, 6
   supply, 3 shard nodes); the value rate is deliberately wide until the owner approves the balance (owner decision
   pending), so a lucky honest run is not flagged. The hard caps are structural: no run can open more vaults than the
   layout contains or carry more value than every box can hold. */
export const EXTRACTION_PLAUSIBLE = Object.freeze({
  valuePerMinute: 20_000, opensPerMinute: 30, maxVaults: 4, maxValue: 60_000, maxRunMs: 21 * 60_000
});

export function extractionValueCeiling(elapsedMs, r = EXTRACTION_PLAUSIBLE) {
  const minutes = Math.max(1, Math.max(0, Number(elapsedMs) || 0) / 60_000);
  return Math.floor(minutes * r.valuePerMinute);
}

/* Reasons an Extraction run may not earn Shards or go on the board: an invalid elapsed/format, a value above the
   elapsed ceiling or the structural maximum, more vaults than the layout has, or more opens than the elapsed rate.
   Empty means clean. The server owns value, boxes and time, so this is a backstop, not a trust decision. */
export function plausibleExtraction(run, r = EXTRACTION_PLAUSIBLE) {
  const why = [];
  const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (!int(run.elapsedMs, 0, r.maxRunMs)) why.push('time');
  if (!int(run.value, 0, Number.MAX_SAFE_INTEGER) || !int(run.opens, 0, 1_000_000) || !int(run.vaults, 0, 1_000_000)) why.push('format');
  if (why.length) return why;
  if (run.value > extractionValueCeiling(run.elapsedMs, r)) why.push('value-rate');
  if (run.value > r.maxValue) why.push('value-max');
  if (run.vaults > r.maxVaults) why.push('vaults');
  const openCap = Math.max(2, Math.floor(Math.max(1, run.elapsedMs / 60_000) * r.opensPerMinute));
  if (run.opens > openCap) why.push('opens');
  return why;
}
