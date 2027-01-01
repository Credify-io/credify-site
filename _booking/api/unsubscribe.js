import {service} from '../lib/campaign-runtime.js';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('Content-Type','text/html; charset=utf-8');
  const page=(status,body)=>res.status(status).send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Credify email preferences</title>
    <main style="margin:10vh auto;padding:24px;max-width:460px;font:18px/1.5 -apple-system,Arial,sans-serif"><strong>Credify</strong>${body}</main>`);
  const token=req.query?.t;
  const invalid=()=>page(400,'<p>This link has expired or is incomplete. Email Fund@getcredify.io to unsubscribe.</p>');
  if(typeof token!=='string' || token.length>1500 || !/^[\w.-]+$/.test(token)) return invalid();
  if(req.method==='GET') return page(200,`<h1>Stop sales follow-up emails?</h1><p>You’ll still get updates for appointments you book.</p>
    <form method="post"><button style="background:#0071e3;color:white;padding:12px 22px;border:0;border-radius:32px;font-size:17px">Unsubscribe</button></form>`);
  if(req.method!=='POST') return res.status(405).end();
  try {
    if(!await service.unsubscribe(token)) return invalid();
    return page(200,'<h1>You’re unsubscribed.</h1><p>We’ve stopped sales follow-up emails for this address.</p>');
  } catch {
    return page(503,'<p>Please try again or email Fund@getcredify.io to unsubscribe.</p>');
  }
}
