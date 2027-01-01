import { createHash } from 'node:crypto';
import { DateTime } from 'luxon';
import { zone } from './approval.js';

const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const hash = text => createHash('sha256').update(text).digest('hex');

export function callDetails(method, value) {
  if (method === 'meet') return { method };
  if (typeof value !== 'string' || value.length > 1500) return null;
  if (method === 'phone') {
    const number = value.replace(/[ ().-]/g, '');
    return /^\+?\d{7,15}$/.test(number) ? {method, number} : null;
  }
  if (method !== 'zoom') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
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
  const id = 'cf' + hash('credify-strategy-' + (test ? 'test-' : '') + start);
  const label = test ? '[TEST ONLY] ' : '';
  const description = label + 'Your 20-minute Credify strategy call is confirmed. ';
  const event = {
    id, summary: label + 'Credify strategy call',
    start: stamp(start), end: stamp(start + 1200),
    attendees:[{email}], visibility:'private', guestsCanInviteOthers:false,
    guestsCanModify:false, guestsCanSeeOtherGuests:false,
    extendedProperties:{private:{credifyRequest:hash(start + ':' + email.toLowerCase()), method:call.method}},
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
  const pending = method === 'meet' && !event.hangoutLink;
  return {status:pending ? 'check_meet' : 'existing', method, calendar:event.htmlLink};
}

export function calendarService(oauth, request = fetch) {
  return async function schedule(booking, call) {
    const event = eventFor(booking, call);
    const auth = await request('https://oauth2.googleapis.com/token', {
      method:'POST', body:new URLSearchParams({...oauth,grant_type:'refresh_token'}), signal:AbortSignal.timeout(8000),
    });
    if (!auth.ok) throw new Error('Calendar sign-in unavailable');
    const {access_token} = await auth.json();
    if (!access_token) throw new Error('Calendar sign-in unavailable');
    const headers = {Authorization:'Bearer ' + access_token, 'Content-Type':'application/json'};
    const get = async path => {
      const response = await request(base + path,{headers,signal:AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error('Calendar lookup failed');
      return response.json();
    };
    const query = new URLSearchParams({
      timeMin:event.start.dateTime, timeMax:event.end.dateTime, singleEvents:'true',
      fields:'nextPageToken,items(id,status,transparency,attendees(self,responseStatus),htmlLink,hangoutLink,extendedProperties)',
    });
    const result = await get('?' + query);
    const items = result.items || [];
    const already = items.find(item => item.id === event.id);
    if (already) return existing(already,event);
    if (result.nextPageToken || items.some(item => item.status !== 'cancelled' && item.transparency !== 'transparent' &&
        !item.attendees?.some(a => a.self && a.responseStatus === 'declined'))) return {status:'conflict'};

    const inserted = await request(base + '?conferenceDataVersion=1&sendUpdates=all', {
      method:'POST', headers, body:JSON.stringify(event), signal:AbortSignal.timeout(15000),
    });
    if (inserted.status === 409) return existing(await get('/' + event.id),event);
    if (!inserted.ok) throw new Error('Calendar insert failed');
    let created = await inserted.json();
    if (created.id !== event.id) throw new Error('Unexpected calendar response');
    if (call.method === 'meet' && !created.hangoutLink) {
      for (const wait of [400, 1000, 2000]) {
        await new Promise(done => setTimeout(done,wait));
        created = await get('/' + event.id);
        if (created.hangoutLink) break;
      }
      if (!created.hangoutLink) return {status:'check_meet', calendar:created.htmlLink};
    }
    return {status:'confirmed', method:call.method, calendar:created.htmlLink};
  };
}
