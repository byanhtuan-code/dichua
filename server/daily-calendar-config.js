// Calendar economy knobs that are still the owner's call. Every value here is a DRAFT / AWAITING OWNER (rule #4):
// do not retune them without his word, and change one knob at a time. server/daily-calendar.js holds no reward number.
//
// Price of buying back one missed day, in dust. DRAFT: 150 was confirmed on 27 October, playtest still pending.
export const DAILY_CALENDAR_RECOVERY_COST = 150;

// Ordinary days rotate by day number. DRAFT / AWAITING OWNER (27 October schedule, values unchanged by the move).
export const DAILY_CALENDAR_ORDINARY_REWARDS = Object.freeze([
  Object.freeze({ dust: 60 }), Object.freeze({ t1: 2 }), Object.freeze({ egg: 'common' })
]);
// Bonus days of the 30-day cycle (also the crowned cells). DRAFT / AWAITING OWNER. Days 14 and 30 each carry one universal Mega Stone
// (`stone: 1`) in addition to their other rewards; whether each is really paid is decided by the knobs below. Day-30 tickets: DAILY_CALENDAR_DAY30_TICKETS.
export const DAILY_CALENDAR_SPECIAL_REWARDS = Object.freeze({
  7: Object.freeze({ dust: 200, t10: 1 }),
  14: Object.freeze({ dust: 250, t10: 1, egg: 'rare', stone: 1 }),
  21: Object.freeze({ dust: 300, t10: 1 }),
  28: Object.freeze({ dust: 350, t10: 1, egg: 'ultra' }),
  30: Object.freeze({ dust: 300, stone: 1 })
});

// OWNER VALUE (owner 14.11 20:11, not a draft): day 30 pays 100 single tickets (t1) on top of its dust and stone.
export const DAILY_CALENDAR_DAY30_TICKETS = Object.freeze({ t1: 100, t10: 0 });

// Day 14 grants one universal Mega Stone in every 30-day cycle, added to its dust, ticket and egg (owner 14.11 20:11). DRAFT /
// AWAITING OWNER. With false only the day-14 stone is dropped; day 30 is governed by DAILY_CALENDAR_STONE_EVERY_CYCLE.
export const DAILY_CALENDAR_D14_STONE = true;

// Day 30 grants one universal Mega Stone in every 30-day cycle. DRAFT / AWAITING OWNER. With false the stone is dropped
// from the day-30 reward ONLY (state, schedule, claim, recovery): no ledger row is written for day 30; day 14 is unaffected.
export const DAILY_CALENDAR_STONE_EVERY_CYCLE = true;

// When a paid recovery has just closed the 30-day cycle, the free claim of the same UTC day stays BLOCKED
// ('cycle-closed') until the owner chooses between "allow both" and "one per day". AWAITING OWNER.
export const DAILY_CALENDAR_BLOCK_FREE_CLAIM_AFTER_CLOSING_RECOVERY = true;
