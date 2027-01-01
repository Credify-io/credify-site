import { waitUntil } from '@vercel/functions';
import { deskNotifier } from './funding-change.js';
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

const tokens=approvalTokens(process.env.BOOKING_APPROVAL_KEY);
export const notifyDesk=deskNotifier({tokens,owner:process.env.BOOKING_SENDER,send,waitUntil});
const config=process.env.BOOKING_ZOOM;
export const sync=config ? zoomSync({
  connect:zoomManager(JSON.parse(config),tokens),
  owner:process.env.BOOKING_SENDER,notify,notifyDesk,
}) : null;
