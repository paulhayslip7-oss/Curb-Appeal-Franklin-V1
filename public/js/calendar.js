// Lawn Care Calendar page: highlight this month, filter by season, and keep
// the FAQ to one open answer at a time. The page reads fine without it.

import { $, $$ } from './common.js';

// This month, from the visitor's own device clock.
const month = new Date().getMonth() + 1;
const current = $(`.mcard[data-month="${month}"]`);
if (current) {
  current.classList.add('is-current');
  current.setAttribute('aria-current', 'date');
  const tag = document.createElement('span');
  tag.className = 'now-tag';
  tag.textContent = 'Current month';
  current.prepend(tag);
}

// Season filter: dims the other months rather than hiding them, so the
// year keeps its shape.
const tools = $('.cal-tools');
if (tools) {
  tools.hidden = false;
  tools.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    const f = btn.dataset.filter;
    $$('button', tools).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    $$('.mcard').forEach((c) => c.classList.toggle('dim', f !== 'all' && c.dataset.season !== f));
  });
}

// FAQ: one answer open at a time (newer browsers do this natively via the
// shared name attribute; this covers the rest), and open the one a link
// points to, e.g. /lawn-care-calendar/#faq-aeration.
const faqs = $$('.faq details');
faqs.forEach((d) => d.addEventListener('toggle', () => {
  if (d.open) faqs.forEach((o) => { if (o !== d) o.open = false; });
}));
function openFromHash() {
  const target = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
  if (target?.matches('.faq details')) {
    target.open = true;
    target.scrollIntoView({ block: 'start' });
  }
}
openFromHash();
addEventListener('hashchange', openFromHash);
