import { enabled, service } from '../lib/campaign-runtime.js';
import { reminderHandler, runReminders } from '../lib/reminders.js';
import { send } from '../lib/mail.js';
import { sync } from '../lib/zoom-runtime.js';

const oauth=JSON.parse(process.env.BOOKING_CALENDAR_OAUTH);
export default reminderHandler(process.env.CRON_SECRET, async () => {
  // A Zoom outage must not block unrelated reminders.
  const counts=await runReminders({oauth,owner:process.env.BOOKING_SENDER,send});
  if(sync) {
    const result=await sync.retry(oauth);
    if(result.completed) console.log('Zoom changes recovered',result.completed);
    if(result.failed) {
      console.error('Pending Zoom changes',result.failed);
      counts.failed+=result.failed;
    }
  }
  const minute=new Date().getUTCMinutes();
  if(enabled && minute%5===0) {
    const result=await service.run({scanOnly:minute%15!==0});
    counts.failed+=result.failed;
    if(result.sent || result.failed) console.log('Rebooking emails',result);
  }
  return counts;
});
