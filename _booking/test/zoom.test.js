import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarService,callDetails} from '../lib/calendar.js';
import {zoomService} from '../lib/zoom.js';

const booking={start:Date.parse('2027-07-06T13:00:00-04:00')/1000,email:'applicant@example.invalid'};
const link='https://us02web.zoom.us/j/12345678901?pwd=example';
const call=callDetails('zoom','',true);

test('Zoom schedules a private 20-minute meeting for the configured host and returns only the join URL',async()=>{
  const create=zoomService({accountId:'test',host:'host@example.invalid'},async(url,opt)=>{
    if (url==='https://zoom.us/oauth/token') {
      assert.equal(opt.body.get('grant_type'),'account_credentials');
      return Response.json({access_token:'test'});
    }
    assert.equal(url,'https://api.zoom.us/v2/users/host%40example.invalid/meetings');
    const req=JSON.parse(opt.body);
    assert.equal(req.duration,20);
    assert.equal(req.start_time,'2027-07-06T17:00:00Z');
    assert.equal(req.settings.waiting_room,true);
    assert.equal(req.settings.use_pmi,false);
    assert.ok(!opt.body.includes(booking.email));
    return Response.json({start_url:'private',join_url:link});
  });
  assert.equal(await create(booking),link);
  assert.equal(callDetails('zoom',''),null);
});

function scenario(zoom,items=[]) {
  const invites=[];
  const service=calendarService({},async(url,opt)=>{
    if(url.includes('oauth2'))return Response.json({access_token:'test'});
    if(!opt.method)return Response.json({items});
    const body=JSON.parse(opt.body);
    if(opt.method==='POST'){
      assert.ok(url.includes('sendUpdates=none'));
      assert.ok(!body.attendees);
      items.push({...body,etag:'v1'});
      return Response.json(items[0]);
    }
    assert.equal(opt.method,'PUT');
    assert.ok(url.includes('sendUpdates=all'));
    assert.equal(opt.headers['If-Match'],'v1');
    invites.push(body);
    items[0]=body;
    return Response.json(body);
  },zoom);
  return {service,invites};
}

test('a retry does not create a second Zoom meeting or invitation',async()=>{
  let count=0;
  const {service,invites}=scenario(async()=>{count++;return link;});
  assert.equal((await service(booking,call)).status,'confirmed');
  assert.equal((await service(booking,call)).status,'existing');
  assert.equal(count,1);
  assert.equal(invites.length,1);
  assert.equal(invites[0].location,link);
  assert.equal(invites[0].attendees[0].email,booking.email);
});

test('conflicts never call Zoom, failed Zoom requests never invite, manual link recovers the hold',async()=>{
  let calls=0;
  const fail=async()=>{calls++;throw Error('Zoom unavailable')};
  const blocked=scenario(fail,[{id:'busy'}]);
  assert.equal((await blocked.service(booking,call)).status,'conflict');
  assert.equal(calls,0);
  const {service,invites}=scenario(fail);
  for (let i=0;i<2;i++)assert.equal((await service(booking,call)).status,'zoom_pending');
  assert.equal(calls,1);
  assert.equal(invites.length,0);
  assert.equal((await service(booking,callDetails('zoom',link))).status,'confirmed');
  assert.equal(invites[0].location,link);
});
