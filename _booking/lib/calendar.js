import { deskIdentity } from './funding-change.js';
import { createHash } from 'node:crypto';
import { DateTime } from 'luxon';
import { zone } from './approval.js';

const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const hash = text => createHash('sha256').update(text).digest('hex');

export function callDetails(method, value, autoZoom = false) {
  if (method === 'meet') return { method };
  if (method === 'zoom' && autoZoom && !value) return {method, generate:true};
  if (typeof value !== 'string' || value.length > 1500) return null;
  if (method === 'phone') {
    const number = value.replace(/[ ().-]/g, '');
    return /^\+?\d{7,15}$/.test(number) ? {method, number} : null;
  }
  if (method !== 'zoom') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        [...url.searchParams.keys()].some(key => key.toLowerCase() === 'zak') ||
        !/(^|\.)zoom\.(us|com)$/i.test(url.hostname) ||
        !/^\/(j\/\d{9,11}|my\/[\w.-]+|wc\/join\/\d{9,11})\/?$/.test(url.pathname)) return null;
    return {method, url:url.href};
  } catch { return null; }
}

export function eventFor(booking, call) {
  const {start, email, test} = booking;
  const stamp = seconds => ({dateTime: DateTime.fromSeconds(seconds, {zone}).toISO({suppressMilliseconds:true}), timeZone: zone});
  // Every attempt to book the same slot uses one Google event ID, even when
  // concurrent requests hit different instances. Keep self-tests separate.
  const id = bookingId(start,test,booking.generation);
  const label = test ? '[TEST ONLY] ' : '';
  const description = label + 'Your 20-minute Credify strategy call is confirmed. ';
  const event = {
    id, summary: label + 'Credify strategy call',
    start: stamp(start), end: stamp(start + 1200),
    attendees:[{email}], visibility:'private', guestsCanInviteOthers:false,
    guestsCanModify:false, guestsCanSeeOtherGuests:false,
    extendedProperties:{private:{credifyRequest:bookingKey(start,email), method:call.method, ...(booking.generation ? {credifyGeneration:String(booking.generation)} : {})}},
  };
  if (call.method === 'meet') {
    event.description = description + 'Join using the Google Meet link in this invitation.';
    event.conferenceData = {createRequest:{requestId:id,conferenceSolutionKey:{type:'hangoutsMeet'}}};
  } else if (call.method === 'phone') {
    event.location = 'Phone call';
    event.description = description + 'Your advisor will call you at ' + call.number + '.';
  } else {
    event.location = call.url;
    event.description = description + 'Use the Zoom link in the location field to join.';
  }
  return event;
}

function existing(event, expected) {
  if (event.status === 'cancelled') return {status:'cancelled'};
  if (event.extendedProperties?.private?.credifyRequest !== expected.extendedProperties.private.credifyRequest) {
    return {status:'conflict'};
  }
  const method = event.extendedProperties.private.method;
  if (event.extendedProperties.private.zoomStage === 'pending') return {status:'zoom_pending',calendar:event.htmlLink};
  const pending = method === 'meet' && !event.hangoutLink;
  return {status:pending ? 'check_meet' : 'existing', method, calendar:event.htmlLink};
}

export async function calendarHeaders(oauth, request = fetch) {
  const auth = await request('https://oauth2.googleapis.com/token', {
    method:'POST', body:new URLSearchParams({...oauth,grant_type:'refresh_token'}), signal:AbortSignal.timeout(8000),
  });
  if (!auth.ok) throw new Error('Calendar sign-in unavailable');
  const {access_token} = await auth.json();
  if (!access_token) throw new Error('Calendar sign-in unavailable');
  return {Authorization:'Bearer ' + access_token, 'Content-Type':'application/json'};
}

export function bookingKey(start,email) {
  return hash(start + ':' + email.toLowerCase());
}

export function bookingId(start,test,generation = 0) {
  return 'cf' + hash('credify-strategy-' + (test ? 'test-' : '') + start + (generation ? '-' + generation : ''));
}

export function calendarService(oauth, request = fetch, createZoom = null, notify = null, tokens = null) {
  return async function schedule(booking, call) {
    const event = eventFor(booking, call);
    const headers = await calendarHeaders(oauth,request);
    const get = async path => {
      const response = await request(base + path,{headers,signal:AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error('Calendar lookup failed');
      return response.json();
    };
    const query = new URLSearchParams({
      timeMin:event.start.dateTime, timeMax:event.end.dateTime, singleEvents:'true',
      fields:'nextPageToken,items(id,etag,status,transparency,attendees(self,responseStatus),htmlLink,hangoutLink,extendedProperties)',
    });
    const result = await get('?' + query);
    const items = result.items || [];
    // A moved appointment keeps its Google ID. Cancelled IDs also remain
    // reserved by Google. A fresh request may reuse the freed time, but an
    // old approval must never recreate the old client's appointment.
    const prior = items.find(item => item.extendedProperties?.private?.credifyRequest === event.extendedProperties.private.credifyRequest);
    if (prior && prior.id !== event.id && prior.extendedProperties.private.zoomStage !== 'pending') return existing(prior,event);
    if (prior && prior.id !== event.id && prior.extendedProperties.private.zoomStage === 'pending') {
      const version = Number(prior.extendedProperties.private.credifyGeneration);
      if (version > 0 && version <= 8 && prior.id === bookingId(booking.start,booking.test,version)) {
        return schedule({...booking,generation:version},call);
      }
    }
    const already = items.find(item => item.id === event.id);
    const occupiedId = async () => {
      const other = await get('/' + event.id);
      const released = other.status === 'cancelled' || (other.start?.dateTime &&
        Date.parse(other.start.dateTime) !== booking.start * 1000);
      if (released && booking.iat * 1000 > Date.parse(other.updated) && (booking.generation || 0) < 8) {
        return schedule({...booking,generation:(booking.generation || 0)+1},call);
      }
      return existing(other,event);
    };
    // A private hold serializes concurrent approvals across Vercel instances.
    // A failed/ambiguous Zoom request can be completed with a pasted link.
    const hold = already?.extendedProperties?.private;
    const resume = hold?.credifyRequest === event.extendedProperties.private.credifyRequest &&
      hold?.zoomStage === 'pending' && already.status !== 'cancelled';
    if (already && !resume) return existing(already,event);
    if (resume && call.generate) return {status:'zoom_pending',calendar:already.htmlLink};
    if (result.nextPageToken || items.some(item => item !== already && item.status !== 'cancelled' && item.transparency !== 'transparent' &&
        !item.attendees?.some(a => a.self && a.responseStatus === 'declined'))) return {status:'conflict'};

    if (call.generate && !createZoom) return {status:'zoom_unavailable'};
    let reservation = resume ? already : null;
    if (call.generate) {
      const draft = {
        id:event.id, start:event.start, end:event.end, visibility:'private',
        summary:(booking.test ? '[TEST ONLY] ' : '') + 'Credify strategy call (pending Zoom)',
        extendedProperties:{private:{...event.extendedProperties.private,zoomStage:'pending'}},
      };
      const reserve = await request(base + '?conferenceDataVersion=1&sendUpdates=none', {
        method:'POST', headers, body:JSON.stringify(draft), signal:AbortSignal.timeout(10000),
      });
      if (reserve.status === 409) return occupiedId();
      if (!reserve.ok) throw new Error('Calendar reservation failed');
      reservation = await reserve.json();
      if (!reservation.etag || reservation.id !== event.id) throw new Error('Invalid calendar hold');
      try {
        const meeting = await createZoom(booking,event.id);
        const generated = callDetails('zoom',meeting?.url || meeting);
        if (!generated?.url || !/^https:\/\/[^/]+\/j\/\d+/.test(generated.url)) throw new Error('Invalid guest link');
        event.location = generated.url;
        if (meeting.binding) event.extendedProperties.private.credifyZoom = meeting.binding;
      } catch {
        return {status:'zoom_pending',calendar:reservation.htmlLink};
      }
    }
    if (reservation) {
      if (!reservation.etag) throw new Error('Calendar hold version unavailable');
      event.extendedProperties.private.zoomStage = 'complete';
    }
    // Only a final event, never a private Zoom hold, can trigger reminders.
    Object.assign(event.extendedProperties.private, {
      ...(booking.reference ? {credifyReference:booking.reference} : {}),
      ...await deskIdentity(tokens,booking,event),
      credifyReminders:'v1', credifyStart:String(booking.start), credifyApproved:String(Date.now()),
    });
    const destination = base + (reservation ? '/' + event.id : '') + '?conferenceDataVersion=1&sendUpdates=all';
    const inserted = await request(destination, {
      method:reservation ? 'PUT' : 'POST',
      headers:reservation ? {...headers,'If-Match':reservation.etag} : headers,
      body:JSON.stringify(event), signal:AbortSignal.timeout(12000),
    });
    if (inserted.status === 409 || inserted.status === 412) return occupiedId();
    if (!inserted.ok) throw new Error('Calendar insert failed');
    let created = await inserted.json();
    if (created.id !== event.id) throw new Error('Unexpected calendar response');
    if (call.method === 'meet' && !created.hangoutLink) {
      for (const wait of [400, 1000, 2000, 4000, 6000]) {
        await new Promise(done => setTimeout(done,wait));
        try { created = await get('/' + event.id); }
        catch { continue; }
        if (created.status === 'cancelled') return {status:'cancelled'};
        if (created.hangoutLink) break;
      }
      if (!created.hangoutLink) return {status:'check_meet', calendar:created.htmlLink};
    }
    // Only the winning insert/hold update sends mail. Replays and failed
    // reservations return above. A mail failure must not undo an invitation.
    const outcome = {status:'confirmed', method:call.method, calendar:created.htmlLink};
    if (notify) {
      try { outcome.emailSent = await notify(booking,call,created) === true; }
      catch { outcome.emailSent = false; }
      if (!outcome.emailSent) console.error('Booking saved but client confirmation email unverified');
    }
    return outcome;
  };
}
