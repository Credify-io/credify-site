import { trackChange } from '../lib/campaign-runtime.js';
import { waitUntil } from '@vercel/functions';
import { createHandler } from '../lib/booking.js';
import { approvalTokens } from '../lib/approval.js';
import { send } from '../lib/mail.js';

const user = process.env.BOOKING_SENDER;
const key = process.env.BOOKING_APPROVAL_KEY;

export default createHandler({
  approval: key && process.env.BOOKING_CALENDAR_OAUTH ? approvalTokens(key, undefined, user) : null,
  // Gmail suppresses self-addressed alias mail. Only copy the primary
  // Workspace inbox on the internal request, never on the customer's receipt.
  sendRequest: message => send({ ...message, bcc: user }),
  sendReceipt: send,
  onRequest:email=>trackChange({email}),
  waitUntil,
});
