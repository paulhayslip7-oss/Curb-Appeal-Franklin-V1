// Builds the public website's shared parts from scripts/site-data.mjs:
//
//   npm run site            write everything
//   npm run site -- --check exit 1 if any file would change (used by tests)
//
// It
//  - generates the service pages (/services/<slug>/) and location pages,
//  - stamps the shared header and footer into every public page,
//  - writes each page's <head> SEO block (title, description, canonical,
//    Open Graph) and its JSON-LD structured data,
//  - writes sitemap.xml, bumping a page's <lastmod> only when it changed.
//
// Marker comments in each page delimit what is replaced:
//   <!-- seo:head -->...<!-- /seo:head -->
//   <!-- seo:jsonld -->...<!-- /seo:jsonld -->
//   <!-- partial:header residential -->...<!-- /partial:header -->
//   <!-- partial:footer -->...<!-- /partial:footer -->
//   <!-- seo:gbp -->...<!-- /seo:gbp -->        (Google Business Profile link)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUSINESS, COMMERCIAL, LOCATIONS, SERVICES, SITE } from './site-data.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const CHECK = process.argv.includes('--check');

const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const icon = (id, cls = 'ico') => `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="/img/icons.svg#${id}"/></svg>`;
const servicePath = (s) => s.href || `/services/${s.slug}/`;
const byId = (id) => SERVICES.find((s) => s.id === id);
const locByslug = (slug) => LOCATIONS.find((l) => l.slug === slug);
const MENU = [...SERVICES, COMMERCIAL];

// ---------- every public page ----------
// path: URL path; file: under public/; header: which nav item is current;
// index: false keeps it out of the sitemap (and the page carries noindex).
const PAGES = [
  { path: '/', file: 'index.html', header: 'residential', type: 'home',
    title: 'Curb Appeal Franklin | Lawn Care & Landscape Maintenance in Franklin, TN',
    description: 'Lawn care and landscape maintenance in Franklin and Brentwood, TN. Mowing, beds, shrubs, mulch, aeration and leaves on one plan with one monthly price.' },
  { path: '/services/', file: 'services/index.html', header: 'services', type: 'hub',
    title: 'Lawn Care Services in Franklin & Brentwood, TN | Curb Appeal Franklin',
    description: 'Lawn mowing, bed maintenance, shrub trimming, mulch, aeration, leaf removal and seasonal cleanups for Franklin and Brentwood, TN homes and businesses.' },
  { path: '/commercial.html', file: 'commercial.html', header: 'commercial', type: 'commercial',
    title: 'Commercial Lawn Care in Franklin, TN | Curb Appeal Franklin',
    description: 'Commercial lawn care and year-round grounds maintenance for Franklin and Brentwood, TN businesses. One agreement, one monthly price, a report after every visit.' },
  { path: '/lawn-care-calendar/', file: 'lawn-care-calendar/index.html', header: 'calendar', type: 'article',
    title: 'Lawn Care Calendar for Franklin & Brentwood | Curb Appeal Franklin',
    description: 'When to mow, mulch, aerate, overseed, trim shrubs and remove leaves in Franklin and Brentwood, TN: a month-by-month Middle Tennessee lawn care calendar.' },
  { path: '/get-started.html', file: 'get-started.html', header: 'none', type: 'form',
    title: 'Free Lawn Care Estimate in Franklin, TN | Curb Appeal Franklin',
    description: 'Request a free estimate for lawn care and landscape maintenance in Franklin, Brentwood and the greater Nashville area. Takes about a minute.' },
  { path: '/commercial-get-started.html', file: 'commercial-get-started.html', header: 'commercial', type: 'form',
    title: 'Commercial Grounds Maintenance Proposal | Curb Appeal Franklin',
    description: 'Request a proposal for year-round commercial grounds maintenance in Franklin, Brentwood and the greater Nashville area. One agreement, one monthly price.' },
  { path: '/thanks.html', file: 'thanks.html', header: 'none', index: false,
    title: 'Thank You | Curb Appeal Franklin', description: 'Thanks for reaching out to Curb Appeal Franklin.' },
  ...SERVICES.map((s) => ({ path: servicePath(s), file: `services/${s.slug}/index.html`, header: 'services', type: 'service', service: s, title: s.title, description: s.description, generated: true })),
  ...LOCATIONS.map((l) => ({ path: `/${l.slug}/`, file: `${l.slug}/index.html`, header: 'none', type: 'location', location: l, title: l.title, description: l.description, generated: true })),
];

// ---------- shared header and footer ----------
function header(page) {
  const cur = (p) => (page === p ? ' aria-current="page"' : '');
  const items = MENU.map((s) => `<li><a href="${servicePath(s)}">${icon(s.icon)}<span><strong>${escHtml(s.name)}</strong><span>${escHtml(s.line)}</span></span></a></li>`).join('\n              ');
  const mItems = MENU.map((s) => `<li><a href="${servicePath(s)}">${icon(s.icon)}${escHtml(s.name)}</a></li>`).join('\n            ');
  return `
  <header class="site-header">
    <div class="audience">
      <div class="container">
        <nav class="seg" aria-label="Residential or commercial">
          <a href="/"${cur('residential')}>Residential</a>
          <a href="/commercial.html"${cur('commercial')}>Commercial</a>
        </nav>
        <span class="audience-note">Franklin · Brentwood · Nashville · <a href="sms:+16159451614">Text (615) 945-1614</a></span>
      </div>
    </div>
    <div class="container">
      <a class="logo" href="/" aria-label="${escHtml(BUSINESS.name)}, serving Franklin, Brentwood and Nashville"><span class="logo-script">Curb Appeal</span><span class="logo-sub">Franklin · Brentwood · Nashville</span></a>
      <nav class="nav-d" aria-label="Main">
        <div class="has-mega">
          <a class="nav-trigger" href="/services/"${cur('services')} aria-haspopup="true" aria-expanded="false" aria-controls="mega">Services${icon('caret', 'caret')}</a>
          <div class="mega" id="mega">
            <div class="container">
              <ul class="mega-grid">
              ${items}
              </ul>
              <div class="mega-cta">
                <div><strong>Looking for complete property maintenance?</strong><p>Our comprehensive annual maintenance plans take the guesswork out of caring for your property.</p></div>
                <a class="btn" href="/services/comprehensive-lawn-maintenance/">Explore Our Maintenance Plans</a>
              </div>
            </div>
          </div>
        </div>
        <a href="/lawn-care-calendar/"${cur('calendar')}>Lawn Calendar</a>
        <a href="/#about">About</a>
      </nav>
      <details class="mnav">
        <summary aria-label="Open menu">Menu${icon('menu')}</summary>
        <div class="mnav-panel">
          <details class="macc">
            <summary>Services${icon('caret', 'caret')}</summary>
            <ul>
            ${mItems}
            </ul>
            <a class="btn block" href="/services/comprehensive-lawn-maintenance/">Explore Our Maintenance Plans</a>
          </details>
          <a href="/services/"${cur('services')}>All services</a>
          <a href="/lawn-care-calendar/"${cur('calendar')}>Lawn Calendar</a>
          <a href="/commercial.html"${cur('commercial')}>Commercial</a>
          <a href="/#about">About</a>
          <a href="sms:+16159451614">Text (615) 945-1614</a>
        </div>
      </details>
    </div>
  </header>
  `;
}

const gbpLink = (cls = '') => (BUSINESS.googleBusinessProfileUrl ? `<a class="${cls}" href="${escHtml(BUSINESS.googleBusinessProfileUrl)}" target="_blank" rel="noopener">View ${escHtml(BUSINESS.name)} on Google</a>` : '');

function footer() {
  const links = SERVICES.map((s) => `<li><a href="${servicePath(s)}">${escHtml(s.name)}</a></li>`).join('');
  const areas = LOCATIONS.map((l) => `<li><a href="/${l.slug}/">Lawn care in ${l.city}, TN</a></li>`).join('');
  return `
  <footer class="site-footer">
    <div class="container foot-grid">
      <div class="foot-brand">
        <a class="logo" href="/" aria-label="${escHtml(BUSINESS.name)} home"><span class="logo-script">Curb Appeal</span><span class="logo-sub">Franklin · Brentwood · Nashville</span></a>
        <p>${escHtml(BUSINESS.name)} provides year-round lawn care and landscape maintenance for homes and businesses in Franklin, Brentwood and the greater Nashville area.</p>
      </div>
      <nav aria-label="Services"><h2>Services</h2><ul>${links}</ul></nav>
      <nav aria-label="Explore"><h2>Explore</h2><ul>${areas}<li><a href="/commercial.html">Commercial</a></li><li><a href="/lawn-care-calendar/">Lawn Care Calendar</a></li><li><a href="/#about">About us</a></li></ul></nav>
      <div><h2>Contact</h2><ul><li><a href="sms:+16159451614">Text (615) 945-1614</a></li><li><a href="tel:+16159451614">Call (615) 945-1614</a></li><li><a href="/get-started.html" data-start>Request a free estimate</a></li>${BUSINESS.googleBusinessProfileUrl ? `<li><a href="${escHtml(BUSINESS.googleBusinessProfileUrl)}" target="_blank" rel="noopener">Find us on Google</a></li>` : ''}</ul></div>
    </div>
    <div class="container foot-base">${escHtml(BUSINESS.name)} · Franklin, Tennessee · Serving Franklin, Brentwood and the greater Nashville area<a class="foot-admin" href="/admin/" rel="nofollow">Admin</a></div>
  </footer>
  `;
}

// ---------- <head> SEO block ----------
function headBlock(p) {
  const url = SITE + p.path;
  const lines = [
    `<title>${escHtml(p.title)}</title>`,
    `<meta name="description" content="${escHtml(p.description)}">`,
    p.index === false ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`,
    `<meta property="og:site_name" content="${escHtml(BUSINESS.name)}">`,
    `<meta property="og:type" content="${p.type === 'article' ? 'article' : 'website'}">`,
    `<meta property="og:title" content="${escHtml(p.title)}">`,
    `<meta property="og:description" content="${escHtml(p.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${BUSINESS.image}">`,
    '<link rel="preload" href="/vendor/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>',
    '<link rel="preload" href="/vendor/fonts/cormorant.woff2" as="font" type="font/woff2" crossorigin>',
    '<link rel="preload" href="/vendor/fonts/pacifico.woff2" as="font" type="font/woff2" crossorigin>',
  ];
  return `\n  ${lines.join('\n  ')}\n  `;
}

// ---------- structured data ----------
const BIZ_ID = `${SITE}/#business`;
const city = (name) => ({ '@type': 'City', name, containedInPlace: { '@type': 'State', name: 'Tennessee' } });

function businessNode() {
  const b = BUSINESS;
  const sameAs = [b.googleBusinessProfileUrl, ...b.sameAs].filter(Boolean);
  const node = {
    '@type': 'LocalBusiness',
    '@id': BIZ_ID,
    name: b.name,
    alternateName: b.alternateName,
    description: b.description,
    url: b.url,
    logo: { '@type': 'ImageObject', url: b.logo },
    image: b.image,
    telephone: b.telephone,
    founder: { '@type': 'Person', name: b.founder },
    address: { '@type': 'PostalAddress', addressLocality: b.locality, addressRegion: b.region, addressCountry: b.country },
    areaServed: b.areas.map(city),
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Lawn care and landscape maintenance services',
      itemListElement: MENU.map((s) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name, url: SITE + servicePath(s) } })),
    },
  };
  if (b.googleBusinessProfileUrl) node.hasMap = b.googleBusinessProfileUrl;
  if (sameAs.length) node.sameAs = sameAs;
  if (b.hours.length) node.openingHoursSpecification = b.hours.map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: h.days, opens: h.opens, closes: h.closes }));
  return node;
}

const crumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + p })),
});

function jsonld(p) {
  const graph = [businessNode()];
  if (p.type === 'home') {
    graph.push({ '@type': 'WebSite', '@id': `${SITE}/#website`, name: BUSINESS.name, alternateName: [BUSINESS.alternateName, 'curbappealfranklin.com'], url: `${SITE}/`, publisher: { '@id': BIZ_ID } });
  } else if (p.type === 'hub') {
    graph.push(crumbs([['Home', '/'], ['Services', '/services/']]));
  } else if (p.type === 'commercial') {
    graph.push({ '@type': 'Service', name: COMMERCIAL.name, serviceType: 'Commercial grounds maintenance', url: SITE + p.path, provider: { '@id': BIZ_ID }, areaServed: BUSINESS.areas.map(city) });
    graph.push(crumbs([['Home', '/'], ['Commercial', '/commercial.html']]));
  } else if (p.type === 'article') {
    // The calendar page keeps its own hand-written BreadcrumbList + FAQPage block.
  } else if (p.type === 'service') {
    graph.push({ '@type': 'Service', name: p.service.name, serviceType: p.service.name, description: p.description, url: SITE + p.path, provider: { '@id': BIZ_ID }, areaServed: BUSINESS.areas.map(city) });
    graph.push(crumbs([['Home', '/'], ['Services', '/services/'], [p.service.name, p.path]]));
  } else if (p.type === 'location') {
    graph.push({ '@type': 'Service', name: `Lawn care and landscape maintenance in ${p.location.city}, TN`, serviceType: 'Lawn care and landscape maintenance', url: SITE + p.path, provider: { '@id': BIZ_ID }, areaServed: city(p.location.city) });
    graph.push(crumbs([['Home', '/'], [`Lawn care in ${p.location.city}`, p.path]]));
  }
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
  return `\n  <script type="application/ld+json">${json}</script>\n  `;
}

// ---------- generated pages ----------
const shell = (p, body) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" href="/favicon-96.png" type="image/png" sizes="96x96">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta name="theme-color" content="#0e2216">
  <!-- seo:head --><!-- /seo:head -->
  <link rel="stylesheet" href="/css/styles.css">
  <!-- seo:jsonld --><!-- /seo:jsonld -->
</head>
<body>
  <!-- generated by scripts/build-site.mjs from scripts/site-data.mjs; edit those, not this file -->
  <!-- partial:header ${p.header} --><!-- /partial:header -->

  <main>
${body}
  </main>

  <!-- partial:footer --><!-- /partial:footer -->

  <script type="module" src="/js/nav.js"></script>
  <script type="module" src="/js/quote.js"></script>
</body>
</html>
`;

const card = (s) => `          <article class="svc-card">
            <div class="svc-top">${icon(s.icon, 'ico svc-ico')}</div>
            <div class="svc-body">
              <h3><a href="${servicePath(s)}">${escHtml(s.name)}</a></h3>
              <p>${escHtml(s.line)}</p>
              <a class="more" href="${servicePath(s)}">Learn more<span class="sr-only"> about ${escHtml(s.name.toLowerCase())}</span><svg aria-hidden="true" focusable="false"><use href="/img/icons.svg#arrow"/></svg></a>
            </div>
          </article>`;

const faqBlock = (faqs) => faqs?.length ? `
    <section aria-labelledby="faq-title">
      <div class="container">
        <div class="eyebrow">Questions</div>
        <h2 id="faq-title">Frequently Asked Questions</h2>
        <div class="faq">
${faqs.map((f, i) => `          <details name="faq"${i === 0 ? ' open' : ''}>
            <summary>${escHtml(f.q)}</summary>
            <div class="answer"><p>${escHtml(f.a)}</p></div>
          </details>`).join('\n')}
        </div>
      </div>
    </section>
` : '';

const ctaBand = (h, p) => `
    <section class="band cta-plain" aria-labelledby="cta-title">
      <div class="container">
        <h2 id="cta-title">${escHtml(h)}</h2>
        <p>${escHtml(p)}</p>
        <div class="hero-cta"><a class="btn light" href="/get-started.html" data-start>Request Your Free Estimate</a><a class="btn outline-light" href="sms:+16159451614">Text (615) 945-1614</a></div>
      </div>
    </section>`;

function servicePage(p) {
  const s = p.service;
  const related = s.related.map(byId);
  return shell(p, `    <section class="photo-hero" aria-labelledby="page-title">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/services/">Services</a> / <span aria-current="page">${escHtml(s.name)}</span></nav>
        <div class="eyebrow">${escHtml(s.eyebrow)}</div>
        <h1 id="page-title">${escHtml(s.h1)}</h1>
        <p class="lead">${escHtml(s.lead)}</p>
        <div class="hero-cta">
          <a class="btn light" href="/get-started.html" data-start>Request a Free Estimate</a>
          <a class="btn outline-light" href="/services/">All services</a>
        </div>
      </div>
    </section>

    <section aria-labelledby="about-title">
      <div class="container duo" style="align-items:start">
        <div class="prose-col">
          <div class="eyebrow">${escHtml(s.name)} by ${escHtml(BUSINESS.name)}</div>
          <h2 id="about-title">How we handle it</h2>
${s.intro.map((t) => `          <p>${escHtml(t)}</p>`).join('\n')}
        </div>
        <div>
          <h3 style="margin-top:0">${escHtml(s.includesTitle)}</h3>
          <ul class="benefits">
${s.includes.map((t) => `            <li>${icon('check')}${escHtml(t)}</li>`).join('\n')}
          </ul>
${s.includesNote ? `          <p class="muted">${escHtml(s.includesNote)}</p>` : ''}
        </div>
      </div>
    </section>

    <section class="section-alt">
      <div class="container prose-col">
${s.sections.map((x) => `        <h2>${escHtml(x.h)}</h2>\n        <p>${escHtml(x.p)}</p>`).join('\n')}
        <p>Serving homes and businesses in <a href="/lawn-care-franklin-tn/">Franklin</a>, <a href="/lawn-care-brentwood-tn/">Brentwood</a> and the greater Nashville area. For timing through the year, see our <a href="/lawn-care-calendar/">Middle Tennessee lawn care calendar</a>.</p>
      </div>
    </section>
${faqBlock(s.faqs)}
    <section class="section-alt" aria-labelledby="rel-title">
      <div class="container">
        <div class="eyebrow">Related services</div>
        <h2 id="rel-title">Often paired with ${escHtml(s.short.toLowerCase())}</h2>
        <div class="svc-grid">
${related.map(card).join('\n')}
        </div>
      </div>
    </section>
${ctaBand(`${s.short} in Franklin & Brentwood, handled.`, 'Tell us about your property and we’ll walk it with you, then give you a clear, fixed price.')}
`);
}

function locationPage(p) {
  const l = p.location;
  const other = l.related.map(locByslug);
  return shell(p, `    <section class="photo-hero" aria-labelledby="page-title">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> / <span aria-current="page">Lawn care in ${escHtml(l.city)}</span></nav>
        <div class="eyebrow">${escHtml(l.eyebrow)}</div>
        <h1 id="page-title">${escHtml(l.h1)}</h1>
        <p class="lead">${escHtml(l.lead)}</p>
        <div class="hero-cta">
          <a class="btn light" href="/get-started.html" data-start>Request a Free Estimate</a>
          <a class="btn outline-light" href="sms:+16159451614">Text (615) 945-1614</a>
        </div>
        <!-- seo:gbp --><!-- /seo:gbp -->
      </div>
    </section>

    <section>
      <div class="container prose-col">
${l.body.map((x) => `        <h2>${escHtml(x.h)}</h2>\n        <p>${escHtml(x.p)}</p>`).join('\n')}
      </div>
    </section>

    <section class="section-alt" aria-labelledby="svc-title">
      <div class="container">
        <div class="eyebrow">Services in ${escHtml(l.city)}</div>
        <h2 id="svc-title">Lawn and landscape care in ${escHtml(l.city)}, TN</h2>
        <div class="svc-grid">
${[...SERVICES, COMMERCIAL].map(card).join('\n')}
        </div>
      </div>
    </section>

    <section>
      <div class="container prose-col">
        <h2>Plan the year</h2>
        <p>See what a ${escHtml(l.city)} lawn needs month by month in our <a href="/lawn-care-calendar/">Middle Tennessee lawn care calendar</a>, or let a <a href="/services/comprehensive-lawn-maintenance/">year-round maintenance plan</a> handle it for one predictable monthly price.</p>
        <p>We also serve ${other.map((o) => `<a href="/${o.slug}/">${escHtml(o.city)}</a>`).join(' and ')} and the greater Nashville area.</p>
      </div>
    </section>
${ctaBand(`Lawn care in ${l.city}, handled all year.`, 'Tell us about your property and we’ll walk it with you, then give you a clear, fixed price.')}
`);
}

// ---------- stamping ----------
const replaceBlock = (html, name, content, open = `<!-- ${name} -->`) => {
  const re = new RegExp(`${open.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?<!-- /${name} -->`);
  return re.test(html) ? html.replace(re, `${open}${content}<!-- /${name} -->`) : html;
};

// One-time migration of hand-written pages: swap their SEO tags and inline
// JSON-LD for the managed blocks. The calendar's FAQ JSON-LD is kept as is.
function migrate(html) {
  if (!html.includes('<!-- seo:head -->')) {
    html = html
      .replace(/\n\s*<title>[\s\S]*?<\/title>/, '')
      .replace(/\n\s*<meta name="description"[^>]*>/, '')
      .replace(/\n\s*<link rel="canonical"[^>]*>/, '')
      .replace(/\n\s*<meta name="robots"[^>]*>/, '')
      .replace(/\n\s*<meta property="og:[^>]*>/g, '')
      .replace(/(\n\s*<link rel="stylesheet" href="\/css\/styles.css">)/, '\n  <!-- seo:head --><!-- /seo:head -->$1');
  }
  if (!html.includes('<!-- seo:jsonld -->')) {
    // Drop an inline LocalBusiness block (now generated); keep anything else.
    html = html.replace(/\n\s*<script type="application\/ld\+json">(?:(?!<\/script>)[\s\S])*?"LocalBusiness"[\s\S]*?<\/script>/, '');
    html = html.replace(/(\n<\/head>)/, '\n  <!-- seo:jsonld --><!-- /seo:jsonld -->$1');
  }
  return html;
}

function gbpBlock() {
  if (!BUSINESS.googleBusinessProfileUrl) return '';
  return `<p class="gbp-link">${gbpLink('btn outline-light small')}</p>`;
}

function render(p, html) {
  html = migrate(html);
  html = replaceBlock(html, 'seo:head', headBlock(p));
  html = replaceBlock(html, 'seo:jsonld', jsonld(p));
  html = html.replace(/<!-- partial:header (\w+) -->[\s\S]*?<!-- \/partial:header -->/, (_, page) => `<!-- partial:header ${page} -->${header(page)}<!-- /partial:header -->`);
  html = replaceBlock(html, 'partial:footer', footer());
  html = replaceBlock(html, 'seo:gbp', gbpBlock());
  return html;
}

// ---------- sitemap ----------
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

function sitemap(outputs) {
  const stateFile = path.join(root, 'scripts', 'sitemap-state.json');
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  const next = {};
  for (const p of PAGES.filter((x) => x.index !== false)) {
    const hash = crypto.createHash('sha256').update(outputs.get(p.file)).digest('hex').slice(0, 16);
    next[p.path] = state[p.path]?.hash === hash ? state[p.path] : { hash, lastmod: today() };
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.entries(next).map(([p, v]) => `  <url><loc>${SITE}${p}</loc><lastmod>${v.lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;
  return [[stateFile, `${JSON.stringify(next, null, 2)}\n`], [path.join(pub, 'sitemap.xml'), xml]];
}

// ---------- run ----------
const writes = [];
const outputs = new Map();
for (const p of PAGES) {
  const file = path.join(pub, p.file);
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const base = p.generated ? (p.type === 'service' ? servicePage(p) : locationPage(p)) : before;
  const after = render(p, base);
  outputs.set(p.file, after);
  if (after !== before) writes.push([file, after]);
}
for (const [file, content] of sitemap(outputs)) {
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (content !== before) writes.push([file, content]);
}

if (CHECK) {
  if (writes.length) {
    console.error(`Out of date (run npm run site): ${writes.map(([f]) => path.relative(root, f)).join(', ')}`);
    process.exit(1);
  }
  console.log('Site is up to date.');
} else {
  for (const [file, content] of writes) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  console.log(`Updated ${writes.length} file(s).`);
}

