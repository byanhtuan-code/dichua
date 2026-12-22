// Reward table shared by /api/daily-calendar and the legacy /api/calendar, so both routes pay and record the same gift.
// All numbers live in server/daily-calendar-config.js (DRAFT / AWAITING OWNER).
import { DAILY_CALENDAR_STONE_EVERY_CYCLE, DAILY_CALENDAR_D14_STONE, DAILY_CALENDAR_DAY30_TICKETS,
  DAILY_CALENDAR_ORDINARY_REWARDS as ORDINARY, DAILY_CALENDAR_SPECIAL_REWARDS as SPECIAL } from './daily-calendar-config.js';

export const CYCLE_DAYS = 30;
export const dayOfCycle = ordinal => (ordinal - 1) % CYCLE_DAYS + 1;
export const isMajorDay = ordinal => Object.hasOwn(SPECIAL, dayOfCycle(ordinal));

export function calendarReward(ordinal) {
  const day = dayOfCycle(ordinal);
  const reward = { ...(SPECIAL[day] || ORDINARY[(day - 1) % ORDINARY.length]) };
  // Each stone slot has its own knob: switching one off never strips the other.
  if (day === 14 && !DAILY_CALENDAR_D14_STONE) delete reward.stone;
  if (day === 30) {
    if (!DAILY_CALENDAR_STONE_EVERY_CYCLE) delete reward.stone;
    for (const type of ['t1', 't10']) if (DAILY_CALENDAR_DAY30_TICKETS[type] > 0) reward[type] = DAILY_CALENDAR_DAY30_TICKETS[type];
  }
  return reward;
}

// Per-slot provenance of the universal stone in the account ledger. One key per slot and cycle, so the day-14 stone can
// never suppress the day-30 stone (INSERT ... ON CONFLICT DO NOTHING). Issued `daily30-N` keys are never renamed.
export const stoneProvenance = (ordinal, cycle) => `daily${dayOfCycle(ordinal)}-${cycle}`;
