import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {approvalTokens} from '../lib/approval.js';
import {campaign} from '../lib/campaign.js';
import {series} from '../lib/rebooking.js';

const email='case@example.invalid', change={email,to:0};
function setup(readSchedule){
  let now=Date.UTC(2027,2,10,16),rows={};
  const secret=randomBytes(32).toString('base64url');
  const store={
    read:async()=>structuredClone(rows),
    update:async edit=>edit(rows),
  };
  const messages=[];
  const service=campaign({store,secret,readSchedule,address:'Example office',clock:()=>now,
    tokens:approvalTokens(secret,()=>Math.floor(now/1000)),
    send:async mail=>{messages.push(mail);return {accepted:[email]};}});
  return {service,messages,store,advance:days=>now+=days*86400000};
}
test('seven distinct rebooking emails across DST, no duplicate claims, automatic end',async()=>{
  const {service,messages,advance,store}=setup();
  await service.cancelled(change);
  await service.cancelled(change);
  assert.ok(!JSON.stringify(await store.read()).includes(email));
  const days=[];
  for(let i=0;i<=34;i++) {
    const n=messages.length;
    await Promise.all([service.run(),service.run()]);
    if(messages.length>n) days.push(i);
    advance(1);
  }
  assert.deepEqual(days,[1,3,6,10,15,22,30]);
  assert.equal(messages.length,7);
  assert.equal(new Set(messages.map(m=>m.subject)).size,7);
  assert.deepEqual(await store.read(),{});
  for(const m of messages) {
    assert.equal(m.to.address,email);
    for(const body of [m.text,m.html]){
      assert.ok(body.includes('https://getcredify.io/apply/'));
      assert.ok(body.includes('Unsubscribe from rebooking emails'));
      assert.ok(body.includes('Example office'));
      assert.doesNotMatch(body,/manage.html|undefined|Invalid DateTime/);
    }
  }
});
test('no follow-ups on tests or successful moves, accepted rebooking stops an active series',async()=>{
  const {service,messages,advance}=setup();
  await service.cancelled({...change,test:true});
  await service.cancelled({...change,to:123456});
  advance(1);
  await service.run();
  assert.equal(messages.length,0);
  await service.cancelled(change);
  advance(1);
  await service.run();
  await service.stop(email.toUpperCase());
  advance(3);
  await service.run();
  assert.equal(messages.length,1);
});
test('unsubscribe suppresses future series and late jobs never catch up in a burst',async()=>{
  const {service,messages,advance}=setup();
  await service.cancelled(change);
  advance(17);
  await service.run();
  assert.equal(messages.length,1);
  assert.equal(messages[0].subject,series[4].subject);
  const url=new URL(messages[0].headers['List-Unsubscribe'].slice(1,-1));
  const token=url.searchParams.get('t');
  assert.equal(await service.unsubscribe(token+'bad'),false);
  assert.equal(await service.unsubscribe(token),true);
  await service.cancelled(change);
  advance(6);
  await service.run();
  assert.equal(messages.length,1);
});

import {attendance} from '../lib/attendance.js';
import {eventFor} from '../lib/calendar.js';
test('only an explicit owner marker after a completed call counts, a later call supersedes it',()=>{
  const start=Date.UTC(2027,0,6,16),now=start+3600000;
  const owner='owner@example.invalid';
  const call=ms=>{
    const event=eventFor({email,start:ms/1000},{method:'meet'});
    Object.assign(event.extendedProperties.private,{credifyStart:String(ms/1000),credifyApproved:String(start-1000),credifyReminders:'v1'});
    return {...event,etag:'a',organizer:{self:true,email:owner},status:'confirmed'};
  };
  const event=call(start);
  const marker={status:'confirmed',summary:'Credify no-show',start:event.start,creator:{self:true},organizer:{self:true},created:new Date(now).toISOString()};
  for(const list of [[event],[event,{...marker,attendees:[{email}]}],[event,{...marker,creator:{self:false}}],
    [event,{...marker,created:event.start.dateTime}],[event,marker,call(now+86400000)]])
    assert.equal(attendance(list,owner,now).missed.size,0);
  assert.equal(attendance([event,marker],owner,now).missed.get(email),start);
});
test('missed call follow-up uses neutral copy and stops on request even with marker present',async()=>{
  const start=Date.UTC(2027,2,10,14);
  const schedule={latest:new Map([[email,start]]),missed:new Map([[email,start]])};
  const {service,advance,messages}=setup(async()=>schedule);
  await service.run();
  advance(1);
  await service.run();
  assert.equal(messages.length,1);
  assert.match(messages[0].text,/We missed you/);
  await service.stop(email);
  advance(1);
  await service.run();
  advance(1);
  await service.run();
  assert.equal(messages.length,1);
});
