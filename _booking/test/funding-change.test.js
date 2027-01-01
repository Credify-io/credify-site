import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {approvalTokens} from '../lib/approval.js';
import {deskIdentity, fundingChange, changeNotifier} from '../lib/funding-change.js';
import {eventFor} from '../lib/calendar.js';

const from=Date.UTC(2027,0,6,15,30),to=Date.UTC(2027,0,7,19);
const email='client+case@example.invalid', owner='owner@example.invalid';
const tokens=approvalTokens(randomBytes(32).toString('base64url'),()=>from/1000-60);
const booking={start:from/1000,email,name:'A <Guest>',business:'Pine & Co',notes:'private intake'};
const event=eventFor({...booking,start:to/1000},{method:'meet'});
event.htmlLink='https://www.google.com/calendar/event?eid=example';
Object.assign(event.extendedProperties.private,await deskIdentity(tokens,booking,event));
const change={event,from,to,email};

test('reschedule shows old and new Eastern times, verified guest and internal calendar action',async()=>{
  const mail=await fundingChange(change,tokens);
  assert.equal(mail.to.address,'Fund@getcredify.io');
  assert.equal(mail.replyTo.address,email);
  assert.equal(mail.subject,'Credify call rescheduled — Pine & Co');
  for (const body of [mail.html,mail.text]) {
    for (const piece of ['Jan 6, 2027 · 10:30 AM ET','January 7, 2027','2:00 PM – 2:20 PM','Eastern Time',email,event.htmlLink,'Google Meet']) assert.ok(body.includes(piece),piece);
    assert.doesNotMatch(body,/private intake|confirm\.html|manage\.html/);
  }
  assert.match(mail.html,/A &lt;Guest&gt;/);
  assert.match(mail.html,/Pine &amp; Co/);
  assert.ok(mail.html.includes('cid:'+mail.attachments[0].cid));
  assert.ok(!JSON.stringify(event).includes(booking.business));
});

test('cancelled phone and legacy calls use the correct time and no event or client controls',async()=>{
  const phone=eventFor(booking,{method:'phone',number:'+12025550123'});
  const mail=await fundingChange({...change,event:phone,to:0,test:true},tokens);
  assert.equal(mail.subject,'[TEST ONLY] Credify call cancelled — '+email);
  assert.match(mail.text,/Phone call/);
  assert.match(mail.html,/10:30 AM – 10:50 AM/);
  assert.match(mail.html,/mailto:client%2Bcase@example.invalid/);
  assert.doesNotMatch(mail.html,/Previous time|View in Google Calendar|12025550123|manage\.html/);
});

test('unreadable, oversized or unrelated contacts safely fall back to guest email',async()=>{
  for(const e of [{...event,id:'other'},{...event,extendedProperties:{private:{method:'zoom',credifyContact:'bad'}}}]) {
    const mail=await fundingChange({...change,event:e},tokens);
    assert.ok(mail.subject.endsWith(email));
    assert.doesNotMatch(mail.text,/Pine/);
  }
  assert.deepEqual(await deskIdentity(tokens,{...booking,name:'X'.repeat(1024)},event),{});
});

test('the desk gets one retry for temporary rejection and no retries for ambiguous failures',async t=>{
  const log=t.mock.method(console,'error',()=>{});
  for(const code of [450,550,undefined]) {
    const calls=[],tasks=[];
    const send=async message=>{
      calls.push(message);
      if(calls.length===1) throw Object.assign(Error(email),{responseCode:code});
      return {accepted:['fund@getcredify.io']};
    };
    changeNotifier({tokens,owner,send,waitUntil:p=>tasks.push(p)})(change);
    assert.equal(tasks.length,1);
    await tasks[0];
    assert.equal(calls.length,code===450?2:1);
    assert.equal(calls[0].bcc,owner);
    assert.equal(calls[0].to.address,'Fund@getcredify.io');
  }
  assert.equal(log.mock.callCount(),2);
  assert.ok(!log.mock.calls.some(x=>JSON.stringify(x.arguments).includes(email)));
});

test('a cancellation sends a separate, private rebooking receipt even if desk delivery fails',async t=>{
  const log=t.mock.method(console,'error',()=>{});
  for (const failed of [null,email,'Fund@getcredify.io']) {
    const tasks=[],messages=[];
    const send=async m=>{
      messages.push(m);
      if (failed===m.to.address) throw Error('mail unavailable');
      return {accepted:[m.to.address]};
    };
    changeNotifier({tokens,owner,send,waitUntil:p=>tasks.push(p)})({...change,from:to,to:0});
    await Promise.all(tasks);
    assert.deepEqual(messages.map(m=>m.to.address).sort(),['Fund@getcredify.io',email]);
    const receipt=messages.find(m=>m.to.address===email);
    assert.equal(receipt.replyTo,'Fund@getcredify.io');
    assert.equal(receipt.bcc,undefined);
    assert.equal(receipt.subject,'Your Credify call on Jan 7 has been cancelled');
    for(const part of [receipt.html,receipt.text]){
      for(const item of ['January 7, 2027','2:00 PM – 2:20 PM','Eastern Time','Book another appointment','https://getcredify.io/apply/']) assert.ok(part.includes(item));
      assert.doesNotMatch(part,/manage\.html|confirm\.html|google\.com|zoom\.us|Pine|private intake/);
    }
    assert.ok(receipt.html.includes('cid:'+receipt.attachments[0].cid));
    assert.ok(receipt.html.includes('href="https://getcredify.io/apply/"'));
  }
  assert.equal(log.mock.callCount(),2);
});
