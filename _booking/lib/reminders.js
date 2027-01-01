import { timingSafeEqual } from 'node:crypto';
import { bookingId, bookingKey, calendarHeaders, callDetails } from './calendar.js';
import { confirmedCall } from './confirmed-call.js';
import { deliverClientEmail } from './client-delivery.js';

export const offsets = [1440, 360, 180, 60, 30, 5];
const minute = 60_000;
const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const fields = 'id,etag,status,start,end,organizer(self,email),attendees(email,responseStatus),extendedProperties,location,hangoutLink,description,recurringEventId';
const iso = ms => new Date(ms).toISOString();

// Use the original signed-off guest even when staff move an event or add guests.
// A client can never subscribe other guests by forwarding a Calendar invitation.
export function activeAppointment(event, now, owner) {
  const p = event.extendedProperties?.private;
  if (event.status !== 'confirmed' || !event.etag || !event.organizer?.self ||
      event.organizer.email?.toLowerCase() !== owner.toLowerCase() || event.recurringEventId ||
      p?.credifyReminders !== 'v1' || p.zoomStage === 'pending') return null;
  const original = Number(p.credifyStart);
  const approved = Number(p.credifyApproved);
  const start = Date.parse(event.start?.dateTime);
  const end = Date.parse(event.end?.dateTime);
  if (!Number.isSafeInteger(original) || !(approved > 0) || !(start > now) || !(end > start)) return null;
  const generation = Number(p.credifyGeneration || 0);
  const test = event.id === bookingId(original,true,generation);
  if (!test && event.id !== bookingId(original,false,generation)) return null;
  const guest = event.attendees?.find(a => a.email && bookingKey(original,a.email) === p.credifyRequest);
  if (!guest || (test && guest.email.toLowerCase() !== owner.toLowerCase())) return null;
  return {guest, start, approved, test, p};
}

export function dueReminder(event, now, owner) {
  const active = activeAppointment(event,now,owner);
  if (!active || active.p.credifyZoomSync || active.guest.responseStatus === 'declined') return null;
  const {guest,start,approved,test,p} = active;
  const minutes = offsets.find(n => {
    const due = start - n * minute;
    // Allow two additional scheduler ticks for a short outage. Never backfill
    // lead times that were already past when staff approved the appointment.
    return approved <= due && due <= now && now < due + 3 * minute;
  });
  if (!minutes) return null;
  const key = 'credifyNotice' + minutes;
  if (p[key] === String(start)) return null;
  const booking = {start:start / 1000,email:guest.email,test};
  return {booking,minutes,key,value:String(start)};
}

export function currentCall(event) {
  const method = event.extendedProperties.private.method;
  if (method === 'meet') return {method};
  if (method === 'zoom') return callDetails(method,event.location);
  // Only use the advisor-approved phone instruction, never arbitrary event text.
  const number = event.description?.match(/Your advisor will call you at (\+?\d{7,15})\./)?.[1];
  return method === 'phone' && number ? callDetails(method,number) : null;
}

export async function runReminders({oauth, owner, send, request = fetch, clock = Date.now}) {
  const headers = await calendarHeaders(oauth,request);
  const now = clock();
  const query = new URLSearchParams({
    privateExtendedProperty:'credifyReminders=v1', timeMin:iso(now),
    timeMax:iso(now + 1441 * minute), showDeleted:'false', maxResults:'250',
    fields:'nextPageToken,items(' + fields + ')',
  });
  const counts = {sent:0, failed:0, skipped:0};
  const queue = [];
  for (;;) {
    const page = await request(base + '?' + query,{headers,signal:AbortSignal.timeout(9000)});
    if (!page.ok) throw new Error('Calendar reminder query failed');
    const data = await page.json();
    for (const event of data.items || []) {
      if (dueReminder(event,now,owner)) queue.push(event);
    }
    if (!data.nextPageToken) break;
    query.set('pageToken',data.nextPageToken);
  }

  async function processEvent(event) {
    const due = dueReminder(event,clock(),owner);
    if (!due) return 'skipped';
    const {booking,minutes,key,value} = due;
    const call = currentCall(event);
    if (!call) return 'failed';
    const message = await confirmedCall(booking,call,event,'Fund@getcredify.io',minutes);
    // Claim before delivery. Google rejects stale versions, including overlapping
    // invocations, moved/cancelled events and guests that recently declined.
    const p = event.extendedProperties.private;
    const claim = await request(base + '/' + event.id + '?sendUpdates=none&fields=id,extendedProperties', {
      method:'PATCH', headers:{...headers,'If-Match':event.etag}, signal:AbortSignal.timeout(9000),
      body:JSON.stringify({extendedProperties:{private:{...p,[key]:value}}}),
    });
    if ([404,410,412].includes(claim.status)) return 'skipped';
    if (!claim.ok || (await claim.json()).extendedProperties?.private?.[key] !== value) return 'failed';
    return await deliverClientEmail(send,message) ? 'sent' : 'failed';
  }

  // Bookings use half-hour slots. Keep SMTP concurrency bounded if several
  // different lead times coincide in the same minute.
  const worker = async () => {
    while (queue.length) {
      const status = await processEvent(queue.shift()).catch(() => 'failed');
      counts[status]++;
    }
  };
  await Promise.all(Array.from({length:Math.min(queue.length,3)},worker));
  return counts;
}

export function reminderHandler(secret, run) {
  return async (req,res) => {
    res.setHeader('Cache-Control','private, no-store');
    const expected = Buffer.from('Bearer ' + secret);
    const actual = Buffer.from(req.headers.authorization || '');
    if (!secret || req.method !== 'GET' || actual.length !== expected.length || !timingSafeEqual(actual,expected)) {
      return res.status(401).end();
    }
    try {
      const counts = await run();
      if (counts.sent || counts.failed) console.log('Credify reminders',counts);
      return res.status(counts.failed ? 502 : 200).json(counts);
    } catch {
      console.error('Credify reminder run failed');
      return res.status(503).json({error:'Reminder service unavailable'});
    }
  };
}
