import {ImapFlow} from 'imapflow';
import {series} from './rebooking.js';
import {sequences} from './sales.js';

const desk='fund@getcredify.io';
const normalize=value=>(value||'').trim().toLowerCase();
const subjects=new Set([...series.map(m=>m.subject),...Object.values(sequences).flat().map(m=>m[0])].map(normalize));

// Only fetch envelope data and the specific threading/automation headers.
// Gmail All Mail also covers replies archived before the next scheduler tick.
export async function withMailbox(run) {
  const client=new ImapFlow({
    host:'imap.gmail.com',port:993,secure:true,logger:false,disableAutoIdle:true,
    auth:{user:process.env.BOOKING_SENDER,pass:process.env.BOOKING_APP_PASSWORD},
    connectionTimeout:10000,greetingTimeout:8000,socketTimeout:15000,
  });
  client.on('error',()=>{});
  try {
    await client.connect();
    const all=(await client.list()).find(box=>box.specialUse==='\\All');
    if(!all) throw Error('All Mail unavailable');
    await client.mailboxOpen(all.path,{readOnly:true});
    return await run(client);
  } finally {
    client.close();
  }
}

function addresses(list) {
  return (list||[]).map(item=>normalize(item.address));
}

export function isClientReply(message,target,owner) {
  const {envelope={},internalDate}=message;
  const received=new Date(internalDate).getTime();
  if(!Number.isFinite(received) || received<target.since) return false;
  if(!addresses(envelope.from).includes(normalize(target.email))) return false;
  const recipients=addresses(envelope.to).concat(addresses(envelope.cc));
  if(!recipients.includes(desk) && !recipients.includes(normalize(owner))) return false;
  const raw=(message.headers||'').toString().replace(/\r?\n[ \t]+/g,' ');
  if(/^auto-submitted:[ \t]*(?!no\b)\S|^x-autoreply:|^x-autorespond:|^precedence:\s*(bulk|list|junk)/im.test(raw)) return false;
  const subject=normalize(envelope.subject);
  if(/^(automatic reply|auto[- ]?reply|out of (the )?office|away from (the )?office|delivery status notification)\b/i.test(subject)) return false;
  const ids=[envelope.inReplyTo,raw.match(/^references:(.*)$/im)?.[1]].join(' ').match(/<[^<>\s]+>/g)||[];
  if(target.ids?.some(id=>ids.includes(id))) return true;
  // Reply buttons create a fresh message with a prefilled subject, without
  // In-Reply-To. Also support threads from before we stored outbound IDs.
  const base=subject.replace(/^(?:(?:re|aw|sv)\s*:\s*)+/i,'');
  if(base===subject && !ids.length) return false;
  return subjects.has(base) || /^(your credify call (on |is |starts )|we received your call request for )/.test(base);
}

export async function findReplies(targets) {
  if(!targets.length) return new Set();
  return withMailbox(async client=>{
    const matches=new Set();
    for(let i=0;i<targets.length;i+=20) {
      const batch=targets.slice(i,i+20);
      const from=batch.map(t=>({from:t.email}));
      const since=new Date(Math.min(...batch.map(t=>t.since))-86400000);
      const uids=await client.search({since,...(from.length===1?from[0]:{or:from})},{uid:true});
      if(!Array.isArray(uids)) throw Error('Mailbox search failed');
      if(!uids.length) continue;
      const query={envelope:true,internalDate:true,headers:['References','Auto-Submitted','X-Autoreply','X-Autorespond','Precedence']};
      for await (const mail of client.fetch(uids,query,{uid:true})) {
        for(const target of batch) {
          if(isClientReply(mail,target,process.env.BOOKING_SENDER)) matches.add(target.email);
        }
      }
    }
    return matches;
  });
}
