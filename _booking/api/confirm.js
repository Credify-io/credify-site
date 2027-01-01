import { approvalTokens } from '../lib/approval.js';
import { calendarService } from '../lib/calendar.js';
import { confirmationHandler } from '../lib/confirmation-handler.js';
import { send } from '../lib/mail.js';

const desk = 'Fund@getcredify.io';
export default confirmationHandler({
  tokens: approvalTokens(process.env.BOOKING_APPROVAL_KEY),
  schedule: calendarService(JSON.parse(process.env.BOOKING_CALENDAR_OAUTH)),
  async sendCode(pin) {
    const info = await send({
      to:desk, bcc:process.env.BOOKING_SENDER, subject:'Credify booking verification code',
      text:`Enter ${pin} on the Credify booking page to verify this browser. Your code expires in 10 minutes. Do not share it. If you did not request a code, ignore this message.`,
    });
    if (!info.accepted.some(address => address.toLowerCase() === desk.toLowerCase())) throw new Error('Verification unavailable');
  },
});
