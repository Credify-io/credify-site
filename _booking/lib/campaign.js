import {createHmac} from 'node:crypto';
import {DateTime} from 'luxon';
import {origin, zone} from './approval.js';
import {series, rebookingEmail} from './rebooking.js';
import {deliverClientEmail} from './client-delivery.js';

const day=86400000;
const local=ms=>DateTime.fromMillis(ms,{zone});

// update() commits only a changed record, and replays the mutation after conflicts.
export function campaign({store,secret,tokens,address,send,readSchedule,clock=Date.now}) {
  const key=email=>createHmac('sha256',secret).update('rebook:'+email.trim().toLowerCase()).digest('hex');

  async function stop(email) {
    const id=key(email);
    await store.update(rows=>{
      if (rows[id]?.blocked) return false;
      rows[id]={stopped:clock()};
      return true;
    });
  }

  async function cancelled({email,test,to,missedAt}) {
    if(test || to!==0) return;
    const id=key(email),start=clock();
    const contact=await tokens.seal('campaign-contact',{email},Math.floor((start+33*day)/1000));
    await store.update(rows=>{
      if(rows[id]?.blocked || rows[id]?.contact) return false;
      if(missedAt && rows[id]?.stopped>=missedAt) return false;
      rows[id]={contact,start,next:0,missedAt};
      return true;
    });
  }

  async function unsubscribe(token) {
    const data=await tokens.open('campaign-stop',token).catch(()=>null);
    if(!data || !/^[a-f0-9]{64}$/.test(data.id)) return false;
    await store.update(rows=>{
      if(rows[data.id]?.blocked) return false;
      rows[data.id]={blocked:true};
      return true;
    });
    return true;
  }

  async function run() {
    const now=clock(),today=local(now);
    const counts={sent:0,failed:0};
    if(today.hour<10 || today.hour>=17) return counts;
    const schedule=readSchedule && await readSchedule(now);
    if(schedule) {
      for(const [email,missedAt] of schedule.missed) {
        if(now-missedAt<7*day) await cancelled({email,to:0,missedAt});
      }
    }
    const rows=await store.read();
    for(const [id,row] of Object.entries(rows)) {
      if(row.stopped && now-row.stopped>8*day) {
        await store.update(current=>{
          if(current[id]?.stopped!==row.stopped) return false;
          delete current[id];
          return true;
        });
      }
      if(!row.contact) continue;
      const age=today.startOf('day').diff(local(row.start).startOf('day'),'days').days;
      if(age>31 || row.next===series.length) {
        await store.update(current=>{
          if(current[id]?.contact!==row.contact) return false;
          delete current[id];
          return true;
        });
        continue;
      }
      // Skip missed messages after downtime. Never send a backlog.
      const index=series.findLastIndex(entry=>entry.day<=age);
      if(index<row.next || now-row.last<day) continue;
      try {
        const {email}=await tokens.open('campaign-contact',row.contact);
        if(key(email)!==id) throw Error('Wrong campaign recipient');
        if(schedule && ((schedule.latest.get(email.toLowerCase())||0)>row.start ||
            (row.missedAt && schedule.missed.get(email.toLowerCase())!==row.missedAt))) {
          await stop(email);
          continue;
        }
        const token=await tokens.seal('campaign-stop',{id},Math.floor(now/1000)+365*86400);
        const message=await rebookingEmail({email,index,address,noShow:Boolean(row.missedAt),unsubscribe:origin+'/api/unsubscribe?t='+token});
        const claimed=await store.update(current=>{
          const live=current[id];
          if(live?.contact!==row.contact || live.next!==row.next) return false;
          live.next=index+1;
          live.last=now;
          return true;
        });
        if(!claimed) continue;
        if(await deliverClientEmail(send,message)) counts.sent++;
        else counts.failed++;
      } catch {counts.failed++;}
      if(counts.sent+counts.failed>=5) break;
    }
    return counts;
  }
  return {stop,cancelled,unsubscribe,run};
}
