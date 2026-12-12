// Simple one-page quotes: dates, visit frequency, scope of work and per-visit
// price only. No contract value, terms or signature page.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { simpleProgram, sendBlockers } from '../public/js/proposal-calc.js';
import { renderProposalPdf } from '../src/crm/pdf.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-sq-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const store = await ownerAlreadySetUp(fileStore(dir));
const app = createApp(store, { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 'test-session-secret', SITE_URL: 'https://site.test' });
let cookie = '';
const call = async (method, url, body) => {
  const h = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Mozilla/5.0 test' };
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await app(new Request(`http://site.test${url}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }));
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const type = res.headers.get('content-type') || '';
  return { status: res.status, data: type.includes('json') ? await res.json() : null, bytes: type.includes('pdf') ? new Uint8Array(await res.arrayBuffer()) : null };
};

const lines = [
  { name: 'Mowing', description: 'Front and back lawns', frequency: 'weekly', unitCents: 4500, qty: 100, autoQty: true, billing: 'recurring' },
  { name: 'Edging', description: 'Driveway, walks and curb', frequency: 'weekly', billing: 'included' },
  { name: 'Blowing', description: 'Clippings off hard surfaces', frequency: 'weekly', billing: 'included' },
  { name: 'Aeration', frequency: 'once', unitCents: 9900, qty: 100, billing: 'optional' },
];

test('per-visit price, frequency and scope come from the lines', () => {
  const g = simpleProgram({ name: 'Lawn', kind: 'seasonal', startDate: '2027-03-01', endDate: '2027-11-15', lineItems: lines });
  assert.equal(g.frequency, 'Weekly');
  assert.deepEqual(g.prices, [{ label: 'Per visit', detail: '', cents: 4500 }]);
  assert.deepEqual(g.scope.map((i) => i.name), ['Mowing', 'Edging', 'Blowing'], 'optional lines are left off');
  // several weekly lines add up to one visit price; a percent discount comes off it
  const two = simpleProgram({ kind: 'seasonal', discount: { type: 'percent', bps: 1000 }, lineItems: [lines[0], { ...lines[1], billing: 'recurring', unitCents: 1500, qty: 100 }] });
  assert.equal(two.prices[0].cents, 5400);
  // an email address is only required on full proposals
  const d = { format: 'simple', recipient: { name: 'Chris Gammill', email: '' }, property: { address: '1 Main St' }, validUntil: '2099-01-01', programs: [{ name: 'Lawn', kind: 'seasonal', startDate: '2027-03-01', endDate: '2027-11-15', lineItems: lines }] };
  assert.deepEqual(sendBlockers(d), []);
  assert.deepEqual(sendBlockers({ ...d, format: 'full' }), ['Recipient email address']);
});

test('the PDF is one page, even with a long summary and scope', async () => {
  const many = Array.from({ length: 16 }, (_, i) => ({ name: `Task ${i + 1}`, description: 'A longer description that wraps onto a second line of the quote to make the scope run long.', frequency: 'weekly', billing: 'included' }));
  const data = { format: 'simple', title: 'Lawn Care Quote', intro: 'Thanks for having me out. '.repeat(60), recipient: { name: 'Chris Gammill' }, company: {}, property: { address: '1 Main St', city: 'Franklin', state: 'TN' }, validUntil: '2099-01-01',
    programs: [{ name: 'Lawn', kind: 'seasonal', startDate: '2027-03-01', endDate: '2027-11-15', lineItems: [...lines, ...many] }] };
  const pdf = await renderProposalPdf({ proposal: { number: 'CA-1' }, version: { n: 1, data, createdAt: '2026-12-12T12:00:00Z' }, business: { name: 'Curb Appeal Franklin', phone: '(615) 945-1614' } });
  assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
});

test('simple quote end to end: create, finalize, customer page, no signing, Confirmed without a signature', async () => {
  assert.equal((await call('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' })).status, 200);
  const made = await call('POST', '/api/crm/proposals', { newAccount: { name: 'Chris Gammill', kind: 'residential' }, kind: 'seasonal', format: 'simple' });
  assert.equal(made.status, 201);
  const p = made.data.record;
  const v = structuredClone(p.versions[0].data);
  assert.equal(v.format, 'simple');
  assert.equal(v.title, 'Service Quote');
  Object.assign(v, { footer: 'Call or text Paul at (615) 945-1614.', intro: 'Weekly mowing to keep the lawn sharp all season.', recipient: { name: 'Chris Gammill', email: '', title: '' }, property: { address: '412 Dunbar Rd', city: 'Franklin', state: 'TN', zip: '37064' } });
  Object.assign(v.programs[0], { startDate: '2027-03-01', endDate: '2027-11-15', lineItems: lines });
  const saved = await call('PUT', `/api/crm/proposals/${p.id}/draft`, { data: v });
  assert.deepEqual(saved.data.blockers, [], 'no email needed for a simple quote');
  const fin = await call('POST', `/api/crm/proposals/${p.id}/finalize`);
  assert.equal(fin.status, 200);
  const rec = fin.data.record;

  const pdf = await call('GET', `/api/crm/proposals/${p.id}/pdf?version=1&download=1`);
  assert.equal((await PDFDocument.load(pdf.bytes)).getPageCount(), 1);

  const pub = await call('GET', `/api/p/${rec.link.token}`);
  assert.equal(pub.status, 200);
  const q = pub.data.proposal;
  assert.equal(q.format, 'simple');
  assert.equal(q.intro, 'Weekly mowing to keep the lawn sharp all season.');
  assert.equal(q.footer, 'Call or text Paul at (615) 945-1614.');
  assert.equal(q.programs[0].frequency, 'Weekly');
  assert.equal(q.programs[0].startDate, '2027-03-01');
  assert.equal(q.programs[0].prices[0].cents, 4500);
  for (const k of ['contractValue', 'monthly', 'terms', 'paymentTerms', 'exclusions', 'weather']) assert.equal(q[k], undefined, `${k} is not sent`);
  assert.equal(pub.data.status.canSign, false);
  assert.equal((await call('POST', `/api/p/${rec.link.token}/verify`, { email: 'x@example.com' })).status, 409);
  assert.equal((await call('POST', `/api/crm/proposals/${p.id}/docusign`)).status, 409);
  assert.equal((await call('POST', `/api/crm/proposals/${p.id}/email`, { confirm: true })).status, 409, 'no email address on file');

  // the customer says yes on the phone: Confirmed goes through without a signature prompt
  const moved = await call('POST', `/api/crm/deals/${rec.dealId}/stage`, { stageId: 'confirmed' });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
});

test('new quotes default to the full proposal unless simple is chosen', async () => {
  const made = await call('POST', '/api/crm/proposals', { newAccount: { name: 'Big Office Park', kind: 'commercial' }, kind: 'seasonal' });
  assert.equal(made.data.record.versions[0].data.format, 'full');
  assert.equal(made.data.record.versions[0].data.title, 'Property Maintenance Proposal');
});
