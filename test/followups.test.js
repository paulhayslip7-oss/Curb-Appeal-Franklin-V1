// Estimate workflow: Prospect → Verbal Yes → Confirmed / No, the "Sent to
// customer" checkbox, automatic follow-ups, required lost reason, the daily
// follow-up email, and migration of deals from the old 14-stage pipeline.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { initialData } from '../src/crm/seed.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-fu-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const sent = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  if (new URL(url).host === 'api.resend.com') {
    sent.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({ id: `email_${sent.length}` }), { headers: { 'content-type': 'application/json' } });
  }
  return realFetch(url, opts);
};
test.after(() => { globalThis.fetch = realFetch; });

// Start from a database saved by the old pipeline (schema 2, old stage ids).
const store = await ownerAlreadySetUp(fileStore(dir));
const old = initialData();
old.schema = 2;
old.stages = [['identified', 'open', 0], ['proposal_sent', 'open', 1], ['awaiting_signature', 'open', 2], ['closed_won', 'won', 3], ['closed_lost', 'lost', 4], ['stage_custom', 'won', 5]]
  .map(([id, kind, order]) => ({ id, name: id, description: '', kind, probability: 0, order, system: !id.startsWith('stage_') }));
const base = old.deals[0];
old.deals = [
  { ...base, id: 'deal_a', stageId: 'proposal_sent', stageHistory: [] },
  { ...base, id: 'deal_b', stageId: 'awaiting_signature', stageHistory: [] },
  { ...base, id: 'deal_c', stageId: 'closed_won', stageHistory: [] },
  { ...base, id: 'deal_d', stageId: 'closed_lost', stageHistory: [] },
  { ...base, id: 'deal_e', stageId: 'stage_custom', stageHistory: [] },
];
old.proposals.forEach((p) => { p.dealId = 'deal_a'; });
await store.set('crm/db', old);

const env = {
  ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 'test-session-secret',
  RESEND_API_KEY: 're_test', EMAIL_FROM: 'Curb Appeal <paul@curbappealfranklin.com>', SITE_URL: 'https://site.test',
};
const app = createApp(store, env);
let cookie = '';
const owner = async (method, url, body) => {
  const h = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Mozilla/5.0 test' };
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await app(new Request(`http://site.test${url}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }));
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : null };
};
const data = async () => (await owner('GET', '/api/crm/data')).data.data;
const ctDate = (days = 0) => new Date(Date.now() + days * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

test('old pipeline deals move to Prospect / Verbal Yes / Confirmed / No', async () => {
  assert.equal((await owner('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' })).status, 200);
  const d = await data();
  assert.deepEqual(d.stages.map((s) => s.id), ['prospect', 'verbal_yes', 'confirmed', 'lost']);
  const at = (id) => d.deals.find((x) => x.id === id).stageId;
  assert.deepEqual(['deal_a', 'deal_b', 'deal_c', 'deal_d', 'deal_e'].map(at), ['prospect', 'verbal_yes', 'confirmed', 'lost', 'confirmed']);
  assert.equal(d.deals.find((x) => x.id === 'deal_b').stageHistory.at(-1).from, 'awaiting_signature');
});

test('"Sent to customer" logs the time and sets a follow-up; unchecking clears it', async () => {
  let d = await data();
  const p = d.proposals[0];
  // finalize with test values
  const v = structuredClone(p.versions[0].data);
  v.recipient = { name: 'Test Recipient', email: 'recipient@example.com', title: '' };
  v.property.address = '1 Test Plaza';
  v.validUntil = '2099-01-31';
  Object.assign(v.programs[0], { startDate: '2027-03-01', endDate: '2027-10-31' });
  v.programs[0].lineItems.forEach((it) => { it.unitCents = 5000; });
  assert.deepEqual((await owner('PUT', `/api/crm/proposals/${p.id}/draft`, { data: v })).data.blockers, []);
  assert.equal((await owner('POST', `/api/crm/proposals/${p.id}/mark-sent`)).status, 409, 'must finalize first');
  await owner('POST', `/api/crm/proposals/${p.id}/finalize`);
  const before = Date.now();
  const r = (await owner('POST', `/api/crm/proposals/${p.id}/mark-sent`)).data.record;
  assert.equal(r.status, 'sent');
  assert.ok(Date.parse(r.sentAt) >= before - 1000);
  d = await data();
  let tasks = d.tasks.filter((t) => t.dealId === 'deal_a' && t.auto && t.status === 'open');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].due, ctDate(3));
  assert.equal(d.deals.find((x) => x.id === 'deal_a').nextFollowUp, ctDate(3));
  // unchecking removes the reminder
  const u = (await owner('POST', `/api/crm/proposals/${p.id}/unmark-sent`)).data.record;
  assert.equal(u.sentAt, null);
  assert.equal(u.status, 'ready');
  d = await data();
  assert.equal(d.tasks.filter((t) => t.dealId === 'deal_a' && t.auto && t.status === 'open').length, 0);
  assert.equal(d.deals.find((x) => x.id === 'deal_a').nextFollowUp, null);
  // check again for the next tests
  await owner('POST', `/api/crm/proposals/${p.id}/mark-sent`);
});

test('Verbal Yes replaces the estimate follow-up; No requires a reason and clears follow-ups', async () => {
  await owner('POST', '/api/crm/deals/deal_a/stage', { stageId: 'verbal_yes' });
  let d = await data();
  let open = d.tasks.filter((t) => t.dealId === 'deal_a' && t.auto && t.status === 'open');
  assert.equal(open.length, 1);
  assert.equal(open[0].followUp, 'verbal_yes');
  assert.equal(open[0].due, ctDate(2));

  const noReason = await owner('POST', '/api/crm/deals/deal_a/stage', { stageId: 'lost' });
  assert.equal(noReason.status, 400);
  assert.equal((await owner('POST', '/api/crm/deals/deal_a/stage', { stageId: 'lost', lostReasonCode: 'made_up' })).status, 400);
  const ok = (await owner('POST', '/api/crm/deals/deal_a/stage', { stageId: 'lost', lostReasonCode: 'price', lostReason: 'Found someone $20 cheaper' })).data.record;
  assert.equal(ok.stageId, 'lost');
  assert.equal(ok.lostReasonCode, 'price');
  assert.equal(ok.lostReason, 'Found someone $20 cheaper');
  assert.equal(ok.nextFollowUp, null);
  d = await data();
  assert.equal(d.tasks.filter((t) => t.dealId === 'deal_a' && t.auto && t.status === 'open').length, 0);

  // back to Prospect clears the reason
  const back = (await owner('POST', '/api/crm/deals/deal_a/stage', { stageId: 'prospect' })).data.record;
  assert.equal(back.lostReasonCode, '');
});

test('Confirmed sets a "schedule first service" follow-up; snooze and done update the deal; no email is sent', async () => {
  await owner('POST', '/api/crm/deals/deal_b/stage', { stageId: 'confirmed', confirmUnsigned: true });
  let d = await data();
  const t = d.tasks.find((x) => x.dealId === 'deal_b' && x.auto && x.status === 'open');
  assert.match(t.title, /schedule first service/i);
  assert.equal(t.due, ctDate(3));
  const sn = (await owner('POST', `/api/crm/tasks/${t.id}/snooze`, { days: 2 })).data.record;
  assert.equal(sn.due, ctDate(5));
  assert.equal((await data()).deals.find((x) => x.id === 'deal_b').nextFollowUp, ctDate(5));
  assert.equal((await owner('POST', `/api/crm/tasks/${t.id}/snooze`, { days: 0 })).status, 400);
  await owner('POST', `/api/crm/tasks/${t.id}/complete`, {});
  assert.equal((await data()).deals.find((x) => x.id === 'deal_b').nextFollowUp, null);
  // follow-ups due today never trigger an email
  await app.crm.db.transact((x) => { for (const k of x.tasks) if (k.auto && k.status === 'open') k.due = ctDate(-1); });
  await app.crm.cron();
  assert.equal(sent.filter((e) => /follow-up/i.test(e.subject)).length, 0);
});
