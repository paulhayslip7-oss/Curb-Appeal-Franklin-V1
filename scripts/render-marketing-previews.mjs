// Renders the preview images shown on the admin Marketing page.
// Needs poppler's pdftoppm. Run after changing src/crm/marketing.js:
//   node scripts/render-marketing-previews.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderCollateral } from '../src/crm/marketing.js';

const out = path.join(import.meta.dirname, '..', 'public', 'admin', 'marketing');
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-'));
const business = { owner: 'Paul Hayslip', email: 'paul@curbappealfranklin.com', website: 'https://curbappealfranklin.com', phone: '(615) 945-1614' };
const jobs = [];
for (const c of ['franklin', 'brentwood', 'general']) jobs.push([`flyer-${c}`, 'flyer', { campaign: c }, 140, [5.5, 8.5]], [`door-hanger-${c}`, 'door-hanger', { campaign: c, guides: true }, 120, [4.25, 11]], [`door-hanger-home-${c}`, 'door-hanger-home', { campaign: c, guides: true }, 120, [4.25, 11]]);
jobs.push(['business-card', 'business-card', {}, 220, [3.5, 2]]);
for (const [name, item, opts, dpi, [w, h]] of jobs) {
  const pdf = path.join(tmp, `${name}.pdf`);
  fs.writeFileSync(pdf, await renderCollateral(item, { ...opts, business }));
  // crop the bleed away: 0.125 in at this dpi
  const b = Math.round(0.125 * dpi);
  execFileSync('pdftoppm', ['-r', String(dpi), '-jpeg', '-jpegopt', 'quality=82', '-x', String(b), '-y', String(b), '-W', String(Math.round(w * dpi)), '-H', String(Math.round(h * dpi)), pdf, path.join(out, name)]);
}
// pdftoppm names pages name-1.jpg, name-2.jpg
console.log(fs.readdirSync(out).join(' '));
