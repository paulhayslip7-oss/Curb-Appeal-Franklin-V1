// Small UI toolkit for the admin portal: escaping, formatting, icons,
// modals, forms, toasts and the API client.

import { money as fmtMoney, toCents, toQty, qtyText } from '/js/proposal-calc.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const money = (c, o) => fmtMoney(c, o);
export const moneyWhole = (c) => (c === null || c === undefined ? '—' : fmtMoney(Math.round(c / 100) * 100, { whole: true }));
export { toCents, toQty, qtyText };
export const centsInput = (c) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
export function fmtDate(iso, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!iso) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-US', opts);
}
export function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(iso);
}
export const daysSince = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso)) / 864e5)) : null);
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- icons (1.5px line, 24 grid) ----------
const P = {
  overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 9h8V3h-8z"/>',
  prospects: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/>',
  contacts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 5.5a3 3 0 0 1 0 6M18 14.5c1.9.6 3.1 2.4 3.5 5.5"/>',
  companies: '<path d="M4 21V5l8-3v19M12 21V9l8 3v9M2 21h20M7 8h2M7 12h2M7 16h2M15 14h2M15 17h2"/>',
  properties: '<path d="M3 11 12 4l9 7M5 9.5V20h14V9.5M10 20v-6h4v6"/>',
  pipeline: '<path d="M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v7h-4z"/>',
  proposals: '<path d="M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6M9 8h2"/>',
  contracts: '<path d="M6 3h9l4 4v14H6zM9 13l2 2 4-4M14 3v5h5"/>',
  customers: '<path d="M12 21s-7-4.4-7-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7 3.5C19 16.6 12 21 12 21z"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11M4 5.5l1 1 2-2M4 11.5l1 1 2-2M4 17.5l1 1 2-2"/>',
  services: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  reports: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  expenses: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3"/>',
  marketing: '<path d="M3 10v4h3l7 5V5L6 10zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  mail: '<path d="M3 6h18v12H3zM3 7l9 6 9-6"/>',
  note: '<path d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  pdf: '<path d="M14 3H6v18h12V7zM14 3v4h4M12 11v6M9 14l3 3 3-3"/>',
  send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
  copy: '<path d="M8 8h12v12H8zM4 16V4h12"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  users: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  sign: '<path d="M3 17c3 0 4-6 6-6s1 5 3 5 2-3 4-3 2 2 5 2M3 21h18"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  archive: '<path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 13a8 8 0 0 0 14.9 3M5 3v5h5M19 21v-5h-5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
};
export const icon = (name, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// ---------- API ----------
export class ApiError extends Error {}
export async function api(method, url, body, { raw = false } = {}) {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw && res.ok) return res;
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok) {
    const err = new ApiError(data?.error || `Request failed (${res.status}).`);
    err.status = res.status;
    err.data = data;
    if (res.status === 401 && !url.startsWith('/api/auth')) window.dispatchEvent(new CustomEvent('ca:signed-out'));
    throw err;
  }
  return data;
}

// ---------- toast ----------
export function toast(text, bad = false) {
  $('.toast')?.remove();
  const el = document.createElement('div');
  el.className = `toast${bad ? ' bad' : ''}`;
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), bad ? 5000 : 2600);
}

// ---------- modal ----------
/**
 * Opens a modal. `onSubmit(form, modalEl)` may return false to keep it open
 * or throw to show an error. Resolves with onSubmit's value, or null when closed.
 */
// Drafts: what is typed into a form is kept in this browser until it is saved,
// so closing the form, an error or a page reload never loses it.
const DRAFT_PREFIX = 'ca_draft:';
const DRAFT_DAYS = 14;
const draftStore = {
  get(key) { try { const d = JSON.parse(localStorage.getItem(DRAFT_PREFIX + key) || 'null'); return d && Date.now() - d.at < DRAFT_DAYS * 864e5 ? d : null; } catch { return null; } },
  set(key, values) { try { localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ at: Date.now(), values })); } catch { /* private mode or full */ } },
  clear(key) { try { localStorage.removeItem(DRAFT_PREFIX + key); } catch { /* */ } },
};
const formValues = (form) => Object.fromEntries([...form.elements].filter((el) => el.name && el.type !== 'file' && el.type !== 'password' && el.type !== 'hidden').map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]));
const setFormValues = (form, values) => {
  for (const el of form.elements) {
    if (!el.name || !(el.name in values)) continue;
    if (el.type === 'checkbox') el.checked = Boolean(values[el.name]);
    else if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === values[el.name])) continue;
    else el.value = values[el.name];
  }
};

export function modal({ title, body, submit = 'Save', cancel = 'Cancel', wide = false, xwide = false, onOpen, onSubmit, danger = false, footer = true, draft = null }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<form class="modal${wide ? ' wide' : ''}${xwide ? ' xwide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
      <div class="mh"><h2>${esc(title)}</h2><button type="button" class="btn ghost icon x" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="mb">${body}<div class="err" role="alert"></div></div>
      ${footer ? `<div class="mf">${cancel ? `<button type="button" class="btn" data-close>${esc(cancel)}</button>` : ''}${submit ? `<button class="btn ${danger ? 'danger' : 'primary'}" type="submit">${esc(submit)}</button>` : ''}</div>` : ''}
    </form>`;
    const form = $('form', back);
    const close = (v = null) => { if (draft && v !== null && v !== false) draftStore.clear(draft); back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    back.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', form);
      if (btn) btn.disabled = true;
      $('.err', form).textContent = '';
      try {
        const out = onSubmit ? await onSubmit(form, back) : true;
        if (out === false) { if (btn) btn.disabled = false; return; }
        close(out);
      } catch (err) {
        if (draft) draftStore.set(draft, formValues(form));
        $('.err', form).textContent = `${err.message}${draft ? ' Your entries are kept: fix the problem and press Save again.' : ''}`;
        if (btn) btn.disabled = false;
      }
    });
    document.body.append(back);
    if (draft) {
      const blank = formValues(form);
      const saved = draftStore.get(draft);
      const changed = saved && Object.entries(saved.values).some(([k, v]) => v !== blank[k] && v !== '' && v !== false);
      if (changed) {
        setFormValues(form, saved.values);
        const note = document.createElement('div');
        note.className = 'draft-note';
        note.innerHTML = `<span>Restored what you typed ${esc(new Date(saved.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}. It wasn't saved yet.</span><button type="button" class="btn sm ghost" data-draft-clear>Start over</button>`;
        $('.mb', form).prepend(note);
        note.querySelector('[data-draft-clear]').addEventListener('click', () => { setFormValues(form, blank); draftStore.clear(draft); note.remove(); });
      }
      let t = null;
      const keep = () => { clearTimeout(t); t = setTimeout(() => draftStore.set(draft, formValues(form)), 250); };
      form.addEventListener('input', keep);
      form.addEventListener('change', keep);
      // Save right away on errors and when the page is hidden or closed.
      window.addEventListener('pagehide', () => draftStore.set(draft, formValues(form)), { once: true });
    }
    onOpen?.(form, close);
    ($('[autofocus]', form) || $('input:not([type=hidden]), select, textarea', form))?.focus();
  });
}
export const confirmBox = (title, text, { submit = 'Confirm', danger = false } = {}) => modal({ title, body: `<p style="margin:0">${text}</p>`, submit, danger, onSubmit: () => true });

// ---------- form fields ----------
/**
 * fields: [{ name, label, type, value, options:[[v,l]], placeholder, span, required, hint }]
 * types: text email tel url date number money textarea select checkbox tags
 */
export function fieldsHtml(fields, cols = 2) {
  return `<div class="grid${cols}">${fields.map((f) => {
    const v = f.value ?? '';
    const span = f.span === 'full' ? ' full' : f.span === 2 ? ' span2' : '';
    const req = f.required ? ' required' : '';
    let input;
    if (f.type === 'textarea') input = `<textarea class="in" name="${f.name}" rows="${f.rows || 3}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
    else if (f.type === 'select') input = `<select class="in" name="${f.name}"${req}>${(f.options || []).map(([ov, ol]) => `<option value="${esc(ov)}"${String(ov) === String(v ?? '') ? ' selected' : ''}>${esc(ol)}</option>`).join('')}</select>`;
    else if (f.type === 'checkbox') return `<label class="check${span}"><input type="checkbox" name="${f.name}"${v ? ' checked' : ''}> ${esc(f.label)}</label>`;
    else if (f.type === 'money') input = `<input class="in money" name="${f.name}" inputmode="decimal" value="${esc(v === null || v === '' ? '' : centsInput(v))}" placeholder="${esc(f.placeholder || '0.00')}">`;
    else if (f.type === 'tags') input = `<input class="in" name="${f.name}" value="${esc(Array.isArray(v) ? v.join(', ') : v)}" placeholder="${esc(f.placeholder || 'comma, separated')}">`;
    else input = `<input class="in" type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}"${req}${f.type === 'number' ? ' step="any"' : ''}>`;
    return `<label class="f${span}"><span>${esc(f.label)}${f.required ? ' *' : ''}</span>${input}${f.hint ? `<div class="small faint" style="margin-top:3px">${esc(f.hint)}</div>` : ''}</label>`;
  }).join('')}</div>`;
}
export function readFields(form, fields) {
  const out = {};
  for (const f of fields) {
    const el = form.elements[f.name];
    if (!el) continue;
    if (f.type === 'checkbox') out[f.name] = el.checked;
    else if (f.type === 'money') out[f.name] = el.value.trim() === '' ? null : toCents(el.value);
    else if (f.type === 'tags') out[f.name] = el.value.split(',').map((s) => s.trim()).filter(Boolean);
    else if (f.type === 'number') out[f.name] = el.value === '' ? null : Number(el.value);
    else out[f.name] = el.value.trim();
    if (f.required && (out[f.name] === '' || out[f.name] === null)) throw new Error(`${f.label} is required.`);
  }
  return out;
}
export const formModal = (title, fields, onSave, opts = {}) => modal({ title, wide: opts.wide, draft: opts.draft === undefined ? (/^New /.test(title) ? `form:${title}` : null) : opts.draft, body: (opts.before || '') + fieldsHtml(fields, opts.cols || 2) + (opts.after || ''), submit: opts.submit || 'Save', onOpen: opts.onOpen, onSubmit: async (form) => onSave(readFields(form, fields), form) });

export function popMenu(anchor, items) {
  document.querySelector('.menu')?.remove();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}">${it.icon ? icon(it.icon) : ''}${esc(it.label)}</button>`).join('');
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + window.scrollY + 4}px`;
  m.style.left = `${Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right + window.scrollX - m.offsetWidth))}px`;
  const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } };
  setTimeout(() => document.addEventListener('mousedown', off));
  m.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    m.remove();
    document.removeEventListener('mousedown', off);
    items[Number(b.dataset.i)].run();
  });
}

export const download = async (url, fallbackName) => {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) { let m = 'Download failed.'; try { m = (await res.json()).error || m; } catch { /* */ } throw new Error(m); }
  const blob = await res.blob();
  const name = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};
export const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = () => reject(new Error('Could not read that file.'));
  r.readAsDataURL(file);
});
