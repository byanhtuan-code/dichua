// The daily reward calendar is dormant unless the deployment opts in. It has its own switch: the C8 Mega economy
// (C8_MEGA_ENABLED) stays off and independent, and neither flag turns the other on.
export const dailyCalendarEnabled = (env = {}) => env.DAILY_CALENDAR_ENABLED === 'true';
export function dailyCalendarDisabled() {
  return new Response(JSON.stringify({ error: 'daily-calendar-disabled', disabled: true }), {
    status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
