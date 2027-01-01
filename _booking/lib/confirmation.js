import { readFile } from 'node:fs/promises';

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

const font = "-apple-system,BlinkMacSystemFont,'SF Pro Display',Inter,'Helvetica Neue',Helvetica,Arial,sans-serif";
const table = 'role="presentation" border="0" cellspacing="0" cellpadding="0"';
const cid = 'requested-time@getcredify.io';

// Only the server-formatted calendar values appear in the client copy.
// Never reflect the business, name, free text, or other submission data.
export async function makeConfirmation(email, slot, replyTo) {
  const { date, time, minutes } = slot;
  const weekdayEnd = date.indexOf(', ') + 1;
  const when = `${date} at ${time} Eastern Time`;
  const next = 'A Credify advisor will check availability and email you to confirm this time or suggest another.';
  const change = 'If you need a different time, reply to this email with a day and time that work for you.';
  const subject = `We received your call request for ${date} at ${time} ET`;
  const preview = 'Your requested time is pending. A Credify advisor will follow up by email.';
  const changeLink = `mailto:${replyTo}?subject=${encodeURIComponent('Change my strategy call request')}&body=${encodeURIComponent('I requested ' + when + '. I would prefer ')}`;
  let clock;
  try {
    clock = await readFile(new URL('./clocks/' + minutes + '.png', import.meta.url));
  } catch {
    // An unavailable illustration should never prevent a receipt.
    console.warn('Booking clock unavailable');
  }
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="format-detection" content="date=no,telephone=no,address=no">
  <meta name="color-scheme" content="light dark">
  <title>${subject}</title>
  <style>
    table,td { mso-table-lspace:0; mso-table-rspace:0 }
    a[x-apple-data-detectors] { color:inherit!important;text-decoration:none!important }
    @media only screen and (min-width:375px) {
      .hero,.details { padding:28px 24px!important }
      .headline { font-size:40px!important;line-height:42px!important }
      .clock { width:96px!important;height:96px!important }
    }
    @media only screen and (min-width:541px) {
      .outer { padding:40px 16px!important }
      .hero { padding:32px 40px 40px!important }
      .details { padding:36px 40px 40px!important }
      .headline { font-size:56px!important;line-height:58px!important }
      .clock { width:136px!important;height:136px!important }
      .date { font-size:28px!important;line-height:34px!important }
      .footer { padding:24px 16px 0!important }
    }
    @media (prefers-color-scheme:dark) {
      .back { background-color:#111!important }
      .details { background-color:#1d1d1f!important;color:#f5f5f7!important }
      .date { color:#fff!important }
      .muted,.footer { color:#a1a1a6!important }
      .divider { border-color:#424245!important }
      .link { color:#2997ff!important }
    }
  </style>
</head>
<body class="back" style="margin:0;padding:0;background:#f5f5f7;font-family:${font};-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${preview}</div>
  <table ${table} width="100%" bgcolor="#f5f5f7" class="back">
    <tr><td class="outer" align="center" style="padding:16px 12px">
      <!--[if mso]><table role="presentation" width="600" border="0" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
      <table ${table} width="100%" style="max-width:600px;border-collapse:separate">
        <tr><td class="hero" bgcolor="#000000" style="padding:24px 16px;border-radius:28px 28px 0 0">
          <table ${table} width="100%">
            <tr>
              <td style="font-family:${font};font-weight:600;font-size:19px;line-height:24px;letter-spacing:-0.4px"><a style="color:#f5f5f7;text-decoration:none" href="https://getcredify.io/">Credify</a></td>
              <td align="right" style="font-family:${font};font-weight:400;font-size:14px;line-height:20px;color:#a1a1a6">Strategy call &nbsp;&middot;&nbsp; 20 min</td>
            </tr>
          </table>
          <table ${table} width="100%">
            <tr>
              <td valign="middle" style="padding-top:36px">
                <h1 class="headline" style="margin:0;font-family:${font};font-weight:600;font-size:32px;line-height:35px;letter-spacing:-1.2px;color:#f5f5f7">Request<br><span style="color:#a1a1a6">received.</span></h1>
              </td>
              ${clock ? `<td valign="middle" align="right" style="padding-top:36px"><img class="clock" alt="" src="cid:${cid}" width="76" height="76" style="display:block;border:0;width:76px;height:76px"></td>` : ''}
            </tr>
          </table>
        </td></tr>
        <tr><td class="details" bgcolor="#ffffff" style="border-radius:0 0 28px 28px;padding:24px 16px;font-family:${font};font-weight:400;font-size:17px;line-height:25px;letter-spacing:-0.37px;color:#1d1d1f">
          <p class="muted" style="margin:0 0 8px;font-size:14px;line-height:20px;font-weight:600;letter-spacing:-0.12px;color:#6e6e73">Your requested time</p>
          <p class="date" style="margin:0 0 4px;font-size:24px;line-height:29px;font-weight:600;color:#000000">${date.slice(0, weekdayEnd)} <span style="display:inline-block">${date.slice(weekdayEnd + 1)}</span></p>
          <p style="margin:0;font-size:19px;line-height:26px">${time} &middot; Eastern Time</p>
          <div class="divider" style="border-top:1px solid #d2d2d7;margin:28px 0;font-size:1px;line-height:1px">&nbsp;</div>
          <h2 style="margin:0 0 8px;font-size:19px;line-height:24px;font-weight:600">What happens next</h2>
          <p style="margin:0 0 24px">${next}</p>
          <table ${table}>
            <tr><td align="center" bgcolor="#0071e3" style="border-radius:99px;mso-padding-alt:12px 21px">
              <a href="${changeLink.replace('&', '&amp;')}" style="display:inline-block;padding:12px 21px;color:#ffffff;text-decoration:none;font-family:${font};font-weight:400;font-size:17px;line-height:20px">Request a different time</a>
            </td></tr>
          </table>
          <p class="muted" style="margin:16px 0 0;font-size:14px;line-height:20px;letter-spacing:-0.22px;color:#6e6e73">Questions? Just reply to this email.</p>
        </td></tr>
        <tr><td class="footer" align="center" style="padding:20px 12px;color:#6e6e73;font-family:${font};font-weight:400;font-size:12px;line-height:18px">
          Someone requested a call at <a class="link" href="https://getcredify.io/" style="color:#0066cc;text-decoration:none">getcredify.io</a>. If it wasn’t you, you can ignore this email.
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;

  return {
    to: { address: email }, replyTo, subject, html,
    text: ['Credify · 20-minute strategy call', 'Request received.', 'You requested ' + when + '.',
      next, change, 'If you didn’t request this call, you can ignore this email.'].join('\n\n'),
    headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
    attachments: clock ? [{
      filename: 'clock.png', content: clock, contentType: 'image/png', cid, contentDisposition: 'inline',
    }] : [],
    disableFileAccess: true, disableUrlAccess: true,
  };
}
