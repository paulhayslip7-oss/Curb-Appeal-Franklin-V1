// Curb Appeal admin: sign-in, shell, routing, global search, quick create.

import { $, $$, api, esc, icon, toast, popMenu } from './ui.js';
import { S, load, loadIntegrations, search, OUTSTANDING } from './state.js';
import { editRecord, newProspect, newQuote } from './forms.js';
import { openVoice, mountVoiceButton } from './voice.js';
import { notifications } from './pages/notifications.js';

// Sidebar sections. The first group has no heading; the rest can be folded.
const NAV_GROUPS = [
  ['', [
    ['overview', 'Overview', 'overview'],
    ['notifications', 'Notifications', 'bell'],
  ]],
  ['Sales', [
    ['prospects', 'Prospects', 'prospects'],
    ['pipeline', 'Sales Pipeline', 'pipeline'],
    ['proposals', 'Quotes & Proposals', 'proposals'],
    ['contracts', 'Contracts', 'contracts'],
  ]],
  ['Clients', [
    ['customers', 'Active Customers', 'customers'],
    ['companies', 'Companies', 'companies'],
    ['contacts', 'Contacts', 'contacts'],
    ['properties', 'Properties', 'properties'],
  ]],
  ['Operations', [
    ['tasks', 'Tasks & Follow-Ups', 'tasks'],
    ['services', 'Service Catalog', 'services'],
  ]],
  ['Finance', [
    ['reports', 'Revenue & Reporting', 'reports'],
    ['expenses', 'Expenses', 'expenses'],
  ]],
  ['Marketing', [
    ['marketing', 'Marketing Materials', 'marketing'],
  ]],
  ['Admin', [
    ['settings', 'Settings', 'settings'],
  ]],
];
const NAV = NAV_GROUPS.flatMap(([, items]) => items);
const NAV_FOLD_KEY = 'ca_nav_folded';
const folded = () => { try { return new Set(JSON.parse(localStorage.getItem(NAV_FOLD_KEY) || '[]')); } catch { return new Set(); } };
function navHtml() {
  const f = folded();
  return NAV_GROUPS.map(([g, items]) => {
    const links = items.map(([k, label, ic]) => `<a href="#/${k}" data-nav="${k}">${icon(ic)}<span>${label}</span><span class="count" data-count="${k}"></span></a>`).join('');
    if (!g) return `<div class="nav-group">${links}</div>`;
    const id = g.toLowerCase();
    return `<div class="nav-group${f.has(id) ? ' folded' : ''}" data-group="${id}"><button type="button" class="nav-h" data-fold="${id}" aria-expanded="${!f.has(id)}"><span>${g}</span><span class="count" data-gcount="${id}"></span><span class="chev" aria-hidden="true"></span></button><div class="nav-items">${links}</div></div>`;
  }).join('');
}

const PAGES = {
  overview: () => import('./pages/overview.js'),
  notifications: () => import('./pages/notifications.js'),
  prospects: () => import('./pages/records.js'),
  contacts: () => import('./pages/records.js'),
  companies: () => import('./pages/records.js'),
  properties: () => import('./pages/records.js'),
  customers: () => import('./pages/records.js'),
  accounts: () => import('./pages/account.js'),
  pipeline: () => import('./pages/pipeline.js'),
  proposals: () => import('./pages/proposals.js'),
  contracts: () => import('./pages/contracts.js'),
  tasks: () => import('./pages/tasks.js'),
  services: () => import('./pages/services.js'),
  reports: () => import('./pages/reports.js'),
  expenses: () => import('./pages/expenses.js'),
  marketing: () => import('./pages/marketing.js'),
  settings: () => import('./pages/settings.js'),
};

const app = $('#app');
const brand = '<span class="script">Curb Appeal</span><span class="sub">Franklin · Brentwood · Nashville</span>';

// ---------- sign-in ----------
function authScreen(inner) {
  document.title = 'Sign in — Curb Appeal Admin';
  app.innerHTML = `<div class="auth"><form class="box" novalidate><div class="logo">${brand}</div>${inner}<div class="err" role="alert" style="margin-top:10px"></div></form></div>`;
  return $('form', app);
}
function showLogin(note = '') {
  const f = authScreen(`<h1>Owner sign in</h1>${note ? `<p class="small muted" style="text-align:center;margin-top:-8px">${esc(note)}</p>` : ''}<div class="stack">
    <label class="f"><span>Email</span><input class="in" name="email" type="email" autocomplete="username" required></label>
    <label class="f"><span>Password</span><input class="in" name="password" type="password" autocomplete="current-password" required></label>
    <button class="btn primary" type="submit">Sign in</button>
    <div style="text-align:center"><a href="#" data-forgot class="small">Forgot password?</a></div></div>`);
  f.elements.email.focus();
  f.addEventListener('click', (e) => { if (e.target.closest('[data-forgot]')) { e.preventDefault(); showForgot(); } });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', f);
    btn.disabled = true;
    $('.err', f).textContent = '';
    try {
      const r = await api('POST', '/api/auth/login', { email: f.elements.email.value, password: f.elements.password.value });
      if (r.needs2fa) return showTwoFactor(r.ticket);
      if (r.needsSetup) return showSetup(r);
      if (r.user?.role !== 'admin') { await api('POST', '/api/auth/logout'); throw new Error('This account is not the owner account.'); }
      start();
    } catch (err) {
      $('.err', f).textContent = err.message;
      btn.disabled = false;
    }
  });
}
function showTwoFactor(ticket) {
  const f = authScreen(`<h1>Two-step verification</h1><div class="stack"><p class="small muted" style="margin:0;text-align:center">Enter the 6-digit code from your authenticator app.</p>
    <label class="f"><span>Code</span><input class="in" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label>
    <button class="btn primary" type="submit">Verify</button></div>`);
  f.elements.code.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await api('POST', '/api/auth/2fa', { ticket, code: f.elements.code.value }); if (r.needsSetup) return showSetup(r); start(); } catch (err) { $('.err', f).textContent = err.message; }
  });
}
// One-time setup: the first sign-in uses the temporary password from Netlify
// (ADMIN_PASSWORD); the owner must choose their own before getting in.
function showSetup({ ticket, email }) {
  const f = authScreen(`<h1>Set your password</h1><div class="stack"><p class="small muted" style="margin:0;text-align:center">One-time setup for <strong>${esc(email)}</strong>. Replace the temporary password with your own. You'll use it from now on.</p>
    <input type="email" name="username" autocomplete="username" value="${esc(email)}" hidden>
    <label class="f"><span>New password (12+ characters)</span><input class="in" name="password" type="password" autocomplete="new-password" minlength="12" required></label>
    <label class="f"><span>Confirm new password</span><input class="in" name="confirm" type="password" autocomplete="new-password" minlength="12" required></label>
    <button class="btn primary" type="submit">Save password &amp; continue</button></div>`);
  f.elements.password.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', f);
    $('.err', f).textContent = '';
    if (f.elements.password.value !== f.elements.confirm.value) { $('.err', f).textContent = 'The two passwords do not match.'; return; }
    btn.disabled = true;
    try {
      await api('POST', '/api/auth/setup', { ticket, password: f.elements.password.value, confirm: f.elements.confirm.value });
      showTwoFactorOffer(email);
    } catch (err) { $('.err', f).textContent = err.message; btn.disabled = false; }
  });
}
async function showTwoFactorOffer(email) {
  let r;
  try { r = await api('POST', '/api/crm/security/2fa/begin'); } catch { return start(); }
  const key = r.secret.replace(/(.{4})/g, '$1 ').trim();
  const f = authScreen(`<h1>Turn on sign-in codes</h1><div class="stack small">
    <p class="muted" style="margin:0">Password saved. Now add a 6-digit code from your phone to every sign-in, so a stolen password alone can't get in.</p>
    <ol style="margin:0;padding-left:18px"><li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy).</li><li>${/iPhone|iPad|Android/.test(navigator.userAgent) ? `<a href="${esc(r.uri)}">Tap here to add it</a>, or add` : 'Add'} an account with this setup key:<br><code style="user-select:all;font-size:15px;word-break:break-all">${esc(key)}</code><br><span class="faint">Account: Curb Appeal Admin (${esc(email)}), time-based</span></li><li>Enter the code it shows.</li></ol>
    <label class="f"><span>6-digit code</span><input class="in" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label>
    <button class="btn primary" type="submit">Turn on</button>
    <div style="text-align:center"><a href="#" data-skip class="small">Skip for now (you can turn it on in Settings → Security)</a></div></div>`);
  f.elements.code.focus();
  f.addEventListener('click', (e) => { if (e.target.closest('[data-skip]')) { e.preventDefault(); start(); } });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/api/crm/security/2fa/enable', { code: f.elements.code.value });
      showLogin('Sign-in codes are on. Sign in with your new password and a code.');
    } catch (err) { $('.err', f).textContent = err.message; }
  });
}
function showForgot() {
  const f = authScreen(`<h1>Reset password</h1><div class="stack"><p class="small muted" style="margin:0">Enter the owner email address. If email is set up, a reset link valid for 30 minutes will be sent.</p>
    <label class="f"><span>Email</span><input class="in" name="email" type="email" required></label>
    <button class="btn primary" type="submit">Send reset link</button><div style="text-align:center"><a href="#" data-back class="small">Back to sign in</a></div></div>`);
  f.addEventListener('click', (e) => { if (e.target.closest('[data-back]')) { e.preventDefault(); showLogin(); } });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/api/auth/reset-request', { email: f.elements.email.value });
      $('.err', f).style.color = 'var(--g7)';
      $('.err', f).textContent = r.emailConfigured ? 'If that is the owner address, a reset link is on its way.' : 'Email is not set up yet, so a link cannot be sent. Change ADMIN_PASSWORD in Netlify instead, then redeploy.';
    } catch (err) { $('.err', f).textContent = err.message; }
  });
}
function showReset(token) {
  const f = authScreen(`<h1>Choose a new password</h1><div class="stack">
    <label class="f"><span>New password (12+ characters)</span><input class="in" name="p1" type="password" autocomplete="new-password" required></label>
    <label class="f"><span>Repeat it</span><input class="in" name="p2" type="password" autocomplete="new-password" required></label>
    <button class="btn primary" type="submit">Save password</button></div>`);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (f.elements.p1.value !== f.elements.p2.value) { $('.err', f).textContent = 'The passwords do not match.'; return; }
    try { await api('POST', '/api/auth/reset', { token, password: f.elements.p1.value }); location.hash = ''; showLogin('Password changed. Sign in with your new password.'); } catch (err) { $('.err', f).textContent = err.message; }
  });
}

// ---------- shell ----------
function counts() {
  const d = S.data;
  const now = notifications(d).now;
  return {
    notifications: now,
    bell: now,
    prospects: d.accounts.filter((a) => a.lifecycle === 'prospect').length,
    proposals: d.proposals.filter((p) => !p.archived && (p.status === 'draft' || OUTSTANDING.includes(p.status))).length,
    tasks: d.tasks.filter((t) => t.status === 'open' && t.due && t.due <= new Date().toISOString().slice(0, 10)).length,
    customers: d.accounts.filter((a) => a.lifecycle === 'customer').length,
  };
}
function shell() {
  app.innerHTML = `<div class="shell">
    <aside class="side" id="side">
      <a class="brand" href="#/overview" aria-label="Curb Appeal admin home">${brand}</a>
      <nav class="nav" aria-label="Main">${navHtml()}</nav>
      <div class="side-foot"><a href="/" target="_blank" rel="noopener">View website ↗</a><br><a href="/admin.html">Residential estimates (classic)</a><br><a href="#" data-signout>Sign out</a></div>
    </aside>
    <div class="main">
      <header class="top">
        <button class="btn ghost icon menu-btn" data-menu aria-label="Menu">${icon('menu')}</button>
        <div class="search">${icon('search')}<input id="gsearch" type="search" placeholder="Search customers, contacts, properties, quotes…" autocomplete="off" aria-label="Search"><span class="kbd">/</span><div class="results" id="gresults" hidden></div></div>
        <div class="grow"></div>
        <a class="btn ghost icon bell" href="#/notifications" aria-label="Notifications" title="Notifications">${icon('bell')}<span class="dot" data-count="bell"></span></a>
        <button class="btn primary" data-quick>${icon('plus')}<span class="qc-label">Create</span></button>
      </header>
      <main class="content" id="page" aria-live="polite"></main>
    </div>
  </div>`;
  const side = $('#side');
  app.addEventListener('click', async (e) => {
    if (e.target.closest('[data-menu]')) side.classList.toggle('open');
    else if (e.target.closest('.nav a')) side.classList.remove('open');
    const fold = e.target.closest('[data-fold]');
    if (fold) {
      const f = folded(); const id = fold.dataset.fold;
      if (f.has(id)) f.delete(id); else f.add(id);
      try { localStorage.setItem(NAV_FOLD_KEY, JSON.stringify([...f])); } catch { /* private mode */ }
      const grp = fold.closest('.nav-group'); grp.classList.toggle('folded', f.has(id)); fold.setAttribute('aria-expanded', String(!f.has(id)));
    }
    if (e.target.closest('[data-signout]')) { e.preventDefault(); await api('POST', '/api/auth/logout'); location.hash = ''; showLogin('Signed out.'); }
    const q = e.target.closest('[data-quick]');
    if (q) popMenu(q, [
      { label: 'Voice note', icon: 'chat', run: () => openVoice({ accountId: location.hash.match(/^#\/accounts\/([^/?]+)/)?.[1] }) },
      { label: 'Prospect', icon: 'prospects', run: newProspect },
      { label: 'Contact', icon: 'contacts', run: () => editRecord('contacts') },
      { label: 'Company', icon: 'companies', run: () => editRecord('accounts') },
      { label: 'Deal', icon: 'pipeline', run: () => editRecord('deals') },
      { label: 'Property', icon: 'properties', run: () => editRecord('properties') },
      { label: 'Quote / proposal', icon: 'proposals', run: () => newQuote() },
      { label: 'Task', icon: 'tasks', run: () => editRecord('tasks') },
    ]);
  });
  mountVoiceButton();
  // global search
  const input = $('#gsearch');
  const box = $('#gresults');
  let sel = -1;
  const show = () => {
    const rs = search(input.value);
    sel = -1;
    if (input.value.trim().length < 2) { box.hidden = true; return; }
    let last = '';
    box.innerHTML = rs.length ? rs.map((r, i) => `${r.g !== last ? `<div class="grp">${esc((last = r.g))}</div>` : ''}<a href="${esc(r.href)}" data-i="${i}"><span class="grow"><strong>${esc(r.label)}</strong>${r.sub ? ` <span class="muted small">${esc(r.sub)}</span>` : ''}</span></a>`).join('') : '<div class="none">No matches.</div>';
    box.hidden = false;
  };
  input.addEventListener('input', show);
  input.addEventListener('focus', show);
  input.addEventListener('keydown', (e) => {
    const links = $$('a', box);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(0, Math.min(links.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
      links.forEach((l, i) => l.classList.toggle('on', i === sel));
    } else if (e.key === 'Enter' && links[Math.max(0, sel)]) { location.hash = links[Math.max(0, sel)].getAttribute('href'); box.hidden = true; input.blur(); }
    else if (e.key === 'Escape') { box.hidden = true; input.blur(); }
  });
  box.addEventListener('click', () => { box.hidden = true; input.value = ''; });
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('.search')) box.hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { e.preventDefault(); input.focus(); }
  });
}
function paintNav(route) {
  const c = counts();
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === route || (route === 'accounts' && a.dataset.nav === 'prospects')));
  for (const [k, v] of Object.entries(c)) { const el = $(`[data-count="${k}"]`); if (el) { el.textContent = v || ''; el.classList.toggle('hot', (k === 'notifications' || k === 'bell') && v > 0); } }
  // A folded section still shows what's inside it, and opens itself for the page you're on.
  for (const [g, items] of NAV_GROUPS) {
    if (!g) continue;
    const id = g.toLowerCase();
    const el = $(`[data-gcount="${id}"]`);
    if (el) el.textContent = items.reduce((n, [k]) => n + (Number(c[k]) || 0), 0) || '';
    if (items.some(([k]) => k === route || (route === 'accounts' && k === 'prospects'))) $(`[data-group="${id}"]`)?.classList.remove('folded');
  }
}

// ---------- updates ----------
// A tab opened before a deploy still holds the old files; mixing them with new
// ones breaks pages. Each deploy writes /admin/version.txt: when it changes,
// reload (form drafts are kept in this browser, so nothing typed is lost).
let siteVersion = null;
let lastCheck = 0;
const anyModalOpen = () => Boolean(document.querySelector('.modal-back'));
async function newVersionOut() {
  if (Date.now() - lastCheck < 30_000) return false;
  lastCheck = Date.now();
  try {
    const r = await fetch(`/admin/version.txt?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return false;
    const v = (await r.text()).trim();
    if (!siteVersion) { siteVersion = v; return false; }
    return v !== siteVersion;
  } catch { return false; }
}
const STALE = /does not provide an export|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;
function reloadForUpdate() {
  try { if (Date.now() - Number(sessionStorage.getItem('ca_reloaded') || 0) < 20_000) return false; sessionStorage.setItem('ca_reloaded', String(Date.now())); } catch { /* */ }
  location.reload();
  return true;
}
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && !anyModalOpen() && await newVersionOut()) reloadForUpdate(); });

// ---------- routing ----------
let cleanup = null;
async function route() {
  if (!anyModalOpen() && await newVersionOut() && reloadForUpdate()) return;
  const hash = location.hash.replace(/^#\/?/, '');
  const [pathPart, query = ''] = hash.split('?');
  const [name = 'overview', ...rest] = pathPart.split('/').filter(Boolean);
  if (name === 'reset') return;
  const key = PAGES[name] ? name : 'overview';
  paintNav(key);
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  // A fresh element per page, so one page's event listeners never leak into the next.
  const old = $('#page');
  const el = old.cloneNode(false);
  old.replaceWith(el);
  try {
    const mod = await PAGES[key]();
    cleanup = (await mod.render(el, { name: key, id: rest[0], rest, query: new URLSearchParams(query) })) || null;
    const h = $('h1', el);
    document.title = `${h ? h.textContent : 'Admin'} — Curb Appeal`;
  } catch (err) {
    console.error(err);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-reload]')) location.reload(); });
    if (STALE.test(err.message || '') && reloadForUpdate()) { el.innerHTML = '<div class="panel"><div class="empty"><strong>The admin was just updated. Reloading…</strong></div></div>'; return; }
    el.innerHTML = `<div class="panel"><div class="empty"><strong>Something went wrong loading this page.</strong>${esc(err.message)}<div style="margin-top:12px"><button class="btn" data-reload>Reload the page</button></div><div class="small muted" style="margin-top:8px">Anything you saved is safe. Unsaved form entries are kept as drafts.</div></div></div>`;
  }
}

async function start() {
  try { await load(); } catch (err) {
    if (err.status === 401 || err.status === 403) return showLogin();
    // A server or storage hiccup is not a sign-out: offer a retry, keep the session.
    const f = authScreen(`<h1>Couldn't load the portal</h1><div class="stack"><p class="small muted" style="margin:0;text-align:center">${esc(err.message || 'Something went wrong.')} You are still signed in.</p><button class="btn primary" type="submit">Try again</button></div>`);
    f.addEventListener('submit', (e) => { e.preventDefault(); start(); });
    return;
  }
  loadIntegrations().catch(() => {});
  shell();
  window.addEventListener('hashchange', route);
  window.addEventListener('ca:data', () => { paintNav(location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'overview'); route(); });
  if (!location.hash || location.hash === '#' || location.hash === '#/') location.hash = '#/overview';
  else route();
  if (/[?&]voice=1/.test(location.hash)) openVoice({});
}
window.addEventListener('ca:signed-out', () => { if ($('.shell')) { toast('Your session ended. Please sign in again.', true); showLogin(); } });

(async () => {
  const m = location.hash.match(/^#\/reset\/([A-Za-z0-9_-]+)/);
  if (m) return showReset(m[1]);
  try {
    const me = await api('GET', '/api/me');
    if (me.user?.role === 'admin') return start();
  } catch { /* not signed in */ }
  showLogin();
})();
