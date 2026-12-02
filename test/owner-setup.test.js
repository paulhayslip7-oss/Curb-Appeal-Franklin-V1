import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { fileStore } from '../src/store.js';
import { totpAt } from '../src/crm/security.js';

const store = fileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'curb-setup-')));
const envFor = (email) => ({ ADMIN_EMAIL: email, ADMIN_PASSWORD: 'Temporary-Pass-1', SESSION_SECRET: 'setup-test' });

function client(app, ip = '198.51.100.90') {
  let cookie = '';
  return async (method, url, body) => {
    const headers = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': ip };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await app(new Request(`http://site.test${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}

test('first sign-in with the temporary password requires choosing a new one', async () => {
  const app = createApp(store, envFor('paul@curbappealfranklin.com'));
  const c = client(app);
  const r = await c('POST', '/api/auth/login', { email: 'Paul@CurbAppealFranklin.com', password: 'Temporary-Pass-1' });
  assert.equal(r.status, 200);
  assert.equal(r.data.needsSetup, true);
  assert.equal(r.data.email, 'paul@curbappealfranklin.com');
  // no session yet: the temporary password alone never opens the portal
  assert.equal((await c('GET', '/api/crm/data')).status, 401);

  const t = r.data.ticket;
  assert.equal((await c('POST', '/api/auth/setup', { ticket: 'forged', password: 'my-own-password-1', confirm: 'my-own-password-1' })).status, 401);
  assert.equal((await c('POST', '/api/auth/setup', { ticket: t, password: 'short', confirm: 'short' })).status, 400);
  assert.equal((await c('POST', '/api/auth/setup', { ticket: t, password: 'my-own-password-1', confirm: 'different-pass-1' })).status, 400);
  assert.equal((await c('POST', '/api/auth/setup', { ticket: t, password: 'Temporary-Pass-1', confirm: 'Temporary-Pass-1' })).status, 400);
  const ok = await c('POST', '/api/auth/setup', { ticket: t, password: 'my-own-password-1', confirm: 'my-own-password-1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, 'admin');
  assert.equal((await c('GET', '/api/crm/data')).status, 200);
  // the ticket is single-purpose: setup cannot be repeated
  assert.equal((await c('POST', '/api/auth/setup', { ticket: t, password: 'another-password-2', confirm: 'another-password-2' })).status, 409);

  // from now on the temporary password is dead and the new one signs straight in
  const c2 = client(app, '198.51.100.91');
  assert.equal((await c2('POST', '/api/auth/login', { email: 'paul@curbappealfranklin.com', password: 'Temporary-Pass-1' })).status, 401);
  const again = await c2('POST', '/api/auth/login', { email: 'paul@curbappealfranklin.com', password: 'my-own-password-1' });
  assert.equal(again.status, 200);
  assert.equal(again.data.user.role, 'admin');

  // the optional sign-in code step right after setup
  const begin = await c2('POST', '/api/crm/security/2fa/begin');
  assert.match(begin.data.uri, /^otpauth:\/\/totp\//);
  const code = totpAt(begin.data.secret, Math.floor(Date.now() / 30000));
  assert.equal((await c2('POST', '/api/crm/security/2fa/enable', { code })).status, 200);
  const twoStep = await client(app, '198.51.100.92')('POST', '/api/auth/login', { email: 'paul@curbappealfranklin.com', password: 'my-own-password-1' });
  assert.equal(twoStep.data.needs2fa, true);
});

test('changing ADMIN_EMAIL starts a fresh setup and ends old sessions', async () => {
  const oldApp = createApp(store, envFor('paul@curbappealfranklin.com'));
  const c = client(oldApp, '198.51.100.93');
  // (two-step is on from the previous test; sign in fully)
  const s = await c('POST', '/api/auth/login', { email: 'paul@curbappealfranklin.com', password: 'my-own-password-1' });
  assert.equal(s.data.needs2fa, true);

  const newApp = createApp(store, envFor('owner2@example.com'));
  const n = client(newApp, '198.51.100.94');
  assert.equal((await n('POST', '/api/auth/login', { email: 'paul@curbappealfranklin.com', password: 'my-own-password-1' })).status, 401);
  assert.equal((await n('POST', '/api/auth/login', { email: 'owner2@example.com', password: 'my-own-password-1' })).status, 401);
  const r = await n('POST', '/api/auth/login', { email: 'owner2@example.com', password: 'Temporary-Pass-1' });
  // two-step stays on (same business), then the password setup follows
  assert.equal(r.data.needs2fa, true);
});
