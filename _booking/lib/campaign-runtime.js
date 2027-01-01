import {findReplies} from './replies.js';
import {readAttendance} from './attendance.js';
import {get,put,BlobPreconditionFailedError} from '@vercel/blob';
import {waitUntil} from '@vercel/functions';
import {approvalTokens} from './approval.js';
import {send} from './mail.js';
import {campaign} from './campaign.js';

const path='booking/rebooking-v1.json';
async function snapshot() {
  const result=await get(path,{access:'private',useCache:false});
  if(!result) return {rows:{}};
  if(!result.blob.etag || !result.stream) throw Error('Campaign state unavailable');
  return {rows:await new Response(result.stream).json(),etag:result.blob.etag};
}
const store={
  read:async()=> (await snapshot()).rows,
  async update(edit) {
    for(let i=0;i<5;i++) {
      const {rows,etag}=await snapshot();
      if(!edit(rows)) return false;
      try {
        await put(path,JSON.stringify(rows),{access:'private',addRandomSuffix:false,
          allowOverwrite:Boolean(etag),...(etag?{ifMatch:etag}:{}),contentType:'application/json'});
        return true;
      } catch(e) {
        if(i===4 || (etag && !(e instanceof BlobPreconditionFailedError))) throw e;
      }
    }
  },
};
const secret=process.env.BOOKING_APPROVAL_KEY;
const address=process.env.REBOOKING_ADDRESS?.trim();
export const service=process.env.BLOB_READ_WRITE_TOKEN && secret
  ? campaign({store,secret,address,findReplies,
      readSchedule:now=>readAttendance(JSON.parse(process.env.BOOKING_CALENDAR_OAUTH),process.env.BOOKING_SENDER,now),
      tokens:approvalTokens(secret),send}) : null;
export const enabled=Boolean(service && address && process.env.REBOOKING_ENABLED==='yes');
export function trackChange(change) {
  if(!service || change.test) return;
  const task=change.to===0 ? enabled && service.cancelled(change) : service.stop(change.email);
  if(task) waitUntil(task.catch(()=>console.error('Rebooking list update failed')));
}
