/* T041 unified seasons: flags and numbers. Spec ops/specs/SPEC-SEASONS-145-20261117.md, owner «9. да, делаем» (24.11,
   spec recommendations taken as the answers). Everything not stated by the owner is marked DRAFT and listed in
   work/T041/RESULT.md for the owner; a DRAFT reward amount is null, and a board whose amounts are null grants nothing even with
   its reward flag on (no invented economy). */
import { envStr } from './env.js';

/* SEASONS_ENABLED (server): OFF = no season route, no stamp, no extra field anywhere (byte-identical to main). */
export const seasonsEnabled = env => envStr(env, 'SEASONS_ENABLED').toLowerCase() === 'true';
/* SEASON_REWARDS_<BOARD> per board: OFF = standings shown, no grant planned, no mail. */
export const REWARD_BOARDS = Object.freeze(['clans', 'coop', 'duel']);
export const seasonRewardsOn = (env, board) => REWARD_BOARDS.includes(board) && seasonsEnabled(env) &&
  envStr(env, 'SEASON_REWARDS_' + board.toUpperCase()).toLowerCase() === 'true';

/* Q1 (owner via the recommendation): 4 weeks, Monday 00:00 UTC to Monday 00:00 UTC. The first start is INT's reviewed
   input to tools/seasons-plan.cjs (the first Monday after the enabling release is in prod), never a default here. */
export const SEASON_DAYS = 28;
/* DRAFT: how long a finished season stays visible as "final" next to the new one; mirrors the season pass's 7 claim days. */
export const SEASON_CLAIM_DAYS = 7;
/* Close timing is the owner's choice (RESULT.md options A/B). A (spec, default): SEASON_SETTLE_HOURS unset or 0 = close on the
   first season request after ends_at, once the whole pre-cutoff receipt backlog is drained. B: SEASON_SETTLE_HOURS = 72 =
   wait 72 h after ends_at first (late writes keep their season meanwhile). Integer hours 0..168; anything else reads as 0. */
export function seasonSettleMs(env = {}) {
  const v = envStr(env, 'SEASON_SETTLE_HOURS');
  const h = /^\d{1,3}$/.test(v) ? Number(v) : 0;
  return h <= 168 ? h * 3600000 : 0;
}
/* Technical bound, not economy: frozen rows per board bucket (reward tiers end at place 50). */
export const SEASON_FINAL_TOP = 100;
/* Technical bound: mails delivered per request while a closed season is being paid out. */
export const SEASON_GRANT_CHUNK = 20;
/* Q3 (owner via the recommendation): solo region boards get a "This season" tab and no rewards. */
export const SEASON_BOARDS = Object.freeze(['solo', 'clans', 'coop', 'duel']);

/* Q4: the tier shape #1 / #2-3 / #4-10 / #11-25 / #26-50 (owner, for Clans; recommended "the same shape" for Co-op and Duel). */
export const SEASON_TIERS = Object.freeze([[1, 1], [2, 3], [4, 10], [11, 25], [26, 50]]);
/* Clans: amounts stated by the owner (spec Q4, DECISIONS.md:2222): 1000 / 650 / 400 / 250 / 150 dust per eligible member.
   The "plus a frame" part has no frame id or art yet: DRAFT, not granted. Co-op (per team member) and Duel: set by
   MAIN + Fable on the owner's delegation (ledger T041 #1344, #1351; MAIN default, not confirmed). */
export const SEASON_REWARDS = Object.freeze({
  clans: Object.freeze([1000, 650, 400, 250, 150].map(dust => Object.freeze({ dust }))),
  coop: Object.freeze([500, 300, 200, 120, 80].map(dust => Object.freeze({ dust }))),
  duel: Object.freeze([600, 400, 250, 150, 100].map(dust => Object.freeze({ dust })))
});
/* Clans "plus a frame" (spec Q4: "The Season 1 reward frame gets its own id and art"). DRAFT: no frame id and no art exist
   yet, so no frame is granted; when the owner gives the art, the id goes here and into the frame list (server FRAME_RE). */
export const SEASON_CLAN_FRAME = null;
/* Clan member eligibility (owner, spec Q4): joined >= 7 days before the end, 10 runs, >= 500 points, >= 1/4 of the clan
   average. "Runs" and "points" are the member's own season rows for that clan; the average is the clan's season points
   divided by its members at the end (DRAFT reading of "clan average", see RESULT.md). */
export const CLAN_ELIGIBILITY = Object.freeze({ joinedDaysBeforeEnd: 7, minRuns: 10, minPoints: 500, minShareOfAverage: 0.25 });

export const tierOf = place => SEASON_TIERS.findIndex(([a, b]) => place >= a && place <= b);
export function rewardFor(board, place) {
  const table = SEASON_REWARDS[board];
  const i = tierOf(place);
  return Array.isArray(table) && i >= 0 && table[i] ? table[i] : null;
}
export const SEASON_ID_RE = /^s[1-9]\d{0,4}$/;
export const seasonMail = board => 'i18n:seasons.mail.' + board;
export const seasonGiftTag = (season, board) => `season:${season}:${board}`;

/* The rows INT writes (tools/seasons-plan.cjs): count seasons of SEASON_DAYS from a Monday 00:00 UTC. */
export function seasonPlan(firstStartIso, count = 1, fromNo = 1, createdAt = Date.now()) {
  const start = Date.parse(firstStartIso);
  if (!/^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/.test(firstStartIso) || !Number.isFinite(start) || new Date(start).getUTCDay() !== 1)
    throw Error('season start must be a Monday 00:00:00Z');
  if (!Number.isSafeInteger(count) || count < 1 || count > 26 || !Number.isSafeInteger(fromNo) || fromNo < 1) throw Error('season count');
  const len = SEASON_DAYS * 86400000;
  return Array.from({ length: count }, (_, i) => {
    const no = fromNo + i, startsAt = start + i * len, endsAt = startsAt + len;
    return { id: 's' + no, no, startsAt, endsAt, claimUntil: endsAt + SEASON_CLAIM_DAYS * 86400000, createdAt };
  });
}
