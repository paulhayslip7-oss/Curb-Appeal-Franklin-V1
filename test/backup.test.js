// Full backup: the manifest has every record and stored file, never a
// password or secret; files come back one at a time; the zip opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';
import { makeZip, crc32 } from '../public/admin/js/zip.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curb-bak-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const store = await ownerAlreadySetUp(fileStore(dir));
const app = createApp(store, { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 's' });

let cookie = '';
async function call(method, url, body) {
  const headers = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '198.51.100.52' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await app(new Request(`http://site.test${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const type = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(400, 32), Buffer.from('\n%%EOF')]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);

test('full backup: records, files, no secrets', async () => {
  assert.equal((await call('GET', '/api/crm/backup/manifest')).status, 401);
  await call('POST', '/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' });

  // customer portal data, written the way the site stores it
  await store.set('users/u1', { id: 'u1', email: 'pat@example.com', name: 'Pat', phone: '615', passwordHash: 'SECRET-HASH', createdAt: '2026-01-01' });
  await store.set('properties/abcdef12', { id: 'abcdef12', address: '12 Elm St, Franklin', userId: 'u1' });
  await store.set('visits/abcdef12/v1', { id: 'v1', propertyId: 'abcdef12', date: '2026-04-02', photos: [{ id: 'ph1', tag: 'after' }] });
  await store.setBlob('photos/abcdef12/ph1', jpg, 'image/jpeg');

  // an expense with a receipt
  const e = (await call('POST', '/api/crm/c/expenses', { date: '2026-12-07', vendor: 'GotPrint', category: 'advertising', totalCents: 5922 })).data.record;
  await call('POST', `/api/crm/expenses/${e.id}/receipt`, { base64: pdf.toString('base64'), name: 'gotprint.pdf' });

  const m = (await call('GET', '/api/crm/backup/manifest')).data;
  assert.equal(m.lastBackupAt, null);
  assert.ok(m.crm.expenses.some((x) => x.id === e.id));
  assert.deepEqual(m.site.users, [{ id: 'u1', email: 'pat@example.com', name: 'Pat', phone: '615', createdAt: '2026-01-01' }]);
  assert.equal(m.site.visits.length, 1);
  const text = JSON.stringify(m);
  assert.ok(!text.includes('SECRET-HASH'), 'no customer password hashes');
  assert.ok(!text.includes('sessionVersion') && !text.includes('totp'), 'no owner sign-in secrets');

  const paths = Object.fromEntries(m.files.map((f) => [f.key, f.path]));
  assert.equal(paths[`crm-files/receipts/${e.id}`], `receipts/2026-12-07-gotprint-${e.id}.pdf`);
  assert.equal(paths['photos/abcdef12/ph1'], 'visit-photos/12-elm-st-franklin/2026-04-02-ph1.jpg');

  // files one at a time; only stored-file keys
  const got = await call('GET', `/api/crm/backup/file?key=${encodeURIComponent(`crm-files/receipts/${e.id}`)}`);
  assert.equal(got.status, 200);
  assert.ok(got.data.equals(pdf));
  assert.ok((await call('GET', '/api/crm/backup/file?key=photos/abcdef12/ph1')).data.equals(jpg));
  for (const key of ['security/admin', 'users/u1', 'config/secret', 'crm/db', 'photos/../security/admin']) {
    assert.equal((await call('GET', `/api/crm/backup/file?key=${encodeURIComponent(key)}`)).status, 404, key);
  }

  // marking it done shows up next time
  const done = (await call('POST', '/api/crm/backup/done')).data;
  assert.equal((await call('GET', '/api/crm/backup/manifest')).data.lastBackupAt, done.lastAt);
});

test('zip writer: a zip every computer can open', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const blob = makeZip([{ path: 'b/README.txt', data: 'hello' }, { path: 'b/receipts/r.pdf', data: new Uint8Array(pdf) }]);
  const file = path.join(dir, 'b.zip');
  fs.writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
  const out = execFileSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.read("b/README.txt").decode());print(len(z.read("b/receipts/r.pdf")))', file]).toString();
  assert.equal(out, `hello\n${pdf.length}\n`);
});
