import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {approvalTokens} from '../lib/approval.js';
import {zoomService,zoomManager} from '../lib/zoom.js';
import {zoomSync} from '../lib/zoom-sync.js';
import {calendarService,callDetails} from '../lib/calendar.js';
import {dueReminder} from '../lib/reminders.js';
import {manageHandler} from '../lib/manage.js';
import {clientLinks} from '../lib/client-links.js';

const owner='owner@example.invalid';
const email='guest@example.invalid';
const config={accountId:'sample',host:owner};
const from=Date.parse('2027-03-08T15:00:00Z');
const to=Date.parse('2027-03-16T14:00:00Z');
const initial=Date.parse('2027-03-04T15:00:00Z');
const url='https://us02web.zoom.us/j/12345678901?pwd=test';
const booking={email,start:from/1000};

async function fixture(){
  const state={now:initial,notices:[],desk:[],requests:[],etag:0};
  const clock=()=>state.now;
  const tokens=approvalTokens(randomBytes(32).toString('base64url'),()=>clock()/1000);
  const request=async(address,options)=>{
    const path=new URL(address);
    const method=options.method || 'GET';
    const body=typeof options.body==='string'? JSON.parse(options.body):null;
    if(path.pathname.endsWith('/token'))return Response.json({access_token:'test'});
    const zoom=path.hostname==='api.zoom.us';
    state.requests.push([zoom?'zoom':'google',method]);
    if(zoom){
      if(method==='POST'){
        state.meeting={...body,uuid:'testUUID',id:12345678901,host_email:owner,status:'waiting',join_url:url,start_url:'private'};
      }else{
        assert.equal(path.pathname,'/v2/meetings/12345678901');
        if(state.lost===method){state.lost=null;throw Error('temporary outage');}
        if(!state.meeting)return Response.json({code:3001},{status:404});
        if(method==='PATCH')Object.assign(state.meeting,body);
        if(method==='DELETE')state.meeting=null;
        if(state.ambiguous===method){state.ambiguous=null;throw Error('lost acknowledgement');}
        if(method!=='GET')return new Response(null,{status:204});
      }
      return Response.json(state.meeting);
    }
    if(method==='GET'){
      if(path.pathname.endsWith('/events')){
        const filter=path.searchParams.get('privateExtendedProperty');
        const selected=!filter || state.event?.extendedProperties.private.credifyZoomSync==='v1';
        return Response.json({items:state.event && selected?[state.event]:[]});
      }
      return state.event ? Response.json(state.event) : new Response(null,{status:404});
    }
    if (method!=='POST' && (state.conflict || options.headers['If-Match']!==state.event.etag))return new Response(null,{status:412});
    if(method==='DELETE'){
      if(state.failDelete){state.failDelete=false;return new Response(null,{status:503});}
      state.event=null;
      return new Response(null,{status:204});
    }
    state.event={...state.event,...body,organizer:{self:true,email:owner},status:'confirmed',etag:'v'+(++state.etag)};
    return Response.json(state.event);
  };
  const schedule=calendarService({},request,zoomService(config,request,tokens));
  assert.equal((await schedule(booking,callDetails('zoom','',true))).status,'confirmed');
  const notify=async(b,c,e)=>{state.notices.push({b,c,e});return true;};
  const connect=zoomManager(config,tokens,request);
  const notifyChange=change=>state.desk.push(change);
  const sync=zoomSync({owner,connect,notify,notifyChange,clock,request});
  const handle=manageHandler({tokens,owner,notify,notifyChange,clock,request,sync,oauth:{}});
  async function act(action,target){
    const links=await clientLinks(tokens,state.event);
    const token=new URL(links[action]).hash.substring(1);
    const req={method:'POST',headers:{origin:'https://credify-booking.vercel.app','content-type':'application/json'},body:{token,action,start:target}};
    const res={setHeader(){},status(){return this},json(out){this.value=out}};
    await handle(req,res);
    return res.value;
  }
  return {state,connect,act,sync};
}

test('client moves the original Zoom meeting, preserving its link and updating both calendars, then cancels',async()=>{
  const {state,act}=await fixture();
  const originalId=state.event.id;
  assert.ok(state.event.extendedProperties.private.credifyZoom);
  assert.ok(!JSON.stringify(state.event).includes('start_url'));
  const moved=await act('reschedule',to);
  assert.equal(moved.status,'rescheduled');
  assert.equal(moved.zoomSynced,true);
  assert.equal(state.event.id,originalId);
  assert.equal(Date.parse(state.meeting.start_time),to);
  assert.equal(Date.parse(state.event.start.dateTime),to);
  assert.equal(state.meeting.join_url,state.event.location);
  assert.equal(state.notices.length,1);
  assert.equal(state.notices[0].c.url,url);
  assert.equal(state.notices[0].b.email,email);
  assert.equal(state.requests.filter(([service,verb])=>service==='zoom'&&verb==='POST').length,1);
  assert.equal((await act('cancel')).status,'cancelled');
  assert.equal(state.event,null);
  assert.equal(state.meeting,null);
  assert.deepEqual(state.desk.map(c=>[c.from,c.to,c.email]),[[from,to,email],[to,0,email]]);
});

test('wrong host, ID, binding, UUID, series or PMI cannot be changed',async()=>{
  const {state,connect}=await fixture();
  const first=state.meeting;
  for (const edit of [{host_email:'other@example.invalid'},{uuid:'other'},{id:99999999999},{type:8},{settings:{use_pmi:true}}]){
    state.meeting={...first,...edit};
    await assert.rejects(connect(state.event));
  }
  state.meeting=first;
  await assert.rejects(connect({...state.event,id:'fake'}));
  await assert.rejects(connect({...state.event,location:'https://zoom.us/j/98765432101'}));
  assert.equal(state.requests.filter(([s,v])=>s==='zoom'&&['DELETE','PATCH'].includes(v)).length,0);
});

test('a stale Google event cannot trigger a Zoom change',async()=>{
  const {state,act}=await fixture();
  state.conflict=true;
  assert.equal((await act('reschedule',to)).status,'changed');
  assert.equal(Date.parse(state.meeting.start_time),from);
  assert.equal(state.notices.length,0);
  assert.equal(state.desk.length,0);
});

test('pending moves pause reminders and recover after a transient outage or a lost Zoom response',async t=>{
  t.mock.method(console,'error',()=>{});
  for(const failure of ['lost','ambiguous']){
    const {state,act,sync}=await fixture();
    state[failure]='PATCH';
    assert.equal((await act('reschedule',to)).status,'sync_pending');
    assert.equal(state.notices.length,0);
    assert.equal(state.desk.length,0);
    assert.equal(dueReminder(state.event,to-300000,owner),null);
    assert.equal((await sync.retry({})).completed,0);
    state.now+=100000;
    assert.equal((await sync.retry({})).completed,1);
    assert.equal(Date.parse(state.meeting.start_time),to);
    assert.equal(state.notices.length,1);
    assert.equal(state.notices[0].b.previousStart,from);
    assert.equal((await sync.retry({})).completed,0);
    assert.equal(state.notices.length,1);
    assert.deepEqual(state.desk.map(c=>[c.from,c.to,c.email]),[[from,to,email]]);
  }
});

test('cancellation can finish after Zoom already deleted the meeting without deleting twice',async t=>{
  t.mock.method(console,'error',()=>{});
  const {state,act,sync}=await fixture();
  state.failDelete=true;
  assert.equal((await act('cancel')).status,'sync_pending');
  assert.equal(state.meeting,null);
  assert.ok(state.event);
  assert.equal(state.desk.length,0);
  state.now+=100000;
  assert.equal((await sync.retry({})).completed,1);
  assert.equal(state.event,null);
  assert.equal((await sync.retry({})).completed,0);
  assert.deepEqual(state.desk.map(c=>[c.from,c.to,c.email]),[[from,0,email]]);
  assert.equal(state.requests.filter(([s,v])=>s==='zoom'&&v==='DELETE').length,1);
});
