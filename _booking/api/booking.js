import { waitUntil } from '@vercel/functions';
import nodemailer from 'nodemailer';
import { createHandler } from '../lib/booking.js';

const user = process.env.BOOKING_SENDER;
const pass = process.env.BOOKING_APP_PASSWORD;
const transport = nodemailer.createTransport({
  host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass },
  connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
  disableFileAccess: true, disableUrlAccess: true,
});

function send(message) {
  if (!user || !pass) throw new Error('Booking email is not configured');
  return transport.sendMail({ ...message, from: { name: 'Credify', address: user } });
}

export default createHandler({
  // Gmail suppresses self-addressed alias mail. Only copy the primary
  // Workspace inbox on the internal request, never on the customer's receipt.
  sendRequest: message => send({ ...message, bcc: user }),
  sendReceipt: send,
  waitUntil,
});
