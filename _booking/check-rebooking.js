import {get,put,del} from '@vercel/blob';
import {enabled} from './lib/campaign-runtime.js';
import {readAttendance} from './lib/attendance.js';
import {randomUUID} from 'node:crypto';

if(process.env.VERCEL_ENV==='production' && process.env.REBOOKING_ENABLED==='yes') {
  if(!enabled) throw Error('Rebooking configuration incomplete');
  const path='check/'+randomUUID()+'.json';
  await put(path,'{}',{access:'private',addRandomSuffix:false});
  try {
    const result=await get(path,{access:'private',useCache:false});
    if(!result?.blob.etag || await new Response(result.stream).text()!=='{}') throw Error('Storage read failed');
    await put(path,'[]',{access:'private',addRandomSuffix:false,allowOverwrite:true,ifMatch:result.blob.etag});
  } finally {await del(path);}
  console.log('Rebooking private storage passed');
  await readAttendance(JSON.parse(process.env.BOOKING_CALENDAR_OAUTH),process.env.BOOKING_SENDER,Date.now());
  console.log('Rebooking calendar read passed');
}
