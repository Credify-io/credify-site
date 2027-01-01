import { approvalTokens } from '../lib/approval.js';
import { manageHandler } from '../lib/manage.js';
import { confirmedCall } from '../lib/confirmed-call.js';
import { deliverClientEmail } from '../lib/client-delivery.js';
import { send } from '../lib/mail.js';

export default manageHandler({
  tokens:approvalTokens(process.env.BOOKING_APPROVAL_KEY),
  oauth:JSON.parse(process.env.BOOKING_CALENDAR_OAUTH),
  owner:process.env.BOOKING_SENDER,
  async notify(booking,call,event) {
    const mail=await confirmedCall(booking,call,event,'Fund@getcredify.io');
    return deliverClientEmail(send,mail);
  },
});
