// Scratch notes: one note about several customers is sorted by AI (a stand-in
// client here), reviewed, then saved; notes can also be emailed in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { NOTES_SCHEMA } from '../src/crm/voice.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-notes-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

let lastRequest = null;
let nextResult = null;
let fail = false;
const fakeClaude = { beta: { messages: { create: async (req) => {
  lastRequest = req;
  if (fail) throw new Error('network down');
  return { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1200, output_tokens: 500 }, content: [{ type: 'text', text: JSON.stringify(nextResult) }] };
} } } };
const env = { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 's' };
const app = createApp(await ownerAlreadySetUp(fileStore(dir)), env, { voiceClient: fakeClaude });

function client() {
  let cookie = '';
  return async (method, url, body, { form = false } = {}) => {
    const headers = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '198.51.100.41' };
    if (body !== undefined && !form) headers['content-type'] = 'application/json';
    const res = await app(new Request(`http://site.test${url}`, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) }));
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : null };
  };
}
const owner = client();
const data = async () => (await owner('GET', '/api/crm/data')).data.data;
const none = { match: 'none', accountId: '', newName: '', newKind: 'residential', market: '' };
const noContact = { match: 'none', contactId: '', firstName: '', lastName: '', title: '', email: '', phone: '' };
const noProp = { address: '', city: '', notes: '' };
const upd = (x) => ({ summary: '', organizedNote: '', activityType: 'in_person', account: none, contact: noContact, property: noProp, tasks: [], nextFollowUp: '', stageId: '', estimatedMonthlyCents: null, servicesOfInterest: [], lostReasonCode: '', lostReason: '', questions: [], ...x });

let luken;
test('one note about several customers becomes one reviewed update per customer', async () => {
  assert.equal((await owner('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' })).status, 200);
  assert.equal((await client()('POST', '/api/crm/notes', { text: 'x' })).status, 401, 'private');
  luken = (await data()).accounts.find((a) => a.name === 'Luken Wealth');
  const text = 'luken said yes to the seasonal plan, start after jan 15. smith on lewisburg pike 615-555-0142 jen, half acre $180/mo weekly mow + mulch spring, call back fri. jones family went with a cheaper crew';
  const note = (await owner('POST', '/api/crm/notes', { text })).data.record;
  assert.equal(note.status, 'pending');
  nextResult = {
    questions: [],
    updates: [
      upd({ summary: 'Luken Wealth said yes to the seasonal plan.', organizedNote: '- Yes to the seasonal plan\n- Start after Jan 15', activityType: 'note', account: { ...none, match: 'existing', accountId: luken.id }, stageId: 'verbal_yes', nextFollowUp: '2027-01-15' }),
      upd({ summary: 'Estimated the Smith lawn.', organizedNote: '- Half acre\n- Weekly mow, spring mulch', account: { ...none, match: 'new', newName: 'Smith Residence', market: 'Franklin' }, contact: { ...noContact, match: 'new', firstName: 'Jen', lastName: 'Smith', phone: '615-555-0142', email: 'jen@not real' }, property: { address: '123 Lewisburg Pike', city: 'Franklin', notes: 'Half acre' }, tasks: [{ title: 'Call Jen back', due: '2027-01-08', priority: 'normal' }], stageId: 'prospect', estimatedMonthlyCents: 18000, servicesOfInterest: ['weekly mowing', 'mulch'] }),
      upd({ summary: 'The Jones family went with another crew.', account: { ...none, match: 'new', newName: 'Jones Residence' }, stageId: 'lost', lostReasonCode: 'competitor', lostReason: 'Cheaper crew' }),
      upd({ summary: 'Ghost.', account: { ...none, match: 'existing', accountId: 'acc_does_not_exist' }, stageId: 'not_a_stage', lostReasonCode: 'price' }),
    ],
  };
  const sorted = (await owner('POST', `/api/crm/notes/${note.id}/organize`, {})).data.record;
  // request shape
  assert.equal(lastRequest.model, 'claude-opus-5-5');
  assert.deepEqual(lastRequest.output_config.format, { type: 'json_schema', schema: NOTES_SCHEMA });
  assert.equal(lastRequest.fallbacks, 'default');
  assert.match(lastRequest.messages[0].content, /lewisburg pike/);
  assert.match(lastRequest.messages[0].content, new RegExp(luken.id));
  // invalid references are dropped before review
  assert.equal(sorted.status, 'review');
  const ghost = sorted.result.updates[3];
  assert.equal(ghost.account.match, 'none');
  assert.equal(ghost.stageId, '');
  assert.equal(ghost.lostReasonCode, '');
  assert.ok(ghost.questions.length);

  // owner unticks the ghost and saves the rest
  const saved = (await owner('POST', `/api/crm/notes/${note.id}/apply`, { updates: sorted.result.updates.slice(0, 3) })).data.record;
  assert.equal(saved.status, 'applied');
  assert.equal(saved.results.length, 3);
  assert.equal((await owner('POST', `/api/crm/notes/${note.id}/apply`, { updates: [] })).status, 409, 'saved once');

  const d = await data();
  const lukenDeal = d.deals.find((x) => x.accountId === luken.id);
  assert.equal(lukenDeal.stageId, 'verbal_yes');
  assert.equal(lukenDeal.nextFollowUp, '2027-01-15', 'the date in the note wins');
  assert.ok(d.tasks.some((t) => t.dealId === lukenDeal.id && t.auto && t.status === 'open' && t.due === '2027-01-15'));

  const smith = d.accounts.find((a) => a.name === 'Smith Residence');
  assert.equal(smith.kind, 'residential');
  const smithDeal = d.deals.find((x) => x.accountId === smith.id);
  assert.equal(smithDeal.stageId, 'prospect');
  assert.equal(smithDeal.monthlyCents, 18000);
  const jen = d.contacts.find((c) => c.accountId === smith.id);
  assert.equal(jen.phone, '615-555-0142');
  assert.equal(jen.email, '', 'invalid email dropped');
  assert.equal(smithDeal.contactId, jen.id);
  assert.ok(d.properties.some((p) => p.accountId === smith.id && p.address === '123 Lewisburg Pike'));
  assert.ok(d.tasks.some((t) => t.accountId === smith.id && t.title === 'Call Jen back' && t.due === '2027-01-08'));

  const jones = d.accounts.find((a) => a.name === 'Jones Residence');
  const jonesDeal = d.deals.find((x) => x.accountId === jones.id);
  assert.equal(jonesDeal.stageId, 'lost');
  assert.equal(jonesDeal.lostReasonCode, 'competitor');
  assert.equal(jonesDeal.lostReason, 'Cheaper crew');
  assert.ok(!d.tasks.some((t) => t.dealId === jonesDeal.id && t.status === 'open'));
  assert.ok(d.activities.some((a) => a.accountId === jones.id && a.source === 'note'));
});

test('an answer to the AI\'s question re-sorts the note; failures keep the note', async () => {
  const note = (await owner('POST', '/api/crm/notes', { text: 'talked to dana, wants a quote' })).data.record;
  fail = true;
  const failed = (await owner('POST', `/api/crm/notes/${note.id}/organize`, {})).data.record;
  assert.equal(failed.status, 'failed');
  assert.ok(failed.error);
  assert.equal(failed.text, 'talked to dana, wants a quote');
  fail = false;
  nextResult = { questions: ['Which Dana?'], updates: [upd({ summary: 'Dana wants a quote.' })] };
  await owner('POST', `/api/crm/notes/${note.id}/organize`, {});
  nextResult = { questions: [], updates: [upd({ summary: 'Dana Fields wants a quote.', account: { ...none, match: 'new', newName: 'Fields Residence' } })] };
  const again = (await owner('POST', `/api/crm/notes/${note.id}/organize`, { reply: 'Dana Fields on Murray Lane' })).data.record;
  assert.match(lastRequest.messages[0].content, /Paul's follow-up answer: Dana Fields on Murray Lane/);
  assert.equal(again.thread.length, 1);
  assert.equal(again.result.updates[0].account.newName, 'Fields Residence');
  const gone = (await owner('POST', `/api/crm/notes/${note.id}/discard`)).data.record;
  assert.equal(gone.status, 'discarded');
});

test('notes emailed in from the owner are sorted; strangers and wrong addresses are ignored', async () => {
  const before = (await data()).notes.length;
  assert.equal((await client()('POST', '/api/notes/inbound/0123456789abcdef0123')).status, 404, 'no address set up yet');
  const token = (await owner('POST', '/api/crm/notes/inbound-token')).data.token;
  assert.match(token, /^[a-f0-9]{36}$/);
  const anyone = client();
  assert.equal((await anyone('POST', `/api/notes/inbound/${token.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a'))}`, { From: 'owner@example.com', TextBody: 'x' })).status, 404);
  const stranger = await anyone('POST', `/api/notes/inbound/${token}`, { From: 'Spammer <spam@example.net>', Subject: 'hi', TextBody: 'buy now' });
  assert.equal(stranger.data.ignored, true);
  nextResult = { questions: [], updates: [upd({ summary: 'Mowed the Kim lawn estimate.', account: { ...none, match: 'new', newName: 'Kim Residence' }, stageId: 'prospect' })] };
  // Postmark-style JSON
  const pm = await anyone('POST', `/api/notes/inbound/${token}`, { FromFull: { Email: 'Owner@Example.com' }, From: 'Paul <owner@example.com>', Subject: 'Fwd: notes', TextBody: 'Kim on Hillsboro Rd wants weekly mowing\n\n--\nSent from my iPhone', StrippedTextReply: '' });
  assert.equal(pm.status, 200);
  // Mailgun-style form post
  const form = new URLSearchParams({ sender: 'owner@example.com', subject: 'Lee estimate', 'body-plain': 'Lee wants mulch' });
  const mg = await anyone('POST', `/api/notes/inbound/${token}`, form, { form: true });
  assert.equal(mg.status, 200);
  const d = await data();
  const added = d.notes.slice(before);
  assert.equal(added.length, 2);
  assert.ok(added.every((n) => n.source === 'email' && n.status === 'review'));
  assert.match(added[0].text, /Kim on Hillsboro/);
  assert.match(added[1].text, /Subject: Lee estimate/);
  assert.match(lastRequest.messages[0].content, /emailed in/);
});

test('notes left waiting are sorted by the 15-minute job', async () => {
  const note = (await owner('POST', '/api/crm/notes', { text: 'park at the back gate for the Lees' })).data.record;
  nextResult = { questions: [], updates: [upd({ summary: 'Lee gate note.' })] };
  await app.crm.cron();
  assert.equal((await data()).notes.find((n) => n.id === note.id).status, 'review');
});
