import { handleCalendar } from '../../server/c8-calendar.js';
import { c8MegaEnabled, c8MegaDisabled } from '../../server/c8-release-policy.js';
import { dailyCalendarEnabled } from '../../server/daily-calendar-policy.js';
// Once the daily calendar is switched on, claims move to /api/daily-calendar: both routes keep separate progress, so a
// second claim path would pay the same day twice (dust, tickets, eggs). Reads stay open.
export const onRequest = ({ request, env }) => !c8MegaEnabled(env) ? c8MegaDisabled()
  : dailyCalendarEnabled(env) && request.method === 'POST'
    ? new Response(JSON.stringify({ error: 'calendar-moved' }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
    : handleCalendar(request, env);
