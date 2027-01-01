import { DateTime } from 'luxon';
import { callDetails } from './calendar.js';
import { approvalTokens, zone } from './approval.js';
import { clientLinks } from './client-links.js';
import { button, escapeHTML, renderEmail, table } from './email-layout.js';

// Only use the guest-facing conferencing details on the saved event.
// A phone call uses the number the advisor approved, including any correction.
function instructions(call, event, replyTo) {
  if (call.method === 'phone') {
    if (!/^\+?\d{7,15}$/.test(call.number)) throw new Error('Missing phone number');
    const number = call.number.replace(/^(\+?1)?(\d{3})(\d{3})(\d{4})$/, (_,country,area,prefix,line) =>
      (country ? country + ' ' : '') + '(' + area + ') ' + prefix + '-' + line);
    return {
      title:'Phone call', copy:`Your Credify advisor will call you at ${number}. No dial-in is needed.`,
      href:'mailto:' + replyTo + '?subject=Update%20my%20phone%20number', label:'Update my number',
    };
  }
  const meet = call.method === 'meet';
  const url = new URL(meet ? event.hangoutLink : event.location);
  const valid = meet
    ? url.hostname === 'meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(url.pathname)
    : call.method === 'zoom' && callDetails('zoom',event.location)?.url;
  if (!valid || url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('Missing guest link');
  }
  return {
    title:meet ? 'Google Meet' : 'Zoom meeting',
    copy:'Use this link to join your Credify advisor at the scheduled time.',
    href:url.href, label:meet ? 'Join Google Meet' : 'Join Zoom meeting',
  };
}

function manageButtons(links) {
  const action = (href, label) => `<td align="center" style="border:1px solid #d2d2d7;border-radius:99px;mso-padding-alt:12px 16px">
    <a class="link" href="${escapeHTML(href)}" style="display:block;color:#0066cc;text-decoration:none;padding:12px 14px;font-size:14px;line-height:20px;font-weight:600">${label}</a>
  </td>`;
  return `<div class="divider" style="margin:24px 0 16px;border-top:1px solid #d2d2d7;font-size:1px;line-height:1px">&nbsp;</div>
    <table ${table}><tr>${action(links.reschedule,'Reschedule')}<td width="12">&nbsp;</td>${action(links.cancel,'Cancel')}</tr></table>`;
}

export async function confirmedCall(booking, call, event, replyTo, reminderMinutes = null, tokens = null) {
  const start = DateTime.fromISO(event.start.dateTime,{zone,locale:'en-US'});
  const end = DateTime.fromISO(event.end.dateTime,{zone,locale:'en-US'});
  if (event.status !== 'confirmed' || start.toSeconds() !== booking.start ||
      !end.isValid || end <= start || (!reminderMinutes && end.toSeconds() !== booking.start + 1200)) throw new Error('Unconfirmed time');
  const date = start.toFormat('cccc, LLLL d, yyyy');
  const time = start.toFormat('h:mm a') + ' – ' + end.toFormat('h:mm a');
  const slot = {date,time,minutes:start.hour * 60 + start.minute};
  const { title, copy, href, label } = instructions(call,event,replyTo);
  const countdown = reminderMinutes >= 60
    ? (reminderMinutes / 60) + (reminderMinutes === 60 ? ' hour' : ' hours')
    : reminderMinutes + ' minutes';
  const duration = Math.round(end.diff(start,'minutes').minutes);
  const previous = !reminderMinutes && booking.previousStart
    ? DateTime.fromMillis(booking.previousStart,{zone,locale:'en-US'}) : null;
  const oldDate = previous?.toFormat('cccc, LLLL d, yyyy');
  const oldTime = previous && previous.toFormat('h:mm a')+' – '+previous.plus({minutes:duration}).toFormat('h:mm a')+' Eastern Time';
  const subject = (booking.test ? '[TEST ONLY] ' : '') + (reminderMinutes
    ? 'Your Credify call starts in ' + countdown + ' · ' + start.toFormat('LLL d, h:mm a') + ' ET'
    : (previous ? 'Your Credify call is rescheduled for ' : 'Your Credify call is confirmed for ') + start.toFormat('LLL d') + ' at ' + start.toFormat('h:mm a') + ' ET');
  const key = process.env.BOOKING_APPROVAL_KEY;
  const signer = tokens || (key && approvalTokens(key));
  const links = signer && await clientLinks(signer,event);
  const help = links ? 'These links are private. Please don’t forward this email.' : 'Need to reschedule? Reply to this email.';
  const design = await renderEmail({
    slot, subject, preview:`${title} · ${date} · ${time} Eastern Time`,
    headline:reminderMinutes ? ['Call','reminder.'] : previous ? ['New','time.'] : ['You’re','booked.'],
    timeLabel:reminderMinutes ? 'Starting in ' + countdown : previous ? 'New confirmed time' : 'Confirmed time',
    duration,
    content:`${previous ? `<p class="muted" style="margin:0 0 4px;font-size:14px;font-weight:600;color:#6e6e73">Previous appointment</p>
      <p style="margin:0 0 20px">${oldDate}<br>${oldTime}</p>
      <p style="margin:0 0 24px">You’re all set. We’ve updated your invitation and reminders for the new time.</p>` : ''}
      <h2 style="margin:0 0 8px;font-size:19px;line-height:24px;font-weight:600">${title}</h2>
      <p style="margin:0 0 24px">${escapeHTML(copy)}</p>
      ${button(href,label)}
      ${links ? manageButtons(links) : ''}
      <p class="muted" style="margin:20px 0 0;font-size:14px;line-height:20px;letter-spacing:-0.22px;color:#6e6e73">${help}</p>`,
    footer:'Credify &nbsp;&middot;&nbsp; <a class="link" href="https://getcredify.io/" style="color:#0066cc;text-decoration:none">getcredify.io</a>',
  });
  return {
    to:{address:booking.email}, replyTo, subject, ...design,
    text:[reminderMinutes ? 'Your Credify strategy call starts in ' + countdown + '.' : previous ? 'Your Credify call has been rescheduled. New confirmed time' : 'Your 20-minute Credify strategy call is confirmed.',date + '\n' + time + ' Eastern Time',
      ...(previous ? ['Previous appointment\n'+oldDate+'\n'+oldTime] : []),
      title + '\n' + copy, call.method === 'phone' ? 'Reply to update your phone number.' : href,
      ...(links ? ['Reschedule\n' + links.reschedule,'Cancel\n' + links.cancel] : []),help].join('\n\n'),
    headers:{'Auto-Submitted':'auto-generated','X-Auto-Response-Suppress':'All'},
    disableFileAccess:true, disableUrlAccess:true,
  };
}
