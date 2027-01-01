import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isClientReply} from '../lib/replies.js';
import {sequences} from '../lib/sales.js';
import {series} from '../lib/rebooking.js';

const email='alex@example.invalid',owner='owner@example.invalid',desk='Fund@getcredify.io';
const target={email,since:100000,ids:['<reply-test@getcredify.io>']};
function matches(fields={},headers='',when=100001) {
  return isClientReply({envelope:{from:[{address:email}],to:[{address:desk}],subject:'Re: '+series[0].subject,...fields},
    headers:Buffer.from(headers),internalDate:new Date(when)},target,owner);
}
test('ordinary replies, edited subjects with threading, and replies opened by email buttons',()=>{
  assert.ok(matches());
  assert.ok(matches({subject:'Edited',inReplyTo:target.ids[0]}));
  assert.ok(matches({subject:'Edited'},'References: <other@example.org>\r\n '+target.ids[0]));
  assert.ok(matches({from:[{address:email.toUpperCase()}],to:[{address:owner}],subject:'Re: Re: '+series[6].subject}));
  for(const sequence of Object.values(sequences))for(const [subject] of sequence)assert.ok(matches({subject:'Re: '+subject}));
  assert.ok(matches({subject:'Re: Your Credify call on Jan 12 has been cancelled'}));
  assert.ok(matches({},'Auto-Submitted: no\r\n'));
});
test('ignore other clients, unrelated conversations, old mail and automation',()=>{
  assert.ok(!matches({from:[{address:'another@example.invalid'}]}));
  assert.ok(!matches({to:[{address:'another@example.invalid'}]}));
  assert.ok(!matches({subject:'Re: Other conversation',inReplyTo:'<other@example.org>'}));
  assert.ok(!matches({subject:series[0].subject}));
  assert.ok(!matches({},'',99999));
  for(const header of ['Auto-Submitted: auto-replied','Auto-Submitted: auto-generated','Precedence: bulk','X-Autoreply: yes'])
    assert.ok(!matches({},header));
  assert.ok(!matches({subject:'Out of office: vacation',inReplyTo:target.ids[0]}));
});
