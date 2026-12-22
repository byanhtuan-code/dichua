/* P2 #8 profile aggregations: pure helpers and the exact SQL, so the D1 handler stays one query per section and the
 * rules can be tested against a real SQLite schema. Mode travels inside the existing build JSON; no schema change. */

export const RUN_MODES = ['classic', 'coop', 'duel', 'event', 'daily'];

/* Coarse run mode from the stored build JSON; older rows have no mode and stay 'unknown'. */
export function runMode(json) {
  try {
    const b = JSON.parse(json || '{}');
    return RUN_MODES.includes(b.mode) ? b.mode : 'unknown';
  } catch { return 'unknown'; }
}

/* Records: ranked runs plus co-op history. A suspect or hidden run is not a public record, so co-op is the only
 * non-ranked flag accepted here; the mode column tells the two apart. */
export const RECORDS_SQL = `SELECT region, COALESCE(json_extract(build, '$.mode'), '') AS mode, MAX(time_s) AS time, MAX(kills) AS kills
  FROM runs WHERE account_id = ? AND flags IN ('', 'coop') GROUP BY region, mode`;

/* Specialist: the player's own seasonal board rows, so the place comes from best_runs and the public board filter
 * instead of scanning runs. One row per partner is kept, best time first. */
export const SPECIALIST_SQL = `SELECT b.partner, b.region, b.time_s AS time FROM best_runs b
  WHERE b.scope = ? AND b.account_id = ? AND b.partner > 0 ORDER BY b.time_s DESC LIMIT 12`;

/* Best time and best kills per region and mode. Times are survival seconds, so the maximum is the record; the two
 * maxima may belong to different runs and are reported separately, never merged into one invented row. */
export function profileRecords(rows) {
  const out = [];
  for (const r of rows || []) {
    if (!r || typeof r.region !== 'string' || !r.region) continue;
    const mode = RUN_MODES.includes(r.mode) ? r.mode : 'unknown';
    if (!out.some(x => x.region === r.region && x.mode === mode)) out.push({ region: r.region, mode, time: Number(r.time) || 0, kills: Number(r.kills) || 0 });
  }
  return out;
}

/* Specialist rows: one per partner, best time first, at most three, each with the place read from its own board row. */
export function profileSpecialist(rows, limit = 3) {
  const seen = new Set(), out = [];
  for (const r of rows || []) {
    if (!r || !Number.isSafeInteger(r.partner) || r.partner <= 0 || seen.has(r.partner)) continue;
    if (typeof r.region !== 'string' || !r.region) continue;
    seen.add(r.partner);
    out.push({ partner: r.partner, region: r.region, time: Number(r.time) || 0, rank: Number.isSafeInteger(r.rank) && r.rank > 0 ? r.rank : null });
    if (out.length >= limit) break;
  }
  return out;
}

/* A submitted run may only add a known mode; teammate names are not accepted from clients (A3 F2: the server cannot
 * verify them, and a crafted string would be published as another player's nickname). */
export function cleanRunExtras(mode) {
  return RUN_MODES.includes(mode) ? { mode } : {};
}
