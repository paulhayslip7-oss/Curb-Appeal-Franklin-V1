// End-to-end tests for the admin CRM, proposals, customer links, DocuSign
// (against a local fake of the DocuSign REST API) and email (fake Resend).

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { totpAt } from '../src/crm/security.js';
import { computeProgram, weeklyVisits, paymentSchedule, toCents, lineAmount } from '../public/js/proposal-calc.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-crm-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const HMAC = 'connect-test-secret';
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

// ---------- fake DocuSign + Resend ----------
const fake = { envelopes: new Map(), emails: [], idempotency: new Set(), failResend: 0 };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  if (u.host === 'api.resend.com') {
    if (fake.failResend > 0) { fake.failResend--; return reply({ message: 'temporary failure' }, 500); }
    const k = opts.headers['idempotency-key'];
    if (k && fake.idempotency.has(k)) return reply({ id: 'dup' });
    if (k) fake.idempotency.add(k);
    fake.emails.push(JSON.parse(opts.body));
    return reply({ id: `email_${fake.emails.length}` });
  }
  if (u.host === 'account-d.docusign.com') {
    if (u.pathname === '/oauth/token') {
      const p = new URLSearchParams(opts.body);
      const [h, c, s] = p.get('assertion').split('.');
      const ok = crypto.createVerify('RSA-SHA256').update(`${h}.${c}`).verify(crypto.createPublicKey(privateKey), Buffer.from(s, 'base64url'));
      const claims = JSON.parse(Buffer.from(c, 'base64url'));
      if (!ok || claims.aud !== 'account-d.docusign.com' || claims.scope !== 'signature impersonation') return reply({ error: 'invalid_grant' }, 400);
      return reply({ access_token: 'tok', expires_in: 3600 });
    }
    if (u.pathname === '/oauth/userinfo') return reply({ accounts: [{ account_id: 'acct-1', base_uri: 'https://demo.docusign.net' }] });
  }
  if (u.host === 'demo.docusign.net') {
    assert.equal(opts.headers.authorization, 'Bearer tok');
    const m = u.pathname.match(/^\/restapi\/v2\.1\/accounts\/acct-1\/envelopes(?:\/([^/]+))?(?:\/(.+))?$/);
    if (!m) return reply({ errorCode: 'NOT_FOUND' }, 404);
    const [, eid, rest] = m;
    if (!eid && opts.method === 'POST') {
      const b = JSON.parse(opts.body);
      const id = `env-${fake.envelopes.size + 1}`;
      fake.envelopes.set(id, { status: 'sent', body: b, signer: { ...b.recipients.signers[0], status: 'sent' } });
      return reply({ envelopeId: id, status: 'sent' }, 201);
    }
    const e = fake.envelopes.get(eid);
    if (!e) return reply({ errorCode: 'ENVELOPE_DOES_NOT_EXIST' }, 404);
    if (rest === 'views/recipient') {
      const b = JSON.parse(opts.body);
      if (b.clientUserId !== e.signer.clientUserId || b.email !== e.signer.email) return reply({ errorCode: 'UNKNOWN_ENVELOPE_RECIPIENT' }, 400);
      return reply({ url: `https://demo.docusign.net/Signing/session-${eid}-${Date.now()}` }, 201);
    }
    if (rest === 'custom_fields') return reply({ textCustomFields: e.body.customFields.textCustomFields });
    if (rest === 'recipients') return reply({ signers: [{ recipientId: '1', email: e.signer.email, name: e.signer.name, status: e.signer.status, signedDateTime: e.signedAt }] });
    if (rest?.startsWith('documents/')) return new Response(Buffer.from(`%PDF-1.7 signed ${eid} ${rest}`.padEnd(800, ' ')), { headers: { 'content-type': 'application/pdf' } });
    if (!rest && opts.method === 'PUT') { e.status = JSON.parse(opts.body).status; return reply({}); }
    if (!rest) return reply({ envelopeId: eid, status: e.status, completedDateTime: e.signedAt });
  }
  return realFetch(url, opts);
};

const env = {
  ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 'test-session-secret',
  RESEND_API_KEY: 're_test', EMAIL_FROM: 'Curb Appeal <paul@curbappealfranklin.com>',
  DOCUSIGN_ENV: 'demo', DOCUSIGN_INTEGRATION_KEY: 'ik', DOCUSIGN_USER_ID: 'user-1', DOCUSIGN_ACCOUNT_ID: 'acct-1',
  DOCUSIGN_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).replace(/\n/g, '\\n'), DOCUSIGN_CONNECT_HMAC_KEY: HMAC,
};
const app = createApp(await ownerAlreadySetUp(fileStore(dir)), env);

let ipCounter = 10;
function client(ip = `198.51.100.${ipCounter++}`, ua = 'Mozilla/5.0 (iPhone) test') {
  let cookie = '';
  return async (method, url, body, { raw = false, headers = {} } = {}) => {
    const h = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': ip, 'user-agent': ua, ...headers };
    if (body !== undefined && !raw) h['content-type'] = 'application/json';
    const res = await app(new Request(`http://site.test${url}`, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) }));
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
  };
}
const owner = client('203.0.113.1');
const signConnect = (body) => crypto.createHmac('sha256', HMAC).update(body).digest('base64');

test('pricing engine: integer cents, weekly visits, payment schedule', () => {
  assert.equal(toCents('1,250.5'), 125050);
  assert.equal(toCents('0.1'), 10);
  assert.equal(toCents(''), null);
  assert.equal(lineAmount(6500, 3500), 227500); // $65 × 35
  assert.equal(lineAmount(3333, 150), 5000); // $33.33 × 1.5 = 49.995 -> 50.00
  assert.equal(weeklyVisits('2027-03-01', '2027-10-31'), 35);
  assert.equal(weeklyVisits('2027-03-01', '2027-03-07'), 1);
  const s = paymentSchedule(485500, 8);
  assert.deepEqual(s, { months: 8, regular: 60688, last: 60684, even: false });
  assert.equal(s.regular * 7 + s.last, 485500);
  const t = computeProgram({ kind: 'seasonal', months: 8, startDate: '2027-03-01', endDate: '2027-10-31', lineItems: [
    { name: 'Mow', frequency: 'weekly', autoQty: true, qty: 3500, unitCents: 6500, billing: 'recurring', cost: { laborCents: 3000 } },
    { name: 'Weeds', frequency: 'monthly', autoQty: true, qty: 800, unitCents: 9000, billing: 'recurring' },
    { name: 'Mulch', frequency: 'twice_season', qty: 200, unitCents: 45000, billing: 'recurring' },
    { name: 'Inspect', frequency: 'included', billing: 'included' },
    { name: 'Aerate', frequency: 'annual', qty: 100, unitCents: 30000, billing: 'optional' },
  ], discount: { type: 'percent', bps: 1000 } });
  assert.equal(t.recurringSubtotal, 227500 + 72000 + 90000);
  assert.equal(t.discount, 38950);
  assert.equal(t.recurringTotal, 389500 - 38950);
  assert.equal(t.optionalTotal, 30000);
  assert.equal(t.contractValue, 350550);
  assert.equal(t.schedule.regular * 7 + t.schedule.last, 350550);
  assert.equal(t.costTotal, 105000);
});

test('admin portal is private: no data without sign-in', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/api/crm/data')).status, 401);
  assert.equal((await anon('POST', '/api/crm/c/accounts', { name: 'X' })).status, 401);
  assert.equal((await anon('GET', '/api/crm/backup')).status, 401);
  // a customer account is not an admin
  const cust = client();
  assert.equal((await cust('POST', '/api/auth/signup', { name: 'Pat Client', email: 'pat@example.com', password: 'correct horse battery' })).status, 201);
  assert.equal((await cust('GET', '/api/crm/data')).status, 403);
  const res = await anon('GET', '/api/crm/data');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('brute-force protection locks an IP after repeated failures', async () => {
  const attacker = client('192.0.2.77');
  for (let i = 0; i < 8; i++) assert.equal((await attacker('POST', '/api/auth/login', { email: 'owner@example.com', password: `wrong-${i}` })).status, 401);
  const locked = await attacker('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' });
  assert.equal(locked.status, 429);
  // a different IP is unaffected
  assert.equal((await client('192.0.2.78')('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' })).status, 200);
});

test('owner signs in; seed data includes Luken Wealth with two draft proposals', async () => {
  const r = await owner('POST', '/api/auth/login', { email: 'Owner@Example.com', password: 'owner-password-1' });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /Max-Age=43200; .*|Max-Age=43200/);
  const { data } = (await owner('GET', '/api/crm/data')).data;
  assert.equal(data.stages.length, 14);
  assert.ok(data.neighborhoods.some((n) => n.name === 'Governors Club' && n.market === 'Brentwood'));
  const luken = data.accounts.find((a) => a.name === 'Luken Wealth');
  assert.equal(luken.kind, 'commercial');
  const deal = data.deals.find((d) => d.accountId === luken.id);
  assert.equal(deal.name, 'Luken Wealth — Commercial Property Maintenance');
  assert.equal(deal.stageId, 'quote_in_progress');
  const props = data.proposals.filter((p) => p.dealId === deal.id);
  assert.equal(props.length, 2);
  const a = props[0].versions[0].data.programs[0];
  assert.equal(a.months, 8);
  assert.equal(a.lineItems.length, 5);
  assert.ok(a.lineItems.every((li) => li.unitCents === null), 'no invented prices');
  assert.equal(props[1].versions[0].data.programs[0].kind, 'retainer');
  assert.equal(props[1].versions[0].data.programs[0].months, null, 'handyman duration independent');
  assert.equal(props[0].versions[0].data.recipient.email, '', 'no invented contact');
});

test('CRM records persist; duplicate detection; stage history', async () => {
  const acc = (await owner('POST', '/api/crm/c/accounts', { name: 'Westhaven Dental, LLC', kind: 'commercial', market: 'Franklin', phone: '615-555-0100' })).data.record;
  const con = (await owner('POST', '/api/crm/c/contacts', { firstName: 'Dana', lastName: 'Fields', email: 'Dana@Example.com', accountId: acc.id, decisionMaker: true })).data.record;
  assert.equal(con.email, 'dana@example.com');
  assert.equal((await owner('POST', '/api/crm/c/contacts', { firstName: 'Bad', email: 'not-an-email' })).status, 400);
  const dup = (await owner('POST', '/api/crm/duplicates', { email: 'dana@example.com', company: 'Westhaven Dental', phone: '(615) 555-0100' })).data.matches;
  assert.ok(dup.some((m) => m.match === 'email'));
  assert.ok(dup.some((m) => m.match === 'company name'));
  const deal = (await owner('POST', '/api/crm/c/deals', { name: 'Westhaven Dental grounds', accountId: acc.id, stageId: 'contacted', monthlyCents: '850' })).data.record;
  assert.equal(deal.monthlyCents, 85000);
  await owner('POST', `/api/crm/deals/${deal.id}/stage`, { stageId: 'discovery_scheduled' });
  await owner('PATCH', `/api/crm/c/accounts/${acc.id}`, { notes: 'Gate code at front desk', unknownField: 'ignored' });
  const { data } = (await owner('GET', '/api/crm/data')).data;
  const d2 = data.deals.find((x) => x.id === deal.id);
  assert.equal(d2.stageId, 'discovery_scheduled');
  assert.equal(d2.stageHistory.length, 2);
  assert.equal(data.accounts.find((x) => x.id === acc.id).notes, 'Gate code at front desk');
  assert.equal(data.accounts.find((x) => x.id === acc.id).unknownField, undefined);
  // recurring task spawns the next one
  const t = (await owner('POST', '/api/crm/c/tasks', { title: 'Weekly check-in', due: '2027-01-04', repeat: 'weekly', accountId: acc.id })).data.record;
  await owner('POST', `/api/crm/tasks/${t.id}/complete`, {});
  const tasks = (await owner('GET', '/api/crm/data')).data.data.tasks.filter((x) => x.title === 'Weekly check-in');
  assert.deepEqual(tasks.map((x) => [x.status, x.due]).sort(), [['done', '2027-01-04'], ['open', '2027-01-11']]);
  // CSV import with duplicate skipped
  const csv = 'Company,First Name,Last Name,Email,Phone,Address,City,Neighborhood\nWesthaven Dental,Dup,Person,dana@example.com,,,Franklin,\nGreen Hills Realty,Sam,Lee,sam@ghr.example,615-555-0111,12 Hill Rd,Nashville,Green Hills\n';
  const prev = (await owner('POST', '/api/crm/import', { csv })).data;
  assert.equal(prev.total, 2);
  assert.equal(prev.duplicates, 1);
  const done = (await owner('POST', '/api/crm/import', { csv, commit: true })).data;
  assert.deepEqual(done, { created: 1, skipped: 1 });
  const exp = await owner('GET', '/api/crm/export/contacts.csv');
  assert.match(Buffer.from(exp.data).toString(), /sam@ghr\.example/);
});

let luken;
test('proposal: blockers, finalize locks the version, customer link works', async () => {
  const { data } = (await owner('GET', '/api/crm/data')).data;
  const [a, b] = data.proposals.filter((p) => p.title.startsWith('Seasonal') || p.title.startsWith('Commercial Handyman'));
  luken = { a, b, dealId: a.dealId };
  // cannot finalize with blanks
  const blocked = await owner('POST', `/api/crm/proposals/${a.id}/finalize`);
  assert.equal(blocked.status, 422);
  assert.ok(blocked.data.blockers.includes('Recipient email address'));
  // fill in (test values only)
  const d = structuredClone(a.versions[0].data);
  d.recipient = { name: 'Test Recipient', email: 'recipient@example.com', title: 'Operations' };
  d.property.address = '1 Test Plaza';
  d.validUntil = '2099-01-31';
  Object.assign(d.programs[0], { startDate: '2027-03-01', endDate: '2027-10-31' });
  [6500, 9000, 12000, 45000].forEach((c, i) => { d.programs[0].lineItems[i].unitCents = c; });
  d.programs[0].lineItems[0].cost = { laborCents: 3000 };
  const saved = (await owner('PUT', `/api/crm/proposals/${a.id}/draft`, { data: d })).data;
  assert.deepEqual(saved.blockers, []);
  assert.equal(saved.record.versions[0].data.programs[0].lineItems[0].unitCents, 6500);
  const draftPdf = await owner('GET', `/api/crm/proposals/${a.id}/pdf`);
  assert.equal(draftPdf.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(draftPdf.data.slice(0, 5)).toString(), '%PDF-');
  const fin = (await owner('POST', `/api/crm/proposals/${a.id}/finalize`)).data.record;
  assert.equal(fin.status, 'ready');
  assert.ok(fin.versions[0].lockedAt && fin.versions[0].sha256);
  assert.equal((await owner('PUT', `/api/crm/proposals/${a.id}/draft`, { data: d })).status, 409, 'locked version cannot be edited');
  luken.token = fin.link.token;
  // public page data hides internal figures
  const pub = await client()('GET', `/api/p/${luken.token}`);
  assert.equal(pub.status, 200);
  const s = JSON.stringify(pub.data);
  assert.ok(!/cost|internalNote|grossProfit|margin|recipient@example\.com/.test(s), 'no internal data or email in public payload');
  assert.equal(pub.data.proposal.monthly, 60688);
  assert.equal(pub.data.proposal.contractValue, 485500);
  assert.equal(pub.data.status.canSign, true);
  // views: scanners ignored, real view moves the deal to Proposal Viewed
  await client(undefined, 'Mozilla/5.0 (compatible; Proofpoint URL Defense)')('POST', `/api/p/${luken.token}/view`, { visibleMs: 5000 });
  let after = (await owner('GET', '/api/crm/data')).data.data;
  assert.equal(after.proposals.find((p) => p.id === a.id).views.length, 0);
  await client()('POST', `/api/p/${luken.token}/view`, { visibleMs: 5000 });
  after = (await owner('GET', '/api/crm/data')).data.data;
  assert.equal(after.proposals.find((p) => p.id === a.id).views.length, 1);
  assert.equal(after.deals.find((x) => x.id === a.dealId).stageId, 'proposal_viewed');
  // public PDF is the locked one
  const pdf = await client()('GET', `/api/p/${luken.token}/pdf`);
  assert.equal(crypto.createHash('sha256').update(pdf.data).digest('hex'), fin.versions[0].sha256);
  assert.equal((await client()('GET', '/api/p/not-a-real-token')).status, 404);
});

test('email preview, then sending is queued once with idempotency', async () => {
  const prev = (await owner('POST', `/api/crm/proposals/${luken.a.id}/email`, { preview: true, message: 'Looking forward to it.' })).data;
  assert.equal(prev.to, 'recipient@example.com');
  assert.match(prev.html, /Review your proposal/);
  assert.equal(fake.emails.length, 0, 'preview does not send');
  assert.equal((await owner('POST', `/api/crm/proposals/${luken.a.id}/email`, { message: 'x' })).status, 400, 'requires confirmation');
  fake.failResend = 1; // first attempt fails, retried later
  const sent = (await owner('POST', `/api/crm/proposals/${luken.a.id}/email`, { message: 'Looking forward to it.', confirm: true })).data;
  assert.equal(sent.email.status, 'retrying');
  // force the retry now
  await owner('POST', `/api/crm/emails/${sent.email.id}/retry`);
  assert.equal(fake.emails.length, 1);
  assert.deepEqual(fake.emails[0].to, ['recipient@example.com']);
});

test('signing: recipient verification, real-shaped DocuSign envelope, webhook security, idempotent completion', async () => {
  const visitor = client();
  const t = luken.token;
  assert.equal((await visitor('POST', `/api/p/${t}/verify`, { email: 'someone@else.com' })).status, 403);
  const v = (await visitor('POST', `/api/p/${t}/verify`, { email: 'Recipient@Example.com' })).data;
  assert.equal(v.needCode, true);
  const codeMail = fake.emails.at(-1);
  const code = codeMail.text.match(/\d{6}/)[0];
  assert.equal((await visitor('POST', `/api/p/${t}/verify-code`, { code: '000000' === code ? '111111' : '000000' })).status, 403);
  const { ticket } = (await visitor('POST', `/api/p/${t}/verify-code`, { code })).data;
  assert.ok(ticket);
  assert.equal((await visitor('POST', `/api/p/${t}/sign`, { ticket: 'forged' })).status, 401);
  const s1 = await visitor('POST', `/api/p/${t}/sign`, { ticket });
  assert.equal(s1.status, 200);
  assert.match(s1.data.url, /^https:\/\/demo\.docusign\.net\/Signing\//);
  const env1 = [...fake.envelopes.values()][0];
  assert.equal(env1.body.documents[0].fileExtension, 'pdf');
  assert.equal(env1.body.recipients.signers[0].email, 'recipient@example.com');
  assert.ok(env1.body.recipients.signers[0].tabs.signHereTabs[0].anchorString);
  assert.equal(env1.body.eventNotification.includeHMAC, 'true');
  // the PDF in the envelope is byte-for-byte the locked PDF
  const lockedPdf = (await client()('GET', `/api/p/${t}/pdf`)).data;
  assert.equal(env1.body.documents[0].documentBase64, Buffer.from(lockedPdf).toString('base64'));
  // a second click gets a fresh URL for the same envelope
  const s2 = await visitor('POST', `/api/p/${t}/sign`, { ticket });
  assert.equal(fake.envelopes.size, 1);
  assert.notEqual(s2.data.url, s1.data.url);
  let data = (await owner('GET', '/api/crm/data')).data.data;
  assert.equal(data.deals.find((x) => x.id === luken.dealId).stageId, 'awaiting_signature');

  // the browser coming back is NOT proof of signing
  const check = (await visitor('POST', `/api/p/${t}/check`)).data;
  assert.equal(check.state, 'awaiting_signature');

  // DocuSign completes the envelope
  const eid = [...fake.envelopes.keys()][0];
  Object.assign(fake.envelopes.get(eid), { status: 'completed', signedAt: '2027-02-01T15:00:00Z' });
  fake.envelopes.get(eid).signer.status = 'completed';
  const msg = JSON.stringify({ event: 'envelope-completed', generatedDateTime: '2027-02-01T15:00:05Z', data: { accountId: 'acct-1', envelopeId: eid } });
  const anon = client();
  assert.equal((await anon('POST', '/api/docusign/connect', msg, { raw: true, headers: { 'content-type': 'application/json' } })).status, 401, 'unsigned webhook rejected');
  assert.equal((await anon('POST', '/api/docusign/connect', msg, { raw: true, headers: { 'content-type': 'application/json', 'x-docusign-signature-1': signConnect(msg + ' ') } })).status, 401, 'wrong signature rejected');
  const before = fake.emails.length;
  const ok = await anon('POST', '/api/docusign/connect', msg, { raw: true, headers: { 'content-type': 'application/json', 'x-docusign-signature-1': signConnect(msg) } });
  assert.equal(ok.status, 200);
  const dupe = await anon('POST', '/api/docusign/connect', msg, { raw: true, headers: { 'content-type': 'application/json', 'x-docusign-signature-1': signConnect(msg) } });
  assert.equal(dupe.data.duplicate, true);
  // a retry with a new timestamp is also harmless
  const msg2 = msg.replace('15:00:05Z', '15:10:05Z');
  assert.equal((await anon('POST', '/api/docusign/connect', msg2, { raw: true, headers: { 'content-type': 'application/json', 'x-docusign-signature-1': signConnect(msg2) } })).status, 200);
  const newMail = fake.emails.slice(before);
  assert.equal(newMail.filter((m) => /New Contract Signed — Luken Wealth \| Curb Appeal/.test(m.subject)).length, 1, 'owner emailed exactly once');
  assert.deepEqual(newMail.find((m) => /New Contract Signed/.test(m.subject)).to, ['paul@curbappealfranklin.com']);
  assert.equal(newMail.filter((m) => /Thank you for choosing/.test(m.subject)).length, 1, 'customer emailed exactly once');
  assert.ok(newMail.find((m) => /New Contract Signed/.test(m.subject)).attachments?.[0]?.content, 'executed agreement attached');

  data = (await owner('GET', '/api/crm/data')).data.data;
  const pa = data.proposals.find((x) => x.id === luken.a.id);
  assert.equal(pa.status, 'signed');
  assert.equal(pa.signature.method, 'docusign');
  // Proposal B is still unsigned, so the deal is NOT closed won yet
  assert.equal(data.deals.find((x) => x.id === luken.dealId).stageId, 'awaiting_signature');
  assert.equal(data.accounts.find((x) => x.id === pa.accountId).lifecycle, 'customer');
  const agr = data.agreements.filter((x) => x.proposalId === pa.id);
  assert.equal(agr.length, 1);
  assert.equal(agr[0].monthlyCents, 60688);
  assert.equal(agr[0].months, 8);
  // signed copy is available to the customer and the owner
  assert.equal((await client()('GET', `/api/p/${t}/pdf?signed=1`)).status, 200);
  assert.equal((await owner('GET', `/api/crm/proposals/${pa.id}/pdf?doc=certificate`)).status, 200);
});

test('manual DocuSign workflow closes the deal once every required agreement is signed', async () => {
  const b = luken.b;
  const d = structuredClone(b.versions[0].data);
  d.recipient = { name: 'Test Recipient', email: 'recipient@example.com', title: 'Operations' };
  d.property.address = '1 Test Plaza';
  d.validUntil = '2099-01-31';
  Object.assign(d.programs[0], { months: 12, startDate: '2027-01-01', endDate: '2027-12-31' });
  d.programs[0].lineItems[0].unitCents = 50000;
  d.programs[0].handyman = { ...d.programs[0].handyman, hourlyCents: 7500, includedHours: 400 };
  await owner('PUT', `/api/crm/proposals/${b.id}/draft`, { data: d });
  await owner('POST', `/api/crm/proposals/${b.id}/finalize`);
  assert.equal((await owner('POST', `/api/crm/proposals/${b.id}/manual-signed`, { pdfBase64: Buffer.from('not a pdf').toString('base64'), confirm: true })).status, 400);
  const pdf = Buffer.from('%PDF-1.7 manually signed'.padEnd(900, ' '));
  const r = await owner('POST', `/api/crm/proposals/${b.id}/manual-signed`, { pdfBase64: pdf.toString('base64'), confirm: true, signerName: 'Test Recipient', signedAt: '2027-02-03' });
  assert.equal(r.status, 200);
  const data = (await owner('GET', '/api/crm/data')).data.data;
  assert.equal(data.proposals.find((x) => x.id === b.id).signature.method, 'manual');
  const deal = data.deals.find((x) => x.id === luken.dealId);
  assert.equal(deal.stageId, 'closed_won');
  assert.equal(deal.monthlyCents, 60688 + 50000);
  assert.ok(deal.stageHistory.some((h) => h.stageId === 'closed_won'));
});

test('revising a sent proposal voids its envelope; revoked and expired links stop working', async () => {
  // new proposal for another customer
  const acc = (await owner('POST', '/api/crm/c/accounts', { name: 'Revision Test Co', kind: 'commercial' })).data.record;
  const p = (await owner('POST', '/api/crm/proposals', { accountId: acc.id, kind: 'one_time', title: 'Spring cleanup' })).data.record;
  const d = structuredClone(p.versions[0].data);
  d.recipient = { name: 'R Test', email: 'r@example.com', title: '' };
  d.property.address = '9 Test Ln';
  d.programs[0].lineItems = [{ name: 'Spring cleanup', frequency: 'once', qty: 100, unitCents: 60000, billing: 'one_time' }];
  await owner('PUT', `/api/crm/proposals/${p.id}/draft`, { data: d });
  const fin = (await owner('POST', `/api/crm/proposals/${p.id}/finalize`)).data.record;
  const token = fin.link.token;
  const visitor = client();
  await visitor('POST', `/api/p/${token}/verify`, { email: 'r@example.com' });
  const code = fake.emails.at(-1).text.match(/\d{6}/)[0];
  const { ticket } = (await visitor('POST', `/api/p/${token}/verify-code`, { code })).data;
  await visitor('POST', `/api/p/${token}/sign`, { ticket });
  const eid = [...fake.envelopes.keys()].at(-1);
  const rev = (await owner('POST', `/api/crm/proposals/${p.id}/revise`, { reason: 'Scope change' })).data;
  assert.equal(fake.envelopes.get(eid).status, 'voided');
  assert.equal(rev.record.currentVersion, 2);
  assert.equal(rev.record.versions[0].status, 'superseded');
  const pub = (await client()('GET', `/api/p/${token}`)).data;
  assert.equal(pub.status.state, 'revising');
  assert.equal(pub.status.canSign, false);
  assert.equal((await visitor('POST', `/api/p/${token}/sign`, { ticket })).status, 409);
  // revoke
  d.validUntil = '2099-01-01';
  await owner('PUT', `/api/crm/proposals/${p.id}/draft`, { data: d });
  await owner('POST', `/api/crm/proposals/${p.id}/finalize`);
  await owner('POST', `/api/crm/proposals/${p.id}/link`, { action: 'revoke' });
  assert.equal((await client()('GET', `/api/p/${token}`)).status, 410);
  const fresh = (await owner('POST', `/api/crm/proposals/${p.id}/link`, { action: 'new' })).data.record.link.token;
  assert.equal((await client()('GET', `/api/p/${fresh}`)).status, 200);
});

test('two-factor sign-in with an authenticator code', async () => {
  const s = client('203.0.113.50');
  await s('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' });
  const { secret } = (await s('POST', '/api/crm/security/2fa/begin')).data;
  const step = Math.floor(Date.now() / 30000);
  assert.equal((await s('POST', '/api/crm/security/2fa/enable', { code: '000000' === totpAt(secret, step) ? '111111' : '000000' })).status, 400);
  assert.equal((await s('POST', '/api/crm/security/2fa/enable', { code: totpAt(secret, step) })).status, 200);
  // enabling 2FA ends existing sessions
  assert.equal((await s('GET', '/api/crm/data')).status, 401);
  const fresh = client('203.0.113.51');
  const first = (await fresh('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' })).data;
  assert.equal(first.needs2fa, true);
  assert.equal((await fresh('GET', '/api/crm/data')).status, 401, 'password alone is not enough');
  assert.equal((await fresh('POST', '/api/auth/2fa', { ticket: first.ticket, code: totpAt(secret, step) })).status, 401, 'a used code cannot be replayed');
  assert.equal((await fresh('POST', '/api/auth/2fa', { ticket: first.ticket, code: totpAt(secret, step + 1) })).status, 200);
  assert.equal((await fresh('GET', '/api/crm/data')).status, 200);
});
