import {activeAppointment} from './reminders.js';
import {calendarHeaders} from './calendar.js';
import {zone} from './approval.js';
import {DateTime} from 'luxon';

const base='https://www.googleapis.com/calendar/v3/calendars/primary/events';
const stamp=ms=>({dateTime:DateTime.fromMillis(ms,{zone}).toISO({suppressMilliseconds:true}),timeZone:zone});
const pending={status:'sync_pending'};
const lease=90_000;

// Save the operation on the private organizer copy before modifying Zoom.
// A lost network response can then be recovered by the next scheduler pass.
export function zoomSync({connect,owner,notify,notifyChange,request=fetch,clock=Date.now}) {
  async function edit(headers,event,change,updates='none') {
    const url=base+'/'+event.id+'?sendUpdates='+updates+(change?'&conferenceDataVersion=1':'');
    const response=await request(url,{
      method:change?'PATCH':'DELETE', headers:{...headers,'If-Match':event.etag},
      ...(change?{body:JSON.stringify(change)}:{}),signal:AbortSignal.timeout(12000),
    });
    if (response.status===412) return null;
    if (!response.ok) throw Error('Calendar sync failed');
    return change ? response.json() : true;
  }

  async function finish(headers,event,meeting) {
    try {
      const p=event.extendedProperties.private;
      const from=Number(p.zoomFrom);
      const to=Number(p.zoomTo);
      if (p.credifyZoomSync!=='v1' || !Number.isSafeInteger(from) || from<=0 ||
          !Number.isSafeInteger(to) || to<0 || Date.parse(event.start.dateTime)!==(to || from)) return pending;
      const remote=await meeting.apply(from,to);
      if(!to) {
        if(remote!==null || !await edit(headers,event,null,'all')) return pending;
        const active=activeAppointment(event,0,owner);
        if (active) notifyChange?.({event,from,to,email:active.guest.email,test:active.test});
        return {status:'cancelled',zoomSynced:true};
      }
      if(remote?.start!==to || !remote.url) return pending;
      const changed=remote.url!==event.location;
      const saved=await edit(headers,event,{
        ...(changed?{location:remote.url}:{}),
        extendedProperties:{private:{...p,credifyZoomSync:null,zoomFrom:null,zoomTo:null,zoomLease:null}},
      },changed?'all':'none');
      if(!saved) return pending;
      const live=activeAppointment(saved,clock(),owner);
      if(!live || live.start!==to || saved.location!==remote.url) return {status:'contact'};
      notifyChange?.({event:saved,from,to,email:live.guest.email,test:live.test});
      let emailSent=false;
      try {
        emailSent=await notify({previousStart:from,email:live.guest.email,start:to/1000,test:live.test},
          {method:'zoom',url:remote.url},saved)===true;
      } catch { /* Both schedules are already updated. */ }
      if(!emailSent) console.error('Zoom change saved but client email unverified');
      return {status:'rescheduled',current:to,emailSent,zoomSynced:true};
    } catch {
      console.error('Zoom sync pending. Calendar retry scheduled.');
      return pending;
    }
  }

  async function change(headers,event,to) {
    const active=activeAppointment(event,clock(),owner);
    if(!active || !active.p.credifyZoom || active.p.method!=='zoom') return {status:'contact'};
    if(active.p.credifyZoomSync) return pending;
    const meeting=await connect(event);
    if(meeting.original ? meeting.original.start!==active.start : Boolean(to)) return {status:'contact'};
    const now=clock();
    const next=await edit(headers,event,{
      ...(to?{start:stamp(to),end:stamp(to+1200000)}:{}),
      extendedProperties:{private:{...active.p,credifyZoomSync:'v1',zoomFrom:String(active.start),
        zoomTo:String(to),zoomLease:String(now+lease),...(to?{credifyApproved:String(now)}:{})}},
    },to?'all':'none');
    if (!next) return {status:'changed'};
    return finish(headers,next,meeting);
  }

  async function retry(oauth) {
    const headers=await calendarHeaders(oauth,request);
    const params=new URLSearchParams({privateExtendedProperty:'credifyZoomSync=v1',showDeleted:'false',
      maxResults:'100',fields:'nextPageToken,items(id,status,start,end,etag,extendedProperties,location,attendees(email,responseStatus),organizer(self,email),recurringEventId)'});
    let completed=0,failed=0;
    const queue=[];
    for (;;) {
      const response=await request(base+'?'+params,{headers,signal:AbortSignal.timeout(9000)});
      if(!response.ok) throw Error('Pending operations unavailable');
      const page=await response.json();
      for(const item of page.items||[]){
        const active=activeAppointment(item,0,owner);
        if(active?.p.method==='zoom' && active.p.credifyZoom && active.p.credifyZoomSync==='v1' &&
            Number(active.p.zoomLease)<=clock()) queue.push(item);
      }
      if(!page.nextPageToken) break;
      params.set('pageToken',page.nextPageToken);
    }
    for(const event of queue.slice(0,4)){
      try {
        const p=event.extendedProperties.private;
        if ((Number(p.zoomTo)||Number(p.zoomFrom))!==Date.parse(event.start.dateTime)) {
          failed++;continue;
        }
        const locked=await edit(headers,event,{extendedProperties:{private:{...p,zoomLease:String(clock()+lease)}}});
        if(!locked) continue;
        const outcome=await finish(headers,locked,await connect(locked));
        if(outcome.zoomSynced) completed++;
        else failed++;
      } catch {failed++;}
    }
    return {completed,failed};
  }
  return {change,retry};
}
