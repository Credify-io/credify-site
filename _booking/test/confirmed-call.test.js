import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarService, callDetails, eventFor} from '../lib/calendar.js';
import {confirmedCall} from '../lib/confirmed-call.js';
import {deliverClientEmail} from '../lib/client-delivery.js';

const desk = 'Fund@getcredify.io';
const booking = {start:Date.UTC(2027,6,6,16,0)/1000,email:'guest@example.invalid',name:'Client Name',
  phone:'2025550111', business:'Secret Business'};
const meet='https://meet.google.com/abc-defg-hij';
const zoom='https://us02web.zoom.us/j/12345678901?pwd=example&lang=en';
const phone=callDetails('phone','+1 212 555 0190');
const saved = call => ({...eventFor(booking,call),status:'confirmed',hangoutLink:meet});

for (const [call,detail,button] of [
  [{method:'meet'},meet,'Join Google Meet'],
  [{method:'zoom',url:zoom},zoom,'Join Zoom meeting'],
  [phone,'+1 (212) 555-0190','Update my number'],
]) {
  test('rescheduled '+call.method+' shows both slots and current call details',async()=>{
    const result=await confirmedCall({...booking,previousStart:Date.UTC(2027,0,6,15,30)},call,saved(call),desk);
    assert.match(result.subject,/rescheduled for Jul 6 at 12:00 PM ET/);
    for(const body of [result.html,result.text]) {
      for(const piece of ['January 6, 2027','10:30 AM – 10:50 AM','July 6, 2027','12:00 PM – 12:20 PM',detail])
        assert.ok(body.replaceAll('&amp;','&').includes(piece),piece);
    }
    assert.ok(result.html.includes(button));
  });
  test('confirmed ' + call.method + ' client copy has final time and only the correct instructions',async()=>{
    const message = await confirmedCall(booking,call,saved(call),desk);
    assert.equal(message.replyTo,desk);
    assert.equal(message.to.address,booking.email);
    assert.equal(message.bcc,undefined);
    assert.match(message.subject,/confirmed/);
    assert.ok(message.html.includes(button));
    assert.ok(message.html.includes(detail.replace('&','&amp;')));
    assert.ok(message.text.includes(detail));
    assert.ok(message.html.includes('cid:' + message.attachments[0].cid));
    for (const part of [message.html.replace(/<[^>]*>/g,''),message.text]) {
      assert.match(part,/Tuesday, July 6, 2027/);
      assert.match(part,/12:00 PM – 12:20 PM/);
      assert.match(part,/Eastern Time/);
      assert.doesNotMatch(part,/Secret Business|Client Name|2025550111|pending|confirm.html/);
    }
    if (call.method!=='meet') assert.ok(!message.html.includes(meet));
    if (call.method!=='zoom') assert.ok(!message.html.includes('zoom.us'));
  });
}

test('rejects incomplete Meet, Zoom host credentials, changed dates and cancelled events', async()=>{
  for (const [method,fields] of [
    ['meet',{hangoutLink:undefined}], ['meet',{hangoutLink:'https://example.org/abc-defg-hij'}],
    ['zoom',{location:'https://us02web.zoom.us/s/123456789?zak=secret'}],
    ['zoom',{location:zoom+'&zak=secret'}], ['meet',{status:'cancelled'}],
    ['meet',{start:{dateTime:'2027-10-01T12:00:00Z'}}],
  ]) {
    const call={method};
    await assert.rejects(confirmedCall(booking,call,{...saved(call),...fields},desk));
  }
});

function mockCalendar(notify,options={}) {
  const items=[];
  const service=calendarService({},async(url,init)=>{
    if(url.includes('oauth2'))return Response.json({access_token:'fake'});
    if(!init.method){
      if(url.includes('/events/')) return Response.json(Object.assign(items[0],{hangoutLink:meet}));
      return Response.json({items});
    }
    const data={...JSON.parse(init.body),status:'confirmed',etag:'v1'};
    if(options.reject) return new Response('',{status:403});
    items[0]=data;
    return Response.json(data);
  },async()=>options.zoomFailure ? null : zoom,notify);
  return service;
}

test('delayed Meet and automatically generated Zoom use the actual event and notify only once',async()=>{
  for (const call of [{method:'meet'},callDetails('zoom','',true),phone]) {
    const sent=[];
    const schedule=mockCalendar(async(b,c,e)=>{
      const message=await confirmedCall(b,c,e,desk);
      sent.push(message);
      return true;
    });
    const result=await schedule(booking,call);
    assert.equal(result.emailSent,true);
    assert.equal((await schedule(booking,call)).status,'existing');
    assert.equal((await schedule({...booking,email:'other@example.invalid'},call)).status,'conflict');
    assert.equal(sent.length,1);
    assert.ok(sent[0].text.includes({meet,zoom,phone:'(212) 555-0190'}[call.method]));
  }
});

test('no client confirmation on a failed write or a private Zoom hold',async()=>{
  let count=0;
  const notify=async()=>{count++;return true;};
  await assert.rejects(mockCalendar(notify,{reject:true})(booking,phone));
  const hold=await mockCalendar(notify,{zoomFailure:true})(booking,callDetails('zoom','',true));
  assert.equal(hold.status,'zoom_pending');
  assert.equal(count,0);
});

test('SMTP rejection leaves the calendar booking intact and tells staff',async t=>{
  const log=t.mock.method(console,'error',()=>{});
  const schedule=mockCalendar(async(b,c,e)=>deliverClientEmail(async()=>({accepted:[]}),await confirmedCall(b,c,e,desk)));
  const outcome=await schedule(booking,phone);
  assert.equal(outcome.status,'confirmed');
  assert.equal(outcome.emailSent,false);
  assert.equal((await schedule(booking,phone)).status,'existing');
  assert.equal(log.mock.calls.length,1);
});
