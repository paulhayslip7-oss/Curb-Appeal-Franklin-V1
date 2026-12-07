// Expenses: records, totals, receipts, reading a receipt with Claude, export.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { RECEIPT_SCHEMA } from '../src/crm/voice.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-exp-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

let lastRequest = null;
const reading = { date: '2026-12-07', vendor: 'MOO', description: 'Business cards, 100', category: 'advertising', paymentMethod: 'card', paidWith: 'Visa 0956', reference: '0936790482', subtotalCents: 5400, shippingCents: 750, taxCents: 600, totalCents: 6750 };
const fakeClaude = { beta: { messages: { create: async (req) => { lastRequest = req; return { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(reading) }] }; } } } };
const app = createApp(await ownerAlreadySetUp(fileStore(dir)), { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 's' }, { voiceClient: fakeClaude });

let cookie = '';
async function call(method, url, body) {
  const headers = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '198.51.100.41' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await app(new Request(`http://site.test${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const type = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(400, 32), Buffer.from('\n%%EOF')]);

test('expenses: totals, validation, receipts, export, delete', async () => {
  assert.equal((await call('GET', '/api/crm/data')).status, 401);
  await call('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' });
  assert.deepEqual((await call('GET', '/api/crm/data')).data.data.expenses, [], 'the migration adds an empty expenses table');

  // required fields
  assert.equal((await call('POST', '/api/crm/c/expenses', { date: '2026-12-07', vendor: 'MOO' })).status, 400);
  assert.equal((await call('POST', '/api/crm/c/expenses', { vendor: 'MOO', totalCents: 100 })).status, 400);

  // total is worked out from the lines when left blank
  const c = await call('POST', '/api/crm/c/expenses', { date: '2026-12-07', vendor: 'MOO', description: 'Business cards', category: 'advertising', subtotalCents: '54.00', shippingCents: '7.50', taxCents: '6.00', totalCents: null, reference: '0936790482', category2: 'x' });
  assert.equal(c.status, 201);
  const e = c.data.record;
  assert.equal(e.totalCents, 6750);
  assert.equal(e.receipt, null);
  assert.match(e.id, /^exp_[a-f0-9]{16}$/);
  // an unknown category falls back to Other
  const o = await call('POST', '/api/crm/c/expenses', { date: '2026-11-02', vendor: 'Shell', category: 'yachts', totalCents: 4210 });
  assert.equal(o.data.record.category, 'other');

  // receipts: only real PDFs and photos
  assert.equal((await call('POST', `/api/crm/expenses/${e.id}/receipt`, { base64: Buffer.alloc(300, 65).toString('base64'), name: 'x.pdf' })).status, 400);
  const up = await call('POST', `/api/crm/expenses/${e.id}/receipt`, { base64: pdf.toString('base64'), name: 'moo-invoice.pdf' });
  assert.equal(up.status, 201);
  assert.equal(up.data.record.receipt.type, 'application/pdf');
  const got = await call('GET', `/api/crm/expenses/${e.id}/receipt`);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'application/pdf');
  assert.ok(got.data.equals(pdf));

  // reading a receipt with Claude: fields come back, nothing is saved
  const before = (await call('GET', '/api/crm/data')).data.data.expenses.length;
  const rr = await call('POST', '/api/crm/expenses/read-receipt', { base64: pdf.toString('base64') });
  assert.equal(rr.status, 200);
  assert.deepEqual(rr.data.fields, reading);
  assert.equal(lastRequest.messages[0].content[0].type, 'document');
  assert.equal(lastRequest.messages[0].content[0].source.media_type, 'application/pdf');
  assert.deepEqual(lastRequest.output_config.format.schema, RECEIPT_SCHEMA);
  assert.equal((await call('GET', '/api/crm/data')).data.data.expenses.length, before);

  // edit: clearing the total recomputes it
  const p = await call('PATCH', `/api/crm/c/expenses/${e.id}`, { taxCents: 500, totalCents: null });
  assert.equal(p.data.record.totalCents, 6650);

  // CSV export
  const csv = (await call('GET', '/api/crm/export/expenses.csv')).data.toString();
  assert.match(csv, /date,vendor,description,category/);
  assert.match(csv, /2026-12-07,MOO,Business cards,Advertising & marketing,card,,0936790482,54\.00,7\.50,5\.00,66\.50,yes/);
  assert.ok(csv.indexOf('2026-11-02') < csv.indexOf('2026-12-07'), 'oldest first');

  // delete removes the receipt too
  assert.equal((await call('DELETE', `/api/crm/c/expenses/${e.id}`)).status, 200);
  assert.equal((await call('GET', `/api/crm/expenses/${e.id}/receipt`)).status, 404);
  assert.equal(fs.existsSync(path.join(dir, 'crm-files', 'receipts', e.id)), false);
});
