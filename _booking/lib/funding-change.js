import { DateTime } from 'luxon';
import { zone } from './approval.js';
import { renderEmail, button, table, escapeHTML } from './email-layout.js';
import { deliverClientEmail } from './client-delivery.js';

const desk = 'Fund@getcredify.io';
const display = ms => DateTime.fromMillis(ms, {zone, locale:'en-US'});
const methods = {meet:'Google Meet', zoom:'Zoom', phone:'Phone call'};

// Preserve just enough private context to identify the client after approval.
// The calendar guest and the client's links never receive the original intake.
export async function deskIdentity(tokens, booking, event) {
  if (!tokens || !booking.name || !booking.business) return {};
  const payload = {id:event.id, name:booking.name, business:booking.business};
  const encoded = await tokens.seal('desk-contact',payload,booking.start+365*86400).catch(()=>null);
  // Calendar limits each extended property to 1024 characters.
  return encoded?.length<=1024 ? {credifyContact:encoded} : {};
}

function appointmentSlot(event,when) {
  const start = display(when);
  const end = display(Date.parse(event.end.dateTime));
  const slot = {
    date:start.toFormat('cccc, LLLL d, yyyy'),
    time:start.toFormat('h:mm a')+' – '+end.toFormat('h:mm a'),
    minutes:start.hour*60+start.minute,
  };
  return {slot,duration:Math.round(end.diff(start,'minutes').minutes)};
}

export async function cancellationReceipt({event,from,email,test}) {
  const {slot,duration} = appointmentSlot(event,from);
  const href = 'https://getcredify.io/apply/';
  const label = 'Book another appointment';
  const subject = (test?'[TEST ONLY] ':'') + 'Your Credify call on ' +
    display(from).toFormat('LLL d') + ' has been cancelled';
  const copy = 'We’ve cancelled your strategy call and stopped reminders for this appointment.';
  const invite = 'When you’re ready, choose a new time that works for you.';
  const design = await renderEmail({
    slot,duration,subject,preview:slot.date+' · '+slot.time+' Eastern Time',
    headline:['Call','cancelled.'],timeLabel:'Cancelled appointment',
    content:`<p style="margin:0 0 16px">${copy}</p>
      <p style="margin:0 0 24px">${invite}</p>
      ${button(href,label)}
      <p class="muted" style="margin:20px 0 0;font-size:14px;line-height:20px;color:#6e6e73">Questions? Reply to this email.</p>`,
    footer:'Credify &nbsp;&middot;&nbsp; <a class="link" href="https://getcredify.io/" style="color:#0066cc;text-decoration:none">getcredify.io</a>',
  });
  return {
    to:{address:email},replyTo:desk,subject,...design,
    text:[copy,slot.date,slot.time+' Eastern Time',invite,label,href,'Questions? Reply to this email.'].join('\n\n'),
    headers:{'Auto-Submitted':'auto-generated','X-Auto-Response-Suppress':'All'},
    disableFileAccess:true,disableUrlAccess:true,
  };
}

export async function fundingChange({event,from,to,email,test},tokens) {
  const p = event.extendedProperties.private;
  const contact = p.credifyContact && await tokens.open('desk-contact',p.credifyContact).catch(()=>null);
  const {name,business} = contact?.id === event.id ? contact : {};
  const moved = Boolean(to);
  const {slot,duration} = appointmentSlot(event,to || from);
  const previous = display(from).toFormat('ccc, LLL d, yyyy · h:mm a')+' ET';
  const change = moved ? 'rescheduled' : 'cancelled';
  const method = methods[p.method] || 'Strategy call';
  const client = test ? business?.replace(/^\[TEST ONLY\] /,'') : business;
  const subject = (test?'[TEST ONLY] ':'') + 'Credify call ' + change + ' — ' + (client || email);
  const [local,domain] = email.split('@');
  const mailto = 'mailto:'+encodeURIComponent(local)+'@'+domain;
  const link = moved && /^https:\/\/(calendar|www)\.google\.com\/calendar[/?]/.test(event.htmlLink || '')
    ? event.htmlLink : null;
  const summary = moved ? 'Reminders will follow the new time.' : 'This time is available again. Reminders have stopped.';
  const design = await renderEmail({
    slot,subject,preview:`${method} · ${slot.date} · ${slot.time} ET`,
    duration,
    headline:['Call',moved?'moved.':'cancelled.'],
    timeLabel:moved?'New appointment time':'Cancelled appointment',
    content:`<table ${table} width="100%" style="table-layout:fixed"><tr>
      <td style="font:inherit;color:inherit;overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word">
        ${moved?`<p class="muted" style="margin:0 0 4px;color:#6e6e73;font-weight:600;font-size:14px;line-height:20px">Previous time</p>
        <p style="margin:0 0 24px">${previous}</p>`:''}
        <h2 style="margin:0 0 4px;font-size:24px;line-height:29px;font-weight:600">${escapeHTML(business || 'Client details')}</h2>
        ${name?`<p style="margin:0 0 4px">${escapeHTML(name)}</p>`:''}
        <p style="margin:0 0 16px"><a class="link" style="color:#0066cc;text-decoration:none" href="${escapeHTML(mailto)}">${escapeHTML(email)}</a></p>
        <p style="margin:0 0 20px"><strong>${method}</strong><br>${summary}</p>
        ${button(link || mailto,link?'View in Google Calendar':'Email client')}
      </td></tr></table>`,
    footer:'Credify &nbsp;&middot;&nbsp; Internal booking update',
  });
  return {
    to:{address:desk}, replyTo:{address:email}, subject, ...design,
    text:[
      'Client ' + change + ' a Credify strategy call.', method,
      (moved?'New time':'Cancelled appointment')+' · '+slot.date+' · '+slot.time+' Eastern Time',
      moved?'Previous time · '+previous:'',business,name,email,summary,link,
    ].filter(Boolean).join('\n'),
    headers:{'Auto-Submitted':'auto-generated','X-Auto-Response-Suppress':'All'},
    disableFileAccess:true,disableUrlAccess:true,
  };
}

export function changeNotifier({tokens,owner,send,waitUntil}) {
  return change => {
    // Keep the two deliveries independent after the calendar change commits.
    if (change.to === 0) {
      const receipt = async () => {
        const accepted = await deliverClientEmail(send,await cancellationReceipt(change));
        if (!accepted) throw Error('Client mailbox did not accept the receipt');
      };
      waitUntil(receipt().catch(()=>console.error('Client cancellation receipt failed')));
    }
    const task = async () => {
      const message = await fundingChange(change,tokens);
      // Self-addressed alias mail needs its primary mailbox copied for Inbox visibility.
      const accepted = await deliverClientEmail(send,{...message,bcc:owner});
      if (!accepted) throw Error('Funding mailbox did not accept the update');
    };
    waitUntil(task().catch(()=>console.error('Funding desk change notification failed')));
  };
}
