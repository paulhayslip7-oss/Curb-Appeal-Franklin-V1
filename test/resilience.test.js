// The owner must never be signed out by a storage hiccup, and an active
// session must not expire mid-work.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { fileStore, retry } from '../src/store.js';
import { createToken } from '../src/auth.js';
import { ownerAlreadySetUp } from './owner.js';

const env = { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 'resilience-secret' };
const req = (url, { method = 'GET', cookie = '', body } = {}) => new Request(`http://site.test${url}`, { method, headers: { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '198.51.100.80', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });

test('a storage failure (even one reported as 401, like an expired Blobs token) is a 503, never a sign-out', async () => {
  const expired = Object.assign(new Error('Netlify Blobs has generated an internal error (Failed to decode token: Token expired)'), { status: 401 });
  await assert.rejects(retry(async () => { throw expired; }), (err) => err.status === 503 && err.storage === true);

  const base = await ownerAlreadySetUp(fileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'curb-res-'))));
  let broken = false;
  const flaky = new Proxy(base, { get: (t, k) => (typeof t[k] === 'function' ? (...a) => (broken ? retry(async () => { throw expired; }) : t[k](...a)) : t[k]) });
  const app = createApp(flaky, env);
  const login = await app(req('/api/auth/login', { method: 'POST', body: { email: 'owner@example.com', password: 'owner-password-1' } }));
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  broken = true;
  const during = await app(req('/api/crm/data', { cookie }));
  assert.equal(during.status, 503, 'storage outage is not reported as signed out');
  assert.match((await during.json()).error, /still signed in/);
  const loginDuring = await app(req('/api/auth/login', { method: 'POST', body: { email: 'someone@example.com', password: 'x' } }));
  assert.equal(loginDuring.status, 503);
  broken = false;
  assert.equal((await app(req('/api/crm/data', { cookie }))).status, 200, 'the same session works once storage is back');
});

test('an active admin session renews itself instead of expiring mid-work', async () => {
  const store = await ownerAlreadySetUp(fileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'curb-res2-'))));
  const app = createApp(store, env);
  // a session signed in almost 12 hours ago: 20 minutes left
  const old = createToken({ uid: 'admin', role: 'admin', em: 'owner@example.com', sv: 1 }, env.SESSION_SECRET, 20 / 1440);
  const r = await app(req('/api/crm/data', { cookie: `ca_session=${old}` }));
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.ok(set, 'a renewed cookie is sent');
  assert.match(set, /Max-Age=43200/);
  const exp = JSON.parse(Buffer.from(set.split(';')[0].split('=')[1].split('.')[0], 'base64url').toString()).exp;
  assert.ok(exp - Date.now() > 11.9 * 3600e3, 'renewed for another 12 hours');

  // a fresh session is not re-issued on every request
  const fresh = createToken({ uid: 'admin', role: 'admin', em: 'owner@example.com', sv: 1 }, env.SESSION_SECRET, 0.5);
  assert.equal((await app(req('/api/crm/data', { cookie: `ca_session=${fresh}` }))).headers.get('set-cookie'), null);
  // an expired one is still refused
  const gone = createToken({ uid: 'admin', role: 'admin', em: 'owner@example.com', sv: 1 }, env.SESSION_SECRET, -1 / 1440);
  assert.equal((await app(req('/api/crm/data', { cookie: `ca_session=${gone}` }))).status, 401);
});
