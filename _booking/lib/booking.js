import { createHash } from 'node:crypto';

const recipient = 'Fund@getcredify.io';
const origin = 'https://getcredify.io';
const limits = {
  Name: 120, Business: 180, Role: 100, Industry: 100, Email: 254, Phone: 45,
  'Requested time': 60, 'Capital range': 80, 'Annual revenue': 80,
  'Time in business': 80, Situation: 3000,
};
const email = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const slot = /^(?:Mon|Tue|Wed|Thu|Fri), (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?:[1-9]|[12]\d|3[01]) · (?:(?:9|10|11):(?:00|30) AM|(?:12|[1-4]):(?:00|30) PM) ET$/;

export function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.website) return null;
  if (Object.keys(body).some(k => k !== 'website' && !Object.hasOwn(limits, k))) return null;
  const lead = {};
  for (const [key, limit] of Object.entries(limits)) {
    const raw = body[key] ?? '';
    if (typeof raw !== 'string' || raw.length > limit || /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(raw)) return null;
    if (key !== 'Situation' && /[\r\n]/.test(raw)) return null;
    if (raw.trim()) lead[key] = raw.trim();
  }
  if (!lead.Name || !lead.Business || !email.test(lead.Email || '') || !slot.test(lead['Requested time'] || '')) return null;
  return lead;
}

// This relay has one fixed destination. The caller supplies no mail headers,
// recipients, attachments or HTML. The applicant is only the reply address.
export function makeMessage(lead) {
  return {
    to: recipient,
    replyTo: { address: lead.Email },
    subject: 'Credify strategy call request — ' + lead.Business,
    text: ['New request from the Credify website', '', ...Object.entries(lead).map(
      ([k, v]) => k === 'Situation' ? '\nSituation\n' + v : k + ': ' + v
    ), '', 'Requested time is Eastern. Reply to the applicant to confirm.'].join('\n'),
    disableFileAccess: true, disableUrlAccess: true,
  };
}

// Keep only short-lived digests. This is a per-instance guard against duplicate
// clicks and bursts, not durable booking storage.
function cache() {
  const entries = new Map();
  return (key, now, ttl) => {
    let value = entries.get(key);
    if (!value || value.until <= now) {
      if (entries.size >= 2048) entries.delete(entries.keys().next().value);
      value = { until: now + ttl, hits: 0 };
      entries.set(key, value);
    }
    return value;
  };
}
const digest = v => createHash('sha256').update(v).digest('hex');

export function createHandler(deliver) {
  const attempts = cache(), requests = cache();
  return async (req, res) => {
    const result = (code) => res.status(code).json({ success: code === 200 });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    if (req.headers.origin !== origin) return result(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Max-Age', '600');
      return res.status(204).end();
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS');
      return result(405);
    }
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return result(415);
    if (Number(req.headers['content-length']) > 16384) return result(413);
    const ip = req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    if (++attempts(digest(ip), now, 60_000).hits > 6) {
      res.setHeader('Retry-After', '60');
      return result(429);
    }
    let lead;
    try { lead = validate(req.body); } catch { return result(400); }
    if (!lead) return result(400);

    const request = requests(digest(JSON.stringify(lead)), now, 300_000);
    // Collapse overlapping requests, only remembering confirmed successes.
    if (!request.pending) {
      request.pending = Promise.resolve().then(() => deliver(makeMessage(lead))).then(info =>
        info.accepted?.some(a => a.toLowerCase() === recipient.toLowerCase())
      ).catch(() => false);
    }
    const accepted = await request.pending;
    if (!accepted) request.pending = null;
    return result(accepted ? 200 : 502);
  };
}
