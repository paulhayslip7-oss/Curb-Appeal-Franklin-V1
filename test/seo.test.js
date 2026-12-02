// Local SEO guard rails for the public website.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { BUSINESS, SITE } from '../scripts/site-data.mjs';

const root = path.resolve(import.meta.dirname, '..');
const pub = path.join(root, 'public');
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
const fileFor = (urlPath) => {
  const p = urlPath.replace(/^\//, '');
  return p === '' ? 'index.html' : p.endsWith('/') ? `${p}index.html` : p;
};

const sitemap = read('sitemap.xml');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const indexable = locs.map((u) => ({ url: u, file: fileFor(u.slice(SITE.length)) }));
const PRIVATE = ['admin.html', 'admin/index.html', 'portal.html', 'estimate.html', 'proposal.html', 'thanks.html'];

const allHtml = (dir = pub, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['vendor', 'node_modules'].includes(e.name)) allHtml(f, out); } else if (e.name.endsWith('.html')) out.push(path.relative(pub, f));
  }
  return out;
};
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('generated pages, header, footer and sitemap are up to date', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-site.mjs'), '--check'], { stdio: 'pipe' });
});

test('sitemap lists every indexable public page and nothing private', () => {
  assert.ok(locs.length >= 15);
  for (const { file } of indexable) {
    assert.ok(fs.existsSync(path.join(pub, file)), `${file} exists`);
    assert.doesNotMatch(read(file), /<meta name="robots" content="[^"]*noindex/, `${file} is indexable`);
  }
  for (const f of PRIVATE) assert.ok(!indexable.some((x) => x.file === f), `${f} not in sitemap`);
  const listed = new Set(indexable.map((x) => x.file));
  for (const f of allHtml()) {
    if (PRIVATE.includes(f)) continue;
    assert.ok(listed.has(f), `${f} is public, so it belongs in the sitemap`);
  }
  for (const m of sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) assert.match(m[1], /^\d{4}-\d{2}-\d{2}$/);
});

test('every indexable page has its own title, description and a self-referencing canonical', () => {
  const titles = new Set();
  const descs = new Set();
  for (const { url, file } of indexable) {
    const html = read(file);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const desc = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert.ok(title && desc, `${file} has title and description`);
    assert.ok(!titles.has(title), `duplicate title: ${title}`);
    assert.ok(!descs.has(desc), `duplicate description on ${file}`);
    titles.add(title);
    descs.add(desc);
    assert.ok(desc.length >= 70 && desc.length <= 160, `${file} description is ${desc.length} characters`);
    assert.match(title, /Curb Appeal Franklin/, `${file} title carries the business name`);
    const canon = [...html.matchAll(/<link rel="canonical" href="([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(canon, [url], `${file} canonical`);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${file} has one h1`);
  }
  assert.equal(read('index.html').match(/<title>([^<]+)<\/title>/)[1], 'Curb Appeal Franklin | Lawn Care &amp; Landscape Maintenance in Franklin, TN');
});

test('LocalBusiness structured data is valid and matches the Google Business Profile name', () => {
  for (const { file } of indexable) {
    const blocks = jsonLd(read(file));
    assert.ok(blocks.length, `${file} has JSON-LD`);
    const biz = blocks.flatMap((b) => b['@graph'] || [b]).find((n) => n['@type'] === 'LocalBusiness');
    assert.ok(biz, `${file} has LocalBusiness`);
    assert.equal(biz.name, 'Curb Appeal Franklin');
    assert.equal(biz.url, `${SITE}/`);
    assert.equal(biz.telephone, '+1-615-945-1614');
    assert.match(biz.logo.url, /^https:\/\/curbappealfranklin\.com\/logo\.png$/);
    assert.deepEqual(biz.areaServed.map((a) => a.name), ['Franklin', 'Brentwood', 'Nashville']);
    assert.ok(!('streetAddress' in biz.address), 'no invented street address');
    assert.equal('openingHoursSpecification' in biz, BUSINESS.hours.length > 0, 'hours only when provided');
    assert.equal('hasMap' in biz, Boolean(BUSINESS.googleBusinessProfileUrl), 'profile link only when provided');
    for (const o of biz.hasOfferCatalog.itemListElement) assert.ok(fs.existsSync(path.join(pub, fileFor(o.itemOffered.url.slice(SITE.length)))), `${o.itemOffered.url} exists`);
  }
  const home = jsonLd(read('index.html'))[0]['@graph'];
  const site = home.find((n) => n['@type'] === 'WebSite');
  assert.equal(site.name, 'Curb Appeal Franklin');
  assert.equal(site.url, `${SITE}/`);
});

test('no review or rating markup (no reviews have been provided)', () => {
  for (const f of allHtml()) assert.doesNotMatch(read(f), /"(aggregateRating|review|Review)"/, f);
});

test('private pages are noindex and robots.txt lets Google see that', () => {
  for (const f of PRIVATE) assert.match(read(f), /<meta name="robots" content="noindex/, `${f} has noindex`);
  const robots = read('robots.txt');
  const disallows = [...robots.matchAll(/^Disallow:\s*(\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(disallows, ['/api/']);
  assert.match(robots, /Sitemap: https:\/\/curbappealfranklin\.com\/sitemap\.xml/);
  const toml = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
  for (const p of ['/admin/*', '/admin.html', '/proposal/*', '/proposal.html', '/portal.html', '/estimate.html']) {
    assert.match(toml, new RegExp(`for = "${p.replace(/[.*]/g, '\\$&')}"\\s*\\n\\s*\\[headers.values\\]\\s*\\n\\s*X-Robots-Tag = "noindex`), `${p} sends X-Robots-Tag`);
  }
});

test('the favicon exists, is linked from every public page, and is crawlable', () => {
  for (const f of ['favicon.ico', 'favicon-96.png', 'apple-touch-icon.png']) assert.ok(fs.statSync(path.join(pub, f)).size > 500, f);
  for (const { file } of indexable) assert.match(read(file), /<link rel="icon" href="\/favicon\.ico"/, file);
});

test('internal links on public pages all resolve', () => {
  const missing = [];
  for (const f of allHtml().filter((x) => !PRIVATE.includes(x) && !x.startsWith('admin/'))) {
    for (const m of read(f).matchAll(/href="(\/[^"#?]*)/g)) {
      const target = m[1];
      if (target.startsWith('/api/') || target === '/admin/') continue;
      const candidates = [fileFor(target), target.endsWith('/') ? null : `${target.slice(1)}/index.html`].filter(Boolean);
      if (!candidates.some((c) => fs.existsSync(path.join(pub, c)))) missing.push(`${f} -> ${target}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('service and location pages link to each other', () => {
  const services = indexable.filter((x) => x.file.startsWith('services/') && x.file !== 'services/index.html');
  assert.equal(services.length, 8);
  for (const { file } of services) {
    const html = read(file);
    assert.match(html, /href="\/lawn-care-franklin-tn\/"/, `${file} links to Franklin`);
    assert.match(html, /href="\/lawn-care-brentwood-tn\/"/, `${file} links to Brentwood`);
  }
  for (const city of ['franklin', 'brentwood']) {
    const html = read(`lawn-care-${city}-tn/index.html`);
    for (const { url } of services) assert.ok(html.includes(`href="${url.slice(SITE.length)}"`), `${city} page links to ${url}`);
  }
});
