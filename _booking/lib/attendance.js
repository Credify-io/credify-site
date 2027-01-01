import {calendarHeaders} from './calendar.js';
import {activeAppointment} from './reminders.js';

const day=86400000;

// Only a *separate*, organizer-created, guest-free marker counts. A meeting
// ending, a declined invitation or a missing video log says nothing about attendance.
export function attendance(items,owner,now) {
  const markers=new Set(),calls=new Map(),latest=new Map();
  for(const event of items) {
    const start=Date.parse(event.start?.dateTime);
    if(event.status!=='confirmed' || !Number.isFinite(start)) continue;
    if(event.summary?.trim().toLowerCase()==='credify no-show' && event.organizer?.self &&
        event.creator?.self && !event.attendees?.length && !event.recurringEventId &&
        Date.parse(event.created)>=start+1200000) markers.add(start);
    const active=activeAppointment(event,0,owner);
    if(!active || active.test) continue;
    const email=active.guest.email.toLowerCase();
    latest.set(email,Math.max(start,latest.get(email)||0));
    const entries=calls.get(start)||[];
    entries.push({email,end:Date.parse(event.end.dateTime),pending:active.p.credifyZoomSync});
    calls.set(start,entries);
  }
  const missed=new Map();
  for(const start of markers) {
    const records=calls.get(start);
    if(records?.length!==1) continue;
    const {email,end,pending}=records[0];
    if(end<=now && !pending && latest.get(email)===start) missed.set(email,start);
  }
  return {latest,missed};
}

export async function readAttendance(oauth,owner,now,request=fetch) {
  const headers=await calendarHeaders(oauth,request);
  const params=new URLSearchParams({singleEvents:'true',showDeleted:'false',maxResults:'500',
    timeMin:new Date(now-40*day).toISOString(),timeMax:new Date(now+60*day).toISOString(),
    fields:'nextPageToken,items(id,etag,summary,created,status,start,end,creator(self),organizer(self,email),attendees(email),recurringEventId,extendedProperties)'});
  const items=[];
  do {
    const r=await request('https://www.googleapis.com/calendar/v3/calendars/primary/events?'+params,
      {headers,signal:AbortSignal.timeout(9000)});
    if(!r.ok) throw Error('Cannot verify current bookings');
    const page=await r.json();
    items.push(...page.items||[]);
    if(!page.nextPageToken) break;
    params.set('pageToken',page.nextPageToken);
  } while(true);
  return attendance(items,owner,now);
}
