import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {approvalTokens,origin,slotStart} from '../lib/approval.js';
import {calendarService, callDetails, eventFor} from '../lib/calendar.js';
import {confirmationHandler} from '../lib/confirmation-handler.js';
import {createHandler} from '../lib/booking.js';

const slot={date:'Tuesday, January 5, 2027', minutes:870, time:'2:30 PM'};
const lead={Email:'client@example.invalid', Name:'Sample', Business:'Example', 'Requested time':'Tue, Jan 5 · 2:30 PM ET', Situation:'private notes'};
const clock=()=>Date.UTC(2027,0,1)/1000;
const booking={start:slotStart(slot),email:lead.Email};
const tokens=approvalTokens(randomBytes(32).toString('base64url'),clock);
const token=new URL(await tokens.link(lead,slot)).hash.slice(1);
const req=(body,headers={})=>({method:'POST',body,headers:{origin,'content-type':'application/json',...headers}});
async function run(fn,request){
 const res={headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(body){this.body=body}};
 await fn(request,res);
 return res;
}

test('only the funding message has the encrypted approval URL',async()=>{
 let desk,receipt,task;
 const handler=createHandler({clock:()=>clock()*1000,approval:tokens,
  sendRequest:async m=>{desk=m;return {accepted:[m.to]}},
  sendReceipt:async m=>{receipt=m;return {accepted:[m.to.address]}},
  waitUntil:p=>{task=p}});
 assert.equal((await run(handler,req(lead,{origin:'https://getcredify.io'}))).code,200);
 await task;
 const url=desk.html.match(/href="(https:\/\/credify-booking\.vercel\.app\/confirm\.html#[^"]+)"/)[1];
 assert.ok(desk.text.includes(url) && desk.html.includes('Confirm booking'));
 const attendanceURL=desk.html.match(/href="([^"]+#attendance[.][^"]+)"/)[1];
 assert.ok(desk.text.includes(attendanceURL) && desk.html.includes("Mark as no-show"));
 assert.ok(!receipt.html.includes("attendance.") && !receipt.text.includes("attendance."));
 assert.ok(!receipt.text.includes('confirm.html') && !receipt.html.includes('confirm.html'));
 assert.ok(!url.includes('client') && !url.includes('private'));
 assert.equal((await tokens.open('booking',new URL(url).hash.slice(1))).email,lead.Email);
});

test('no GET, cross-origin action, tampered, expired or unverified approval can book',async()=>{
 const handler=confirmationHandler({tokens,now:clock,sendCode:assert.fail,schedule:assert.fail});
 const body={action:'confirm',token,method:'meet'};
 for(const [r,code] of [[{...req(body),method:'GET'},405],[req(body,{origin:'https://example.invalid'}),403],[req({...body,token:token+'x'}),410],[req(body),401],
 [req({...body,token:await tokens.seal('booking',booking,clock()-1)}),410],
 [req(body,{cookie:'__Host-desk='+token}),401]])assert.equal((await run(handler,r)).code,code);
});

test('verification binds to the browser and only explicit confirmation schedules the signed client and time',async()=>{
 let pin,calls=0;
 const handler=confirmationHandler({tokens,now:clock,sendCode:async p=>{pin=p},schedule:async (b,call)=>{
   calls++;assert.equal(b.email,lead.Email);assert.equal(b.start,booking.start);assert.equal(call.method,'meet');
   return {status:'confirmed'};
 }});
 const post=(action,cookie,data={})=>run(handler,req({token,action,...data},{cookie}));
 const sent=await post('code');
 const cookie=sent.headers['Set-Cookie'].split(';')[0];
 assert.equal((await post('verify','',{code:pin})).code,403);
 const verified=await post('verify',cookie,{code:pin});
 const device=verified.headers['Set-Cookie'][0].split(';')[0];
 assert.equal((await post('review',device)).body.status,'ready');
 assert.equal((await post('confirm',device,{method:'phone',detail:''})).code,400);
 assert.equal(calls,0);
 assert.equal((await post('confirm',device,{email:'other@example.invalid',start:0,method:'meet'})).body.status,'confirmed');
 assert.equal(calls,1);
});

test('Eastern time and 20-minute duration, Zoom allowlist and phone validation',()=>{
 assert.equal(new Date(slotStart({...slot,date:'Monday, July 5, 2027'})*1000).toISOString(),'2027-07-05T18:30:00.000Z');
 const phone=eventFor(booking,callDetails('phone','+1 (212) 555-0142'));
 assert.equal(phone.start.dateTime,'2027-01-05T14:30:00-05:00');
 assert.equal(phone.end.dateTime,'2027-01-05T14:50:00-05:00');
 assert.ok(phone.description.includes('+12125550142'));
 assert.equal(phone.conferenceData,undefined);
 const link='https://us02web.zoom.us/j/12345678901?pwd=test';
 assert.equal(eventFor(booking,callDetails('zoom',link)).location,link);
 for(const bad of ['https://zoom.us.example.com/j/123456789','https://notzoom.us/j/123456789','https://zoom.us/login','http://zoom.us/j/123456789'])assert.equal(callDetails('zoom',bad),null);
 assert.equal(callDetails('phone','call us'),null);
});

test('a second confirmation or another applicant cannot take the same slot',async()=>{
 let events=[],written=0;
 const service=calendarService({},async (url,options)=>{
   if(url.includes('oauth2'))return Response.json({access_token:'fake'});
   if(options.method==='POST'){
     assert.ok(url.includes('sendUpdates=all') && url.includes('conferenceDataVersion=1'));
     const event=JSON.parse(options.body);
     assert.deepEqual(event.attendees,[{email:booking.email}]);
     assert.ok(event.conferenceData.createRequest.requestId);
     event.hangoutLink='https://meet.google.com/example';
     events.push(event);written++;
     return Response.json(event);
   }
   return Response.json({items:events});
 });
 const call=callDetails('meet');
 assert.equal((await service(booking,call)).status,'confirmed');
 assert.equal((await service(booking,call)).status,'existing');
 assert.equal((await service({...booking,email:'other@example.invalid'},call)).status,'conflict');
 events=[{id:'busy'}];
 assert.equal((await service(booking,call)).status,'conflict');
 assert.equal(written,1);
});

test('all three Fund actions require verification, confirmed calendar record and an explicit POST',async()=>{
  const attendance=await tokens.attendanceLink(await tokens.link(lead,slot));
  const device='__Host-desk='+await tokens.seal('device',{},clock()+100);
  for(const stage of ['completed','application','converted']){
    let writes=0;
    const handler=confirmationHandler({tokens,now:clock,schedule:assert.fail,sendCode:assert.fail,
      attendance:async()=>({status:'attendance',email:lead.Email,start:booking.start,version:'etag'}),
      progress:async data=>{
        assert.equal(data.stage,stage);
        assert.equal(data.email,lead.Email);
        if(data.apply) writes++;
        return {revision:'',current:''};
      }});
    const token=stage+'.'+new URL(attendance).hash.slice(1);
    const act=(action,version,cookie=device)=>run(handler,req({token,action,version,email:'other@example.invalid'},{cookie}));
    assert.equal((await act('advance','etag','')).code,401);
    assert.equal((await act('advance','stale')).code,409);
    assert.equal((await act('review')).body.stage,stage);
    assert.equal((await act('mark')).code,400);
    assert.equal(writes,0);
    assert.equal((await act('advance','etag')).body.status,'stage');
    assert.equal(writes,1);
  }
});
