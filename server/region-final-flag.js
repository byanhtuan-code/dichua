// T040: the regional final-boss win mark flag, kept apart so server/pt-cloud.js can read it without an import cycle.
// The mark runs its own server run (migration 0055) and does not depend on the run-clear proof.
import { envStr } from './env.js';
export const regionFinalEnabled = env => envStr(env, 'REGION_FINAL_MARK_ENABLED').toLowerCase() === 'true';
