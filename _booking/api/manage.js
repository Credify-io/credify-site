import { approvalTokens } from '../lib/approval.js';
import { manageHandler } from '../lib/manage.js';
import { sync, notify, notifyChange } from '../lib/zoom-runtime.js';

export default manageHandler({
  tokens:approvalTokens(process.env.BOOKING_APPROVAL_KEY),
  oauth:JSON.parse(process.env.BOOKING_CALENDAR_OAUTH),
  owner:process.env.BOOKING_SENDER,
  sync,notify,notifyChange,
});
