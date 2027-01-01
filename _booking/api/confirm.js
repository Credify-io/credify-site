import { attendanceService } from '../lib/attendance.js';
import { service, enabled, trackChange } from '../lib/campaign-runtime.js';
import { approvalTokens } from '../lib/approval.js';
import { calendarService } from '../lib/calendar.js';
import { confirmationHandler } from '../lib/confirmation-handler.js';
import { zoomService } from '../lib/zoom.js';
import { confirmedCall } from '../lib/confirmed-call.js';
import { deliverClientEmail } from '../lib/client-delivery.js';
import { send } from '../lib/mail.js';

const tokens = approvalTokens(process.env.BOOKING_APPROVAL_KEY);
const zoom = process.env.BOOKING_ZOOM ? zoomService(JSON.parse(process.env.BOOKING_ZOOM),fetch,tokens) : null;
const desk = 'Fund@getcredify.io';
export default confirmationHandler({
  tokens,
  progress:enabled ? service.progress : null,
  attendance:attendanceService(JSON.parse(process.env.BOOKING_CALENDAR_OAUTH),process.env.BOOKING_SENDER),
  autoZoom: Boolean(zoom),
  schedule: calendarService(JSON.parse(process.env.BOOKING_CALENDAR_OAUTH), fetch, zoom,
    async (booking,call,event) => {
      trackChange({email:booking.email,test:booking.test});
      return deliverClientEmail(send, await confirmedCall(booking,call,event,desk));
    }, tokens),

  async sendCode(pin) {
    const info = await send({
      to:desk, bcc:process.env.BOOKING_SENDER, subject:'Credify booking verification code',
      text:`Enter ${pin} on the Credify booking page to verify this browser. Your code expires in 10 minutes. Do not share it. If you did not request a code, ignore this message.`,
    });
    if (!info.accepted.some(address => address.toLowerCase() === desk.toLowerCase())) throw new Error('Verification unavailable');
  },
});
