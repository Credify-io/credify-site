import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bookingId,bookingKey,calendarService,callDetails} from '../lib/calendar.js';
import {dueReminder,runReminders,reminderHandler,offsets} from '../lib/reminders.js';

const owner='owner@example.invalid';
const email='client@example.invalid';
const start=Date.parse('2027-03-15T10:30:00-04:00');
const minute=60000;
const at=n=>start-n*minute;
const meet='https://meet.google.com/abc-defg-hij';
const zoom='https://us02web.zoom.us/j/12345678901?pwd=example';
function sample(method='meet') {
  return {
    id:bookingId(start/1000,false),etag:'v1',status:'confirmed',organizer:{self:true,email:owner},
    start:{dateTime:new Date(start).toISOString()},end:{dateTime:new Date(start+20*minute).toISOString()},
    attendees:[{email,responseStatus:'needsAction'},{email:'extra@example.invalid'}],
    hangoutLink:meet,location:zoom,description:'Your advisor will call you at +12125550100.',
    extendedProperties:{private:{credifyReminders:'v1',credifyApproved:String(at(2000)),method,
      credifyStart:String(start/1000),credifyRequest:bookingKey(start/1000,email)}},
  };
}

function fake(event, options={}) {
  const out=[],writes=[];
  const request=async(url,init)=>{
    if(url.includes('oauth2'))return Response.json({access_token:'test'});
    if(!init.method) {
      assert.equal(new URL(url).searchParams.get('privateExtendedProperty'),'credifyReminders=v1');
      return Response.json({items:[event]});
    }
    assert.equal(init.method,'PATCH');
    assert.equal(new URL(url).searchParams.get('sendUpdates'),'none');
    if(options.changed || init.headers['If-Match']!==event.etag)return new Response(null,{status:412});
    writes.push(JSON.parse(init.body));
    Object.assign(event,JSON.parse(init.body),{etag:'v'+(writes.length+1)});
    return Response.json(event);
  };
  const send=async m=>{
    out.push(m);
    if(options.timeout)throw Error('ambiguous SMTP timeout');
    return {accepted:[email]};
  };
  return {out,writes,run:now=>runReminders({oauth:{},owner,request,send,clock:()=>now})};
}

test('each specified interval fires once, never early, for the original attendee only',async()=>{
  assert.deepEqual(offsets,[1440,360,180,60,30,5]);
  const {run,out,writes}=fake(sample());
  for(const [i,n] of offsets.entries()){
    assert.equal((await run(at(n)-1)).sent,0);
    assert.equal((await run(at(n)+12000)).sent,1);
    assert.equal((await run(at(n)+minute)).sent,0);
    const m=out[i];
    const label=['24 hours','6 hours','3 hours','1 hour','30 minutes','5 minutes'][i];
    assert.ok(m.subject.includes('starts in '+label));
    assert.ok(m.html.includes('Starting in '+label));
    assert.ok(m.text.includes('starts in '+label));
    assert.ok(m.text.includes('Monday, March 15, 2027'));
    assert.ok(m.html.includes('10:30 AM – 10:50 AM'));
    assert.ok(m.text.includes(meet));
    assert.ok(m.html.includes('href="'+meet+'"'));
    assert.equal(m.to.address,email);
    assert.equal(m.replyTo,'Fund@getcredify.io');
    assert.ok(!m.cc && !m.bcc);
    assert.equal(m.attachments.length,1);
  }
  assert.equal(writes.length,6);
  assert.equal(out.length,6);
});

test('late confirmations, outdated reminders, declined, cancelled and non-Credify events are skipped',()=>{
  const event=sample();
  const now=at(60);
  for(const override of [
    {status:'cancelled'}, {id:'other'}, {organizer:{self:false,email:owner}}, {recurringEventId:'series'},
    {attendees:[{email,responseStatus:'declined'}]}, {attendees:[{email:owner}]}, {etag:null},
    ...[{credifyReminders:null},{credifyApproved:String(now+1)},{zoomStage:'pending'},{credifyRequest:'incorrect'}]
      .map(p=>({extendedProperties:{private:{...event.extendedProperties.private,...p}}})),
  ]) assert.equal(dueReminder({...event,...override},now+1000,owner),null);
  assert.equal(dueReminder(event,now+3*minute,owner),null);
  assert.equal(dueReminder(event,start,owner),null);
  assert.equal(dueReminder(event,now+2*minute,owner).minutes,60);
});

test('live guest link, approved phone and rescheduled time supersede earlier values',async()=>{
  const event=sample('zoom');
  const {run,out}=fake(event);
  await run(at(1440));
  assert.ok(out[0].text.includes(zoom));
  assert.ok(!out[0].html.includes(meet));
  event.start.dateTime=new Date(start+3600000).toISOString();
  event.end.dateTime=new Date(start+4800000).toISOString();
  event.location='https://zoom.us/j/98765432101?pwd=fresh';
  assert.equal((await run(at(60))).sent,0);
  assert.equal((await run(start)).sent,1);
  assert.ok(out[1].text.includes('11:30 AM – 11:50 AM'));
  assert.ok(out[1].text.includes(event.location));
  const phone=fake(sample('phone'));
  await phone.run(at(5));
  assert.ok(phone.out[0].text.includes('+1 (212) 555-0100'));
  assert.ok(!phone.out[0].html.includes(meet));
  assert.ok(!phone.out[0].html.includes(zoom));
});

test('concurrent invocations, stale events and SMTP ambiguity never duplicate a reminder',async()=>{
  const {run,out}=fake(sample());
  await Promise.all([run(at(5)),run(at(5))]);
  assert.equal(out.length,1);
  const stale=fake(sample(),{changed:true});
  assert.equal((await stale.run(at(5))).skipped,1);
  assert.equal(stale.out.length,0);
  const timeout=fake(sample(),{timeout:true});
  assert.equal((await timeout.run(at(30))).failed,1);
  await timeout.run(at(30)+minute);
  assert.equal(timeout.out.length,1);
});

test('no reminder if the event lacks a safe way to join',async()=>{
  for(const event of [{...sample(),hangoutLink:''},{...sample('phone'),description:''},{...sample('zoom'),location:'https://zoom.us/s/12345678901?zak=private'}]){
    const f=fake(event);
    assert.equal((await f.run(at(5))).failed,1);
    assert.equal(f.out.length+f.writes.length,0);
  }
});

test('only the final event is enrolled, never the Zoom hold',async()=>{
  const writes=[];
  const service=calendarService({},async(url,init)=>{
    if(url.includes('oauth2'))return Response.json({access_token:'test'});
    if(!init.method)return Response.json({items:[]});
    writes.push(JSON.parse(init.body));
    return Response.json({...writes.at(-1),etag:'v1'});
  },async()=>zoom);
  await service({start:start/1000,email},callDetails('zoom','',true));
  assert.equal(writes[0].extendedProperties.private.credifyReminders,undefined);
  assert.equal(writes[1].extendedProperties.private.credifyReminders,'v1');
});

test('only the configured scheduler can trigger a run',async()=>{
  let count=0;
  for(const [secret,authorization,method,expected] of [
    ['test','Bearer test','GET',200],['test','Bearer fake','GET',401],
    ['test',undefined,'GET',401],[undefined,'Bearer undefined','GET',401],['test','Bearer test','POST',401],
  ]) {
    const handle=reminderHandler(secret,async()=>{count++;return {sent:0,failed:0}});
    const res={setHeader(){},status(n){this.code=n;return this},json(){},end(){}};
    await handle({method,headers:{authorization}},res);
    assert.equal(res.code,expected);
  }
  assert.equal(count,1);
});
