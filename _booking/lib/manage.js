import { DateTime } from 'luxon';
import { origin, zone } from './approval.js';
import { calendarHeaders } from './calendar.js';
import { activeAppointment, currentCall } from './reminders.js';

const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const eastern = ms => DateTime.fromMillis(ms,{zone});
const stamp = ms => ({dateTime:eastern(ms).toISO({suppressMilliseconds:true}), timeZone:zone});
const duration = 20 * 60_000;

function interval(item) {
  function ms(t) {
    if (t?.dateTime) return Date.parse(t.dateTime);
    return DateTime.fromISO(t?.date || '',{zone}).toMillis();
  }
  return [ms(item.start),ms(item.end)];
}

export function availableSlots(events, now, current) {
  const busy = events.filter(item => item.status !== 'cancelled' && item.transparency !== 'transparent' &&
    !item.attendees?.some(a=>a.self && a.responseStatus==='declined')).map(interval);
  const today=eastern(now).startOf('day');
  const slots=[];
  for (let offset=1; offset<=14; offset++) {
    const day=today.plus({days:offset});
    if (day.weekday>5) continue;
    for (let minutes=540; minutes<1020; minutes+=30) {
      const ms=day.plus({minutes}).toMillis();
      if (ms!==current && !busy.some(([from,to])=>from<ms+duration && to>ms)) slots.push(ms);
    }
  }
  return slots;
}

// Only request free/busy data. Neither calendar titles nor attendee information
// from other events reach the browser.
async function openings(get, now, current) {
  const today=eastern(now).startOf('day');
  const query=new URLSearchParams({
    singleEvents:'true',showDeleted:'false',timeZone:zone,maxResults:'2500',
    timeMin:today.plus({days:1}).toISO(),timeMax:today.plus({days:15}).toISO(),
    fields:'nextPageToken,items(status,transparency,start,end,attendees(self,responseStatus))',
  });
  const events=[];
  for (;;) {
    const page=await get('?' + query);
    events.push(...(page.items || []));
    if (!page.nextPageToken) break;
    query.set('pageToken',page.nextPageToken);
  }
  return availableSlots(events,now,current);
}

export function manageHandler({tokens,oauth,owner,notify,notifyChange,sync,request=fetch,clock=Date.now}) {
  const writing=new Set();
  return async function manage(req,res) {
    res.setHeader('Cache-Control','private, no-store');
    const respond=(status,code=200,extra={})=>res.status(code).json({status,...extra});
    if(req.method!=='POST') return respond('method',405);
    if(req.headers.origin!==origin || !/^application\/json(;|$)/i.test(req.headers['content-type'] || '')) return respond('denied',403);
    if(Number(req.headers['content-length'])>8192) return respond('invalid',400);
    const {action,token,start}=req.body || {};
    if(typeof token!=='string' || token.length>3000) return respond('invalid',400);
    const grant=await tokens.open('client-change',token).catch(()=>null);
    if(!grant || !/^cf[a-f0-9]{64}$/.test(grant.id) || !['cancel','reschedule'].includes(grant.intent)) return respond('expired',410);
    const move=grant.intent==='reschedule';
    if(action!=='review' && action!==grant.intent) return respond('denied',403);
    if(action==='reschedule' && !Number.isSafeInteger(start)) return respond('invalid',400);
    const locks=action==='review' ? [] : ['event:'+grant.id,...(move?['slot:'+start]:[])];
    if(locks.some(key=>writing.has(key))) return respond('changed',409);
    locks.forEach(key=>writing.add(key));
    try {
      const headers=await calendarHeaders(oauth,request);
      const get=async path=>{
        const result=await request(base+path,{headers,signal:AbortSignal.timeout(8000)});
        if ([404,410].includes(result.status) && path.startsWith('/')) return null;
        if (!result.ok) throw Error('Calendar lookup failed');
        return result.json();
      };
      const path='/'+grant.id;
      const event=await get(path);
      if (!event || event.status==='cancelled') return respond('gone',410);
      const active=activeAppointment(event,clock(),owner);
      if (active?.p.credifyZoomSync) return respond('sync_pending',202);
      if (!active || event.id!==grant.id || active.start!==grant.start*1000 ||
          active.p.credifyRequest!==grant.key || active.p.credifyApproved!==grant.revision) return respond('stale',409);
      const call=currentCall(event);
      const slots=move ? await openings(get,clock(),active.start) : [];
      if (action==='review') return respond('ready',200,{
        intent:grant.intent,current:active.start,method:active.p.method,slots,
      });
      if (active.start<=clock()) return respond('expired',410);
      if (move && !slots.includes(start)) return respond('busy',409,{slots});
      if (move && (!call || Date.parse(event.end.dateTime)-active.start!==duration)) return respond('contact',409);

      if (active.p.method==='zoom' && active.p.credifyZoom) {
        if(!sync) return respond('unavailable',503);
        const result=await sync.change(headers,event,move?start:0);
        return res.status(result.status==='sync_pending'?202:200).json(result);
      }

      const update=move ? {
        start:stamp(start),end:stamp(start+duration),
        extendedProperties:{private:{...active.p,credifyApproved:String(clock())}},
      } : null;
      const response=await request(base+path+'?sendUpdates=all'+(move?'&conferenceDataVersion=1':''),{
        method:move?'PATCH':'DELETE',headers:{...headers,'If-Match':event.etag},
        ...(move?{body:JSON.stringify(update)}:{}),signal:AbortSignal.timeout(12000),
      });
      if (response.status===412) return respond('changed',409);
      if ([404,410].includes(response.status)) return respond('gone',410);
      if (!response.ok) throw Error('Calendar update failed');
      if (!move) {
        notifyChange?.({event,from:active.start,to:0,email:active.guest.email,test:active.test});
        return respond('cancelled');
      }
      const saved=await response.json();
      if(saved.id!==grant.id || saved.status!=='confirmed' || Date.parse(saved.start.dateTime)!==start) throw Error('Calendar edit unverified');
      notifyChange?.({event:saved,from:active.start,to:start,email:active.guest.email,test:active.test});
      const booking={previousStart:active.start,start:start/1000,email:active.guest.email,test:active.test};
      let emailSent=false;
      try {emailSent=await notify(booking,call,saved)===true;} catch { /* Keep the saved appointment. */ }
      if(!emailSent) console.error('Updated appointment email unverified');
      return respond('rescheduled',200,{current:start,emailSent});
    } catch {
      console.error('Appointment management unavailable');
      return respond('unavailable',503);
    } finally {
      locks.forEach(key=>writing.delete(key));
    }
  };
}
