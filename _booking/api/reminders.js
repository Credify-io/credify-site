import { reminderHandler, runReminders } from '../lib/reminders.js';
import { send } from '../lib/mail.js';

export default reminderHandler(process.env.CRON_SECRET, () => runReminders({
  oauth:JSON.parse(process.env.BOOKING_CALENDAR_OAUTH),
  owner:process.env.BOOKING_SENDER, send,
}));
