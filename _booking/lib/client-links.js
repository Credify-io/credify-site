import { origin } from './approval.js';

// Each capability is for one action on one version of one upcoming call.
// Fragments stay out of access logs and aren't sent on link-preview GETs.
export async function clientLinks(tokens, event) {
  const p = event.extendedProperties.private;
  const start = Date.parse(event.start.dateTime) / 1000;
  async function link(intent) {
    const token = await tokens.seal('client-change', {
      id:event.id, intent, start, key:p.credifyRequest, revision:p.credifyApproved,
    },start);
    return origin + '/manage.html#' + token;
  }
  const [reschedule,cancel] = await Promise.all([link('reschedule'), link('cancel')]);
  return {reschedule,cancel};
}
