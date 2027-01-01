import nodemailer from 'nodemailer';
import { createHandler } from '../lib/booking.js';

export default createHandler(async message => {
  const user = process.env.BOOKING_SENDER;
  const pass = process.env.BOOKING_APP_PASSWORD;
  if (!user || !pass) throw new Error('Booking email is not configured');
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  // Fund@ is this sender's Workspace alias. Include its primary address on the
  // same message so Gmail puts self-addressed requests in the Inbox.
  return transport.sendMail({
    ...message,
    from: { name: 'Credify website', address: user },
    bcc: user,
  });
});
