import { handleDailyCalendar } from '../../server/daily-calendar.js';
import { dailyCalendarEnabled, dailyCalendarDisabled } from '../../server/daily-calendar-policy.js';
export const onRequest = ({ request, env }) => dailyCalendarEnabled(env) ? handleDailyCalendar(request, env) : dailyCalendarDisabled();
