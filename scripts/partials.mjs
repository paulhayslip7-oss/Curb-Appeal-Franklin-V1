// Stamps the shared header and footer into every public page, so the
// navigation is written once and never drifts between pages.
//
//   node scripts/partials.mjs
//
// A page opts in with marker comments; whatever sits between them is replaced:
//   <!-- partial:header residential -->...<!-- /partial:header -->
//   <!-- partial:footer -->...<!-- /partial:footer -->
// The word after "header" marks the page: residential, commercial, services,
// calendar, or none.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PAGES = ['index.html', 'services/index.html', 'lawn-care-calendar/index.html', 'commercial.html', 'get-started.html', 'commercial-get-started.html', 'thanks.html'];

// The services, in menu order. Keep in step with the cards on /services/.
export const SERVICES = [
  { id: 'lawn-mowing', icon: 'mower', name: 'Lawn Mowing', line: 'Routine mowing, edging, trimming, and blowing.' },
  { id: 'comprehensive', icon: 'plan', name: 'Comprehensive Lawn Maintenance', line: 'Complete year-round exterior upkeep.' },
  { id: 'hedge-trimming', icon: 'hedge', name: 'Hedge & Shrub Trimming', line: 'Neatly maintained shrubs and hedges.' },
  { id: 'bed-maintenance', icon: 'bed', name: 'Landscape Bed Maintenance', line: 'Weed removal and tidy landscape beds.' },
  { id: 'mulch', icon: 'mulch', name: 'Mulch Installation', line: 'Fresh mulch and professionally maintained beds.' },
  { id: 'aeration', icon: 'aerate', name: 'Aeration & Overseeding', line: 'Healthier, thicker lawns.' },
  { id: 'leaf-removal', icon: 'leaf', name: 'Leaf Removal', line: 'Seasonal leaf and debris removal.' },
  { id: 'seasonal-cleanups', icon: 'rake', name: 'Seasonal Cleanups', line: 'Property refreshes throughout the year.' },
  { id: 'commercial', icon: 'building', name: 'Commercial Lawn Maintenance', line: 'Professional grounds maintenance for businesses.', href: '/commercial.html' },
];

const esc = (s) => s.replace(/&/g, '&amp;');
const icon = (id, cls = 'ico') => `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="/img/icons.svg#${id}"/></svg>`;
const href = (s) => s.href || `/services/#${s.id}`;

function header(page) {
  const cur = (p) => (page === p ? ' aria-current="page"' : '');
  const items = SERVICES.map((s) => `<li><a href="${href(s)}">${icon(s.icon)}<span><strong>${esc(s.name)}</strong><span>${esc(s.line)}</span></span></a></li>`).join('\n              ');
  const mItems = SERVICES.map((s) => `<li><a href="${href(s)}">${icon(s.icon)}${esc(s.name)}</a></li>`).join('\n            ');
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
      <a class="logo" href="/" aria-label="Curb Appeal, serving Franklin, Brentwood and Nashville"><span class="logo-script">Curb Appeal</span><span class="logo-sub">Franklin · Brentwood · Nashville</span></a>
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
                <a class="btn" href="/services/#plans">Explore Our Maintenance Plans</a>
              </div>
            </div>
          </div>
        </div>
        <a href="/lawn-care-calendar/"${cur('calendar')}>Lawn Calendar</a>
        <a href="/#about">About</a>
        <a class="btn ghost small" data-account href="/portal.html">Client sign in</a>
      </nav>
      <details class="mnav">
        <summary aria-label="Open menu">Menu${icon('menu')}</summary>
        <div class="mnav-panel">
          <details class="macc">
            <summary>Services${icon('caret', 'caret')}</summary>
            <ul>
            ${mItems}
            </ul>
            <a class="btn block" href="/services/#plans">Explore Our Maintenance Plans</a>
          </details>
          <a href="/services/"${cur('services')}>All services</a>
          <a href="/lawn-care-calendar/"${cur('calendar')}>Lawn Calendar</a>
          <a href="/commercial.html"${cur('commercial')}>Commercial</a>
          <a href="/#about">About</a>
          <a href="sms:+16159451614">Text (615) 945-1614</a>
          <a class="btn ghost block" data-account href="/portal.html">Client sign in</a>
        </div>
      </details>
    </div>
  </header>
  `;
}

function footer() {
  const links = SERVICES.filter((s) => !s.href).map((s) => `<li><a href="${href(s)}">${esc(s.name)}</a></li>`).join('');
  return `
  <footer class="site-footer">
    <div class="container foot-grid">
      <div class="foot-brand">
        <a class="logo" href="/" aria-label="Curb Appeal home"><span class="logo-script">Curb Appeal</span><span class="logo-sub">Franklin · Brentwood · Nashville</span></a>
        <p>Year-round lawn care and exterior property maintenance for homes and businesses in Franklin, Brentwood and the greater Nashville area.</p>
      </div>
      <nav aria-label="Services"><h2>Services</h2><ul>${links}</ul></nav>
      <nav aria-label="Explore"><h2>Explore</h2><ul><li><a href="/services/#plans">Maintenance plans</a></li><li><a href="/lawn-care-calendar/">Lawn Care Calendar</a></li><li><a href="/commercial.html">Commercial</a></li><li><a href="/#about">About us</a></li><li><a data-account href="/portal.html">Client sign in</a></li></ul></nav>
      <div><h2>Contact</h2><ul><li><a href="sms:+16159451614">Text (615) 945-1614</a></li><li><a href="tel:+16159451614">Call (615) 945-1614</a></li><li><a href="/get-started.html" data-start>Request a free estimate</a></li></ul></div>
    </div>
    <div class="container foot-base">Curb Appeal · Franklin, Tennessee · Serving Franklin, Brentwood and the greater Nashville area</div>
  </footer>
  `;
}

let changed = 0;
for (const rel of PAGES) {
  const file = path.join(pub, rel);
  const before = fs.readFileSync(file, 'utf8');
  const after = before
    .replace(/<!-- partial:header (\w+) -->[\s\S]*?<!-- \/partial:header -->/, (_, page) => `<!-- partial:header ${page} -->${header(page)}<!-- /partial:header -->`)
    .replace(/<!-- partial:footer -->[\s\S]*?<!-- \/partial:footer -->/, () => `<!-- partial:footer -->${footer()}<!-- /partial:footer -->`);
  if (after !== before) { fs.writeFileSync(file, after); changed++; }
}
console.log(`Updated ${changed} page(s).`);
