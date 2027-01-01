import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {approvalTokens,origin,slotStart} from '../lib/approval.js';
import {attendanceService,attendance} from '../lib/attendance.js';
import {confirmationHandler} from '../lib/confirmation-handler.js';
import {calendarService} from '../lib/calendar.js';

test('staff attendance follows the confirmed event and never creates a second event',async()=>{
  const owner='owner@example.invalid',email='client@example.invalid';
  const slot={date:'Tuesday, January 5, 2027',minutes:870};
  const start=slotStart(slot);
  let now=start-86400,event,changes=0;
  const tokens=approvalTokens(randomBytes(32).toString('base64url'),()=>now);
  const link=await tokens.link({Name:'Jordan',Business:'Harbor',Email:email},slot);
  const token=new URL(await tokens.attendanceLink(link)).hash.slice(1);
  const booking=await tokens.open('booking',new URL(link).hash.slice(1));
  const request=async(url,opts)=>{
    if(url.includes('oauth2')) return Response.json({access_token:'fake'});
    if(opts.method==='POST'){
      assert.equal(event,undefined);
      event={...JSON.parse(opts.body),status:'confirmed',etag:'first',organizer:{self:true,email:owner}};
      return Response.json(event);
    }
    if(opts.method==='PATCH'){
      assert.equal(opts.headers['If-Match'],event.etag);
      assert.equal(new URL(url).searchParams.get('sendUpdates'),'none');
      const patch=JSON.parse(opts.body);
      assert.deepEqual(Object.keys(patch),['extendedProperties']);
      Object.assign(event,patch,{etag:'version'+(++changes)});
      return Response.json(event);
    }
    if(!event) return Response.json({items:[]});
    assert.equal(new URL(url).searchParams.get('privateExtendedProperty'),'credifyReference='+booking.reference);
    return Response.json({items:[event]});
  };
  const handler=confirmationHandler({tokens,now:()=>now,sendCode:assert.fail,schedule:assert.fail,
    attendance:attendanceService({},owner,request,()=>now*1000)});
  const cookie='__Host-desk='+await tokens.seal('device',{},now+30*86400);
  async function act(action,version,auth=cookie) {
    const res={setHeader(){},status(){return this},json(v){this.data=v}};
    await handler({method:'POST',headers:{origin,'content-type':'application/json',cookie:auth},body:{token,action,version}},res);
    return res.data.status;
  }
  assert.equal(await act('review'),'not_booked');
  const result=await calendarService({},request)(booking,{method:'phone',number:'+12025550123'});
  assert.equal(result.status,'confirmed');
  assert.equal(await act('mark','first',''),'verify');
  assert.equal(await act('confirm'),'invalid');
  assert.equal(await act('mark','first'),'too_early');
  event.start.dateTime=new Date((start+3600)*1000).toISOString();
  event.end.dateTime=new Date((start+4800)*1000).toISOString();
  now=start+1800;
  assert.equal(await act('mark','first'),'too_early');
  now=start+4801;
  assert.equal(await act('review'),'attendance');
  assert.equal(await act('mark','stale'),'changed');
  assert.equal(changes,0);
  assert.equal(await act('mark','first'),'marked');
  assert.equal(await act('mark','first'),'marked');
  assert.equal(changes,1);
  assert.equal(attendance([event],owner,now*1000).missed.get(email),(start+3600)*1000);
  assert.equal(await act('undo','version1'),'attendance');
  assert.equal(attendance([event],owner,now*1000).missed.size,0);
  now+=7*86400;
  assert.equal(await act('mark','version2'),'too_late');
  event.status='cancelled';
  assert.equal(await act('mark','version2'),'not_booked');
  assert.equal(changes,2);
});
