import { button, renderEmail } from './email-layout.js';

const shortDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
});
const fullDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const pickerTime = /^((?:9|10|11):(?:00|30) AM|(?:12|[1-4]):(?:00|30) PM) ET$/;

// The picker sends a date without a year, followed by an Eastern wall time.
// Match the actual upcoming calendar days, even across New Year. The visitor's
// local tomorrow through day 14 can span today through day 15 in UTC.
export function resolveSlot(value, now) {
  const [date, time, extra] = value.split(' · ');
  if (extra !== undefined || !pickerTime.test(time)) return null;
  for (let offset = 0; offset <= 15; offset++) {
    const day = new Date(now + offset * 86_400_000);
    if ([0, 6].includes(day.getUTCDay()) || shortDate.format(day) !== date) continue;
    const [clock, period] = time.split(' ');
    const [hours, minutes] = clock.split(':').map(Number);
    const hour = hours % 12 + (period === 'PM' ? 12 : 0);
    return { date: fullDate.format(day), time: clock + ' ' + period, minutes: hour * 60 + minutes };
  }
  return null;
}

// Only the server-formatted calendar values appear in the client copy.
// Never reflect the business, name, free text, or other submission data.
export async function makeConfirmation(email, slot, replyTo) {
  const { date, time } = slot;
  const when = `${date} at ${time} Eastern Time`;
  const next = 'A Credify advisor will check availability and email you to confirm this time or suggest another.';
  const change = 'If you need a different time, reply to this email with a day and time that work for you.';
  const subject = `We received your call request for ${date} at ${time} ET`;
  const preview = 'Your requested time is pending. A Credify advisor will follow up by email.';
  const changeLink = `mailto:${replyTo}?subject=${encodeURIComponent('Change my strategy call request')}&body=${encodeURIComponent('I requested ' + when + '. I would prefer ')}`;
  const design = await renderEmail({
    slot, subject, preview,
    headline: ['Request', 'received.'],
    timeLabel: 'Your requested time',
    content: `<h2 style="margin:0 0 8px;font-size:19px;line-height:24px;font-weight:600">What happens next</h2>
          <p style="margin:0 0 24px">${next}</p>
          ${button(changeLink, 'Request a different time')}
          <p class="muted" style="margin:16px 0 0;font-size:14px;line-height:20px;letter-spacing:-0.22px;color:#6e6e73">Questions? Just reply to this email.</p>`,
    footer: `Someone requested a call at <a class="link" href="https://getcredify.io/" style="color:#0066cc;text-decoration:none">getcredify.io</a>. If it wasn’t you, you can ignore this email.`,
  });

  return {
    to: { address: email }, replyTo, subject, ...design,
    text: ['Credify · 20-minute strategy call', 'Request received.', 'You requested ' + when + '.',
      next, change, 'If you didn’t request this call, you can ignore this email.'].join('\n\n'),
    headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
    disableFileAccess: true, disableUrlAccess: true,
  };
}
