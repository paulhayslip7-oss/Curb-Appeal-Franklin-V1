// Voice notes (with a stand-in for the Anthropic client) and invoices.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { PLAN_SCHEMA } from '../src/crm/voice.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-voice-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

let lastRequest = null;
let nextPlan = null;
const fakeClaude = { beta: { messages: { create: async (req) => { lastRequest = req; return { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 300 }, content: [{ type: 'text', text: JSON.stringify(nextPlan) }] }; } } } };
const app = createApp(await ownerAlreadySetUp(fileStore(dir)), { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 's' }, { voiceClient: fakeClaude });
const noAi = createApp(await ownerAlreadySetUp(fileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'curb-noai-')))), { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 's' });

function client(a = app) {
  let cookie = '';
  return async (method, url, body) => {
    const headers = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '198.51.100.40' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await a(new Request(`http://site.test${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
  };
}
const owner = client();
const blank = { match: 'none', accountId: '', newName: '', newKind: 'commercial', market: '' };
const noContact = { match: 'none', contactId: '', firstName: '', lastName: '', title: '', email: '', phone: '' };

test('voice notes: Claude request is well-formed, plan is validated, applied atomically', async () => {
  await owner('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' });
  assert.equal((await client()('POST', '/api/crm/voice/plan', { transcript: 'hello' })).status, 401);
  const { data } = (await owner('GET', '/api/crm/data')).data;
  const luken = data.accounts.find((a) => a.name === 'Luken Wealth');
  nextPlan = {
    summary: 'Walked the Luken Wealth property with the office manager.', organizedNote: '- Met Sam Ortiz (office manager) on site\n- Wants beds cleaned before the client event', activityType: 'in_person',
    account: { ...blank, match: 'existing', accountId: luken.id }, contact: { ...noContact, match: 'new', firstName: 'Sam', lastName: 'Ortiz', title: 'Office Manager', email: 'not-an-email' },
    property: { address: '', city: '', notes: 'Side gate code with front desk' }, tasks: [{ title: 'Send revised proposal', due: '2027-01-08', priority: 'high' }, { title: '', due: '', priority: 'normal' }],
    nextFollowUp: '2027-01-11', stageId: 'negotiation', estimatedMonthlyCents: 90000, servicesOfInterest: ['bed cleanup'], questions: [],
  };
  const r = await owner('POST', '/api/crm/voice/plan', { transcript: 'walked luken wealth with sam ortiz the office manager...', accountId: luken.id });
  assert.equal(r.status, 200);
  // the request sent to Claude
  assert.equal(lastRequest.model, 'claude-opus-5-5');
  assert.equal(lastRequest.output_config.format.type, 'json_schema');
  assert.deepEqual(lastRequest.output_config.format.schema, PLAN_SCHEMA);
  assert.equal(lastRequest.fallbacks, 'default');
  assert.ok(lastRequest.betas.includes('server-side-fallback-2026-07-01'));
  assert.ok(lastRequest.messages[0].content.includes(luken.id), 'customer list is given as context');
  assert.ok(!('temperature' in lastRequest) && !('thinking' in lastRequest));
  // apply
  const ap = await owner('POST', '/api/crm/voice/apply', { transcript: 'walked luken wealth...', plan: r.data.plan });
  assert.equal(ap.status, 201);
  assert.equal(ap.data.accountId, luken.id);
  assert.equal(ap.data.taskIds.length, 1, 'empty tasks dropped');
  const after = (await owner('GET', '/api/crm/data')).data.data;
  const act = after.activities.find((a) => a.id === ap.data.activityId);
  assert.equal(act.type, 'in_person');
  assert.equal(act.source, 'voice');
  assert.match(act.text, /Voice transcript:/);
  const sam = after.contacts.find((c) => c.firstName === 'Sam');
  assert.equal(sam.accountId, luken.id);
  assert.equal(sam.email, '', 'an invalid email is never stored');
  const deal = after.deals.find((d) => d.accountId === luken.id);
  assert.equal(deal.stageId, 'negotiation');
  assert.equal(deal.nextFollowUp, '2027-01-11');
  assert.ok(deal.services.includes('bed cleanup'));
});

test('voice notes: unknown ids from the model are rejected; new prospects get a deal', async () => {
  nextPlan = { summary: 'x', organizedNote: 'New lead: Green Hills Realty office, wants weekly mowing.', activityType: 'call', account: { ...blank, match: 'existing', accountId: 'acc_0000000000000000' }, contact: noContact, property: { address: '', city: '', notes: '' }, tasks: [], nextFollowUp: '', stageId: 'made_up_stage', estimatedMonthlyCents: null, servicesOfInterest: [], questions: [] };
  const r = (await owner('POST', '/api/crm/voice/plan', { transcript: 'call with green hills realty' })).data;
  assert.equal(r.plan.account.match, 'none');
  assert.equal(r.plan.stageId, '');
  assert.ok(r.plan.questions.length);
  const plan = { ...r.plan, account: { ...blank, match: 'new', newName: 'Green Hills Realty', newKind: 'commercial', market: 'Nashville' }, property: { address: '2100 Abbott Martin Rd', city: 'Nashville', notes: '' } };
  const ap = (await owner('POST', '/api/crm/voice/apply', { transcript: 'call with green hills realty', plan })).data;
  const d = (await owner('GET', '/api/crm/data')).data.data;
  const acc = d.accounts.find((a) => a.id === ap.accountId);
  assert.equal(acc.name, 'Green Hills Realty');
  assert.equal(acc.source, 'Voice note');
  assert.ok(d.deals.some((x) => x.accountId === acc.id));
  assert.ok(d.properties.some((x) => x.accountId === acc.id && x.address === '2100 Abbott Martin Rd'));
  // a forged existing id at apply time is refused
  assert.equal((await owner('POST', '/api/crm/voice/apply', { transcript: 'x', plan: { ...plan, account: { ...blank, match: 'existing', accountId: 'acc_ffffffffffffffff' } } })).status, 404);
});

test('voice notes without an API key: plan says not configured, plain notes still save', async () => {
  const o = client(noAi);
  await o('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' });
  assert.equal((await o('POST', '/api/crm/voice/plan', { transcript: 'something' })).status, 409);
  const ap = await o('POST', '/api/crm/voice/apply', { transcript: 'Remember to price mulch', plan: { activityType: 'note', organizedNote: 'Remember to price mulch', account: { match: 'none' }, contact: { match: 'none' }, property: {}, tasks: [] } });
  assert.equal(ap.status, 201);
  const d = (await o('GET', '/api/crm/data')).data.data;
  const act = d.activities.find((a) => a.id === ap.data.activityId);
  assert.equal(act.text, 'Remember to price mulch', 'no duplicated transcript');
});

test('invoices: default amount follows the payment schedule; paid invoices count as collected; PDF exports', async () => {
  // finalize + manually sign a small proposal to get an agreement
  const acc = (await owner('POST', '/api/crm/c/accounts', { name: 'Invoice Test Co', kind: 'commercial' })).data.record;
  const p = (await owner('POST', '/api/crm/proposals', { accountId: acc.id, kind: 'seasonal', title: 'Lawn program' })).data.record;
  const d = structuredClone(p.versions[0].data);
  Object.assign(d, { recipient: { name: 'R T', email: 'rt@example.com', title: '' }, property: { address: '1 Inv St', city: 'Franklin', state: 'TN', zip: '' }, validUntil: '2099-01-01' });
  Object.assign(d.programs[0], { months: 3, startDate: '2027-04-01', endDate: '2027-06-30', lineItems: [{ name: 'Mowing', frequency: 'monthly', qty: 300, unitCents: 33333, billing: 'recurring' }] });
  await owner('PUT', `/api/crm/proposals/${p.id}/draft`, { data: d });
  await owner('POST', `/api/crm/proposals/${p.id}/finalize`);
  await owner('POST', `/api/crm/proposals/${p.id}/manual-signed`, { pdfBase64: Buffer.from('%PDF-1.7 x'.padEnd(900, ' ')).toString('base64'), confirm: true });
  const agr = (await owner('GET', '/api/crm/data')).data.data.agreements.find((a) => a.proposalId === p.id);
  assert.equal(agr.totalCents, 99999);
  assert.equal(agr.monthlyCents, 33333);
  const june = (await owner('POST', '/api/crm/invoices', { agreementId: agr.id, period: '2027-06', issueDate: '2027-06-01', dueDate: '2027-06-15' })).data.record;
  assert.equal(june.totalCents, 33333, 'final month absorbs the odd cent: 99999 - 2*33333');
  assert.equal(june.status, 'draft');
  assert.match(june.number, /^INV-2027-\d{4}$/);
  assert.equal((await owner('POST', `/api/crm/invoices/${june.id}/status`, { status: 'paid' })).status, 200, 'paid straight from draft is allowed');
  const pdf = await owner('GET', `/api/crm/invoices/${june.id}/pdf?download=1`);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), /attachment/);
  assert.equal(Buffer.from(pdf.data.slice(0, 5)).toString(), '%PDF-');
  const after = (await owner('GET', '/api/crm/data')).data.data;
  assert.equal(after.agreements.find((a) => a.id === agr.id).payments.reduce((s, x) => s + x.cents, 0), 33333);
  assert.equal((await owner('POST', `/api/crm/invoices/${june.id}/status`, { status: 'void' })).status, 409, 'paid invoices cannot be voided');
  assert.equal((await client()('GET', `/api/crm/invoices/${june.id}/pdf`)).status, 401);
  // the finalized proposal exports as a download too
  const ex = await owner('GET', `/api/crm/proposals/${p.id}/pdf?version=1&download=1`);
  assert.match(ex.headers.get('content-disposition'), /attachment/);
});
