// The CRM API (/api/crm/*, admin only), the customer proposal API (/api/p/*)
// and the DocuSign Connect webhook (/api/docusign/connect).

import crypto from 'node:crypto';
import { createDb } from './db.js';
import { id as newId, LEGACY_STAGES, LOST_REASONS } from './seed.js';
import { COLLECTIONS, cleanFields, requiredError, newRecord, cleanProposalData, publicProposal, agreementStatus, findDuplicates, isEmail, expenseTotal, EXPENSE_CATEGORIES } from './model.js';
import { computeProgram, computeProposal, sendBlockers, money } from '../../public/js/proposal-calc.js';
import { renderProposalPdf } from './pdf.js';
import { createDocusign, verifyConnectSignature, DocusignError } from './docusign.js';
import { createMailer, templates } from './email.js';
import { parseCsv, toCsv } from './csv.js';
import { createToken, readToken } from '../auth.js';
import { createVoiceAI } from './voice.js';
import { renderInvoicePdf } from './pdf.js';

// Every stored file the backup should hold, with a readable path in the zip.
export function backupFiles(d, properties = [], visits = []) {
  const ext = (type) => ({ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type] || 'bin');
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const out = [];
  const add = (key, path) => { if (key && !out.some((f) => f.key === key)) out.push({ key, path }); };
  for (const e of d.expenses || []) if (e.receipt) add(`crm-files/receipts/${e.id}`, `receipts/${e.date}-${slug(e.vendor)}-${e.id}.${ext(e.receipt.type)}`);
  for (const p of d.properties || []) for (const ph of p.photos || []) add(`crm-files/photos/${p.id}/${ph.id}`, `property-photos/${slug(p.label || p.address) || p.id}/${ph.id}.jpg`);
  for (const p of d.proposals || []) {
    const name = `proposals/${slug(p.number)}-${p.id}`;
    for (const v of p.versions || []) if (v.pdfKey) add(v.pdfKey, `${name}/v${v.n}-final.pdf`);
    if (p.signature?.signedKey) add(p.signature.signedKey, `${name}/signed.pdf`);
    if (p.signature?.certKey) add(p.signature.certKey, `${name}/certificate.pdf`);
  }
  for (const a of d.agreements || []) {
    if (a.signedKey) add(a.signedKey, `agreements/${a.id}/signed.pdf`);
    if (a.certKey) add(a.certKey, `agreements/${a.id}/certificate.pdf`);
  }
  const addr = Object.fromEntries(properties.map((p) => [p.id, slug(p.address) || p.id]));
  for (const v of visits) for (const ph of v.photos || []) add(`photos/${v.propertyId}/${ph.id}`, `visit-photos/${addr[v.propertyId] || v.propertyId}/${v.date || ''}-${ph.id}.jpg`);
  return out;
}

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const bad = (message, status = 400, extra) => { throw new HttpError(status, message, extra); };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', ...headers } });
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
// Calendar date in Franklin (Central time), optionally shifted by whole days.
const ctDate = (days = 0) => new Date(Date.now() + days * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
// Automatic follow-ups created when an estimate is sent or a deal changes stage.
const FOLLOW_UPS = {
  estimate: { days: 3, title: (n) => `Follow up on estimate: ${n}` },
  verbal_yes: { days: 2, title: (n) => `Verbal yes — confirm start: ${n}` },
  confirmed: { days: 3, title: (n) => `Confirmed — schedule first service: ${n}` },
};
const fmtDay = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const BOT_UA = /bot|crawl|spider|preview|scanner|proofpoint|mimecast|barracuda|safelinks|urldefense|outlook-com|googleimageproxy|ggpht|headless|python-requests|curl|wget|httpclient|okhttp|java\//i;

export function createCrm({ store, env, requireAdmin, getSecret, security, fetchImpl = globalThis.fetch, voiceClient }) {
  const db = createDb(store);
  const mailer = createMailer(env, fetchImpl);
  const docusign = createDocusign(env, fetchImpl);
  const voice = createVoiceAI(env, { client: voiceClient });

  const audit = (d, action, entity, id, detail = '') => d.audit.push({ at: nowIso(), by: 'owner', action, entity, id, detail: String(detail).slice(0, 300) });
  const find = (d, coll, id) => d[coll].find((x) => x.id === id);
  const must = (d, coll, id, what = 'Record') => find(d, coll, id) || bad(`${what} not found.`, 404);
  // A receipt upload: PDF, JPG, PNG or WebP, checked by its first bytes, up to 4 MB.
  const receiptFile = (b) => {
    const bytes = Buffer.from(String(b.base64 || ''), 'base64');
    if (bytes.length < 100) bad('Choose a receipt file.');
    if (bytes.length > 4 * 1024 * 1024) bad('Receipts must be under 4 MB. Take a smaller photo or save the PDF again.');
    const magic = bytes.subarray(0, 4).toString('hex');
    const type = magic === '25504446' ? 'application/pdf' : /^ffd8ff/.test(magic) ? 'image/jpeg' : magic === '89504e47' ? 'image/png' : magic === '52494646' ? 'image/webp' : bad('Use a PDF or a photo (JPG, PNG, WebP).');
    return { type, bytes };
  };
  const body = async (req) => { try { const b = await req.json(); return b && typeof b === 'object' ? b : {}; } catch { return bad('Invalid request body.'); } };
  const siteUrl = (req) => {
    if (env.SITE_URL) return env.SITE_URL.replace(/\/$/, '');
    if (!req) return 'https://curbappealfranklin.com';
    const u = new URL(req.url);
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || u.host;
    const proto = req.headers.get('x-forwarded-proto') || u.protocol.replace(':', '');
    return `${proto}://${host}`;
  };
  const stageOrder = (d, sid) => d.stages.find((s) => s.id === sid)?.order ?? -1;

  // Move a deal forward to a stage (never backwards automatically), with history.
  function setStage(d, deal, stageId, by = 'owner', { force = false } = {}) {
    if (!d.stages.some((s) => s.id === stageId) && LEGACY_STAGES[stageId]) stageId = LEGACY_STAGES[stageId];
    if (!deal || deal.stageId === stageId) return;
    const target = d.stages.find((s) => s.id === stageId);
    if (!target) bad('Unknown stage.');
    const cur = d.stages.find((s) => s.id === deal.stageId);
    if (!force && cur && (cur.kind === 'won' || cur.kind === 'lost' || target.order < cur.order)) return;
    deal.stageHistory ||= [];
    deal.stageHistory.push({ from: deal.stageId, stageId, at: nowIso(), by });
    deal.stageId = stageId;
    deal.stageEnteredAt = nowIso();
    deal.updatedAt = nowIso();
    if (target.kind !== 'open') deal.closedAt = nowIso();
    if (target.kind === 'lost') clearFollowUps(d, deal);
    else if (FOLLOW_UPS[target.id]) scheduleFollowUp(d, deal, target.id);
    audit(d, 'stage', 'deal', deal.id, `${cur?.name || '—'} → ${target.name} (${by})`);
  }
  // One open automatic follow-up per deal: a new one replaces the last.
  function clearFollowUps(d, deal, kind) {
    for (const t of d.tasks) {
      if (t.dealId === deal.id && t.auto && t.status === 'open' && (!kind || t.followUp === kind)) { t.status = 'done'; t.completedAt = nowIso(); t.history = [...(t.history || []), { at: nowIso(), action: 'replaced' }]; }
    }
    deal.nextFollowUp = null;
  }
  function scheduleFollowUp(d, deal, kind) {
    clearFollowUps(d, deal);
    const f = FOLLOW_UPS[kind];
    const acc = find(d, 'accounts', deal.accountId);
    const due = ctDate(f.days);
    d.tasks.push({ id: newId('tsk'), title: f.title(acc?.name || deal.name), due, priority: 'high', status: 'open', kind: kind === 'estimate' ? 'proposal_follow_up' : 'follow_up', followUp: kind, auto: true, accountId: deal.accountId, dealId: deal.id, createdAt: nowIso(), completedAt: null, notes: '', repeat: null });
    deal.nextFollowUp = due;
  }
  // An estimate went out: remind the owner to follow up unless the deal is already past Prospect.
  function estimateSent(d, q) {
    const deal = find(d, 'deals', q.dealId);
    const st = deal && d.stages.find((s) => s.id === deal.stageId);
    if (st && st.kind === 'open' && st.order === Math.min(...d.stages.map((s) => s.order))) scheduleFollowUp(d, deal, 'estimate');
  }
  const activity = (d, fields) => {
    d.activities.push({ id: newId('act'), at: nowIso(), by: 'owner', ...fields });
    if (fields.accountId) { const a = find(d, 'accounts', fields.accountId); if (a && fields.type !== 'system') a.lastContactedAt = today(); }
    if (fields.dealId) { const dl = find(d, 'deals', fields.dealId); if (dl) dl.lastActivityAt = nowIso(); }
  };

  // ---------- email outbox ----------
  function queueEmail(d, { key, to, template, vars, attachments = [], related = {} }) {
    if (d.emails.some((e) => e.key === key)) return null; // already queued or sent: never twice
    const t = templates[template]({ business: d.settings.business, ...vars });
    const e = { id: newId('eml'), key, to, template, subject: t.subject, html: t.html, text: t.text, attachments, related, status: 'queued', attempts: 0, createdAt: nowIso(), nextAttemptAt: nowIso(), log: [] };
    d.emails.push(e);
    return e;
  }
  async function flushOutbox() {
    const d = await db.read();
    const due = d.emails.filter((e) => (e.status === 'queued' || e.status === 'retrying') && e.nextAttemptAt <= nowIso()).slice(0, 10);
    for (const e of due) {
      let result;
      try {
        if (!mailer.configured) throw new Error('Email is not set up yet (RESEND_API_KEY and EMAIL_FROM).');
        const attachments = [];
        for (const a of e.attachments || []) {
          const f = await store.getBlob(a.fileKey);
          if (f) attachments.push({ filename: a.filename, content: Buffer.from(f.data).toString('base64') });
        }
        const r = await mailer.send({ to: e.to, subject: e.subject, html: e.html, text: e.text, replyTo: d.settings.business.email, idempotencyKey: e.key, attachments });
        result = { ok: true, providerId: r.providerId };
      } catch (err) {
        result = { ok: false, error: err.message };
      }
      await db.transact((x) => {
        const m = x.emails.find((y) => y.id === e.id);
        if (!m || m.status === 'sent') return;
        m.attempts++;
        m.log.push({ at: nowIso(), ok: result.ok, error: result.error || null });
        if (result.ok) { m.status = 'sent'; m.sentAt = nowIso(); m.providerId = result.providerId; }
        else if (!mailer.configured) { m.status = 'not_configured'; }
        else if (m.attempts >= 6) { m.status = 'failed'; m.lastError = result.error; }
        else { m.status = 'retrying'; m.lastError = result.error; m.nextAttemptAt = new Date(Date.now() + 2 ** m.attempts * 60_000).toISOString(); }
      });
    }
  }

  // ---------- files ----------
  const fileKey = (pid, name) => `crm-files/${pid}/${name}`;
  async function savePdf(key, bytes) { await store.setBlob(key, Buffer.from(bytes), 'application/pdf'); }
  const pdfResponse = (bytes, filename, inline = true) => new Response(bytes, { headers: { 'content-type': 'application/pdf', 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename.replace(/[^A-Za-z0-9 ._-]/g, '')}"`, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
  const pdfName = (p, d, suffix = '') => `${p.number} ${d.company?.name || d.recipient?.name || ''} ${suffix}`.trim().replace(/\s+/g, ' ') + '.pdf';

  const currentVersion = (p) => p.versions.find((v) => v.n === p.currentVersion);
  const lockedVersion = (p) => [...p.versions].reverse().find((v) => v.lockedAt && v.status !== 'superseded');

  // ---------- signing completion (the only place a proposal becomes Signed) ----------
  async function completeSigning(proposalId, { versionN, method, envelopeId, signerName, signerEmail, signedAt, signedPdf, certificatePdf, req }) {
    const signedKey = fileKey(proposalId, `v${versionN}-signed`);
    const certKey = certificatePdf ? fileKey(proposalId, `v${versionN}-certificate`) : null;
    // Store documents first; a retry simply overwrites the same keys.
    await savePdf(signedKey, signedPdf);
    if (certificatePdf) await savePdf(certKey, certificatePdf);
    return db.transact((d) => {
      const p = must(d, 'proposals', proposalId, 'Proposal');
      if (p.status === 'signed') return { already: true };
      const v = p.versions.find((x) => x.n === versionN);
      if (!v || !v.lockedAt || v.status === 'superseded') bad('Signed version does not match the current proposal version.', 409);
      v.status = 'signed';
      p.status = 'signed';
      p.signature = { method, envelopeId: envelopeId || null, signerName, signerEmail, signedAt, versionN, signedKey, certKey, recordedAt: nowIso() };
      p.events.push({ at: nowIso(), type: 'signed', text: `Signed by ${signerName || signerEmail} (${method === 'docusign' ? 'DocuSign, verified' : 'manual, recorded by owner'})` });
      p.updatedAt = nowIso();
      const data = v.data;
      const acc = find(d, 'accounts', p.accountId);
      // One agreement per program
      for (const prog of data.programs) {
        const t = computeProgram(prog);
        const a = { id: newId('agr'), proposalId: p.id, proposalNumber: p.number, versionN, accountId: p.accountId, propertyId: p.propertyId, dealId: p.dealId,
          name: prog.name, kind: prog.kind, startDate: prog.startDate, endDate: prog.endDate, months: t.months, monthlyCents: t.monthly, totalCents: t.contractValue,
          oneTimeCents: t.oneTimeTotal, costCents: t.costTotal, renewalDate: prog.endDate, status: null, signedAt, method, signedKey, certKey, payments: [], notes: '', schedule: '',
          services: t.items.filter((i) => i.billing !== 'optional').map((i) => i.name), createdAt: nowIso(), updatedAt: nowIso() };
        a.status = agreementStatus(a);
        d.agreements.push(a);
      }
      if (acc) {
        acc.lifecycle = 'customer';
        const mine = d.agreements.filter((a) => a.accountId === acc.id).map((a) => agreementStatus(a));
        acc.customerStatus = mine.includes('active') ? 'active' : mine.includes('renewal_pending') ? 'renewal_pending' : mine.includes('upcoming') ? 'upcoming' : 'active';
        acc.updatedAt = nowIso();
      }
      // Close the deal only when every required agreement on it is signed.
      const deal = find(d, 'deals', p.dealId);
      if (deal) {
        const required = d.proposals.filter((x) => x.dealId === deal.id && x.required !== false && !x.archived && x.status !== 'void');
        if (required.every((x) => x.status === 'signed')) {
          setStage(d, deal, 'closed_won', method === 'docusign' ? 'docusign' : 'owner (manual signature)', { force: true });
          deal.monthlyCents = d.agreements.filter((a) => a.dealId === deal.id).reduce((s, a) => s + (a.monthlyCents || 0), 0);
          deal.totalCents = d.agreements.filter((a) => a.dealId === deal.id).reduce((s, a) => s + (a.totalCents || 0), 0);
        }
      }
      activity(d, { type: 'system', accountId: p.accountId, dealId: p.dealId, text: `${p.number} signed by ${signerName || signerEmail}${method === 'docusign' ? ' through DocuSign' : ' (manual DocuSign, recorded by owner)'}.` });
      audit(d, 'signed', 'proposal', p.id, `${method} v${versionN}`);
      const all = computeProposal(data);
      const base = siteUrl(req);
      const services = data.programs.flatMap((pr) => pr.lineItems.filter((i) => i.billing !== 'optional').map((i) => i.name)).join(', ');
      const duration = data.programs.map((pr) => `${pr.name}: ${computeProgram(pr).months || '—'} months (${fmtDay(pr.startDate) || 'start TBD'} – ${fmtDay(pr.endDate) || 'end TBD'})`).join('; ');
      const attachments = [{ fileKey: signedKey, filename: pdfName(p, data, '(signed)') }];
      queueEmail(d, {
        key: `signed-owner:${p.id}:v${versionN}`, to: d.settings.notifyEmail || d.settings.business.email, template: 'ownerSigned', attachments, related: { proposalId: p.id },
        vars: { customerName: data.recipient.name, companyName: data.company.name, propertyAddress: [data.property.address, data.property.city, data.property.state].filter(Boolean).join(', '), number: p.number, title: data.title, services, monthly: money(all.monthly), total: money(all.contractValue), duration, signedAt: new Date(signedAt).toLocaleString('en-US', { timeZone: 'America/Chicago' }), method: method === 'docusign' ? 'DocuSign (verified by DocuSign Connect)' : 'Manual DocuSign (recorded by owner)', crmLink: `${base}/admin/#/proposals/${p.id}`, documentLink: `${base}/admin/#/proposals/${p.id}` },
      });
      if (method === 'docusign' && isEmail(data.recipient.email)) {
        queueEmail(d, {
          key: `signed-customer:${p.id}:v${versionN}`, to: data.recipient.email, template: 'customerSigned', attachments, related: { proposalId: p.id },
          vars: { recipientName: data.recipient.name, firstName: data.recipient.name.split(' ')[0], number: p.number, startDate: fmtDay(data.programs.map((x) => x.startDate).filter(Boolean).sort()[0]), link: p.link?.token ? `${base}/proposal/${p.link.token}` : '' },
        });
      }
      return { signed: true };
    });
  }

  /** Ask DocuSign (authoritative) for the envelope and act on its status. */
  async function reconcile(proposalId, req) {
    const d = await db.read();
    const p = must(d, 'proposals', proposalId, 'Proposal');
    const env1 = p.envelope;
    if (!env1?.id) return { status: 'no_envelope' };
    const e = await docusign.envelope(env1.id);
    const status = e.status;
    await db.transact((x) => {
      const q = find(x, 'proposals', proposalId);
      if (q?.envelope?.id === env1.id) { q.envelope.status = status; q.envelope.checkedAt = nowIso(); }
    });
    if (status === 'completed' && p.status !== 'signed') {
      // Verify the envelope belongs to this exact proposal version and recipient.
      const fields = await docusign.customFields(env1.id);
      const f = Object.fromEntries((fields.textCustomFields || []).map((c) => [c.name, c.value]));
      const v = p.versions.find((x) => x.n === Number(f.proposalVersion));
      if (f.proposalId !== p.id || !v || f.pdfSha256 !== v.sha256) bad('Envelope does not match this proposal version; not marking signed.', 409);
      const rec = await docusign.recipients(env1.id);
      const signer = (rec.signers || []).find((s) => s.recipientId === '1');
      if (!signer || signer.status !== 'completed' || String(signer.email).toLowerCase() !== String(v.data.recipient.email).toLowerCase()) bad('Envelope signer does not match the intended recipient; not marking signed.', 409);
      const [signedPdf, certificatePdf] = await Promise.all([docusign.combinedPdf(env1.id), docusign.certificatePdf(env1.id).catch(() => null)]);
      await completeSigning(p.id, { versionN: v.n, method: 'docusign', envelopeId: env1.id, signerName: signer.name, signerEmail: signer.email, signedAt: signer.signedDateTime || e.completedDateTime || nowIso(), signedPdf, certificatePdf, req });
    } else if (status === 'declined' || status === 'voided') {
      await db.transact((x) => {
        const q = find(x, 'proposals', proposalId);
        if (!q || q.status === 'signed') return;
        if (status === 'declined' && q.status !== 'declined') {
          q.status = 'declined';
          q.events.push({ at: nowIso(), type: 'declined', text: 'The recipient declined to sign in DocuSign.' });
          activity(x, { type: 'system', accountId: q.accountId, dealId: q.dealId, text: `${q.number}: recipient declined to sign in DocuSign.` });
          x.tasks.push({ id: newId('tsk'), title: `Follow up: ${q.number} was declined in DocuSign`, due: today(), priority: 'high', status: 'open', kind: 'proposal_follow_up', accountId: q.accountId, dealId: q.dealId, createdAt: nowIso(), completedAt: null, notes: '', repeat: null });
        }
        if (status === 'voided') q.events.push({ at: nowIso(), type: 'voided', text: 'DocuSign envelope voided.' });
      });
    }
    await flushOutbox();
    return { status };
  }

  async function ensureEnvelope(proposalId, req) {
    const d = await db.read();
    const p = must(d, 'proposals', proposalId, 'Proposal');
    const v = lockedVersion(p);
    if (!v) bad('This proposal has not been finalized.', 409);
    if (p.envelope?.id && p.envelope.versionN === v.n && !['voided', 'declined'].includes(p.envelope.status)) return { envelope: p.envelope, version: v, proposal: p };
    const file = await store.getBlob(v.pdfKey);
    if (!file) bad('The final PDF is missing; finalize the proposal again.', 500);
    const created = await docusign.createEnvelope({
      pdf: file.data, fileName: pdfName(p, v.data), subject: `Please sign: ${v.data.title} (${p.number})`,
      signer: { name: v.data.recipient.name, email: v.data.recipient.email, title: v.data.recipient.title }, clientUserId: `${p.id}:v${v.n}`,
      customFields: { proposalId: p.id, proposalNumber: p.number, proposalVersion: v.n, pdfSha256: v.sha256 },
      webhookUrl: `${siteUrl(req)}/api/docusign/connect`,
    });
    const envelope = { id: created.envelopeId, status: created.status || 'sent', versionN: v.n, createdAt: nowIso(), environment: docusign.config.environment };
    await db.transact((x) => {
      const q = must(x, 'proposals', proposalId);
      q.envelope = envelope;
      q.events.push({ at: nowIso(), type: 'envelope', text: `DocuSign envelope created (${envelope.environment})` });
      setStage(x, find(x, 'deals', q.dealId), 'awaiting_signature', 'docusign');
      audit(x, 'envelope', 'proposal', q.id, envelope.id);
    });
    return { envelope, version: v, proposal: p };
  }

  async function finalizeProposal(pid, req) {
    const d = await db.read();
    const p = must(d, 'proposals', pid, 'Proposal');
    const v = currentVersion(p);
    if (v.lockedAt) bad('This version is already finalized. Create a revision to change it.', 409);
    const blockers = sendBlockers(v.data);
    if (blockers.length) bad(`Before sending, fill in: ${blockers.join('; ')}.`, 422, { blockers });
    const lockedAt = nowIso();
    const dataHash = sha256(JSON.stringify(v.data));
    const pdf = await renderProposalPdf({ proposal: p, version: { ...v, lockedAt, dataHash }, business: d.settings.business, draft: false });
    const pdfSha = sha256(Buffer.from(pdf));
    const key = fileKey(pid, `v${v.n}-final`);
    await savePdf(key, pdf);
    const token = crypto.randomBytes(24).toString('base64url');
    const linkDays = d.settings.proposalDefaults?.linkDays || 60;
    await db.transact((x) => {
      const q = must(x, 'proposals', pid);
      const w = q.versions.find((y) => y.n === v.n);
      if (w.lockedAt) bad('This version was finalized in another window.', 409);
      if (JSON.stringify(w.data) !== JSON.stringify(v.data)) bad('The proposal changed while finalizing. Please try again.', 409);
      Object.assign(w, { lockedAt, status: 'final', dataHash, sha256: pdfSha, pdfKey: key });
      q.status = 'ready';
      if (!q.link || q.link.revokedAt) q.link = { token, createdAt: nowIso(), expiresAt: new Date(Date.now() + linkDays * 864e5).toISOString(), revokedAt: null };
      q.events.push({ at: nowIso(), type: 'finalized', text: `Version ${v.n} finalized and locked` });
      q.updatedAt = nowIso();
      audit(x, 'finalize', 'proposal', pid, `v${v.n} sha256 ${pdfSha.slice(0, 12)}`);
    });
  }

  async function publicLookup(token) {
    const d = await db.read();
    const p = d.proposals.find((x) => x.link?.token && x.link.token.length === token.length && crypto.timingSafeEqual(Buffer.from(x.link.token), Buffer.from(token)));
    if (!p) bad('This proposal link is not valid.', 404);
    if (p.link.revokedAt) bad('This proposal link is no longer active. Please contact Curb Appeal for a new link.', 410);
    if (p.link.expiresAt < nowIso() && p.status !== 'signed') bad('This proposal link has expired. Please contact Curb Appeal for a new link.', 410);
    return { d, p };
  }
  const publicState = (p) => {
    const v = lockedVersion(p);
    const cur = currentVersion(p);
    const revising = cur && !cur.lockedAt && p.status !== 'signed';
    const expired = v?.data.validUntil && v.data.validUntil < today() && p.status !== 'signed';
    return { v, revising, expired, canSign: Boolean(v) && !revising && !expired && ['ready', 'sent', 'viewed', 'awaiting_signature'].includes(p.status) && !p.archived };
  };
  const ticketSecret = async () => `${await getSecret()}:proposal-sign`;

  // ---------- admin routes ----------
  const admin = [
    ['GET', '/api/crm/data', async () => {
      const d = await db.read();
      const out = { ...d, notes: (d.notes || []).slice(-150), invoices: d.invoices || [], emails: d.emails.map(({ html, text, ...e }) => e), audit: d.audit.slice(-400), webhookEvents: d.webhookEvents.slice(-50) };
      out.agreements = d.agreements.map((a) => ({ ...a, computedStatus: agreementStatus(a) }));
      return json({ data: out });
    }],
    ['GET', '/api/crm/integrations', async () => {
      const s = await security.state();
      return json({
        docusign: { configured: docusign.config.configured, environment: docusign.config.environment, missing: docusign.config.missing },
        email: { configured: mailer.configured, from: mailer.from, provider: 'Resend' },
        ai: { configured: voice.configured, model: voice.model },
        security: { twoFactor: Boolean(s.totp?.enabled), passwordSource: security.ownHash(s) ? 'set in portal' : 'ADMIN_PASSWORD environment variable (temporary)', adminEmail: String(env.ADMIN_EMAIL || '').toLowerCase(), passwordChangedAt: s.passwordChangedAt, sessionHours: 12 },
        site: { url: env.SITE_URL || '', sessionSecret: Boolean(env.SESSION_SECRET) },
      });
    }],
    ['POST', '/api/crm/integrations/docusign/test', async () => {
      try {
        await docusign.accessToken();
        return json({ ok: true, message: `Connected to DocuSign (${docusign.config.environment}).` });
      } catch (err) {
        return json({ ok: false, message: err.message, consentUrl: err.consentUrl || null });
      }
    }],
    ['POST', '/api/crm/duplicates', async (req) => json({ matches: findDuplicates(await db.read(), await body(req)) })],

    // generic create / update / delete
    ['POST', '/api/crm/c/:coll', async (req, url, { coll }) => {
      if (!COLLECTIONS.includes(coll) || coll === 'agreements') bad('Unknown table.', 404);
      const b = await body(req);
      const fields = cleanFields(coll, b, { partial: false });
      const err = requiredError(coll, fields);
      if (err) bad(err);
      const rec = await db.transact((d) => {
        const r = newRecord(coll, fields);
        if (coll === 'deals') {
          r.stageId = d.stages.some((s) => s.id === b.stageId) ? b.stageId : [...d.stages].sort((a, z) => a.order - z.order)[0].id;
          r.stageEnteredAt = nowIso();
          r.stageHistory = [{ stageId: r.stageId, at: nowIso(), by: 'owner' }];
          r.propertyIds ||= [];
          if (r.probability === null) r.probability = d.stages.find((s) => s.id === r.stageId)?.probability ?? null;
        }
        if (coll === 'tasks') Object.assign(r, { status: 'open', completedAt: null });
        if (coll === 'services') Object.assign(r, { active: r.active ?? true });
        if (coll === 'accounts') Object.assign(r, { lifecycle: r.lifecycle || 'prospect' });
        if (coll === 'activities') Object.assign(r, { at: r.at || nowIso(), by: 'owner' });
        if (coll === 'expenses') Object.assign(r, { totalCents: expenseTotal(r), receipt: null });
        d[coll].push(r);
        if (coll === 'activities') {
          if (r.accountId) { const a = find(d, 'accounts', r.accountId); if (a) a.lastContactedAt = r.at.slice(0, 10); }
          if (r.dealId) { const dl = find(d, 'deals', r.dealId); if (dl) dl.lastActivityAt = r.at; }
        }
        audit(d, 'create', coll, r.id, r.name || r.title || r.firstName || '');
        return r;
      });
      return json({ record: rec }, 201);
    }],
    ['PATCH', '/api/crm/c/:coll/:id', async (req, url, { coll, id }) => {
      if (!COLLECTIONS.includes(coll)) bad('Unknown table.', 404);
      const b = await body(req);
      const fields = cleanFields(coll, b, { partial: true });
      const rec = await db.transact((d) => {
        const r = must(d, coll, id);
        Object.assign(r, fields, { updatedAt: nowIso() });
        if (coll === 'expenses' && 'totalCents' in fields && fields.totalCents === null) r.totalCents = expenseTotal(r);
        const err = requiredError(coll, r);
        if (err) bad(err);
        audit(d, 'update', coll, id, Object.keys(fields).join(', '));
        return r;
      });
      return json({ record: rec });
    }],
    ['DELETE', '/api/crm/c/:coll/:id', async (req, url, { coll, id }) => {
      if (!COLLECTIONS.includes(coll) || coll === 'agreements') bad('Unknown table.', 404);
      const gone = await db.transact((d) => {
        must(d, coll, id);
        if (coll === 'accounts') {
          if (d.deals.some((x) => x.accountId === id) || d.proposals.some((x) => x.accountId === id) || d.agreements.some((x) => x.accountId === id)) bad('This company has deals, proposals or agreements. Archive it instead.', 409);
          d.contacts.forEach((c) => { if (c.accountId === id) c.accountId = null; });
          d.properties.forEach((c) => { if (c.accountId === id) c.accountId = null; });
        }
        if (coll === 'deals' && d.proposals.some((x) => x.dealId === id)) bad('This deal has proposals. Mark it Closed Lost instead.', 409);
        if (coll === 'properties' && (d.proposals.some((x) => x.propertyId === id) || d.agreements.some((x) => x.propertyId === id))) bad('This property is on a proposal or agreement.', 409);
        if (coll === 'neighborhoods') { d.properties.forEach((p) => { if (p.neighborhoodId === id) p.neighborhoodId = null; }); d.accounts.forEach((p) => { if (p.neighborhoodId === id) p.neighborhoodId = null; }); }
        if (coll === 'contacts') { d.deals.forEach((x) => { if (x.contactId === id) x.contactId = null; }); d.proposals.forEach((x) => { if (x.contactId === id) x.contactId = null; }); }
        const rec = find(d, coll, id);
        d[coll] = d[coll].filter((x) => x.id !== id);
        audit(d, 'delete', coll, id);
        return rec;
      });
      if (coll === 'expenses' && gone?.receipt) await store.delete(`crm-files/receipts/${id}`).catch(() => {});
      return json({ ok: true });
    }],

    ['POST', '/api/crm/deals/:id/stage', async (req, url, { id }) => {
      const b = await body(req);
      const deal = await db.transact((d) => {
        const dl = must(d, 'deals', id, 'Deal');
        if (!d.stages.some((s) => s.id === b.stageId)) bad('Unknown stage.');
        const st = d.stages.find((s) => s.id === b.stageId);
        const code = String(b.lostReasonCode || '').trim();
        if (st.kind === 'lost') {
          if (!LOST_REASONS.some(([k]) => k === code)) bad('Choose a reason they went another way.');
          dl.lostReasonCode = code;
          dl.lostReason = String(b.lostReason || '').slice(0, 300);
        }
        if (st.kind === 'won' && d.proposals.some((p) => p.dealId === id && !p.archived && p.required !== false && p.status !== 'signed')) {
          if (b.confirmUnsigned !== true) bad('This deal has unsigned required proposals. Confirm to mark it Confirmed anyway.', 409, { needsConfirm: true });
        }
        setStage(d, dl, b.stageId, 'owner', { force: true });
        if (st.kind !== 'lost' && dl.lostReasonCode) { dl.lostReasonCode = ''; dl.lostReason = ''; }
        if (st.probability !== undefined && b.updateProbability !== false) dl.probability = st.probability;
        return dl;
      });
      return json({ record: deal });
    }],
    ['PUT', '/api/crm/stages', async (req) => {
      const b = await body(req);
      const stages = await db.transact((d) => {
        const incoming = Array.isArray(b.stages) ? b.stages : [];
        const next = incoming.slice(0, 40).map((s, i) => {
          const old = d.stages.find((x) => x.id === s.id);
          return { id: old ? old.id : `stage_${crypto.randomBytes(4).toString('hex')}`, name: String(s.name || '').trim().slice(0, 60) || 'Stage', description: String(s.description || '').slice(0, 200), kind: old?.system ? old.kind : ['open', 'won', 'lost', 'nurture'].includes(s.kind) ? s.kind : 'open', probability: Math.max(0, Math.min(100, Math.round(Number(s.probability) || 0))), order: i, system: Boolean(old?.system) };
        });
        for (const old of d.stages) {
          if (!next.some((s) => s.id === old.id)) {
            if (old.system) bad(`"${old.name}" is used by automatic updates and can be renamed but not removed.`);
            if (d.deals.some((x) => x.stageId === old.id)) bad(`Move the deals out of "${old.name}" before removing it.`);
          }
        }
        d.stages = next;
        audit(d, 'update', 'stages', null);
        return next;
      });
      return json({ stages });
    }],
    ['PUT', '/api/crm/settings', async (req) => {
      const b = await body(req);
      const s = await db.transact((d) => {
        const bz = b.business || {};
        const keep = (k, max = 300) => (typeof bz[k] === 'string' ? bz[k].trim().slice(0, max) : d.settings.business[k]);
        d.settings.business = { ...d.settings.business, phone: keep('phone', 40), address: keep('address'), paymentInstructions: keep('paymentInstructions', 2000), otherContact: keep('otherContact'), owner: keep('owner', 80), email: keep('email', 120), website: keep('website', 200), serviceAreas: keep('serviceAreas'), name: keep('name', 80) };
        if (typeof b.notifyEmail === 'string' && isEmail(b.notifyEmail.trim())) d.settings.notifyEmail = b.notifyEmail.trim().toLowerCase();
        if (b.proposalDefaults && typeof b.proposalDefaults === 'object') {
          const pd = b.proposalDefaults;
          for (const k of ['paymentTerms', 'weather', 'exclusions', 'terms']) if (typeof pd[k] === 'string') d.settings.proposalDefaults[k] = pd[k].slice(0, 20000);
          for (const k of ['validDays', 'linkDays']) if (Number.isFinite(Number(pd[k]))) d.settings.proposalDefaults[k] = Math.max(1, Math.min(365, Math.round(Number(pd[k]))));
        }
        if (Array.isArray(b.markets)) d.markets = b.markets.map((m) => String(m).trim().slice(0, 40)).filter(Boolean).slice(0, 20);
        audit(d, 'update', 'settings', null);
        return d.settings;
      });
      return json({ settings: s });
    }],
    ['POST', '/api/crm/tasks/:id/snooze', async (req, url, { id }) => {
      const b = await body(req);
      const days = Math.round(Number(b.days));
      if (!(days >= 1 && days <= 60)) bad('Snooze between 1 and 60 days.');
      const r = await db.transact((d) => {
        const t = must(d, 'tasks', id, 'Task');
        if (t.status !== 'open') bad('This task is already done.', 409);
        const from = t.due && t.due > ctDate() ? t.due : ctDate();
        const n = new Date(`${from}T12:00:00Z`);
        n.setUTCDate(n.getUTCDate() + days);
        const was = t.due;
        t.due = n.toISOString().slice(0, 10);
        t.history = [...(t.history || []), { at: nowIso(), action: `snoozed ${days}d` }];
        const dl = t.dealId && find(d, 'deals', t.dealId);
        if (dl && (t.auto || dl.nextFollowUp === was)) dl.nextFollowUp = t.due;
        return t;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/tasks/:id/complete', async (req, url, { id }) => {
      const b = await body(req);
      const r = await db.transact((d) => {
        const t = must(d, 'tasks', id, 'Task');
        if (b.reopen) { t.status = 'open'; t.completedAt = null; return t; }
        if (t.status === 'done') return t;
        t.status = 'done';
        t.completedAt = nowIso();
        t.history = [...(t.history || []), { at: nowIso(), action: 'completed' }];
        if (t.auto) { const dl = find(d, 'deals', t.dealId); if (dl && dl.nextFollowUp === t.due) dl.nextFollowUp = null; }
        if (t.repeat && t.due) {
          const n = new Date(`${t.due}T12:00:00Z`);
          ({ daily: () => n.setUTCDate(n.getUTCDate() + 1), weekly: () => n.setUTCDate(n.getUTCDate() + 7), monthly: () => n.setUTCMonth(n.getUTCMonth() + 1), quarterly: () => n.setUTCMonth(n.getUTCMonth() + 3), yearly: () => n.setUTCFullYear(n.getUTCFullYear() + 1) })[t.repeat]();
          d.tasks.push({ ...t, id: newId('tsk'), status: 'open', completedAt: null, due: n.toISOString().slice(0, 10), createdAt: nowIso(), history: [], repeatOf: t.repeatOf || t.id });
        }
        audit(d, 'complete', 'task', id);
        return t;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/agreements/:id/payments', async (req, url, { id }) => {
      const b = await body(req);
      const cents = Number.isInteger(b.cents) ? b.cents : null;
      if (!cents || cents <= 0) bad('Enter the amount received.');
      const r = await db.transact((d) => {
        const a = must(d, 'agreements', id, 'Agreement');
        a.payments.push({ id: newId('pay'), cents, date: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : today(), note: String(b.note || '').slice(0, 200), recordedAt: nowIso() });
        audit(d, 'payment', 'agreement', id, money(cents));
        return a;
      });
      return json({ record: r });
    }],

    // ----- proposals -----
    ['POST', '/api/crm/proposals', async (req) => {
      const b = await body(req);
      const r = await db.transact((d) => {
        let acc = b.accountId ? must(d, 'accounts', b.accountId, 'Company') : null;
        if (!acc && b.newAccount?.name) {
          acc = newRecord('accounts', cleanFields('accounts', { kind: 'commercial', ...b.newAccount, lifecycle: 'prospect' }, { partial: false }));
          d.accounts.push(acc);
          audit(d, 'create', 'accounts', acc.id, acc.name);
        }
        if (!acc) bad('Choose a company or customer, or create a new one.');
        let deal = b.dealId ? must(d, 'deals', b.dealId, 'Deal') : d.deals.find((x) => x.accountId === acc.id && d.stages.find((s) => s.id === x.stageId)?.kind === 'open');
        if (!deal) {
          deal = newRecord('deals', { name: `${acc.name} — Property Maintenance`, accountId: acc.id, propertyIds: [], contactId: null, services: [], monthlyCents: null, totalCents: null, probability: 50, expectedClose: '', source: '', notes: '', tags: [], nextFollowUp: null, lostReason: '' });
          Object.assign(deal, { stageId: 'prospect', stageEnteredAt: nowIso(), stageHistory: [{ stageId: 'prospect', at: nowIso(), by: 'owner' }] });
          d.deals.push(deal);
        }
        setStage(d, deal, 'quote_in_progress', 'proposal created');
        const prop = (b.propertyId && find(d, 'properties', b.propertyId)) || d.properties.find((x) => x.accountId === acc.id) || null;
        const contact = (b.contactId && find(d, 'contacts', b.contactId)) || d.contacts.find((x) => x.accountId === acc.id && x.decisionMaker) || d.contacts.find((x) => x.accountId === acc.id) || null;
        const pd = d.settings.proposalDefaults;
        const kind = ['seasonal', 'annual', 'monthly', 'retainer', 'hourly', 'one_time', 'per_service'].includes(b.kind) ? b.kind : 'seasonal';
        const base = b.copyFrom ? structuredClone(currentVersion(must(d, 'proposals', b.copyFrom, 'Proposal')).data) : {
          title: b.title || 'Property Maintenance Proposal', intro: '',
          recipient: { name: contact ? `${contact.firstName} ${contact.lastName}`.trim() : '', email: contact?.email || '', title: contact?.title || '' },
          company: { name: acc.kind === 'commercial' ? acc.name : '' },
          property: { address: prop?.address || '', city: prop?.city || '', state: prop?.state || 'TN', zip: prop?.zip || '' },
          validUntil: new Date(Date.now() + (pd.validDays || 30) * 864e5).toISOString().slice(0, 10),
          paymentTerms: pd.paymentTerms, weather: kind === 'retainer' || kind === 'hourly' ? '' : pd.weather, exclusions: pd.exclusions, terms: pd.terms,
          programs: [{ name: b.title || 'Maintenance program', kind, months: kind === 'seasonal' ? 8 : kind === 'annual' ? 12 : null, startDate: '', endDate: '', pricingDisplay: 'summary', description: '', lineItems: [], handyman: kind === 'retainer' || kind === 'hourly' ? {} : null }],
        };
        d.counters.proposal = (d.counters.proposal || 0) + 1;
        const number = `CA-${new Date().getFullYear()}-${String(d.counters.proposal).padStart(4, '0')}`;
        const p = { id: newId('prop'), number, title: base.title, accountId: acc.id, dealId: deal.id, propertyId: prop?.id || null, contactId: contact?.id || null,
          status: 'draft', archived: false, required: true, currentVersion: 1, versions: [{ n: 1, status: 'draft', createdAt: nowIso(), data: cleanProposalData(base) }],
          link: null, envelope: null, views: [], events: [{ at: nowIso(), type: 'created', text: b.copyFrom ? 'Duplicated from another proposal' : 'Draft created' }], createdAt: nowIso(), updatedAt: nowIso() };
        d.proposals.push(p);
        audit(d, 'create', 'proposal', p.id, number);
        return p;
      });
      return json({ record: r }, 201);
    }],
    ['PUT', '/api/crm/proposals/:id/draft', async (req, url, { id }) => {
      const b = await body(req);
      const r = await db.transact((d) => {
        const p = must(d, 'proposals', id, 'Proposal');
        const v = currentVersion(p);
        if (v.lockedAt) bad('This version is locked. Create a revision to make changes.', 409);
        if (b.data) { v.data = cleanProposalData(b.data); p.title = v.data.title; }
        for (const k of ['accountId', 'dealId', 'propertyId', 'contactId']) if (k in b) p[k] = b[k] && find(d, { accountId: 'accounts', dealId: 'deals', propertyId: 'properties', contactId: 'contacts' }[k], b[k]) ? b[k] : (k === 'accountId' || k === 'dealId' ? p[k] : null);
        if ('required' in b) p.required = Boolean(b.required);
        v.updatedAt = nowIso();
        p.updatedAt = nowIso();
        return p;
      });
      return json({ record: r, blockers: sendBlockers(currentVersion(r).data) });
    }],
    ['GET', '/api/crm/proposals/:id/pdf', async (req, url, { id }) => {
      const d = await db.read();
      const p = must(d, 'proposals', id, 'Proposal');
      const which = url.searchParams.get('doc');
      if (which === 'signed' || which === 'certificate') {
        const key = which === 'signed' ? p.signature?.signedKey : p.signature?.certKey;
        const f = key && (await store.getBlob(key));
        if (!f) bad('Document not found.', 404);
        return pdfResponse(f.data, pdfName(p, currentVersion(p).data, which === 'signed' ? '(signed)' : '(certificate)'));
      }
      const n = Number(url.searchParams.get('version')) || p.currentVersion;
      const v = p.versions.find((x) => x.n === n) || bad('Version not found.', 404);
      if (v.pdfKey) {
        const f = await store.getBlob(v.pdfKey);
        if (f) return pdfResponse(f.data, pdfName(p, v.data), url.searchParams.get('download') !== '1');
      }
      const pdf = await renderProposalPdf({ proposal: p, version: v, business: d.settings.business, draft: !v.lockedAt });
      return pdfResponse(pdf, pdfName(p, v.data, '(draft)'), url.searchParams.get('download') !== '1');
    }],
    ['POST', '/api/crm/proposals/:id/finalize', async (req, url, { id }) => {
      await finalizeProposal(id, req);
      const d = await db.read();
      return json({ record: find(d, 'proposals', id) });
    }],
    ['POST', '/api/crm/proposals/:id/email', async (req, url, { id }) => {
      const b = await body(req);
      const d = await db.read();
      const p = must(d, 'proposals', id, 'Proposal');
      const v = lockedVersion(p);
      if (!v || currentVersion(p) !== v) bad('Finalize the proposal before sending it.', 409);
      if (!p.link?.token || p.link.revokedAt) bad('Create a proposal link first.', 409);
      const all = computeProposal(v.data);
      const vars = { recipientName: v.data.recipient.name, firstName: v.data.recipient.name.split(' ')[0], companyName: v.data.company.name, title: v.data.title, number: p.number, link: `${siteUrl(req)}/proposal/${p.link.token}`, monthly: all.monthly ? money(all.monthly) : '', total: money(all.contractValue), validUntil: fmtDay(v.data.validUntil), message: String(b.message || '').slice(0, 3000) };
      const tmpl = b.reminder ? 'proposalReminder' : 'proposalDelivery';
      const t = templates[tmpl]({ business: d.settings.business, ...vars });
      if (b.preview) return json({ to: v.data.recipient.email, subject: t.subject, html: t.html, text: t.text, emailConfigured: mailer.configured });
      if (!mailer.configured) bad('Email is not set up yet. Copy the proposal link and send it yourself, then use "Mark as sent".', 409);
      if (b.confirm !== true) bad('Confirm sending to the customer.', 400);
      await db.transact((x) => {
        const q = must(x, 'proposals', id);
        queueEmail(x, { key: `${tmpl}:${q.id}:v${v.n}:${Date.now()}`, to: v.data.recipient.email, template: tmpl, vars, related: { proposalId: q.id } });
        if (['ready'].includes(q.status)) q.status = 'sent';
        q.sentAt ||= nowIso();
        q.events.push({ at: nowIso(), type: b.reminder ? 'reminder' : 'emailed', text: `${b.reminder ? 'Reminder' : 'Proposal'} emailed to ${v.data.recipient.email}` });
        activity(x, { type: 'email', accountId: q.accountId, dealId: q.dealId, text: `${b.reminder ? 'Reminder sent' : 'Proposal sent'}: ${q.number} to ${v.data.recipient.email}` });
        setStage(x, find(x, 'deals', q.dealId), 'proposal_sent', 'proposal emailed');
        estimateSent(x, q);
      });
      await flushOutbox();
      const after = await db.read();
      return json({ record: find(after, 'proposals', id), email: after.emails.filter((e) => e.related?.proposalId === id).map(({ html, text, ...e }) => e).at(-1) });
    }],
    ['POST', '/api/crm/proposals/:id/mark-sent', async (req, url, { id }) => {
      const r = await db.transact((d) => {
        const q = must(d, 'proposals', id, 'Proposal');
        if (!lockedVersion(q)) bad('Finalize the proposal first.', 409);
        if (q.status === 'ready') q.status = 'sent';
        q.sentAt = nowIso();
        q.sentToCustomer = true;
        q.events.push({ at: nowIso(), type: 'sent', text: 'Sent to customer (checked by owner)' });
        setStage(d, find(d, 'deals', q.dealId), 'proposal_sent', 'owner');
        estimateSent(d, q);
        return q;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/proposals/:id/unmark-sent', async (req, url, { id }) => {
      const r = await db.transact((d) => {
        const q = must(d, 'proposals', id, 'Proposal');
        if (q.status === 'signed') bad('This proposal is already signed.', 409);
        if (q.status === 'sent') q.status = 'ready';
        q.sentAt = null;
        q.sentToCustomer = false;
        q.events.push({ at: nowIso(), type: 'unsent', text: 'Sent to customer unchecked by owner' });
        const deal = find(d, 'deals', q.dealId);
        if (deal) clearFollowUps(d, deal, 'estimate');
        return q;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/proposals/:id/revise', async (req, url, { id }) => {
      const b = await body(req);
      let d = await db.read();
      const p = must(d, 'proposals', id, 'Proposal');
      if (p.status === 'signed') bad('This proposal is signed. Create a new proposal (Duplicate) for changes.', 409);
      const cur = currentVersion(p);
      if (!cur.lockedAt) bad('The current version is still a draft; edit it directly.', 409);
      let voidNote = null;
      if (p.envelope?.id && !['voided', 'declined', 'completed'].includes(p.envelope.status)) {
        try {
          await docusign.voidEnvelope(p.envelope.id, String(b.reason || 'Replaced by a revised proposal'));
          voidNote = 'voided';
        } catch (err) {
          voidNote = `void failed: ${err.message}`;
        }
      }
      const r = await db.transact((x) => {
        const q = must(x, 'proposals', id);
        const c = currentVersion(q);
        c.status = 'superseded';
        q.versions.push({ n: c.n + 1, status: 'draft', createdAt: nowIso(), data: structuredClone(c.data), revisedFrom: c.n, reason: String(b.reason || '').slice(0, 300) });
        q.currentVersion = c.n + 1;
        q.status = 'draft';
        if (q.envelope?.id && voidNote === 'voided') q.envelope.status = 'voided';
        if (voidNote && voidNote !== 'voided') q.envelope.voidError = voidNote;
        q.events.push({ at: nowIso(), type: 'revised', text: `Version ${c.n + 1} started${voidNote ? ` (DocuSign envelope ${voidNote})` : ''}` });
        audit(x, 'revise', 'proposal', id, `v${c.n + 1}`);
        return q;
      });
      return json({ record: r, warning: voidNote && voidNote !== 'voided' ? `The DocuSign envelope could not be voided automatically (${voidNote}). Void it in DocuSign.` : null });
    }],
    ['POST', '/api/crm/proposals/:id/duplicate', async (req, url, { id }) => {
      const d = await db.read();
      const p = must(d, 'proposals', id, 'Proposal');
      const r = await db.transact((x) => {
        x.counters.proposal = (x.counters.proposal || 0) + 1;
        const q = { ...structuredClone(p), id: newId('prop'), number: `CA-${new Date().getFullYear()}-${String(x.counters.proposal).padStart(4, '0')}`, status: 'draft', archived: false, currentVersion: 1,
          versions: [{ n: 1, status: 'draft', createdAt: nowIso(), data: structuredClone(currentVersion(p).data) }], link: null, envelope: null, signature: null, views: [], sentAt: null,
          events: [{ at: nowIso(), type: 'created', text: `Duplicated from ${p.number}` }], createdAt: nowIso(), updatedAt: nowIso() };
        q.versions[0].data.programs.forEach((pr) => { pr.id = newId('prg'); pr.lineItems.forEach((li) => { li.id = newId('li'); }); });
        x.proposals.push(q);
        audit(x, 'duplicate', 'proposal', q.id, `from ${p.number}`);
        return q;
      });
      return json({ record: r }, 201);
    }],
    ['POST', '/api/crm/proposals/combine', async (req) => {
      const b = await body(req);
      const ids = Array.isArray(b.ids) ? b.ids : [];
      if (ids.length < 2) bad('Choose at least two proposals to combine.');
      const r = await db.transact((x) => {
        const ps = ids.map((i) => must(x, 'proposals', i, 'Proposal'));
        if (new Set(ps.map((p) => p.accountId)).size > 1) bad('Only proposals for the same customer can be combined.');
        const first = structuredClone(currentVersion(ps[0]).data);
        first.programs = ps.flatMap((p) => structuredClone(currentVersion(p).data.programs));
        first.title = String(b.title || 'Combined Property Maintenance Agreement').slice(0, 160);
        first.intro = ps.map((p) => currentVersion(p).data.intro).filter(Boolean).join('\n\n');
        const excl = [...new Set(ps.map((p) => currentVersion(p).data.exclusions).filter(Boolean))];
        first.exclusions = excl.join('\n\n');
        first.weather = ps.map((p) => currentVersion(p).data.weather).find(Boolean) || '';
        x.counters.proposal = (x.counters.proposal || 0) + 1;
        const q = { id: newId('prop'), number: `CA-${new Date().getFullYear()}-${String(x.counters.proposal).padStart(4, '0')}`, title: first.title, accountId: ps[0].accountId, dealId: ps[0].dealId, propertyId: ps[0].propertyId, contactId: ps[0].contactId,
          status: 'draft', archived: false, required: true, currentVersion: 1, versions: [{ n: 1, status: 'draft', createdAt: nowIso(), data: cleanProposalData(first) }], link: null, envelope: null, views: [],
          events: [{ at: nowIso(), type: 'created', text: `Combined from ${ps.map((p) => p.number).join(' + ')}` }], createdAt: nowIso(), updatedAt: nowIso(), combinedFrom: ids };
        x.proposals.push(q);
        // The originals stay as they are, but no longer block closing the deal.
        if (b.archiveOriginals) ps.forEach((p) => { if (p.status !== 'signed') { p.archived = true; p.events.push({ at: nowIso(), type: 'archived', text: `Archived: combined into ${q.number}` }); } });
        audit(x, 'combine', 'proposal', q.id, ps.map((p) => p.number).join(' + '));
        return q;
      });
      return json({ record: r }, 201);
    }],
    ['POST', '/api/crm/proposals/:id/archive', async (req, url, { id }) => {
      const b = await body(req);
      const r = await db.transact((x) => {
        const q = must(x, 'proposals', id, 'Proposal');
        q.archived = b.archived !== false;
        q.events.push({ at: nowIso(), type: 'archived', text: q.archived ? 'Archived' : 'Restored' });
        return q;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/proposals/:id/link', async (req, url, { id }) => {
      const b = await body(req);
      const r = await db.transact((x) => {
        const q = must(x, 'proposals', id, 'Proposal');
        if (!lockedVersion(q)) bad('Finalize the proposal first.', 409);
        const days = Math.max(1, Math.min(365, Number(b.days) || x.settings.proposalDefaults.linkDays || 60));
        if (b.action === 'revoke') { q.link.revokedAt = nowIso(); q.events.push({ at: nowIso(), type: 'link', text: 'Customer link revoked' }); }
        else if (b.action === 'new') { q.link = { token: crypto.randomBytes(24).toString('base64url'), createdAt: nowIso(), expiresAt: new Date(Date.now() + days * 864e5).toISOString(), revokedAt: null }; q.events.push({ at: nowIso(), type: 'link', text: 'New customer link created (the old link no longer works)' }); }
        else if (b.action === 'extend') { q.link.expiresAt = new Date(Date.now() + days * 864e5).toISOString(); q.events.push({ at: nowIso(), type: 'link', text: `Link extended ${days} days` }); }
        else bad('Unknown action.');
        return q;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/proposals/:id/docusign', async (req, url, { id }) => {
      const out = await ensureEnvelope(id, req);
      return json({ envelope: out.envelope });
    }],
    ['POST', '/api/crm/proposals/:id/reconcile', async (req, url, { id }) => json(await reconcile(id, req))],
    ['POST', '/api/crm/proposals/:id/void', async (req, url, { id }) => {
      const b = await body(req);
      const d = await db.read();
      const p = must(d, 'proposals', id, 'Proposal');
      if (p.status === 'signed') bad('A signed agreement cannot be voided here.', 409);
      if (p.envelope?.id && !['voided', 'completed'].includes(p.envelope.status)) await docusign.voidEnvelope(p.envelope.id, String(b.reason || 'Voided by Curb Appeal'));
      const r = await db.transact((x) => {
        const q = must(x, 'proposals', id);
        if (q.envelope) q.envelope.status = 'voided';
        q.status = 'void';
        if (q.link) q.link.revokedAt = nowIso();
        q.events.push({ at: nowIso(), type: 'voided', text: `Proposal voided${b.reason ? `: ${b.reason}` : ''}` });
        audit(x, 'void', 'proposal', id, b.reason || '');
        return q;
      });
      return json({ record: r });
    }],
    // Manual DocuSign workflow: the owner sent the PDF from their own DocuSign
    // account and uploads the completed document here.
    ['POST', '/api/crm/proposals/:id/manual-signed', async (req, url, { id }) => {
      const b = await body(req);
      const d = await db.read();
      const p = must(d, 'proposals', id, 'Proposal');
      const v = lockedVersion(p) || bad('Finalize the proposal before recording a signature.', 409);
      if (p.status === 'signed') bad('This proposal is already signed.', 409);
      const pdf = Buffer.from(String(b.pdfBase64 || ''), 'base64');
      if (pdf.length < 500 || pdf.subarray(0, 5).toString() !== '%PDF-') bad('Upload the completed agreement PDF from DocuSign.');
      if (pdf.length > 15 * 1024 * 1024) bad('That PDF is larger than 15 MB.');
      if (b.confirm !== true) bad('Confirm that the agreement was fully signed in DocuSign.');
      const cert = b.certificateBase64 ? Buffer.from(String(b.certificateBase64), 'base64') : null;
      await completeSigning(id, { versionN: v.n, method: 'manual', envelopeId: String(b.envelopeId || '').slice(0, 80) || null, signerName: String(b.signerName || v.data.recipient.name).slice(0, 120), signerEmail: v.data.recipient.email, signedAt: /^\d{4}-\d{2}-\d{2}/.test(b.signedAt || '') ? new Date(b.signedAt).toISOString() : nowIso(), signedPdf: pdf, certificatePdf: cert && cert.subarray(0, 5).toString() === '%PDF-' ? cert : null, req });
      await flushOutbox();
      return json({ record: find(await db.read(), 'proposals', id) });
    }],
    ['POST', '/api/crm/properties/:id/photos', async (req, url, { id }) => {
      const b = await body(req);
      const type = ['image/jpeg', 'image/png', 'image/webp'].includes(b.type) ? b.type : bad('Use a JPG, PNG or WebP photo.');
      const bytes = Buffer.from(String(b.base64 || ''), 'base64');
      if (bytes.length < 100 || bytes.length > 4 * 1024 * 1024) bad('Photos must be under 4 MB.');
      const magic = bytes.subarray(0, 4).toString('hex');
      if (!/^ffd8ff|^89504e47|^52494646/.test(magic)) bad('That file is not a photo.');
      const pid = newId('pho');
      await store.setBlob(`crm-files/photos/${id}/${pid}`, bytes, type);
      const r = await db.transact((x) => {
        const p = must(x, 'properties', id, 'Property');
        p.photos = [...(p.photos || []), { id: pid, caption: String(b.caption || '').slice(0, 140), at: nowIso() }].slice(-40);
        return p;
      });
      return json({ record: r }, 201);
    }],
    ['GET', '/api/crm/photos/:pid/:id', async (req, url, { pid, id }) => {
      if (!/^pho_[a-f0-9]{16}$/.test(id) || !/^prp_[a-f0-9]{16}$/.test(pid)) bad('Not found.', 404);
      const f = await store.getBlob(`crm-files/photos/${pid}/${id}`);
      if (!f) bad('Not found.', 404);
      return new Response(f.data, { headers: { 'content-type': f.type, 'cache-control': 'private, max-age=86400', 'x-robots-tag': 'noindex' } });
    }],

    // ----- expenses: receipts (PDF or photo), and reading one with Claude -----
    ['POST', '/api/crm/expenses/read-receipt', async (req) => {
      const b = await body(req);
      const { type, bytes } = receiptFile(b);
      const fields = await voice.readReceipt({ base64: bytes.toString('base64'), type });
      const cents = (v) => (Number.isInteger(v) && v >= 0 && v < 1e10 ? v : null);
      return json({ fields: {
        date: /^\d{4}-\d{2}-\d{2}$/.test(fields.date || '') ? fields.date : '', vendor: String(fields.vendor || '').slice(0, 120), description: String(fields.description || '').slice(0, 300),
        category: EXPENSE_CATEGORIES.some((c) => c[0] === fields.category) ? fields.category : 'other', paymentMethod: fields.paymentMethod || 'card', paidWith: String(fields.paidWith || '').slice(0, 60),
        reference: String(fields.reference || '').slice(0, 80), subtotalCents: cents(fields.subtotalCents), shippingCents: cents(fields.shippingCents), taxCents: cents(fields.taxCents), totalCents: cents(fields.totalCents),
      } });
    }],
    ['POST', '/api/crm/expenses/:id/receipt', async (req, url, { id }) => {
      const b = await body(req);
      const { type, bytes } = receiptFile(b);
      must(await db.read(), 'expenses', id, 'Expense');
      await store.setBlob(`crm-files/receipts/${id}`, bytes, type);
      const r = await db.transact((x) => {
        const e = must(x, 'expenses', id, 'Expense');
        e.receipt = { name: String(b.name || 'receipt').replace(/[^\w .()-]/g, '').slice(0, 120) || 'receipt', type, size: bytes.length, at: nowIso() };
        e.updatedAt = nowIso();
        audit(x, 'update', 'expenses', id, 'receipt');
        return e;
      });
      return json({ record: r }, 201);
    }],
    ['GET', '/api/crm/expenses/:id/receipt', async (req, url, { id }) => {
      if (!/^exp_[a-f0-9]{16}$/.test(id)) bad('Not found.', 404);
      const e = find(await db.read(), 'expenses', id);
      const f = e?.receipt && await store.getBlob(`crm-files/receipts/${id}`);
      if (!f) bad('Not found.', 404);
      const name = (e.receipt.name || 'receipt').replace(/"/g, '');
      return new Response(f.data, { headers: { 'content-type': f.type, 'content-disposition': `${url.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${name}"`, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' } });
    }],
    ['DELETE', '/api/crm/expenses/:id/receipt', async (req, url, { id }) => {
      const r = await db.transact((x) => { const e = must(x, 'expenses', id, 'Expense'); e.receipt = null; e.updatedAt = nowIso(); return e; });
      await store.delete(`crm-files/receipts/${id}`).catch(() => {});
      return json({ record: r });
    }],

    // ----- voice notes -----
    ['POST', '/api/crm/voice/plan', async (req) => {
      const b = await body(req);
      const transcript = String(b.transcript || '').trim().slice(0, 20000);
      if (transcript.length < 3) bad('Say or type a note first.');
      const d = await db.read();
      const out = await voice.plan({ transcript, context: aiContext(d, { hintAccountId: b.accountId }) });
      const plan = checkPlan(d, out.plan);
      return json({ plan, model: out.model });
    }],
    ['POST', '/api/crm/voice/apply', async (req) => {
      const b = await body(req);
      const transcript = String(b.transcript || '').trim().slice(0, 20000);
      const p = b.plan || {};
      if (!transcript && !p.organizedNote) bad('There is nothing to save.');
      const result = await db.transact((d) => applyPlan(d, p, { transcript, source: 'voice', allowStageBack: Boolean(b.allowStageBack) }));
      return json(result, 201);
    }],

    // ----- scratch notes (typed, pasted, dictated or emailed in; sorted by AI) -----
    ['POST', '/api/crm/notes', async (req) => {
      const b = await body(req);
      const text = String(b.text || '').trim().slice(0, 20000);
      if (text.length < 2) bad('Write a note first.');
      const note = await db.transact((d) => addNote(d, { text, source: ['typed', 'voice'].includes(b.source) ? b.source : 'typed' }));
      return json({ record: note }, 201);
    }],
    ['POST', '/api/crm/notes/:id/organize', async (req, url, { id }) => {
      const b = await body(req);
      return json({ record: await organizeNote(id, { reply: String(b.reply || '').trim().slice(0, 4000) }) });
    }],
    ['POST', '/api/crm/notes/:id/apply', async (req, url, { id }) => {
      const b = await body(req);
      const updates = Array.isArray(b.updates) ? b.updates.slice(0, 25) : null;
      if (!updates) bad('Nothing to save.');
      const r = await db.transact((d) => {
        const n = (d.notes || []).find((x) => x.id === id) || bad('Note not found.', 404);
        if (n.status === 'applied') bad('This note was already saved.', 409);
        const results = [];
        for (const u of updates) results.push(applyPlan(d, u, { transcript: '', source: n.source === 'email' ? 'email' : 'note', by: 'scratch note' }));
        n.status = 'applied';
        n.appliedAt = nowIso();
        n.results = results.map(({ activityId, accountId, created, taskIds }) => ({ activityId, accountId, created, taskIds }));
        n.updates = updates;
        return n;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/notes/:id/discard', async (req, url, { id }) => {
      const r = await db.transact((d) => {
        const n = (d.notes || []).find((x) => x.id === id) || bad('Note not found.', 404);
        if (n.status === 'applied') bad('This note was already saved to the CRM.', 409);
        n.status = 'discarded';
        n.discardedAt = nowIso();
        return n;
      });
      return json({ record: r });
    }],
    ['POST', '/api/crm/notes/inbound-token', async () => {
      const r = await db.transact((d) => {
        d.settings.notesInbound = { ...(d.settings.notesInbound || {}), token: crypto.randomBytes(18).toString('hex'), createdAt: nowIso() };
        audit(d, 'rotate', 'settings', 'notesInbound', 'new email-in address');
        return d.settings.notesInbound;
      });
      return json({ token: r.token });
    }],

    // ----- invoices -----
    ['POST', '/api/crm/invoices', async (req) => {
      const b = await body(req);
      const r = await db.transact((d) => {
        const a = must(d, 'agreements', b.agreementId, 'Agreement');
        d.invoices ||= [];
        d.counters.invoice = (d.counters.invoice || 0) + 1;
        const period = /^\d{4}-\d{2}$/.test(b.period || '') ? b.period : today().slice(0, 7);
        // Default amount: this month's scheduled payment (the final one absorbs odd cents).
        let cents = null;
        if (a.startDate && a.months && a.monthlyCents) {
          const [sy, sm] = a.startDate.split('-').map(Number);
          const [py, pm] = period.split('-').map(Number);
          const idx = (py - sy) * 12 + (pm - sm);
          if (idx >= 0 && idx < a.months) cents = idx === a.months - 1 ? (a.totalCents - (a.oneTimeCents || 0)) - a.monthlyCents * (a.months - 1) : a.monthlyCents;
          if (idx === 0 && a.oneTimeCents) cents += a.oneTimeCents;
        }
        const monthName = new Date(`${period}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        const lines = Array.isArray(b.lines) && b.lines.length
          ? b.lines.slice(0, 30).map((l) => ({ description: String(l.description || '').slice(0, 200), cents: Number.isInteger(l.cents) ? l.cents : 0 })).filter((l) => l.description)
          : [{ description: `${a.name} — ${monthName}`, cents: cents ?? a.monthlyCents ?? 0 }];
        const issue = /^\d{4}-\d{2}-\d{2}$/.test(b.issueDate || '') ? b.issueDate : today();
        const inv = { id: newId('inv'), number: `INV-${issue.slice(0, 4)}-${String(d.counters.invoice).padStart(4, '0')}`, agreementId: a.id, accountId: a.accountId, proposalId: a.proposalId, period, issueDate: issue,
          dueDate: /^\d{4}-\d{2}-\d{2}$/.test(b.dueDate || '') ? b.dueDate : issue, lines, totalCents: lines.reduce((x, l) => x + l.cents, 0), status: 'draft', notes: String(b.notes || '').slice(0, 1000), createdAt: nowIso(), updatedAt: nowIso(), paidAt: null };
        d.invoices.push(inv);
        audit(d, 'create', 'invoice', inv.id, `${inv.number} ${money(inv.totalCents)}`);
        return inv;
      });
      return json({ record: r }, 201);
    }],
    ['POST', '/api/crm/invoices/:id/status', async (req, url, { id }) => {
      const b = await body(req);
      const r = await db.transact((d) => {
        const inv = (d.invoices || []).find((x) => x.id === id) || bad('Invoice not found.', 404);
        if (b.status === 'issued' && inv.status === 'draft') inv.status = 'issued';
        else if (b.status === 'void' && inv.status !== 'paid') inv.status = 'void';
        else if (b.status === 'paid' && inv.status !== 'void' && inv.status !== 'paid') {
          inv.status = 'paid';
          inv.paidAt = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : today();
          const a = find(d, 'agreements', inv.agreementId);
          if (a) a.payments.push({ id: newId('pay'), cents: inv.totalCents, date: inv.paidAt, note: `${inv.number}${b.note ? ` · ${String(b.note).slice(0, 120)}` : ''}`, invoiceId: inv.id, recordedAt: nowIso() });
        } else bad('That change is not allowed for this invoice.', 409);
        inv.updatedAt = nowIso();
        audit(d, b.status, 'invoice', id, inv.number);
        return inv;
      });
      return json({ record: r });
    }],
    ['GET', '/api/crm/invoices/:id/pdf', async (req, url, { id }) => {
      const d = await db.read();
      const inv = (d.invoices || []).find((x) => x.id === id) || bad('Invoice not found.', 404);
      const acc = find(d, 'accounts', inv.accountId);
      const a = find(d, 'agreements', inv.agreementId);
      const prop = find(d, 'proposals', inv.proposalId);
      const v = prop ? (prop.versions.find((x) => x.n === a?.versionN) || prop.versions.at(-1)) : null;
      const pdf = await renderInvoicePdf({ invoice: inv, business: d.settings.business, billTo: { name: v?.data.company?.name || acc?.name || '', attn: v?.data.recipient?.name || '', email: v?.data.recipient?.email || '', address: v ? [v.data.property.address, [v.data.property.city, v.data.property.state].filter(Boolean).join(', ') + (v.data.property.zip ? ` ${v.data.property.zip}` : '')].filter((x) => x && x.trim()) : [] }, agreement: a, proposalNumber: prop?.number });
      return pdfResponse(pdf, `${inv.number} ${acc?.name || ''}.pdf`, url.searchParams.get('download') !== '1');
    }],
    // ----- marketing collateral (print-ready PDFs; the artwork loads only when used) -----
    ['GET', '/api/crm/marketing/:item', async (req, url, { item }) => {
      const { renderCollateral, ITEMS, CAMPAIGNS } = await import('./marketing.js');
      if (!ITEMS[item]) bad('Unknown item.', 404);
      const q = url.searchParams;
      const campaign = q.get('campaign') || 'franklin';
      if (!CAMPAIGNS[campaign]) bad('Unknown campaign.');
      const format = ITEMS[item].formats.includes(q.get('format')) ? q.get('format') : 'shop';
      const d = await db.read();
      const pdf = await renderCollateral(item, { campaign, format, offer: q.get('offer') || '', guides: q.get('guides') === '1', business: d.settings.business });
      const name = `Curb Appeal Franklin ${ITEMS[item].label}${item === 'business-card' ? '' : ` - ${CAMPAIGNS[campaign].label}`}${format === 'sheet' ? ' - home print sheet' : ' - print shop'}.pdf`;
      return pdfResponse(pdf, name, q.get('download') !== '1');
    }],
    ['POST', '/api/crm/emails/flush', async () => { await flushOutbox(); return json({ ok: true }); }],
    ['POST', '/api/crm/emails/:id/retry', async (req, url, { id }) => {
      await db.transact((x) => { const e = must(x, 'emails', id, 'Email'); if (e.status !== 'sent') { e.status = 'queued'; e.nextAttemptAt = nowIso(); e.attempts = 0; } });
      await flushOutbox();
      return json({ ok: true });
    }],
    ['GET', '/api/crm/emails/:id/preview', async (req, url, { id }) => {
      const e = must(await db.read(), 'emails', id, 'Email');
      return new Response(e.html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'" } });
    }],
    ['GET', '/api/crm/email-templates/:name', async (req, url, { name }) => {
      if (!templates[name]) bad('Unknown template.', 404);
      const d = await db.read();
      const sample = { recipientName: 'Jordan Example', firstName: 'Jordan', companyName: 'Example Company', customerName: 'Jordan Example', title: 'Seasonal Maintenance Agreement', number: 'CA-2026-0000', link: `${siteUrl(req)}/proposal/example`, monthly: '$0.00', total: '$0.00', validUntil: 'January 1, 2027', propertyAddress: '100 Example St, Franklin, TN', services: 'Lawn mowing, Weed removal', duration: '8 months', signedAt: new Date().toLocaleString('en-US'), method: 'DocuSign', crmLink: `${siteUrl(req)}/admin/`, code: '123456', endDate: 'January 1, 2027', startDate: 'March 1, 2027' };
      const t = templates[name]({ business: d.settings.business, ...sample });
      return new Response(t.html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'" } });
    }],

    // ----- CSV and backup -----
    ['GET', '/api/crm/export/:kind', async (req, url, { kind }) => {
      const d = await db.read();
      const acc = (i) => find(d, 'accounts', i)?.name || '';
      const nb = (i) => find(d, 'neighborhoods', i)?.name || '';
      const sets = {
        companies: [['id', 'name', 'kind', 'lifecycle', 'customer_status', 'market', 'neighborhood', 'phone', 'email', 'website', 'source', 'tags', 'next_follow_up', 'notes'], d.accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, lifecycle: a.lifecycle, customer_status: a.customerStatus || '', market: a.market, neighborhood: nb(a.neighborhoodId), phone: a.phone, email: a.email, website: a.website, source: a.source, tags: (a.tags || []).join(', '), next_follow_up: a.nextFollowUp || '', notes: a.notes }))],
        contacts: [['id', 'first_name', 'last_name', 'company', 'title', 'email', 'phone', 'preferred_contact', 'decision_maker', 'notes'], d.contacts.map((c) => ({ id: c.id, first_name: c.firstName, last_name: c.lastName, company: acc(c.accountId), title: c.title, email: c.email, phone: c.phone, preferred_contact: c.preferred, decision_maker: c.decisionMaker ? 'yes' : 'no', notes: c.notes }))],
        properties: [['id', 'company', 'label', 'address', 'city', 'state', 'zip', 'market', 'neighborhood', 'classification', 'type', 'lot_size', 'lawn_size', 'notes'], d.properties.map((p) => ({ id: p.id, company: acc(p.accountId), label: p.label, address: p.address, city: p.city, state: p.state, zip: p.zip, market: p.market, neighborhood: nb(p.neighborhoodId), classification: p.classification, type: p.type, lot_size: p.lotSize, lawn_size: p.lawnSize, notes: p.notes }))],
        deals: [['id', 'name', 'company', 'stage', 'monthly_value', 'total_value', 'probability', 'expected_close', 'next_follow_up', 'services'], d.deals.map((x) => ({ id: x.id, name: x.name, company: acc(x.accountId), stage: d.stages.find((s) => s.id === x.stageId)?.name || x.stageId, monthly_value: x.monthlyCents == null ? '' : (x.monthlyCents / 100).toFixed(2), total_value: x.totalCents == null ? '' : (x.totalCents / 100).toFixed(2), probability: x.probability ?? '', expected_close: x.expectedClose, next_follow_up: x.nextFollowUp || '', services: (x.services || []).join(', ') }))],
      };
      const cat = Object.fromEntries(EXPENSE_CATEGORIES);
      const dollars = (c) => (c == null ? '' : (c / 100).toFixed(2));
      sets.expenses = [['date', 'vendor', 'description', 'category', 'payment_method', 'paid_with', 'reference', 'subtotal', 'shipping', 'tax', 'total', 'receipt', 'notes'],
        [...(d.expenses || [])].sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ date: e.date, vendor: e.vendor, description: e.description, category: cat[e.category] || e.category, payment_method: e.paymentMethod, paid_with: e.paidWith, reference: e.reference, subtotal: dollars(e.subtotalCents), shipping: dollars(e.shippingCents), tax: dollars(e.taxCents), total: dollars(e.totalCents), receipt: e.receipt ? 'yes' : 'no', notes: e.notes }))];
      const set = sets[kind.replace(/\.csv$/, '')] || bad('Unknown export.', 404);
      return new Response(`﻿${toCsv(set[0], set[1])}`, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="curb-appeal-${kind.replace(/\.csv$/, '')}-${today()}.csv"`, 'cache-control': 'no-store' } });
    }],
    ['POST', '/api/crm/import', async (req) => {
      const b = await body(req);
      const rows = parseCsv(String(b.csv || '').slice(0, 2_000_000)).slice(0, 2000);
      if (!rows.length) bad('That file has no rows. The first row must be column headings.');
      const d0 = await db.read();
      const pick = (r, ...ks) => ks.map((k) => r[k]).find((v) => v) || '';
      const parsed = rows.map((r, i) => {
        const company = pick(r, 'company', 'company_name', 'organization', 'business');
        const first = pick(r, 'first_name', 'firstname', 'first');
        const last = pick(r, 'last_name', 'lastname', 'last');
        const full = pick(r, 'name', 'full_name', 'contact');
        const row = { line: i + 2, company, firstName: first || full.split(' ')[0] || '', lastName: last || full.split(' ').slice(1).join(' ') || '', email: pick(r, 'email', 'email_address').toLowerCase(), phone: pick(r, 'phone', 'phone_number', 'mobile'), title: pick(r, 'title', 'job_title'), address: pick(r, 'address', 'street', 'street_address'), city: pick(r, 'city'), state: pick(r, 'state') || 'TN', zip: pick(r, 'zip', 'zip_code', 'postal_code'), neighborhood: pick(r, 'neighborhood', 'subdivision'), classification: /comm/i.test(pick(r, 'classification', 'type', 'kind')) || (company && !/resid/i.test(pick(r, 'classification', 'type', 'kind'))) ? 'commercial' : 'residential', source: pick(r, 'source', 'lead_source'), notes: pick(r, 'notes', 'note'), tags: pick(r, 'tags') };
        row.duplicates = findDuplicates(d0, { email: row.email, phone: row.phone, company: row.company, address: row.address });
        row.valid = Boolean(row.company || row.firstName || row.lastName || row.email);
        return row;
      });
      if (!b.commit) return json({ preview: parsed.slice(0, 2000), total: parsed.length, duplicates: parsed.filter((r) => r.duplicates.length).length });
      const skipDupes = b.skipDuplicates !== false;
      const result = await db.transact((d) => {
        let created = 0;
        let skipped = 0;
        for (const r of parsed) {
          if (!r.valid || (skipDupes && findDuplicates(d, r).length)) { skipped++; continue; }
          const market = ['Franklin', 'Brentwood', 'Nashville'].find((m) => m.toLowerCase() === r.city.toLowerCase()) || (r.city ? 'Other' : '');
          const nb = d.neighborhoods.find((n) => n.name.toLowerCase() === r.neighborhood.toLowerCase());
          const acc = newRecord('accounts', cleanFields('accounts', { name: r.company || `${r.firstName} ${r.lastName}`.trim() || r.email, kind: r.classification, lifecycle: 'prospect', market, neighborhoodId: nb?.id || null, source: r.source || 'CSV import', notes: r.notes, tags: r.tags, email: r.email, phone: r.phone }, { partial: false }));
          d.accounts.push(acc);
          if (r.firstName || r.lastName || r.email) d.contacts.push(newRecord('contacts', cleanFields('contacts', { firstName: r.firstName, lastName: r.lastName, email: isEmail(r.email) ? r.email : '', phone: r.phone, title: r.title, accountId: acc.id, decisionMaker: true }, { partial: false })));
          if (r.address) d.properties.push(newRecord('properties', cleanFields('properties', { accountId: acc.id, address: r.address, city: r.city, state: r.state, zip: r.zip, market, neighborhoodId: nb?.id || null, classification: r.classification }, { partial: false })));
          created++;
        }
        audit(d, 'import', 'csv', null, `${created} created, ${skipped} skipped`);
        return { created, skipped };
      });
      return json(result);
    }],
    ['GET', '/api/crm/backup', async () => {
      const d = await db.read();
      return new Response(JSON.stringify(d, null, 1), { headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="curb-appeal-crm-backup-${today()}.json"`, 'cache-control': 'no-store' } });
    }],
    // Full backup, put together in the browser as one .zip: the manifest has
    // every record (admin data plus the customer portal's properties, visits
    // and accounts) and the list of stored files to fetch one at a time, so no
    // single response gets large. Passwords, sign-in secrets and keys are left out.
    ['GET', '/api/crm/backup/manifest', async () => {
      const d = await db.read();
      const getAll = async (prefix) => (await Promise.all((await store.list(prefix)).map((k) => store.get(k)))).filter(Boolean);
      const properties = await getAll('properties/');
      const visits = (await Promise.all(properties.map((p) => getAll(`visits/${p.id}/`)))).flat();
      const users = (await getAll('users/')).map(({ id, email, name, phone, createdAt }) => ({ id, email, name, phone, createdAt }));
      const config = Object.fromEntries(await Promise.all(['pricing', 'agreement', 'reviews'].map(async (k) => [k, await store.get(`config/${k}`)])));
      const files = backupFiles(d, properties, visits);
      return json({ createdAt: nowIso(), lastBackupAt: (await store.get('config/backup'))?.lastAt || null, crm: d, site: { properties, visits, users, config }, files });
    }],
    ['GET', '/api/crm/backup/file', async (req, url) => {
      const key = url.searchParams.get('key') || '';
      if (!/^(crm-files|photos)\/[A-Za-z0-9_\-/]+$/.test(key) || key.includes('//')) bad('Not found.', 404);
      const f = await store.getBlob(key);
      if (!f) bad('Not found.', 404);
      return new Response(f.data, { headers: { 'content-type': f.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    }],
    ['POST', '/api/crm/backup/done', async () => {
      const lastAt = nowIso();
      await store.set('config/backup', { lastAt });
      return json({ lastAt });
    }],

    // ----- owner security -----
    ['POST', '/api/crm/security/password', async (req) => {
      const b = await body(req);
      if (!(await security.checkPassword(String(b.current || '')))) bad('Your current password is not right.', 403);
      try { await security.setPassword(String(b.next || '')); } catch (err) { bad(err.message); }
      return json({ ok: true, signedOut: true });
    }],
    ['POST', '/api/crm/security/2fa/begin', async () => json(await security.totpBegin(env.ADMIN_EMAIL || 'owner'))],
    ['POST', '/api/crm/security/2fa/enable', async (req) => { try { await security.totpEnable((await body(req)).code); } catch (err) { bad(err.message); } return json({ ok: true, signedOut: true }); }],
    ['POST', '/api/crm/security/2fa/disable', async (req) => { try { await security.totpDisable((await body(req)).code); } catch (err) { bad(err.message); } return json({ ok: true }); }],
    ['POST', '/api/crm/security/logout-all', async () => { await security.endAllSessions(); return json({ ok: true, signedOut: true }); }],
  ];

  // ---------- public (customer) routes ----------
  const pub = [
    ['GET', '/api/p/:token', async (req, url, { token }) => {
      const { d, p } = await publicLookup(token);
      const st = publicState(p);
      if (!st.v && st.revising) {
        const b = d.settings.business;
        return json({ proposal: { number: p.number, title: p.title, business: { name: b.name, owner: b.owner, email: b.email, phone: b.phone, website: b.website, serviceAreas: b.serviceAreas } }, status: { state: 'revising', canSign: false } });
      }
      if (!st.v) bad('This proposal is not available yet.', 404);
      return json({
        proposal: publicProposal(p, st.v, d.settings.business),
        status: { state: p.status === 'signed' ? 'signed' : p.status === 'void' ? 'void' : p.status === 'declined' ? 'declined' : st.revising ? 'revising' : st.expired ? 'expired' : 'open', canSign: st.canSign, signedAt: p.signature?.signedAt || null, signedPdf: p.status === 'signed' && Boolean(p.signature?.signedKey), onlineSigning: docusign.config.configured, verifyByEmail: mailer.configured },
      });
    }],
    ['POST', '/api/p/:token/view', async (req, url, { token }) => {
      const ua = req.headers.get('user-agent') || '';
      if (BOT_UA.test(ua)) return json({ ok: true });
      const b = await body(req);
      if (!(b.visibleMs >= 1500)) return json({ ok: true }); // real people look for a moment; link scanners don't run this at all
      const { p } = await publicLookup(token);
      const ip = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '';
      const ipHash = sha256(`${ip}|${p.id}`).slice(0, 16);
      await db.transact((x) => {
        const q = find(x, 'proposals', p.id);
        const last = q.views.filter((v) => v.ipHash === ipHash).at(-1);
        if (last && Date.now() - new Date(last.at) < 30 * 60_000) return;
        q.views.push({ at: nowIso(), ipHash, device: /mobile|iphone|android/i.test(ua) ? 'mobile' : 'desktop', version: lockedVersion(q)?.n || null });
        if (q.views.length > 200) q.views = q.views.slice(-200);
        if (['ready', 'sent'].includes(q.status)) {
          q.status = 'viewed';
          q.events.push({ at: nowIso(), type: 'viewed', text: 'Customer opened the proposal' });
          activity(x, { type: 'system', accountId: q.accountId, dealId: q.dealId, text: `${q.number} opened by the customer.` });
          setStage(x, find(x, 'deals', q.dealId), 'proposal_viewed', 'customer view');
        }
      });
      return json({ ok: true });
    }],
    ['GET', '/api/p/:token/pdf', async (req, url, { token }) => {
      const { p } = await publicLookup(token);
      if (url.searchParams.get('signed') === '1') {
        if (p.status !== 'signed' || !p.signature?.signedKey) bad('The signed agreement is not available yet.', 404);
        const f = await store.getBlob(p.signature.signedKey);
        if (!f) bad('Document not found.', 404);
        return pdfResponse(f.data, pdfName(p, lockedVersion(p).data, '(signed)'), false);
      }
      const v = lockedVersion(p) || bad('Not available.', 404);
      const f = await store.getBlob(v.pdfKey);
      if (!f) bad('Document not found.', 404);
      return pdfResponse(f.data, pdfName(p, v.data), url.searchParams.get('download') !== '1');
    }],
    // Step 1 of signing: the person proves they are the intended recipient.
    ['POST', '/api/p/:token/verify', async (req, url, { token }) => {
      const b = await body(req);
      const { p } = await publicLookup(token);
      const st = publicState(p);
      if (!st.canSign) bad('This agreement is not open for signing.', 409);
      const email = String(b.email || '').trim().toLowerCase();
      const ip = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '';
      const attempts = (p.verify?.attempts || []).filter((a) => Date.now() - new Date(a.at) < 3600_000);
      if (attempts.length >= 10) bad('Too many attempts. Please try again in an hour or contact Curb Appeal.', 429);
      const ok = email && email === String(st.v.data.recipient.email).toLowerCase();
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      await db.transact((x) => {
        const q = find(x, 'proposals', p.id);
        q.verify = { attempts: [...attempts, { at: nowIso(), ok, ipHash: sha256(ip).slice(0, 12) }], ...(ok && mailer.configured ? { codeHash: sha256(`${code}|${p.id}`), codeExp: Date.now() + 10 * 60_000, codeTries: 0 } : { codeHash: q.verify?.codeHash, codeExp: q.verify?.codeExp, codeTries: q.verify?.codeTries }) };
        if (ok && mailer.configured) queueEmail(x, { key: `verify:${p.id}:${Date.now()}`, to: email, template: 'verifyCode', vars: { code }, related: { proposalId: p.id } });
      });
      if (!ok) bad('That email address does not match the one this agreement was prepared for.', 403);
      if (mailer.configured) {
        await flushOutbox();
        return json({ needCode: true });
      }
      const ticket = createToken({ pid: p.id, v: st.v.n, how: 'email-match' }, await ticketSecret(), 1 / 48);
      return json({ ticket });
    }],
    ['POST', '/api/p/:token/verify-code', async (req, url, { token }) => {
      const b = await body(req);
      const { p } = await publicLookup(token);
      const st = publicState(p);
      const vf = p.verify || {};
      if (!vf.codeHash || vf.codeExp < Date.now()) bad('That code has expired. Request a new one.', 410);
      if ((vf.codeTries || 0) >= 5) bad('Too many incorrect codes. Request a new one.', 429);
      const ok = sha256(`${String(b.code || '').trim()}|${p.id}`) === vf.codeHash;
      await db.transact((x) => { const q = find(x, 'proposals', p.id); q.verify.codeTries = (q.verify.codeTries || 0) + 1; if (ok) q.verify.codeHash = null; });
      if (!ok) bad('That code is not right.', 403);
      return json({ ticket: createToken({ pid: p.id, v: st.v.n, how: 'email-code' }, await ticketSecret(), 1 / 48) });
    }],
    // Step 2: a fresh DocuSign embedded signing session.
    ['POST', '/api/p/:token/sign', async (req, url, { token }) => {
      const b = await body(req);
      const { p } = await publicLookup(token);
      const st = publicState(p);
      if (!st.canSign) bad('This agreement is not open for signing.', 409);
      const t = readToken(b.ticket, await ticketSecret());
      if (!t || t.pid !== p.id || t.v !== st.v.n) bad('Please confirm your email address again.', 401);
      if (!docusign.config.configured) bad('Online signing is not switched on yet. Paul will send this agreement to you through DocuSign.', 409);
      const { envelope, version } = await ensureEnvelope(p.id, req);
      const url2 = await docusign.signingUrl({ envelopeId: envelope.id, signer: { name: version.data.recipient.name, email: version.data.recipient.email }, clientUserId: `${p.id}:v${version.n}`, returnUrl: `${siteUrl(req)}/proposal/${token}?signing=done` });
      await db.transact((x) => { const q = find(x, 'proposals', p.id); q.events.push({ at: nowIso(), type: 'signing', text: `Signing session opened (${t.how})` }); if (q.status !== 'signed') q.status = 'awaiting_signature'; });
      return json({ url: url2 });
    }],
    // After DocuSign returns the signer: check with DocuSign's API (not the redirect).
    ['POST', '/api/p/:token/check', async (req, url, { token }) => {
      const { p } = await publicLookup(token);
      if (p.envelope?.id && p.status !== 'signed' && docusign.config.configured) {
        try { await reconcile(p.id, req); } catch (err) { console.error('reconcile', err); }
      }
      const after = find(await db.read(), 'proposals', p.id);
      return json({ state: after.status === 'signed' ? 'signed' : after.status, envelope: after.envelope?.status || null });
    }],
  ];

  // ---------- DocuSign Connect webhook ----------
  async function connect(req) {
    const raw = await req.text();
    if (!verifyConnectSignature(raw, req.headers, docusign.config.hmacKeys)) return json({ error: 'invalid signature' }, 401);
    let msg;
    try { msg = JSON.parse(raw); } catch { return json({ error: 'bad payload' }, 400); }
    const envelopeId = msg?.data?.envelopeId;
    const event = String(msg?.event || '');
    if (!envelopeId) return json({ ok: true, ignored: 'no envelope' });
    const key = sha256(`${envelopeId}|${event}|${msg.generatedDateTime || ''}|${msg?.data?.recipientId || ''}`);
    const seen = await db.transact((x) => {
      const e = x.webhookEvents.find((w) => w.key === key);
      if (e?.status === 'done') return true;
      if (!e) x.webhookEvents.push({ key, envelopeId, event, receivedAt: nowIso(), status: 'processing', attempts: 1 });
      else e.attempts++;
      return false;
    });
    if (seen) return json({ ok: true, duplicate: true });
    const d = await db.read();
    const p = d.proposals.find((x) => x.envelope?.id === envelopeId);
    let outcome = 'no matching proposal';
    if (p) {
      try {
        const r = await reconcile(p.id, req);
        outcome = `status ${r.status}`;
      } catch (err) {
        console.error('connect processing failed', err);
        await db.transact((x) => { const e = x.webhookEvents.find((w) => w.key === key); if (e) { e.status = 'error'; e.error = String(err.message).slice(0, 300); } });
        return json({ error: 'processing failed; please retry' }, 500); // DocuSign retries
      }
    }
    await db.transact((x) => { const e = x.webhookEvents.find((w) => w.key === key); if (e) { e.status = 'done'; e.outcome = outcome; e.doneAt = nowIso(); } });
    return json({ ok: true });
  }

  // ---------- AI plans (voice notes and scratch notes) ----------
  const isoDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
  const s2 = (v, n = 200) => String(v || '').trim().slice(0, n);
  function aiContext(d, { hintAccountId = null, source = '', subject = '' } = {}) {
    const now = new Date();
    return {
      today: now.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }),
      weekday: now.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/Chicago' }),
      stages: d.stages.map((x) => ({ id: x.id, name: x.name })),
      hintAccountId: d.accounts.some((a) => a.id === hintAccountId) ? hintAccountId : null,
      source, subject,
      accounts: d.accounts.filter((a) => a.lifecycle !== 'archived').slice(-600).map((a) => ({
        id: a.id, name: a.name, kind: a.kind, lifecycle: a.lifecycle, market: a.market || '',
        contacts: d.contacts.filter((c) => c.accountId === a.id).map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim(), title: c.title, email: c.email, phone: c.phone })),
        openDealStage: (d.deals.find((x) => x.accountId === a.id && d.stages.find((st) => st.id === x.stageId)?.kind === 'open') || {}).stageId || null,
        address: (d.properties.find((x) => x.accountId === a.id) || {}).address || '',
      })),
    };
  }
  // Drop anything in an AI plan that does not point at a real record.
  function checkPlan(d, plan) {
    plan.questions = Array.isArray(plan.questions) ? plan.questions : [];
    if (plan.account?.match === 'existing' && !find(d, 'accounts', plan.account.accountId)) { plan.questions.push('Which customer is this about? (the suggested match was not found)'); plan.account.match = 'none'; plan.account.accountId = ''; }
    if (plan.contact?.match === 'existing' && (!find(d, 'contacts', plan.contact.contactId) || (plan.account?.match === 'existing' && find(d, 'contacts', plan.contact.contactId).accountId !== plan.account.accountId))) { plan.contact.match = 'none'; plan.contact.contactId = ''; }
    if (plan.stageId && !d.stages.some((x) => x.id === plan.stageId)) plan.stageId = '';
    if (d.stages.find((x) => x.id === plan.stageId)?.kind !== 'lost') { plan.lostReasonCode = ''; plan.lostReason = ''; }
    if (plan.lostReasonCode && !LOST_REASONS.some(([k]) => k === plan.lostReasonCode)) plan.lostReasonCode = 'other';
    return plan;
  }
  // Write one validated plan into the CRM (inside a transaction).
  function applyPlan(d, p, { transcript = '', source = 'voice', allowStageBack = false, by = source === 'voice' ? 'voice note' : 'scratch note' } = {}) {
    const label = source === 'voice' ? 'Voice note' : source === 'email' ? 'Emailed note' : 'Scratch note';
    const created = [];
    const stageOk = (sid) => d.stages.some((x) => x.id === sid);
    const newDeal = (acc) => {
      const sid = stageOk(p.stageId) ? p.stageId : 'prospect';
      const deal = newRecord('deals', { name: `${acc.name} — ${acc.kind === 'commercial' ? 'Commercial' : 'Residential'} Property Maintenance`, accountId: acc.id, propertyIds: [], contactId: null, services: (p.servicesOfInterest || []).map((x) => s2(x, 80)).slice(0, 20), monthlyCents: Number.isInteger(p.estimatedMonthlyCents) && p.estimatedMonthlyCents > 0 ? p.estimatedMonthlyCents : null, totalCents: null, probability: d.stages.find((x) => x.id === sid)?.probability ?? 10, expectedClose: '', source: label, notes: '', tags: [], nextFollowUp: isoDay(p.nextFollowUp) || null, lostReason: '' });
      Object.assign(deal, { stageId: sid, stageEnteredAt: nowIso(), stageHistory: [{ stageId: sid, at: nowIso(), by }] });
      if (d.stages.find((x) => x.id === sid)?.kind === 'lost') Object.assign(deal, { closedAt: nowIso(), lostReasonCode: LOST_REASONS.some(([k]) => k === p.lostReasonCode) ? p.lostReasonCode : 'other', lostReason: s2(p.lostReason, 300) });
      d.deals.push(deal);
      created.push('deal');
      return deal;
    };
    let acc = null;
    let dealMade = null;
    if (p.account?.match === 'existing') acc = must(d, 'accounts', p.account.accountId, 'Customer');
    else if (p.account?.match === 'new' && s2(p.account.newName)) {
      acc = newRecord('accounts', cleanFields('accounts', { name: s2(p.account.newName, 120), kind: p.account.newKind === 'residential' ? 'residential' : 'commercial', lifecycle: 'prospect', market: s2(p.account.market, 40), source: label, servicesOfInterest: p.servicesOfInterest || [] }, { partial: false }));
      d.accounts.push(acc);
      created.push(`company ${acc.name}`);
      dealMade = newDeal(acc);
    }
    let contactId = null;
    if (p.contact?.match === 'existing' && find(d, 'contacts', p.contact.contactId)) contactId = p.contact.contactId;
    else if (p.contact?.match === 'new' && (s2(p.contact.firstName) || s2(p.contact.lastName))) {
      const email = isEmail(s2(p.contact.email, 120)) ? s2(p.contact.email, 120).toLowerCase() : '';
      const c = newRecord('contacts', cleanFields('contacts', { firstName: s2(p.contact.firstName, 60), lastName: s2(p.contact.lastName, 60), title: s2(p.contact.title, 80), email, phone: s2(p.contact.phone, 40), accountId: acc?.id || null, decisionMaker: acc?.kind === 'residential' && !d.contacts.some((x) => x.accountId === acc.id) }, { partial: false }));
      d.contacts.push(c);
      contactId = c.id;
      created.push(`contact ${`${c.firstName} ${c.lastName}`.trim()}`);
    }
    if (acc && s2(p.property?.address)) {
      const exists = d.properties.find((x) => x.accountId === acc.id && x.address.toLowerCase() === s2(p.property.address).toLowerCase());
      if (!exists) {
        d.properties.push(newRecord('properties', cleanFields('properties', { accountId: acc.id, address: s2(p.property.address, 160), city: s2(p.property.city, 60), state: 'TN', market: acc.market, classification: acc.kind, notes: s2(p.property.notes, 2000) }, { partial: false })));
        created.push('property');
      } else if (s2(p.property.notes)) exists.notes = [exists.notes, s2(p.property.notes, 2000)].filter(Boolean).join('\n');
    } else if (acc && s2(p.property?.notes)) {
      const prop = d.properties.find((x) => x.accountId === acc.id);
      if (prop) prop.notes = [prop.notes, s2(p.property.notes, 2000)].filter(Boolean).join('\n');
    }
    const openKind = (x) => ['open', 'nurture'].includes(d.stages.find((st) => st.id === x.stageId)?.kind);
    let deal = dealMade || (acc && d.deals.filter((x) => x.accountId === acc.id).sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || '')).find(openKind));
    // An existing customer with no open deal who is now quoted or answering gets a new deal.
    if (acc && !deal && (stageOk(p.stageId) || (Number.isInteger(p.estimatedMonthlyCents) && p.estimatedMonthlyCents > 0))) deal = dealMade = newDeal(acc);
    if (contactId && deal && !deal.contactId) deal.contactId = contactId;
    const typ = ['call', 'email', 'text', 'in_person', 'meeting', 'note', 'other'].includes(p.activityType) ? p.activityType : 'note';
    const note = s2(p.organizedNote, 6000);
    const text = [note || transcript, transcript && note && note !== transcript ? `\n\nVoice transcript: ${transcript.slice(0, 6000)}` : ''].join('');
    const act = { id: newId('act'), type: typ, at: nowIso(), by: 'owner', source: source === 'voice' ? 'voice' : source === 'email' ? 'email-note' : 'note', summary: s2(p.summary, 300), text, accountId: acc?.id || null, dealId: deal?.id || null, contactId };
    d.activities.push(act);
    if (acc) acc.lastContactedAt = today();
    const taskIds = [];
    for (const t of (Array.isArray(p.tasks) ? p.tasks : []).slice(0, 10)) {
      if (!s2(t.title)) continue;
      const task = { id: newId('tsk'), title: s2(t.title, 160), due: isoDay(t.due) || today(), dueTime: '', priority: ['low', 'normal', 'high'].includes(t.priority) ? t.priority : 'normal', kind: 'follow_up', notes: `From a ${label.toLowerCase()}`, repeat: null, status: 'open', completedAt: null, accountId: acc?.id || null, dealId: deal?.id || null, contactId, createdAt: nowIso(), updatedAt: nowIso() };
      d.tasks.push(task);
      taskIds.push(task.id);
    }
    if (deal) {
      if (Number.isInteger(p.estimatedMonthlyCents) && p.estimatedMonthlyCents > 0 && !deal.monthlyCents) deal.monthlyCents = p.estimatedMonthlyCents;
      const svcs = (p.servicesOfInterest || []).map((x) => s2(x, 80)).filter(Boolean);
      if (svcs.length) deal.services = [...new Set([...(deal.services || []), ...svcs])].slice(0, 30);
      if (!dealMade && stageOk(p.stageId) && p.stageId !== deal.stageId) {
        setStage(d, deal, p.stageId, by, { force: allowStageBack || d.stages.find((x) => x.id === p.stageId)?.kind === 'lost' });
        if (d.stages.find((x) => x.id === p.stageId)?.kind === 'lost') { deal.lostReasonCode = LOST_REASONS.some(([k]) => k === p.lostReasonCode) ? p.lostReasonCode : 'other'; deal.lostReason = s2(p.lostReason, 300); }
      } else if (dealMade && FOLLOW_UPS[deal.stageId]) scheduleFollowUp(d, deal, deal.stageId);
      if (isoDay(p.nextFollowUp) && d.stages.find((x) => x.id === deal.stageId)?.kind !== 'lost') {
        // A date said in the note wins over the automatic follow-up date.
        deal.nextFollowUp = isoDay(p.nextFollowUp);
        for (const t of d.tasks) if (t.dealId === deal.id && t.auto && t.status === 'open') t.due = deal.nextFollowUp;
      }
      deal.lastActivityAt = nowIso();
      deal.updatedAt = nowIso();
    } else if (acc && isoDay(p.nextFollowUp)) acc.nextFollowUp = isoDay(p.nextFollowUp);
    audit(d, source === 'voice' ? 'voice-note' : 'scratch-note', 'activity', act.id, `${acc?.name || 'no customer'}; ${created.join(', ') || 'no new records'}; ${taskIds.length} tasks`);
    return { activityId: act.id, accountId: acc?.id || null, created, taskIds };
  }

  // ---------- scratch notes ----------
  function addNote(d, { text, source, from = '', subject = '' }) {
    d.notes ||= [];
    const n = { id: newId('note'), at: nowIso(), source, from: s2(from, 160), subject: s2(subject, 200), text, status: 'pending', result: null, thread: [], error: '', attempts: 0 };
    d.notes.push(n);
    if (d.notes.length > 400) d.notes = d.notes.filter((x, i) => i >= d.notes.length - 400 || x.status === 'review' || x.status === 'pending');
    return n;
  }
  // Ask the AI to sort a note; the note keeps its text whatever happens.
  async function organizeNote(id, { reply = '' } = {}) {
    let d = await db.read();
    let n = (d.notes || []).find((x) => x.id === id) || bad('Note not found.', 404);
    if (n.status === 'applied') bad('This note was already saved to the CRM.', 409);
    if (reply) {
      await db.transact((x) => { const m = x.notes.find((y) => y.id === id); m.thread.push({ at: nowIso(), text: reply }); });
      d = await db.read();
      n = d.notes.find((x) => x.id === id);
    }
    const full = [n.text, ...n.thread.map((t) => `Paul's follow-up answer: ${t.text}`)].join('\n\n');
    let out = null;
    let error = '';
    try {
      out = await voice.organizeNotes({ text: full, context: aiContext(d, { source: n.source, subject: n.subject }) });
    } catch (err) {
      if (!err.status) console.error('organize note', err);
      error = err.status ? err.message : 'The AI service could not be reached. Your note is saved; try again in a minute.';
    }
    return db.transact((x) => {
      const m = x.notes.find((y) => y.id === id);
      m.attempts = (m.attempts || 0) + 1;
      if (out) {
        out.result.updates = out.result.updates.slice(0, 25).map((u) => checkPlan(x, u));
        Object.assign(m, { status: 'review', result: out.result, model: out.model, error: '', organizedAt: nowIso() });
      } else Object.assign(m, { status: m.status === 'review' ? 'review' : 'failed', error });
      return m;
    });
  }

  // Notes emailed in. The address carries a secret token; only the owner's own
  // addresses are accepted. Works with Postmark, Mailgun, CloudMailin or SendGrid inbound parse.
  async function inboundNote(req, token) {
    const d = await db.read();
    const want = d.settings.notesInbound?.token;
    if (!want || token.length !== want.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(want))) return json({ error: 'Not found.' }, 404);
    let f = {};
    const type = req.headers.get('content-type') || '';
    if (type.includes('json')) f = await req.json().catch(() => ({}));
    else if (type.includes('form')) f = Object.fromEntries([...(await req.formData()).entries()].filter(([, v]) => typeof v === 'string'));
    const pick = (...keys) => { for (const k of keys) { const v = k.split('.').reduce((o, p) => (o == null ? o : o[p]), f); if (typeof v === 'string' && v.trim()) return v; } return ''; };
    const fromRaw = pick('FromFull.Email', 'From', 'from', 'sender', 'envelope.from', 'headers.from', 'data.from');
    const from = (fromRaw.match(/[^\s<>"]+@[^\s<>"]+/) || [''])[0].toLowerCase();
    const subject = pick('Subject', 'subject', 'headers.subject', 'data.subject');
    let text = pick('StrippedTextReply', 'stripped-text', 'TextBody', 'text', 'plain', 'body-plain', 'data.text');
    if (!text) { const html = pick('HtmlBody', 'html', 'body-html', 'data.html'); text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'); }
    text = text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
    const allowed = new Set([env.ADMIN_EMAIL, d.settings.notifyEmail, d.settings.business?.email, ...(d.settings.notesInbound?.allowedSenders || [])].filter(Boolean).map((x) => String(x).toLowerCase()));
    if (!from || !allowed.has(from)) { console.warn('inbound note ignored from', from || '(no sender)'); return json({ ok: true, ignored: true }); }
    if (!text && !subject) return json({ ok: true, ignored: true });
    const body = [subject && !/^(fwd?|re|note|notes)?:?\s*$/i.test(subject) ? `Subject: ${subject}` : '', text].filter(Boolean).join('\n\n');
    const n = await db.transact((x) => addNote(x, { text: body, source: 'email', from, subject }));
    // Sort it now if there is time; otherwise the 15-minute job or opening Notes does it.
    try { await organizeNote(n.id); } catch (err) { console.error('inbound organize', err.message); }
    return json({ ok: true, id: n.id });
  }

  // ---------- scheduled work (every 15 minutes) ----------
  async function cron() {
    await flushOutbox();
    // Sort scratch notes that are still waiting (emailed in, or a timed-out request).
    for (const n of ((await db.read()).notes || []).filter((x) => (x.status === 'pending' || x.status === 'failed') && (x.attempts || 0) < 3).slice(0, 3)) {
      if (!voice.configured) break;
      try { await organizeNote(n.id); } catch (err) { console.error('cron organize', n.id, err.message); }
    }
    const d = await db.read();
    // Catch envelopes whose webhook was missed.
    for (const p of d.proposals.filter((x) => x.envelope?.id && x.status !== 'signed' && !['voided', 'declined', 'completed'].includes(x.envelope.status))) {
      try { await reconcile(p.id, null); } catch (err) { console.error('cron reconcile', p.id, err.message); }
    }
    // Owner alerts for agreements approaching renewal (once per agreement end date).
    await db.transact((x) => {
      const base = env.SITE_URL || 'https://curbappealfranklin.com';
      for (const a of x.agreements) {
        if (agreementStatus(a) !== 'renewal_pending') continue;
        const acc = find(x, 'accounts', a.accountId);
        queueEmail(x, { key: `renewal:${a.id}:${a.endDate}`, to: x.settings.notifyEmail, template: 'renewalUpcoming', related: { agreementId: a.id }, vars: { companyName: acc?.name, customerName: acc?.name, number: a.proposalNumber, endDate: fmtDay(a.endDate), monthly: money(a.monthlyCents), total: money(a.totalCents), crmLink: `${base}/admin/#/contracts` } });
        if (!x.tasks.some((t) => t.agreementId === a.id && t.kind === 'renewal')) x.tasks.push({ id: newId('tsk'), title: `Renewal: ${acc?.name || 'customer'} (${a.name}) ends ${a.endDate}`, due: a.endDate, priority: 'high', status: 'open', kind: 'renewal', accountId: a.accountId, agreementId: a.id, createdAt: nowIso(), completedAt: null, notes: '', repeat: null });
      }
    });
    await flushOutbox();
  }

  const compile = (routes) => routes.map(([method, pattern, fn]) => {
    const names = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)'))}$`);
    return { method, re, names, fn };
  });
  const adminRoutes = compile(admin);
  const pubRoutes = compile(pub);

  async function handle(req, url) {
    const path = url.pathname;
    const isAdmin = path.startsWith('/api/crm/');
    const isPub = path.startsWith('/api/p/');
    const inbound = path.match(/^\/api\/notes\/inbound\/([a-f0-9]{16,64})$/);
    if (inbound) {
      try { return req.method === 'POST' ? await inboundNote(req, inbound[1]) : json({ error: 'Not found.' }, 404); } catch (err) { console.error(err); return json({ error: 'Something went wrong.' }, 500); }
    }
    if (!isAdmin && !isPub && path !== '/api/docusign/connect') return null;
    try {
      if (path === '/api/docusign/connect') return req.method === 'POST' ? await connect(req) : json({ error: 'Not found.' }, 404);
      if (isAdmin) await requireAdmin(req);
      for (const r of isAdmin ? adminRoutes : pubRoutes) {
        if (r.method !== req.method) continue;
        const m = path.match(r.re);
        if (!m) continue;
        return await r.fn(req, url, Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])])));
      }
      return json({ error: 'Not found.' }, 404);
    } catch (err) {
      if (err instanceof DocusignError) return json({ error: err.message, code: err.code, consentUrl: err.consentUrl || null }, 502);
      if (err?.status && err.message) return json({ error: err.message, ...(err.extra || {}) }, err.status);
      console.error(err);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  }

  return { handle, cron, flushOutbox, db, completeSigning, reconcile };
}
