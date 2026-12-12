// Quote numbers start at QUOTE_START. Drafts nobody has seen are renumbered;
// finalized quotes keep the number already printed on their PDF and link.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { initialData } from '../src/crm/seed.js';
import { QUOTE_START } from '../src/crm/db.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-qn-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const store = await ownerAlreadySetUp(fileStore(dir));
const old = initialData();
old.schema = 4;
const [a, b] = old.proposals;
old.proposals = [
  { ...a, id: 'prop_sent', number: 'CA-2026-0001', status: 'sent', createdAt: '2026-11-01T12:00:00Z', link: { token: 'tok' }, versions: a.versions.map((v) => ({ ...v, lockedAt: '2026-11-01T13:00:00Z' })) },
  { ...b, id: 'prop_draft', number: 'CA-2026-0003', status: 'draft', createdAt: '2026-12-01T12:00:00Z', link: null, versions: b.versions.map((v) => ({ ...v, lockedAt: null })) },
];
old.counters = { proposal: 3 };
await store.set('crm/db', old);

const app = createApp(store, { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 'test-session-secret' });
let cookie = '';
const call = async (method, url, body) => {
  const h = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Mozilla/5.0 test' };
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await app(new Request(`http://site.test${url}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }));
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, data: await res.json() };
};

test('quote numbers jump to the new start; sent quotes keep theirs', async () => {
  assert.equal((await call('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' })).status, 200);
  const d = (await call('GET', '/api/crm/data')).data.data;
  const num = (id) => d.proposals.find((p) => p.id === id).number;
  assert.equal(num('prop_sent'), 'CA-2026-0001', 'finalized quote keeps its number');
  assert.equal(num('prop_draft'), `CA-2026-${QUOTE_START}`, 'unseen draft is renumbered');
  const made = await call('POST', '/api/crm/proposals', { newAccount: { name: 'Next Customer', kind: 'residential' }, format: 'simple' });
  assert.match(made.data.record.number, new RegExp(`^CA-\\d{4}-${QUOTE_START + 1}$`));
});
