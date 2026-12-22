/* Recover only an idle account lease; never cancel the room's run or edit claim evidence.
   P1-2: a bound host admission and registered participants exist for EVERY Mega run, so refusing on them locked the host
   out for the whole two-hour room lease after a dead run. The lease release keeps the room, the run, the roster, the
   admissions and every claim fence untouched (a late claim still settles by admission). It is refused only where the run
   already has settled evidence: an accepted claim receipt, a finalization or a recorded co-op run. The caller's own host
   admission is cancelled only when it provably has no progress (no encounter issued, no receipt, no finalization), so it
   stops holding one of the account's pending-admission slots; nothing that could pay a reward is touched. */
import { directoryValue, bad } from '../workers/coop/common.js';
export async function releaseIdleCoopLease(env, db, me, room) {
  const view = await directoryValue(env, 'check', { room, ...me });
  const run = view.run?.id;
  if (!run || !['prepared', 'playing'].includes(view.phase)) bad('room-in-run', 409);
  // Fail closed on missing schema/read failure. Source presence is not production-schema proof.
  const queries = [
    ['SELECT 1 AS found FROM c8_coop_claim_receipts WHERE room=? AND run=? LIMIT 1', room, run],
    ['SELECT 1 AS found FROM c8_coop_finalizations WHERE room=? AND run=? LIMIT 1', room, run],
    ['SELECT 1 AS found FROM coop_runs WHERE room=? AND run_id=? LIMIT 1', room, run]
  ];
  try { for (const [sql, ...args] of queries) if (await db.prepare(sql).bind(...args).first()) bad('room-in-run', 409); }
  catch (e) { if (e.status) throw e; bad('room-unavailable', 503); }
  const released = await directoryValue(env, 'release-idle-lease', { room, ...me, runId: run, revision: view.revision });
  if (view.host === me.uid) {
    try {
      await db.prepare(`UPDATE c8_mega_admissions SET state='cancelled' WHERE mode='coop-host' AND state='admitted' AND encounter_rev=0
        AND id IN (SELECT admission FROM c8_coop_admission_bindings WHERE account_id=? AND room=? AND run=?)
        AND NOT EXISTS(SELECT 1 FROM c8_mega_encounters WHERE admission=c8_mega_admissions.id)
        AND NOT EXISTS(SELECT 1 FROM c8_coop_claim_receipts WHERE admission=c8_mega_admissions.id)
        AND NOT EXISTS(SELECT 1 FROM c8_coop_finalizations WHERE admission_id=c8_mega_admissions.id)`).bind(me.uid, room, run).run();
    } catch { /* the lease is released; an uncancelled idle admission only keeps its slot until it expires */ }
  }
  return released;
}
