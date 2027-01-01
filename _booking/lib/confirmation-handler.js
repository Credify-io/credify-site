import { randomInt, createHash } from 'node:crypto';
import { callDetails } from './calendar.js';
import { origin } from './approval.js';

const month = 30 * 86400;
const cookie = (name,value,age) => `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`;
const digest = text => createHash('sha256').update(text).digest('hex');

export function confirmationHandler({ tokens, sendCode, schedule, attendance, progress, autoZoom = false, now = () => Math.floor(Date.now()/1000) }) {
  const attempts = new Map();
  function limited(key, max) {
    const t = now();
    for (const [id,value] of attempts) if (value.until <= t) attempts.delete(id);
    if (!attempts.has(key)) attempts.set(key,{until:t+600, count:0});
    return ++attempts.get(key).count > max;
  }

  return async function handle(req,res) {
    const reply = (status,code=200,extra={}) => res.status(code).json({status,...extra});
    res.setHeader('Cache-Control','private, no-store');
    if (req.method !== 'POST') return reply('method',405);
    if (req.headers.origin !== origin || !/^application\/json(;|$)/i.test(req.headers['content-type'] || '')) return reply('denied',403);
    if (Number(req.headers['content-length']) > 8192) return reply('invalid',400);
    const {action,token,method,detail,code} = req.body || {};
    if (typeof token !== 'string' || token.length > 5000) return reply('invalid',400);
    const stage=token.match(/^(completed|application|converted)\.attendance\./)?.[1];
    const checking = stage || token.startsWith('attendance.');
    const booking = checking
      ? await tokens.open('attendance',token.slice(token.indexOf('attendance.')+'attendance.'.length)).catch(()=>null)
      : await tokens.open('booking',token).catch(()=>null);
    if (!booking || (!checking && booking.start <= now())) return reply('expired',410);
    const read = name => (req.headers.cookie || '').split(/; */).find(c=>c.startsWith('__Host-'+name+'='))?.split('=')[1];
    const session = read('desk');
    let trusted = session && await tokens.open('device',session).catch(()=>null);
    const id = digest(token);
    try {
      if (action === 'code') {
        if (limited('send'+id,3) || limited('ip'+req.headers['x-real-ip'],10)) return reply('limited',429);
        const pin = randomInt(10_000_000,100_000_000).toString();
        const challenge = await tokens.seal('challenge',{pin,id},now()+600);
        await sendCode(pin);
        res.setHeader('Set-Cookie',cookie('challenge',challenge,600));
        return reply('sent');
      }
      if (action === 'verify') {
        if (limited('attempt'+id,8)) return reply('limited',429);
        const challenge = await tokens.open('challenge',read('challenge')).catch(()=>null);
        if (!challenge || challenge.id !== id || challenge.pin !== code) return reply('wrong',403);
        const device = await tokens.seal('device',{},now()+month);
        res.setHeader('Set-Cookie',[cookie('desk',device,month),cookie('challenge','',0)]);
        trusted = true;
      }
      if (!trusted) return reply('verify',401);
      if (stage) {
        if(!progress || !attendance || !['review','verify','advance','suppress'].includes(action)) return reply('invalid',400);
        const record=await attendance(booking.reference,'review');
        const target=action==='suppress'?'blocked':stage;
        if(!record.email) return reply(record.status);
        if(target==='completed' && record.status==='too_early') return reply('before_call');
        if(target==='completed' && record.status==='marked') return reply('missed_call');
        const apply=action==='advance'||action==='suppress';
        if(apply && req.body.version!==record.version) return reply('changed',409);
        if(record.test) return reply('test_only');
        const state=await progress({email:record.email,stage:target,reference:booking.reference,
          appointment:record.start*1000,revision:req.body.revision,apply});
        if(state.changed) return reply('changed',409);
        return reply('stage',200,{...state,email:record.email,start:record.start,version:record.version,stage});
      }
      if (checking) {
        if (!attendance || !['review','verify','mark','undo'].includes(action)) return reply('invalid',400);
        const result=await attendance(booking.reference,action,req.body.version);
        return res.status(200).json(result);
      }
      const {name,email,business,phone,start} = booking;
      if (action === 'review' || action === 'verify') return reply('ready',200,{name,email,business,phone,start,autoZoom});
      if (action !== 'confirm') return reply('invalid',400);
      const call = callDetails(method,detail,autoZoom);
      if (!call) return reply('invalid_call',400);
      const result = await schedule(booking,call);
      return res.status(200).json(result);
    } catch {
      console.error('Credify booking approval unavailable');
      return reply('unavailable',503);
    }
  };
}
