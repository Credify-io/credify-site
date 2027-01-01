import nodemailer from 'nodemailer';

const user = process.env.BOOKING_SENDER;
const pass = process.env.BOOKING_APP_PASSWORD;
const transport = nodemailer.createTransport({
  host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass },
  connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
  disableFileAccess: true, disableUrlAccess: true,
});

export function send(message) {
  if (!user || !pass) throw new Error('Booking email is not configured');
  return transport.sendMail({ ...message, from: { name: 'Credify', address: user } });
}
