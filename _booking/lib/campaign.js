import {salesEmail} from './sales.js';
import {createHmac,randomUUID} from 'node:crypto';
import {DateTime} from 'luxon';
import {origin, zone} from './approval.js';
import {series, rebookingEmail} from './rebooking.js';
import {deliverClientEmail} from './client-delivery.js';

const day=86400000;
const local=ms=>DateTime.fromMillis(ms,{zone});

// update() commits only a changed record, and replays the mutation after conflicts.
export function campaign({store,secret,tokens,address,send,readSchedule,findReplies,clock=Date.now}) {
  const key=email=>createHmac('sha256',secret).update('rebook:'+email.trim().toLowerCase()).digest('hex');

  // One record per mailbox. Keep conversion and opt-out suppression across
  // later bookings. A saved stage is also a replay guard for old emails.
  async function progress({email,stage,reference,appointment,revision,apply=false}) {
    const id=key(email);
    const describe=row=>({
      current:row?.converted?'converted':row?.blocked?'blocked':row?.stage||'',
      revision:row?.revision||'', active:Boolean(row?.contact), paused:Boolean(row?.paused),
    });
    if(!apply) return describe((await store.read())[id]);
    if(!['completed','application','converted','blocked'].includes(stage)) throw Error('Invalid stage');
    const start=clock();
    const suppress=stage==='converted'||stage==='blocked';
    const contact=suppress?null:await tokens.seal('campaign-contact',{email},Math.floor((start+33*day)/1000));
    let result;
    await store.update(rows=>{
      const old=rows[id],state=describe(old);
      result=state;
      if(old?.converted || (old?.blocked && stage!=='converted')) return false;
      if(state.revision!==revision) { result={...state,changed:true}; return false; }
      if(!suppress && old?.appointment>appointment) { result={...state,changed:true}; return false; }
      const resume=old?.paused && old.stage===stage && old.reference===reference;
      if(!suppress && !resume && ((old?.stage==='application' && stage==='completed') ||
        (old?.stage===stage && old.reference===reference))) return false;
      const next={revision:randomUUID()};
      if(suppress) Object.assign(next,{[stage]:true});
      else {
        const index=resume?old.next:0;
        if(index>=series.length) return false;
        // Explicit resume continues with the next unsent step tomorrow.
        const anchor=local(start).minus({days:series[index].day-1}).toMillis();
        Object.assign(next,{stage,reference,appointment,start:anchor,next:index,contact,last:old?.last,
          watchFrom:start,ids:old?.ids||[]});
      }
      rows[id]=next;
      result=describe(next);
      return true;
    });
    return result;
  }

  async function stop(email) {
    const id=key(email);
    await store.update(rows=>{
      if (rows[id]?.paused || rows[id]?.blocked || rows[id]?.converted || rows[id]?.stage) return false;
      rows[id]={stopped:clock()};
      return true;
    });
  }

  async function cancelled({email,test,to,missedAt}) {
    if(test || to!==0) return;
    const id=key(email),start=clock();
    const contact=await tokens.seal('campaign-contact',{email},Math.floor((start+33*day)/1000));
    await store.update(rows=>{
      if(rows[id]?.paused || rows[id]?.converted || rows[id]?.stage || rows[id]?.blocked || rows[id]?.contact) return false;
      if(missedAt && rows[id]?.stopped>=missedAt) return false;
      rows[id]={contact,start,next:0,missedAt};
      return true;
    });
  }

  async function unsubscribe(token) {
    const data=await tokens.open('campaign-stop',token).catch(()=>null);
    if(!data || !/^[a-f0-9]{64}$/.test(data.id)) return false;
    await store.update(rows=>{
      if(rows[data.id]?.converted || rows[data.id]?.blocked) return false;
      rows[data.id]={blocked:true,revision:randomUUID()};
      return true;
    });
    return true;
  }

  async function pauseReplies(rows,now) {
    const targets=[];
    for(const [id,row] of Object.entries(rows)) {
      if(!row.contact || now-row.start>32*day || row.next>=series.length) continue;
      const {email}=await tokens.open('campaign-contact',row.contact);
      if(key(email)!==id) throw Error('Wrong campaign recipient');
      targets.push({email,since:row.watchFrom||row.start,ids:row.ids});
    }
    if(!targets.length) return;
    const replies=await findReplies(targets);
    for(const email of replies) {
      const id=key(email),row=rows[id];
      if(!row?.contact) continue;
      await store.update(current=>{
        const live=current[id];
        if(live?.contact!==row.contact) return false;
        delete live.contact;
        live.paused=now;
        live.revision=randomUUID();
        return true;
      });
      // The original snapshot may be detached from the persisted state.
      delete rows[id];
    }
  }

  async function run({scanOnly=false}={}) {
    const now=clock(),today=local(now);
    const counts={sent:0,failed:0};
    const sending=!scanOnly && today.hour>=10 && today.hour<17;
    const schedule=sending && readSchedule && await readSchedule(now);
    if(schedule) {
      for(const [email,missedAt] of schedule.missed) {
        if(now-missedAt<7*day) await cancelled({email,to:0,missedAt});
      }
    }
    const rows={...await store.read()};
    if(findReplies) {
      try {await pauseReplies(rows,now);}
      catch {
        console.error('Campaign reply check failed. Sales delivery deferred.');
        counts.failed++;
        return counts;
      }
    }
    if(!sending) return counts;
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
          if(row.stage) delete current[id].contact;
          else delete current[id];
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
        if(!row.stage && schedule && ((schedule.latest.get(email.toLowerCase())||0)>row.start ||
            (row.missedAt && schedule.missed.get(email.toLowerCase())!==row.missedAt))) {
          await stop(email);
          continue;
        }
        const token=await tokens.seal('campaign-stop',{id},Math.floor(now/1000)+365*86400);
        const options={email,index,address,unsubscribe:origin+'/api/unsubscribe?t='+token};
        const message=row.stage ? await salesEmail({...options,stage:row.stage})
          : await rebookingEmail({...options,noShow:Boolean(row.missedAt)});
        message.messageId='<credify-'+randomUUID()+'@getcredify.io>';
        const claimed=await store.update(current=>{
          const live=current[id];
          if(live?.contact!==row.contact || live.next!==row.next) return false;
          live.ids=[...(live.ids||[]),message.messageId].slice(-14);
          live.next=index+1;
          live.last=now;
          return true;
        });
        if(!claimed || (await store.read())[id]?.contact!==row.contact) continue;
        if(await deliverClientEmail(send,message)) counts.sent++;
        else counts.failed++;
      } catch {counts.failed++;}
      if(counts.sent+counts.failed>=5) break;
    }
    return counts;
  }
  return {stop,cancelled,unsubscribe,run,progress};
}
