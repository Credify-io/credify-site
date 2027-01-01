import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { makeConfirmation, resolveSlot } from './confirmation.js';

const recipient = 'Fund@getcredify.io';
const origin = 'https://getcredify.io';
const limits = {
  Name: 120, Business: 180, Role: 100, Industry: 100, Email: 254, Phone: 45,
  'Requested time': 60, 'Capital range': 80, 'Annual revenue': 80,
  'Time in business': 80, Situation: 3000,
};
const email = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export function validate(body, now = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.website) return null;
  if (Object.keys(body).some(k => k !== 'website' && !Object.hasOwn(limits, k))) return null;
  const lead = {};
  for (const [key, limit] of Object.entries(limits)) {
    const raw = body[key] ?? '';
    if (typeof raw !== 'string' || raw.length > limit || /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(raw)) return null;
    if (key !== 'Situation' && /[\r\n]/.test(raw)) return null;
    if (raw.trim()) lead[key] = raw.trim();
  }
  if (!lead.Name || !lead.Business || !email.test(lead.Email || '')) return null;
  const local = lead.Email.split('@')[0];
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const slot = resolveSlot(lead['Requested time'] || '', now);
  return slot ? { lead, slot } : null;
}

// Internal lead details go only to the funding desk. Client mail is built
// separately from the validated address and the resolved time slot.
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

const acceptedBy = (info, address) => info?.accepted?.some(
  item => item.toLowerCase() === address.toLowerCase()
) === true;

async function confirm(sendReceipt, address, slot) {
  try {
    const message = await makeConfirmation(address, slot, recipient);
    const info = await sendReceipt(message).catch(async err => {
      // Retry once only on an explicit temporary SMTP rejection. A timeout
      // could mean Gmail already accepted the message.
      if (!(err?.responseCode >= 400 && err.responseCode < 500)) throw err;
      await delay(1000);
      return sendReceipt(message);
    });
    if (acceptedBy(info, address)) return;
  } catch {
    // SMTP errors can contain email addresses. Keep these out of logs.
  }
  console.error('Client receipt delivery failed after the funding request was accepted');
}

export function createHandler({ sendRequest, sendReceipt, waitUntil, clock = Date.now }) {
  const attempts = cache(), requests = cache(), receipts = cache(), recipients = cache();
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
    const now = clock();
    if (++attempts(digest(ip), now, 60_000).hits > 6) {
      res.setHeader('Retry-After', '60');
      return result(429);
    }
    let validated;
    try { validated = validate(req.body, now); } catch { return result(400); }
    if (!validated) return result(400);
    const { lead, slot } = validated;

    const request = requests(digest(JSON.stringify(lead)), now, 300_000);
    // Collapse overlapping requests, only remembering confirmed successes.
    if (!request.pending) {
      request.pending = Promise.resolve().then(() => sendRequest(makeMessage(lead)))
        .then(info => acceptedBy(info, recipient)).catch(() => false);
    }
    const accepted = await request.pending;
    if (!accepted) {
      request.pending = null;
      return result(502);
    }

    // A customer changing their notes must not trigger repeated receipts.
    // Limit requests targeting the same mailbox even across source IPs.
    const address = lead.Email.toLowerCase();
    const key = digest(address + '|' + slot.date + '|' + slot.minutes);
    if (++receipts(key, now, 300_000).hits === 1 &&
        ++recipients(digest(address), now, 900_000).hits <= 3) {
      // Keep the form responsive. A receipt failure cannot undo an accepted
      // request or cause the visitor to submit it again.
      waitUntil(confirm(sendReceipt, lead.Email, slot));
    }
    return result(200);
  };
}
