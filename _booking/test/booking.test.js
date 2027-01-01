import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../lib/booking.js';

const to = 'Fund@getcredify.io';
const origin = 'https://getcredify.io';
const lead = { Name: 'Sample Person', Business: 'Example & Co', Email: 'applicant@example.invalid',
  'Requested time': 'Wed, Jan 6 · 10:30 AM ET', Phone: '(202) 555-0110',
  Role: 'CEO', Industry: 'Retail / E-commerce', 'Capital range': '$100K – $250K',
  'Annual revenue': '$250K – $1M', 'Time in business': '2 – 5 years', Situation: 'A short note.\nSecond line.' };
const ok = { accepted: [to.toLowerCase()] };
function run(handler, {method='POST', body=lead, headers={}} = {}) {
  const req = { method, body, headers: { origin, 'content-type': 'application/json', ...headers }};
  const res = { headers: {}, setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},
    json(value){this.value=value;}, end(){} };
  return handler(req,res).then(()=>res);
}

test('a validated request has a fixed recipient, applicant reply-to and all fields',async()=>{
  let mail;
  const res=await run(createHandler(async m=>{mail=m;return ok;}));
  assert.equal(res.code,200);
  assert.equal(res.value.success,true);
  assert.equal(mail.to,to);
  assert.equal(mail.replyTo.address,lead.Email);
  assert.ok(mail.subject.includes(lead.Business));
  assert.ok(Object.values(lead).every(x=>mail.text.includes(x)));
  assert.equal(mail.html,undefined);
  assert.equal(res.headers['Access-Control-Allow-Origin'],origin);
  assert.equal(res.headers['Cache-Control'],'no-store');
});

test('preflight succeeds without sending',async()=>{
  const res=await run(createHandler(()=>assert.fail()),{method:'OPTIONS'});
  assert.equal(res.code,204);assert.equal(res.headers['Access-Control-Allow-Origin'],origin);
});

test('invalid and untrusted submissions are rejected before sending',async()=>{
  let calls=0;
  for(const [opts,code] of [
    [{method:'GET'},405],[{headers:{origin:'https://example.invalid'}},403],
    [{headers:{'content-type':'text/plain'}},415],[{headers:{'content-length':'17000'}},413],
    ...[null,[],{}, { ...lead, Name:' ' },{...lead,Email:'bad'}, {...lead, Email:'a@a.com,b@b.com'},
        {...lead,'Requested time':''},{...lead,'Requested time':'Mon, Sep 7 · 8:30 PM ET'},
        {...lead,website:'bot'}, {...lead,to:'other@example.invalid'},
        {...lead,Business:'One\r\nBcc: another@example.invalid'}, {...lead,Situation:'x'.repeat(3001)}
       ].map(body=>[{body},400])
  ]){
    const res=await run(createHandler(async()=>{calls++;return ok}),opts);
    assert.equal(res.code,code);assert.equal(res.value.success,false);
  }
  assert.equal(calls,0);
});

test('rejected and failed delivery never confirm success and can be retried',async()=>{
  let calls=0;
  const handler=createHandler(async()=>{if(++calls===1)throw new Error('unavailable');return calls===2?{accepted:[]}:ok;});
  for(const code of [502,502,200]) assert.equal((await run(handler)).code,code);
  assert.equal(calls,3);
});

test('concurrent duplicate requests share a single send',async()=>{
  let calls=0;const handler=createHandler(async()=>{calls++;return ok;});
  const results=await Promise.all([run(handler),run(handler),run(handler)]);
  assert.ok(results.every(r=>r.code===200));assert.equal(calls,1);
  assert.equal((await run(handler)).code,200);assert.equal(calls,1);
});

test('acceptance of only the sender copy is not a successful submission',async()=>{
  const handler=createHandler(async()=>({accepted:['sender@example.invalid'],rejected:[to]}));
  const res=await run(handler);
  assert.equal(res.code,502);
  assert.equal(res.value.success,false);
});

test('burst limit prevents repeated deliveries',async()=>{
  let calls=0;const handler=createHandler(async()=>{calls++;return ok;});
  for(let i=0;i<7;i++){
    const res=await run(handler,{body:{...lead,Business:'Sample '+i}});
    assert.equal(res.code,i===6?429:200);
  }
  assert.equal(calls,6);
});
