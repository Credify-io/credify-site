import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../lib/booking.js';
import { resolveSlot, makeConfirmation } from '../lib/confirmation.js';
import nodemailer from 'nodemailer';

const to = 'Fund@getcredify.io';
const origin = 'https://getcredify.io';
const lead = { Name: 'Sample Person', Business: 'Example & Co', Email: 'applicant@example.invalid',
  'Requested time': 'Wed, Jan 6 · 10:30 AM ET', Phone: '(202) 555-0110',
  Role: 'CEO', Industry: 'Retail / E-commerce', 'Capital range': '$100K – $250K',
  'Annual revenue': '$250K – $1M', 'Time in business': '2 – 5 years', Situation: 'A short note.\nSecond line.' };
const ok = { accepted: [to.toLowerCase()] };
const now = Date.UTC(2027, 0, 1, 12);
function harness(sendRequest, sendReceipt = async m => ({ accepted: [m.to.address] })) {
  const tasks = [];
  const handle = createHandler({ sendRequest, sendReceipt, waitUntil: p => tasks.push(p), clock: () => now });
  return async (req, res) => {
    await handle(req, res);
    await Promise.all(tasks);
  };
}

function run(handler, {method='POST', body=lead, headers={}} = {}) {
  const req = { method, body, headers: { origin, 'content-type': 'application/json', ...headers }};
  const res = { headers: {}, setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},
    json(value){this.value=value;}, end(){} };
  return handler(req,res).then(()=>res);
}

test('a validated request has a fixed recipient, applicant reply-to and all fields',async()=>{
  let mail;
  const res=await run(harness(async m=>{mail=m;return ok;}));
  assert.equal(res.code,200);
  assert.equal(res.value.success,true);
  assert.equal(mail.to,to);
  assert.equal(mail.replyTo.address,lead.Email);
  assert.ok(mail.subject.includes(lead.Business));
  assert.ok(Object.values(lead).every(x=>mail.text.includes(x)));
  assert.match(mail.html, /New call<br>/);
  assert.match(mail.html, /Example &amp; Co/);
  assert.match(mail.html, /A short note\.<br>Second line\./);
  for (const key of ['Name', 'Email', 'Role', 'Phone', 'Industry', 'Capital range', 'Annual revenue', 'Time in business']) {
    assert.ok(mail.html.includes(lead[key]), key);
  }
  assert.ok(mail.html.includes('href="tel:2025550110"'));
  assert.ok(mail.html.includes('href="mailto:applicant@example.invalid?subject='));
  assert.match(mail.html, /10:30 AM &middot; Eastern Time/);
  assert.equal(mail.attachments.length, 1);
  assert.ok(mail.html.includes('src="cid:' + mail.attachments[0].cid + '"'));
  assert.equal(res.headers['Access-Control-Allow-Origin'],origin);
  assert.equal(res.headers['Cache-Control'],'no-store');
});

test('preflight succeeds without sending',async()=>{
  const res=await run(harness(()=>assert.fail()),{method:'OPTIONS'});
  assert.equal(res.code,204);assert.equal(res.headers['Access-Control-Allow-Origin'],origin);
});

test('invalid and untrusted submissions are rejected before sending',async()=>{
  let calls=0;
  for(const [opts,code] of [
    [{method:'GET'},405],[{headers:{origin:'https://example.invalid'}},403],
    [{headers:{'content-type':'text/plain'}},415],[{headers:{'content-length':'17000'}},413],
    ...[null,[],{}, { ...lead, Name:' ' },{...lead,Email:'bad'}, {...lead,Email:'a..b@example.org'},
        {...lead,Email:'a@example.com\r\nBcc: b@example.org'}, {...lead,Email:'a@b.com;z@b.com'},
        {...lead,'Requested time':'Mon, Jan 6 · 10:30 AM ET'}, {...lead,'Requested time':'Sat, Jan 2 · 10:30 AM ET'},
        {...lead,'Requested time':'Wed, Jan 6 · 10:30 AM ET · https://example.com'},  {...lead, Email:'a@a.com,b@b.com'},
        {...lead,'Requested time':''},{...lead,'Requested time':'Mon, Sep 7 · 8:30 PM ET'},
        {...lead,website:'bot'}, {...lead,to:'other@example.invalid'},
        {...lead,Business:'One\r\nBcc: another@example.invalid'}, {...lead,Situation:'x'.repeat(3001)}
       ].map(body=>[{body},400])
  ]){
    const res=await run(harness(async()=>{calls++;return ok}),opts);
    assert.equal(res.code,code);assert.equal(res.value.success,false);
  }
  assert.equal(calls,0);
});

test('rejected and failed delivery never confirm success and can be retried',async()=>{
  let calls=0, sent=0;
  const handler=harness(async()=>{if(++calls===1)throw new Error('unavailable');return calls===2?{accepted:[]}:ok;},
    async m=>{sent++;return {accepted:[m.to.address]};});
  for(const code of [502,502,200]) assert.equal((await run(handler)).code,code);
  assert.equal(calls,3);assert.equal(sent,1);
});

test('concurrent duplicate requests share a single send',async()=>{
  let calls=0, sent=0;
  const handler=harness(async()=>{calls++;return ok;},async m=>{sent++;return {accepted:[m.to.address]};});
  const results=await Promise.all([run(handler),run(handler),run(handler)]);
  assert.ok(results.every(r=>r.code===200));assert.equal(calls,1);
  assert.equal((await run(handler)).code,200);assert.equal(calls,1);assert.equal(sent,1);
});

test('acceptance of only the sender copy is not a successful submission',async()=>{
  const handler=harness(async()=>({accepted:['sender@example.invalid'],rejected:[to]}));
  const res=await run(handler);
  assert.equal(res.code,502);
  assert.equal(res.value.success,false);
});

test('burst limit prevents repeated deliveries',async()=>{
  let calls=0;const handler=harness(async()=>{calls++;return ok;});
  for(let i=0;i<7;i++){
    const res=await run(handler,{body:{...lead,Business:'Sample '+i}});
    assert.equal(res.code,i===6?429:200);
  }
  assert.equal(calls,6);
});

test('client receives only scheduling details and can reply to the desk', async () => {
  const sent = [];
  const handler = harness(async () => ok, async message => {
    sent.push(message);
    return { accepted: [message.to.address] };
  });
  const body = { ...lead, Name: '<img src=x onerror=alert(1)>', Business: 'https://malicious.invalid' };
  assert.equal((await run(handler, { body })).code, 200);
  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.deepEqual(mail.to, { address: lead.Email });
  assert.equal(mail.replyTo, to);
  assert.equal(mail.bcc, undefined);
  assert.equal(mail.cc, undefined);
  assert.equal(mail.headers['Auto-Submitted'], 'auto-generated');
  for (const part of [mail.subject, mail.text, mail.html.replace(/<[^>]*>/g, '')]) {
    assert.ok(part.includes('Wednesday, January 6, 2027'));
    assert.ok(part.includes('10:30 AM'));
    for (const value of Object.values(body)) assert.ok(!part.includes(value));
  }
  for (const part of [mail.text, mail.html]) {
    assert.match(part, /Eastern Time/);
    assert.match(part, /confirm this time or suggest another/);
  }
  assert.ok(mail.html.includes('mailto:' + to + '?'));
  assert.equal(mail.attachments.length, 1);
  assert.ok(mail.html.includes('src="cid:' + mail.attachments[0].cid + '"'));
  const raw = await nodemailer.createTransport({ streamTransport:true, buffer:true })
    .sendMail({ ...mail, from:'sender@example.invalid' });
  assert.deepEqual(raw.envelope.to, [lead.Email]);
  const mime = raw.message.toString();
  for (const type of ['text/plain', 'text/html', 'image/png', 'multipart/related']) {
    assert.ok(mime.includes('Content-Type: ' + type));
  }
  assert.ok(mime.includes('Content-ID: <' + mail.attachments[0].cid + '>'));
  assert.ok(mime.includes('Content-Disposition: inline'));
  assert.ok(mime.length < 100_000);
});

test('picker positions have distinct clocks including noon, half hours and 4:30 PM', async () => {
  const clocks = new Set();
  for (let n = 540; n < 1020; n += 30) {
    const label = (Math.floor(n / 60) % 12 || 12) + (n % 60 ? ':30' : ':00') + (n < 720 ? ' AM' : ' PM');
    const slot = resolveSlot('Wed, Jan 6 · ' + label + ' ET', now);
    assert.equal(slot.minutes, n);
    const mail = await makeConfirmation(lead.Email, slot, to);
    assert.equal(mail.attachments.length, 1);
    assert.ok(mail.text.includes(label + ' Eastern Time'));
    clocks.add(mail.attachments[0].content.toString('base64'));
  }
  assert.equal(clocks.size, 16);
});

test('year rolls forward and Eastern time stays unchanged across daylight saving', () => {
  const jan = resolveSlot('Mon, Jan 4 · 4:30 PM ET', Date.UTC(2026, 11, 24));
  assert.deepEqual(jan, { date:'Monday, January 4, 2027', time:'4:30 PM', minutes:990 });
  const mar = resolveSlot('Mon, Mar 15 · 9:00 AM ET', Date.UTC(2027, 2, 12));
  assert.deepEqual(mar, { date:'Monday, March 15, 2027', time:'9:00 AM', minutes:540 });
  assert.equal(resolveSlot('Wed, Jan 27 · 9:00 AM ET', now), null);
  assert.equal(resolveSlot('Wed, Feb 31 · 9:00 AM ET', now), null);
});

test('temporary client mail failure retries once without re-sending the lead', async () => {
  let requests = 0, receipts = 0;
  const handler = harness(async () => { requests++; return ok; }, async m => {
    if (++receipts === 1) throw Object.assign(new Error('temporary'), {responseCode:451});
    return {accepted:[m.to.address]};
  });
  assert.equal((await run(handler)).code, 200);
  assert.equal(requests, 1);
  assert.equal(receipts, 2);
});

test('receipt errors do not leak addresses or turn an accepted lead into a failure', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  let calls = 0;
  const handler = harness(async () => ok, async () => { calls++; throw new Error(lead.Email); });
  assert.equal((await run(handler)).code, 200);
  assert.equal((await run(handler)).code, 200);
  assert.equal(calls, 1);
  assert.equal(logged.mock.calls.length, 1);
  assert.ok(!logged.mock.calls[0].arguments.join(' ').includes(lead.Email));
});

test('editing private fields and changing source IP cannot flood one address', async () => {
  let count = 0;
  const handler = harness(async () => ok, async m => { count++; return {accepted:[m.to.address]}; });
  for (const [i, hour] of [9, 9, 10, 11, 12].entries()) {
    const body = { ...lead, Business:'Test ' + i, 'Requested time':'Wed, Jan 6 · ' + hour + ':00 ' + (hour === 12 ? 'PM' : 'AM') + ' ET' };
    assert.equal((await run(handler, { body, headers:{'x-real-ip':'192.0.2.' + i} })).code, 200);
  }
  assert.equal(count, 3);
});

test('funding desk markup escapes form fields and restricts contact links', async () => {
  let mail;
  const body = {
    ...lead, Business: '</title><img src=x>', Name: '<script>test</script>',
    Email: 'person?bcc=other@example.invalid', Phone: 'javascript:bad',
    Situation: 'A & B\r\n<a href="https://example.invalid">click</a>',
    Industry: '<style>bad</style>',
  };
  assert.equal((await run(harness(async m => { mail = m; return ok; }), {body})).code, 200);
  assert.ok(!mail.html.includes('<img src=x>'));
  assert.ok(!mail.html.includes('<script>'));
  assert.ok(!mail.html.includes('<style>bad'));
  assert.ok(mail.html.includes('A &amp; B<br>&lt;a href=&quot;'));
  assert.ok(mail.html.includes('href="mailto:person%3Fbcc%3Dother@example.invalid?subject='));
  assert.ok(!mail.html.includes('href="tel:'));
  assert.ok(!mail.html.includes('href="javascript:'));
});

test('minimal requests omit empty sections and share only the time and design with the receipt', async () => {
  let desk, receipt;
  const body = { Name:lead.Name, Email:lead.Email, Business:lead.Business, 'Requested time':lead['Requested time'] };
  const handler = harness(async m => { desk = m; return ok; }, async m => {
    receipt = m;
    return {accepted:[m.to.address]};
  });
  assert.equal((await run(handler, {body})).code, 200);
  assert.doesNotMatch(desk.html, /Business details|Applicant notes|tel:|undefined|Request a different time/);
  assert.doesNotMatch(receipt.html, /Email applicant|Internal booking|Sample Person|Example &amp; Co/);
  assert.deepEqual(desk.attachments[0].content, receipt.attachments[0].content);
  const raw = await nodemailer.createTransport({ streamTransport:true, buffer:true })
    .sendMail({ ...desk, from:'sender@example.invalid', bcc:'sender@example.invalid' });
  assert.deepEqual(raw.envelope.to.map(v => v.toLowerCase()).sort(), [to.toLowerCase(), 'sender@example.invalid']);
  const mime = raw.message.toString();
  for (const type of ['text/plain', 'text/html', 'image/png', 'multipart/related']) {
    assert.ok(mime.includes('Content-Type: ' + type));
  }
  assert.ok(mime.includes('Reply-To: ' + lead.Email));
});
