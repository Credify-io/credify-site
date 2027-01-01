import {calendarHeaders} from './calendar.js';
import {activeAppointment} from './reminders.js';

const day=86400000;

// Recognize private attendance flags and legacy guest-free markers. A meeting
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
    if(active.p.credifyMissed===String(start)) markers.add(start);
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

// A reference identifies the approved request even after a move. Never infer
// attendance from an email address, a requested time or a calendar title.
export function attendanceService(oauth,owner,request=fetch,clock=Date.now) {
  const base='https://www.googleapis.com/calendar/v3/calendars/primary/events';
  return async function review(reference,action,version) {
    if(!/^[a-f0-9-]{36}$/.test(reference)) return {status:'invalid'};
    const headers=await calendarHeaders(oauth,request);
    const query=new URLSearchParams({privateExtendedProperty:'credifyReference='+reference,
      showDeleted:'false',maxResults:'2'});
    const response=await request(base+'?'+query,{headers,signal:AbortSignal.timeout(9000)});
    if(!response.ok) throw Error('Cannot review attendance');
    const page=await response.json();
    if(page.items?.length!==1 || page.nextPageToken) return {status:'not_booked'};
    const event=page.items[0],active=activeAppointment(event,0,owner);
    if(!active || active.p.credifyReference!==reference || active.p.credifyZoomSync)
      return {status:'not_booked'};
    const {start,p,guest}=active;
    const details={email:guest.email,start:start/1000,version:event.etag,test:active.test};
    const now=clock();
    if(now<Date.parse(event.end.dateTime)) return {...details,status:'too_early'};
    const marked=p.credifyMissed===String(start);
    if(!marked && now-start>=7*day) return {...details,status:'too_late'};
    const result={...details,status:marked?'marked':'attendance'};
    if(action!==(marked?'undo':'mark')) return result;
    if(version!==event.etag) return {status:'changed'};
    const save=await request(base+'/'+event.id+'?sendUpdates=none&conferenceDataVersion=1',{
      method:'PATCH',headers:{...headers,'If-Match':event.etag},signal:AbortSignal.timeout(9000),
      body:JSON.stringify({extendedProperties:{private:{...p,credifyMissed:marked?null:String(start)}}}),
    });
    if(save.status===412) return {status:'changed'};
    if(!save.ok) throw Error('Cannot save attendance');
    const updated=await save.json();
    if(updated.id!==event.id || !updated.etag ||
      (updated.extendedProperties?.private?.credifyMissed===String(start))===marked)
      throw Error('Attendance not verified');
    return {...details,version:updated.etag,status:marked?'attendance':'marked'};
  };
}
