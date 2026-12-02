import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { ownerAlreadySetUp } from './owner.js';
import { fileStore } from '../src/store.js';

const app = createApp(await ownerAlreadySetUp(fileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'curb-mk-')))), { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'owner-password-1', SESSION_SECRET: 's' });
function client() {
  let cookie = '';
  return async (url, body) => {
    const headers = { cookie, host: 'site.test', origin: 'http://site.test', 'x-forwarded-for': '198.51.100.70' };
    if (body) headers['content-type'] = 'application/json';
    const res = await app(new Request(`http://site.test${url}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined }));
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
  };
}
const owner = client();
const IN = 72;

test('marketing PDFs are admin-only', async () => {
  assert.equal((await client()('/api/crm/marketing/flyer')).status, 401);
});

test('print-shop files have the trim size plus bleed, and home sheets are Letter', async () => {
  await owner('/api/auth/login', { email: 'owner@example.com', password: 'owner-password-1' });
  const cases = [
    ['flyer?campaign=franklin', 1, [5.5, 8.5], true],
    ['flyer?campaign=general&format=sheet', 1, [11, 8.5], false],
    ['door-hanger?campaign=brentwood&offer=Free%20first%20mow', 2, [4.25, 11], true],
    ['business-card', 2, [3.5, 2], true],
    ['business-card?format=sheet', 2, [8.5, 11], false],
  ];
  for (const [q, pages, [w, h], bleed] of cases) {
    const r = await owner(`/api/crm/marketing/${q}`);
    assert.equal(r.status, 200, q);
    assert.equal(r.headers.get('content-type'), 'application/pdf');
    const doc = await PDFDocument.load(r.bytes);
    assert.equal(doc.getPageCount(), pages, q);
    for (const pg of doc.getPages()) {
      const { width, height } = pg.getSize();
      const b = bleed ? 0.25 * IN : 0;
      assert.ok(Math.abs(width - (w * IN + b)) < 0.5 && Math.abs(height - (h * IN + b)) < 0.5, `${q} size ${width}x${height}`);
      if (bleed) {
        const t = pg.getTrimBox();
        assert.ok(Math.abs(t.width - w * IN) < 0.5 && Math.abs(t.x - 9) < 0.5, `${q} trim box`);
      }
    }
  }
  const dl = await owner('/api/crm/marketing/flyer?campaign=franklin&download=1');
  assert.match(dl.headers.get('content-disposition'), /^attachment; filename="Curb Appeal Franklin Half-page flyer - Franklin neighbors - print shop\.pdf"/);
});

test('unknown items and campaigns are refused', async () => {
  assert.equal((await owner('/api/crm/marketing/billboard')).status, 404);
  assert.equal((await owner('/api/crm/marketing/flyer?campaign=mars')).status, 400);
});

test('a lead from a QR code keeps the piece it came from', async () => {
  const visitor = client();
  const r = await visitor('/api/inquiries', { firstName: 'Pat', lastName: 'Lee', phone: '615 555 0100', email: 'pat@example.com', address: '1 Test Lane, Franklin, TN', services: ['mowing'], source: 'door-hanger-franklin' });
  assert.equal(r.status, 201);
  await visitor('/api/inquiries', { firstName: 'Sam', lastName: 'Lee', phone: '615 555 0101', email: 'sam@example.com', address: '2 Test Lane, Franklin, TN', services: [], source: '<script>' });
  const { properties } = JSON.parse(new TextDecoder().decode((await owner('/api/admin/properties')).bytes));
  assert.equal(properties.find((p) => p.inquiry?.email === 'pat@example.com').inquiry.source, 'door-hanger-franklin');
  assert.equal(properties.find((p) => p.inquiry?.email === 'sam@example.com').inquiry.source, undefined);
});
