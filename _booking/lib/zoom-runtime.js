import { approvalTokens } from './approval.js';
import { zoomManager } from './zoom.js';
import { zoomSync } from './zoom-sync.js';
import { confirmedCall } from './confirmed-call.js';
import { deliverClientEmail } from './client-delivery.js';
import { send } from './mail.js';

export async function notify(booking,call,event) {
  const mail=await confirmedCall(booking,call,event,'Fund@getcredify.io');
  return deliverClientEmail(send,mail);
}

const config=process.env.BOOKING_ZOOM;
export const sync=config ? zoomSync({
  connect:zoomManager(JSON.parse(config),approvalTokens(process.env.BOOKING_APPROVAL_KEY)),
  owner:process.env.BOOKING_SENDER,notify,
}) : null;
