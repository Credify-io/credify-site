import { button, escapeHTML, renderEmail, table } from './email-layout.js';

const wrap = 'overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word';
const divider = '<div class="divider" style="border-top:1px solid #d2d2d7;margin:24px 0;font-size:1px;line-height:1px">&nbsp;</div>';
const heading = 'margin:0 0 8px;font-size:19px;line-height:24px;font-weight:600';

function contactLink(href, text) {
  return `<a class="link" style="color:#0066cc;text-decoration:none" href="${escapeHTML(href)}">${escapeHTML(text)}</a>`;
}

function statusButton(label,href) {
  return `<table ${table} width="100%" style="max-width:320px"><tr>
    <td align="center" style="border:1px solid #86868b;border-radius:99px;mso-padding-alt:12px">
      <a href="${escapeHTML(href)}" class="link" style="display:block;padding:11px 14px;font-size:16px;line-height:22px;font-weight:500;color:#0066cc;text-decoration:none">${label}</a>
    </td></tr><tr><td height="10" style="font-size:1px;line-height:10px">&nbsp;</td></tr></table>`;
}

function businessDetails(lead) {
  const fields = ['Capital range', 'Annual revenue', 'Time in business', 'Industry'];
  const rows = fields.filter(key => lead[key]).map(key => `
    <tr>
      <th scope="row" width="42%" align="left" valign="top" class="muted" style="padding:5px 8px 5px 0;color:#6e6e73;font-size:14px;line-height:22px;font-weight:400">${key}</th>
      <td align="right" valign="top" style="padding:5px 0;font-weight:600;line-height:22px;${wrap}">${escapeHTML(lead[key])}</td>
    </tr>`);
  if (!rows.length) return '';
  return `${divider}<h2 style="${heading}">Business details</h2>
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="table-layout:fixed;color:inherit;font:inherit">${rows.join('')}</table>`;
}

// Keep applicant text out of markup and link parameters. The subject line and
// Reply-To stay in the original format used by the desk's inbox.
export async function makeRequest(lead, slot, recipient, approvalLink, attendanceLink) {
  const subject = 'Credify strategy call request — ' + lead.Business;
  const [local, domain] = lead.Email.split('@');
  const mailto = 'mailto:' + encodeURIComponent(local) + '@' + domain;
  const phone = lead.Phone || '';
  const digits = phone.replace(/[ ().-]/g, '');
  const phoneText = /^\+?\d{7,15}$/.test(digits) ? contactLink('tel:' + digits, phone) : escapeHTML(phone);
  const notes = lead.Situation ? `${divider}<h2 style="${heading}">Applicant notes</h2>
    <p style="margin:0;${wrap}">${escapeHTML(lead.Situation).replace(/\r\n?|\n/g, '<br>')}</p>` : '';

  const actions=attendanceLink ? [
    ['Call completed','completed'],['Application started','application'],['Client converted','converted'],['Mark as no-show',''],
  ].map(([label,key])=>[label,key?attendanceLink.replace('#','#'+key+'.'):attendanceLink]) : [];
  const design = await renderEmail({
    slot, subject,
    preview: `${slot.date} at ${slot.time} ET. Review the request and choose how to meet.`,
    headline: ['New call', 'request.'],
    timeLabel: 'Requested time',
    content: `<table ${table} width="100%" style="table-layout:fixed">
      <tr><td style="font:inherit;color:inherit;${wrap}">
        <h2 style="margin:0 0 4px;font-weight:600;font-size:24px;line-height:29px">${escapeHTML(lead.Business)}</h2>
        <p style="margin:0 0 12px">${escapeHTML(lead.Name)}${lead.Role ? ' &middot; ' + escapeHTML(lead.Role) : ''}</p>
        <p style="margin:0 0 20px">${contactLink(mailto, lead.Email)}${phoneText ? '<br>' + phoneText : ''}</p>
        ${approvalLink ? button(approvalLink, 'Confirm booking') : button(mailto + '?subject=Your%20Credify%20strategy%20call', 'Email applicant')}
        ${approvalLink ? `<p class="muted" style="margin:12px 0 0;font-size:14px;line-height:20px;color:#6e6e73">Choose Google Meet, phone or Zoom. <br>${contactLink(mailto + '?subject=Your%20Credify%20strategy%20call', 'Email applicant')} to suggest another time.</p>` : ''}
        ${businessDetails(lead)}
        ${notes}
        ${attendanceLink ? `${divider}<h2 style="${heading}">After the call</h2>
        <p class="muted" style="margin:0 0 16px;color:#6e6e73;font-size:14px;line-height:20px">Choose a status, then review and confirm it. Client converted stops all sales follow-ups.</p>
        ${actions.map(([label,href])=>statusButton(label,href)).join('')}` : ''}
      </td></tr>
    </table>`,
    footer: 'Credify &nbsp;&middot;&nbsp; Internal booking request',
  });

  return {
    to: recipient,
    replyTo: { address: lead.Email },
    subject, ...design,
    text: ['New request from the Credify website', '', ...Object.entries(lead).map(
      ([k, v]) => k === 'Situation' ? '\nSituation\n' + v : k + ': ' + v
    ), '', approvalLink ? 'Confirm booking\n' + approvalLink : 'Requested time is Eastern. Reply to the applicant to confirm.',
      ...actions.flatMap(([label,url])=>['',label+'\n'+url])].join('\n'),
    disableFileAccess: true, disableUrlAccess: true,
  };
}
