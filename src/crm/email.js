// Transactional email through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
// Configure RESEND_API_KEY and EMAIL_FROM (e.g. "Curb Appeal <paul@curbappealfranklin.com>"),
// after verifying the sending domain in Resend (it gives the SPF and DKIM DNS records).
//
// Messages are queued in the CRM's outbox with a unique idempotency key, so a
// repeated webhook can never send the same email twice, and failed sends are
// retried with back-off.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function createMailer(env, fetchImpl = globalThis.fetch) {
  const configured = Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
  return {
    configured,
    from: env.EMAIL_FROM || '',
    async send({ to, subject, html, text, replyTo, idempotencyKey, attachments }) {
      if (!configured) throw new Error('Email is not set up yet (RESEND_API_KEY and EMAIL_FROM).');
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          'content-type': 'application/json',
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey.slice(0, 256) } : {}),
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: Array.isArray(to) ? to : [to],
          subject,
          html,
          text,
          ...(replyTo ? { reply_to: replyTo } : {}),
          ...(attachments?.length ? { attachments } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Resend ${res.status}: ${data.message || data.error || 'send failed'}`);
      return { providerId: data.id || null };
    },
  };
}

// ---------- templates ----------
// Table-based, inline-styled HTML that renders in Gmail, Outlook and Apple Mail.

function layout({ business, preheader, body }) {
  const b = business || {};
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(b.name)}</title></head>
<body style="margin:0;padding:0;background:#f6f3ec;font-family:Helvetica,Arial,sans-serif;color:#141c17">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader || '')}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ec"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #d9d3c4">
<tr><td style="background:#0e2216;padding:20px 28px">
  <img src="${esc((b.website || '').replace(/\/$/, ''))}/logo-horizontal.png" width="160" height="66" alt="${esc(b.name || 'Curb Appeal')}" style="display:block;background:#f6f3ec;border:0;padding:4px 6px">
</td></tr>
<tr><td style="padding:30px 28px 10px;font-size:15px;line-height:1.6">${body}</td></tr>
<tr><td style="padding:18px 28px 26px;border-top:1px solid #ebe6d9;font-size:12px;line-height:1.6;color:#5f6860">
  ${esc(b.name)} · ${esc(b.serviceAreas || '')}<br>
  ${b.phone ? `${esc(b.phone)} · ` : ''}<a href="mailto:${esc(b.email)}" style="color:#1c4229">${esc(b.email)}</a> · <a href="${esc(b.website)}" style="color:#1c4229">${esc((b.website || '').replace(/^https?:\/\//, ''))}</a>
</td></tr></table></td></tr></table></body></html>`;
}

const button = (href, label) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td style="background:#0e2216"><a href="${esc(href)}" style="display:inline-block;padding:13px 26px;color:#f6f3ec;font-size:13px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;text-decoration:none">${esc(label)}</a></td></tr></table>`;
const rows = (pairs) => `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:16px 0;border-top:1px solid #ebe6d9;font-size:14px">${pairs.filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `<tr><td style="padding:8px 12px 8px 0;border-bottom:1px solid #ebe6d9;color:#5f6860;width:42%;vertical-align:top">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #ebe6d9;vertical-align:top"><strong>${esc(v)}</strong></td></tr>`).join('')}</table>`;
const p = (t) => `<p style="margin:0 0 14px">${esc(t)}</p>`;
const textOf = (lines) => lines.filter(Boolean).join('\n');

export const templates = {
  proposalDelivery: (x) => ({
    subject: `Your proposal from ${x.business.name}: ${x.title}`,
    html: layout({ business: x.business, preheader: `${x.title} for ${x.companyName || x.recipientName}`, body: [
      p(`Hello ${x.firstName || x.recipientName},`),
      x.message ? p(x.message) : p(`Thank you for the opportunity. Your proposal for ${x.companyName || 'your property'} is ready to review.`),
      rows([['Proposal', `${x.number} · ${x.title}`], ['Monthly investment', x.monthly], ['Total contract value', x.total], ['Valid until', x.validUntil]]),
      button(x.link, 'Review your proposal'),
      p('You can read the full scope, download a PDF, and review and sign the agreement from that page. Reply to this email with any questions.'),
      p(`${x.business.owner}\n${x.business.name}`),
    ].join('') }),
    text: textOf([`Hello ${x.firstName || x.recipientName},`, '', x.message || `Your proposal for ${x.companyName || 'your property'} is ready to review.`, '', `${x.number} · ${x.title}`, x.monthly && `Monthly investment: ${x.monthly}`, x.total && `Total contract value: ${x.total}`, x.validUntil && `Valid until: ${x.validUntil}`, '', `Review it here: ${x.link}`, '', x.business.owner, x.business.name]),
  }),
  proposalReminder: (x) => ({
    subject: `Reminder: your ${x.business.name} proposal (${x.number})`,
    html: layout({ business: x.business, preheader: 'A quick reminder about your proposal', body: [
      p(`Hello ${x.firstName || x.recipientName},`),
      p(`Just a reminder that your proposal for ${x.companyName || 'your property'} is ready whenever you are${x.validUntil ? `, and the pricing is held until ${x.validUntil}` : ''}.`),
      button(x.link, 'Review your proposal'),
      p(`${x.business.owner}\n${x.business.name}`),
    ].join('') }),
    text: textOf([`Hello ${x.firstName || x.recipientName},`, '', `A reminder that your proposal (${x.number}) is ready${x.validUntil ? `, with pricing held until ${x.validUntil}` : ''}.`, x.link, '', x.business.owner]),
  }),
  ownerSigned: (x) => ({
    subject: `New Contract Signed — ${x.companyName || x.customerName} | ${x.business.name}`,
    html: layout({ business: x.business, preheader: `${x.companyName || x.customerName} signed ${x.number}`, body: [
      `<h1 style="font-family:Georgia,serif;font-weight:normal;font-size:24px;margin:0 0 14px">Contract signed</h1>`,
      rows([
        ['Customer', x.customerName], ['Company', x.companyName], ['Property', x.propertyAddress], ['Proposal', `${x.number} · ${x.title}`],
        ['Services', x.services], ['Monthly recurring revenue', x.monthly], ['Total contract value', x.total], ['Agreement duration', x.duration],
        ['Signed', x.signedAt], ['Signing method', x.method],
      ]),
      button(x.crmLink, 'Open in Curb Appeal admin'),
      x.documentLink ? p(`The executed agreement is attached and stored in the admin portal (${x.documentLink}).`) : '',
    ].join('') }),
    text: textOf(['Contract signed', `Customer: ${x.customerName}`, x.companyName && `Company: ${x.companyName}`, `Property: ${x.propertyAddress}`, `Proposal: ${x.number} · ${x.title}`, `Services: ${x.services}`, `Monthly recurring revenue: ${x.monthly}`, `Total contract value: ${x.total}`, `Agreement duration: ${x.duration}`, `Signed: ${x.signedAt}`, `CRM: ${x.crmLink}`]),
  }),
  customerSigned: (x) => ({
    subject: `Thank you for choosing ${x.business.name}`,
    html: layout({ business: x.business, preheader: 'Your agreement is signed', body: [
      p(`Hello ${x.firstName || x.recipientName},`),
      p(`Thank you for choosing ${x.business.name}. Your agreement (${x.number}) is fully signed${x.startDate ? `, and service begins ${x.startDate}` : ''}.`),
      p('A copy of the executed agreement is attached. You can also download it at any time from your proposal page.'),
      x.link ? button(x.link, 'View your agreement') : '',
      p(`I'll be in touch shortly to confirm the schedule. If anything comes up, reply to this email or call ${x.business.phone || 'me'}.`),
      p(`${x.business.owner}\n${x.business.name}`),
    ].join('') }),
    text: textOf([`Hello ${x.firstName || x.recipientName},`, '', `Thank you for choosing ${x.business.name}. Your agreement (${x.number}) is fully signed.`, x.link && `View it here: ${x.link}`, '', x.business.owner]),
  }),
  expiringProposal: (x) => ({
    subject: `Your ${x.business.name} proposal expires ${x.validUntil}`,
    html: layout({ business: x.business, preheader: 'Your proposal pricing expires soon', body: [
      p(`Hello ${x.firstName || x.recipientName},`),
      p(`The pricing in your proposal (${x.number}) is held until ${x.validUntil}. If you would like to go ahead, you can review and sign from the link below.`),
      button(x.link, 'Review your proposal'),
      p(`${x.business.owner}\n${x.business.name}`),
    ].join('') }),
    text: textOf([`Your proposal ${x.number} expires ${x.validUntil}.`, x.link]),
  }),
  renewalUpcoming: (x) => ({
    subject: `Renewal coming up: ${x.companyName || x.customerName} (${x.endDate})`,
    html: layout({ business: x.business, preheader: 'An agreement is approaching renewal', body: [
      p(`${x.companyName || x.customerName}'s agreement (${x.number}) ends ${x.endDate}.`),
      rows([['Monthly value', x.monthly], ['Total contract value', x.total]]),
      button(x.crmLink, 'Open in admin'),
    ].join('') }),
    text: textOf([`${x.companyName || x.customerName}'s agreement (${x.number}) ends ${x.endDate}.`, x.crmLink]),
  }),
  followUpDigest: (x) => ({
    subject: `${x.items.length} follow-up${x.items.length === 1 ? '' : 's'} due today`,
    html: layout({ business: x.business, preheader: x.items.map((i) => i.who).slice(0, 3).join(', '), body: [
      p(`You have ${x.items.length} follow-up${x.items.length === 1 ? '' : 's'} due:`),
      rows(x.items.map((i) => [i.who, `${i.what}${i.overdue ? ` (due ${i.due})` : ''}`])),
      button(x.crmLink, 'Open follow-ups'),
    ].join('') }),
    text: textOf([`You have ${x.items.length} follow-up(s) due:`, ...x.items.map((i) => `- ${i.who}: ${i.what}${i.overdue ? ` (due ${i.due})` : ''}`), x.crmLink]),
  }),
  verifyCode: (x) => ({
    subject: `${x.code} is your ${x.business.name} verification code`,
    html: layout({ business: x.business, preheader: `Your code is ${x.code}`, body: [
      p('Use this code to open your agreement for signing:'),
      `<p style="font-size:30px;letter-spacing:8px;font-weight:bold;margin:8px 0 18px">${esc(x.code)}</p>`,
      p('It expires in 10 minutes. If you did not request it, you can ignore this email.'),
    ].join('') }),
    text: `Your verification code is ${x.code}. It expires in 10 minutes.`,
  }),
  passwordReset: (x) => ({
    subject: `Reset your ${x.business.name} admin password`,
    html: layout({ business: x.business, preheader: 'Password reset', body: [
      p('Someone asked to reset the admin password. If it was you, use the button below. The link works once and expires in 30 minutes.'),
      button(x.link, 'Reset password'),
      p('If you did not ask for this, you can ignore this email; your password has not changed.'),
    ].join('') }),
    text: `Reset your admin password (expires in 30 minutes): ${x.link}`,
  }),
};
