// Shared header behavior. The menus work without this script (hover and
// <details>); this adds keyboard support, aria state, and tidy closing.

import { $, $$, initHeader } from './common.js';

const mega = $('.has-mega');
if (mega) {
  const trigger = $('.nav-trigger', mega);
  const set = (open) => {
    mega.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', String(open));
  };
  let timer;
  mega.addEventListener('mouseenter', () => { clearTimeout(timer); set(true); });
  mega.addEventListener('mouseleave', () => { mega.classList.remove('suppress'); timer = setTimeout(() => set(false), 120); });
  mega.addEventListener('focusin', () => set(true));
  mega.addEventListener('focusout', (e) => { if (!mega.contains(e.relatedTarget)) set(false); });
  // Arrow down from "Services" moves into the panel.
  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); set(true); $('.mega a', mega)?.focus(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mega.classList.contains('open')) { set(false); trigger.focus(); }
  });
  // Following a link (often to a spot on this same page) closes the panel;
  // "suppress" keeps it shut while the pointer still rests over it.
  $$('.mega a', mega).forEach((a) => a.addEventListener('click', () => { set(false); mega.classList.add('suppress'); a.blur(); }));
}

// Mobile menu: close it after a link is chosen, or on Escape.
const mnav = $('.mnav');
if (mnav) {
  const summary = $('summary', mnav);
  $$('.mnav-panel a', mnav).forEach((a) => a.addEventListener('click', () => { mnav.open = false; }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mnav.open) { mnav.open = false; summary.focus(); } });
  mnav.addEventListener('toggle', () => summary.setAttribute('aria-label', mnav.open ? 'Close menu' : 'Open menu'));
}

// Only pages that still show an account link need to ask who is signed in.
if ($$('#account-link, [data-account]').length) initHeader().catch(() => {});
