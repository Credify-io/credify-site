import {test} from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { approvalTokens, origin } from '../lib/approval.js';
import { eventFor, calendarService } from '../lib/calendar.js';
import { confirmedCall } from '../lib/confirmed-call.js';
import { manageHandler, availableSlots } from '../lib/manage.js';
import { dueReminder, offsets } from '../lib/reminders.js';
import { clientLinks } from '../lib/client-links.js';

const now=Date.parse('2027-03-12T15:00:00Z'), owner='owner@example.invalid';
const tokens=approvalTokens(randomBytes(32).toString('base64url'),()=>now/1000);
const booking={email:'client@example.invalid', start:Date.parse('2027-03-15T13:00:00Z')/1000};
const call={method:'meet'};
const target=Date.parse('2027-03-16T14:30:00Z');
function sample() {
  const e=eventFor(booking,call);
  Object.assign(e.extendedProperties.private,{credifyReminders:'v1',credifyStart:String(booking.start),credifyApproved:String(now-1000)});
  return {...e,status:'confirmed',etag:'one',organizer:{email:owner,self:true},hangoutLink:'https://meet.google.com/abc-defg-hij'};
}
function fixture(event=sample()) {
  const busy=[],writes=[],mail=[],desk=[];
  const request=async(url,opt)=>{
    if(url.includes('oauth2'))return Response.json({access_token:'test'});
    if(!opt.method) return Response.json(url.includes('/events?')?{items:[event,...busy]}:event);
    assert.equal(opt.headers['If-Match'],event.etag);
    assert.equal(new URL(url).searchParams.get('sendUpdates'),'all');
    writes.push(opt.method);
    if (opt.method==='DELETE') {event.status='cancelled';return new Response(null,{status:204});}
    const patch=JSON.parse(opt.body);
    assert.deepEqual(Object.keys(patch).sort(),['end','extendedProperties','start']);
    Object.assign(event,patch,{etag:'two'});
    return Response.json(event);
  };
  const handle=manageHandler({tokens,request,clock:()=>now,owner,oauth:{},
    notifyChange:change=>desk.push(change),
    notify:async(b,c,e)=>{mail.push(await confirmedCall(b,c,e,'Fund@getcredify.io',null,tokens)); return true;}});
  const run=async(link,action,start,opts={})=>{
    const token=new URL(link).hash.slice(1);
    const req={method:'POST',headers:{origin,'content-type':'application/json'},body:{token,action,start},...opts};
    const res={setHeader(){},status(n){this.code=n;return this;},json(obj){this.value=obj}};
    await handle(req,res);
    return res.value;
  };
  return {event,busy,run,writes,mail,desk};
}

test('the confirmation and every reminder contain two private links in HTML and plain text',async()=>{
  for(const minutes of [null,...offsets]) {
    const mail=await confirmedCall(booking,call,sample(),'Fund@getcredify.io',minutes,tokens);
    const urls=Array.from(mail.html.matchAll(/href="(https:[^"]+\/manage.html#[^"]+)"/g),m=>m[1]);
    assert.equal(urls.length,2);
    for(const [i,link] of urls.entries()){
      assert.ok(mail.text.includes(link));
      assert.ok(!link.includes(booking.email));
      const grant=await tokens.open('client-change',new URL(link).hash.slice(1));
      assert.equal(grant.intent,['reschedule','cancel'][i]);
      assert.equal(grant.exp,booking.start);
      assert.ok(!grant.email);
    }
  }
});

test('GETs, reviews, wrong action, tampering, expired or staff tokens cannot change the calendar',async()=>{
  const f=fixture(), links=await clientLinks(tokens,f.event);
  assert.equal((await f.run(links.cancel,'cancel',null,{method:'GET'})).status,'method');
  assert.equal((await f.run(links.cancel,'cancel',null,{headers:{origin:'https://example.org'}})).status,'denied');
  assert.equal((await f.run(links.cancel,'review')).status,'ready');
  assert.equal((await f.run(links.cancel,'reschedule',target)).status,'denied');
  assert.equal((await f.run(links.reschedule,'cancel')).status,'denied');
  assert.equal((await f.run(links.cancel+'extra','cancel')).status,'expired');
  for (const [aud,expiry] of [['booking',now/1000+60],['client-change',now/1000-1]]) {
    const bad=await tokens.seal(aud,{intent:'cancel',id:f.event.id},expiry);
    assert.equal((await f.run(origin+'/#'+bad,'cancel')).status,'expired');
  }
  f.event.attendees=[{email:'another@example.invalid'}];
  assert.equal((await f.run(links.cancel,'cancel')).status,'stale');
  assert.equal(f.writes.length,0);
  assert.equal(f.desk.length,0);
});

test('weekday hours honor daylight saving, partial overlaps, all-day events and free events',()=>{
  const days=availableSlots([
    {start:{date:'2027-03-15'},end:{date:'2027-03-16'}},
    {start:{dateTime:new Date(target+60000).toISOString()},end:{dateTime:new Date(target+600000).toISOString()}},
    {transparency:'transparent',start:{date:'2027-03-17'},end:{date:'2027-03-18'}},
  ],now,booking.start*1000);
  assert.equal(days[0],Date.parse('2027-03-16T09:00:00-04:00'));
  assert.ok(!days.includes(target));
  assert.ok(days.includes(Date.parse('2027-03-17T16:30:00-04:00')));
  assert.ok(!days.includes(Date.parse('2027-03-17T17:00:00-04:00')));
});

test('busy slots are rechecked and no other appointment details are disclosed',async()=>{
  const f=fixture(), {reschedule}=await clientLinks(tokens,f.event);
  const review=await f.run(reschedule,'review');
  assert.ok(review.slots.includes(target));
  assert.ok(!review.slots.includes(booking.start*1000));
  assert.ok(!JSON.stringify(review).includes('example.invalid'));
  f.busy.push({summary:'Private event',start:{dateTime:new Date(target).toISOString()},end:{dateTime:new Date(target+1200000).toISOString()}});
  const blocked=await f.run(reschedule,'reschedule',target);
  assert.equal(blocked.status,'busy');
  assert.ok(!JSON.stringify(blocked).includes('Private event'));
  assert.equal((await f.run(reschedule,'reschedule',target+1)).status,'busy');
  assert.equal(f.writes.length,0);
  assert.equal(f.desk.length,0);
});

test('move once, invalidate prior emails, follow new reminder time, cancel exactly once',async()=>{
  const f=fixture(), links=await clientLinks(tokens,f.event);
  const results=await Promise.all([1,2].map(()=>f.run(links.reschedule,'reschedule',target)));
  assert.equal(results.filter(x=>x.status==='rescheduled').length,1);
  assert.equal(f.mail.length,1);
  assert.match(f.mail[0].subject,/rescheduled/);
  assert.match(f.mail[0].text,/9:00 AM – 9:20 AM/);
  assert.equal(f.mail[0].to.address,booking.email);
  assert.ok(f.mail[0].text.includes('10:30 AM – 10:50 AM'));
  assert.ok(f.mail[0].text.includes(f.event.hangoutLink));
  assert.equal((await f.run(links.cancel,'cancel')).status,'stale');
  assert.equal((await f.run(links.reschedule,'reschedule',target)).status,'stale');
  assert.equal(dueReminder(f.event,booking.start*1000-300000,owner),null);
  assert.equal(dueReminder(f.event,target-300000,owner).minutes,5);
  const cancel=f.mail[0].text.split('Cancel\n')[1].split('\n')[0];
  assert.equal((await f.run(cancel,'cancel')).status,'cancelled');
  assert.equal((await f.run(cancel,'cancel')).status,'gone');
  assert.equal(dueReminder(f.event,target-300000,owner),null);
  assert.deepEqual(f.writes,['PATCH','DELETE']);
  assert.deepEqual(f.desk.map(x=>[x.from,x.to,x.email]),[
    [booking.start*1000,target,booking.email],[target,0,booking.email],
  ]);
});

test('a released Google ID can be reused by a new request without replaying the old approval',async()=>{
  const old=sample();
  let writes=0;
  const schedule=calendarService({},async(url,opt)=>{
    if(url.includes('oauth2'))return Response.json({access_token:'fake'});
    if(!opt.method) return Response.json(url.includes('/events?')?{items:[]}:{...old,status:'cancelled',updated:new Date(now).toISOString()});
    const e=JSON.parse(opt.body);
    if (e.id===old.id) return new Response(null,{status:409});
    writes++;
    return Response.json({...e,status:'confirmed',etag:'new',hangoutLink:old.hangoutLink});
  });
  assert.equal((await schedule({...booking,iat:now/1000-60},call)).status,'cancelled');
  assert.equal((await schedule({...booking,iat:now/1000+60},call)).status,'confirmed');
  assert.equal(writes,1);
});
