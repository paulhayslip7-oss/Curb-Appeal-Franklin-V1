// Scratch notes: jot, dictate, paste or email anything; Claude sorts it into
// the right customers (new or existing) and Paul reviews before it is saved.

import { $, $$, api, esc, icon, toast, ago } from '../ui.js';
import { S, load, get, accName, LOST_REASONS } from '../state.js';

const DRAFT_KEY = 'ca_notes_draft';
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* private mode */ } } };
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const SOURCE = { typed: 'Typed', voice: 'Dictated', email: 'Emailed' };
const STATUS = { pending: ['Sorting…', 'gold'], review: ['Ready to review', 'blue'], failed: ['Not sorted', 'red'], applied: ['Saved to CRM', 'green'], discarded: ['Discarded', ''] };
const TYPE_LABEL = { in_person: 'In person', call: 'Call', text: 'Text', email: 'Email', meeting: 'Meeting', note: 'Note', other: 'Other' };
let tab = 'review';

export const notesToReview = (d = S.data) => (d.notes || []).filter((n) => n.status === 'review' || n.status === 'failed').length;

export function render(el) {
  const inbound = S.data.settings?.notesInbound?.token ? `${location.origin}/api/notes/inbound/${S.data.settings.notesInbound.token}` : '';
  el.innerHTML = `<div class="ph"><div><h1>Scratch Notes</h1><div class="sub">Write it the way you'd text yourself. Several customers in one note is fine. Claude sorts it into the right customers and you check it before anything is saved.</div></div></div>
    <div class="panel nb-compose"><div class="bd">
      <textarea class="in" id="ntext" rows="5" placeholder="e.g. Smith on Lewisburg Pike, Jen 615-555-0142, half acre, quoted $180/mo weekly + mulch in spring. Call back Fri.&#10;Hendersons said yes, want to start first week of March.&#10;Jones went with a cheaper crew.">${esc(ls.get(DRAFT_KEY) || '')}</textarea>
      <div class="row nb-bar">
        ${Recognition ? `<button class="btn" data-mic>${icon('chat')}<span>Dictate</span></button>` : '<span class="small muted">Tip: use your keyboard\'s mic to dictate.</span>'}
        <div class="grow"></div>
        <span class="small faint hide-m">Ctrl/⌘ + Enter</span>
        <button class="btn primary" data-send>${icon('check')}Sort with AI</button>
      </div>
      <div class="small muted" style="margin-top:6px">${inbound ? `Or email notes to your private address (set up in <a href="#/settings?tab=integrations">Settings → Integrations</a>).` : 'You can also email notes in: set it up under <a href="#/settings?tab=integrations">Settings → Integrations</a>.'}${S.integrations?.ai?.configured === false ? ' <strong>AI sorting is not set up yet (ANTHROPIC_API_KEY): notes are saved and sorted once it is.</strong>' : ''}</div>
      <div class="err" id="nerr"></div>
    </div></div>
    <div class="tabs" id="ntabs"></div>
    <div id="nlist" class="stack"></div>`;

  const notes = () => [...(S.data.notes || [])].sort((a, b) => b.at.localeCompare(a.at));
  const shown = () => notes().filter((n) => (tab === 'review' ? ['pending', 'review', 'failed'].includes(n.status) : n.status !== 'discarded' || tab === 'all'));
  const paintTabs = () => {
    const open = notes().filter((n) => ['pending', 'review', 'failed'].includes(n.status)).length;
    $('#ntabs', el).innerHTML = `<button data-tab="review" class="${tab === 'review' ? 'on' : ''}">To review<span class="cnt">${open}</span></button><button data-tab="all" class="${tab === 'all' ? 'on' : ''}">All notes<span class="cnt">${notes().length}</span></button>`;
  };
  const paintList = () => {
    paintTabs();
    const list = shown();
    $('#nlist', el).innerHTML = list.length ? list.map((n) => `<div class="panel nb-note" data-note="${n.id}">${card(n)}</div>`).join('') : `<div class="panel"><div class="empty"><strong>${tab === 'review' ? 'Nothing to review.' : 'No notes yet.'}</strong>Write a note above and Claude will sort it.</div></div>`;
  };
  const replace = (n) => {
    const i = S.data.notes.findIndex((x) => x.id === n.id);
    if (i >= 0) S.data.notes[i] = n; else S.data.notes.push(n);
    const box = $(`[data-note="${n.id}"]`, el);
    if (box) box.innerHTML = card(n); else paintList();
    paintTabs();
    window.dispatchEvent(new CustomEvent('ca:counts'));
  };

  async function organize(id, reply = '') {
    const n = S.data.notes.find((x) => x.id === id);
    if (n) replace({ ...n, status: n.status === 'review' && !reply ? 'review' : 'pending', _busy: true });
    try { replace((await api('POST', `/api/crm/notes/${id}/organize`, reply ? { reply } : {})).record); } catch (err) { toast(err.message, true); replace({ ...S.data.notes.find((x) => x.id === id), _busy: false, status: 'failed', error: err.message }); }
  }

  async function send() {
    const ta = $('#ntext', el);
    const text = ta.value.trim();
    $('#nerr', el).textContent = '';
    if (text.length < 2) { $('#nerr', el).textContent = 'Write a note first.'; return; }
    const btn = $('[data-send]', el);
    btn.disabled = true;
    try {
      const n = (await api('POST', '/api/crm/notes', { text, source: usedMic ? 'voice' : 'typed' })).record;
      ta.value = '';
      ls.set(DRAFT_KEY, '');
      usedMic = false;
      tab = 'review';
      S.data.notes.push(n);
      paintList();
      organize(n.id);
    } catch (err) { $('#nerr', el).textContent = err.message; } finally { btn.disabled = false; }
  }

  function collect(box, n) {
    const out = [];
    $$('[data-upd]', box).forEach((u) => {
      const i = Number(u.dataset.upd);
      if (!$('[data-inc]', u).checked) return;
      const p = structuredClone(n.result.updates[i]);
      const accV = $('[data-f="acc"]', u).value;
      if (accV === '__new') p.account = { ...p.account, match: 'new', newName: $('[data-f="newName"]', u).value.trim() || p.account.newName };
      else if (accV) { if (p.account.accountId !== accV && p.contact.match === 'existing') p.contact.match = 'none'; p.account = { ...p.account, match: 'existing', accountId: accV }; } else p.account = { ...p.account, match: 'none' };
      p.organizedNote = $('[data-f="note"]', u).value;
      p.activityType = $('[data-f="type"]', u).value;
      p.stageId = $('[data-f="stage"]', u).value;
      p.nextFollowUp = $('[data-f="fu"]', u).value;
      p.lostReasonCode = $('[data-f="why"]', u)?.value || '';
      const m = $('[data-f="monthly"]', u).value.replace(/[^\d.]/g, '');
      p.estimatedMonthlyCents = m ? Math.round(Number(m) * 100) : null;
      if ($('[data-f="con"]', u) && !$('[data-f="con"]', u).checked) p.contact.match = 'none';
      if ($('[data-f="prop"]', u) && !$('[data-f="prop"]', u).checked) p.property = { address: '', city: '', notes: '' };
      p.tasks = $$('[data-task]', u).filter((t) => $('input[type=checkbox]', t).checked).map((t) => ({ title: $('[data-f="tt"]', t).value.trim(), due: $('[data-f="td"]', t).value, priority: 'normal' })).filter((t) => t.title);
      if (p.stageId === 'lost' && !p.lostReasonCode) throw new Error(`Choose why ${accLabel(p)} said no.`);
      out.push(p);
    });
    return out;
  }

  let rec = null;
  let usedMic = false;
  el.addEventListener('input', (e) => {
    if (e.target.id === 'ntext') ls.set(DRAFT_KEY, e.target.value);
    const st = e.target.closest('[data-f="stage"]');
    if (st) { const w = $('[data-why]', st.closest('[data-upd]')); if (w) w.hidden = st.value !== 'lost'; }
    const acc = e.target.closest('[data-f="acc"]');
    if (acc) { const nn = $('[data-f="newName"]', acc.closest('[data-upd]')); if (nn) nn.hidden = acc.value !== '__new'; }
  });
  el.addEventListener('keydown', (e) => {
    if (e.target.id === 'ntext' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
    if (e.target.matches('[data-reply]') && e.key === 'Enter') { e.preventDefault(); $('[data-act="reply"]', e.target.closest('[data-note]'))?.click(); }
  });
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; paintList(); return; }
    if (e.target.closest('[data-send]')) return send();
    if (e.target.closest('[data-mic]')) {
      const b = e.target.closest('[data-mic]');
      if (rec) { rec.stop(); return; }
      rec = new Recognition();
      rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US';
      const ta = $('#ntext', el);
      let base = ta.value ? `${ta.value.trim()} ` : '';
      rec.onresult = (ev) => { let interim = ''; for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) base += `${r[0].transcript.trim()} `; else interim += r[0].transcript; } ta.value = (base + interim).trimStart(); ls.set(DRAFT_KEY, ta.value); };
      rec.onerror = (ev) => { if (ev.error === 'not-allowed') $('#nerr', el).textContent = 'Microphone access was blocked. Allow it in your browser settings, or use keyboard dictation.'; };
      rec.onend = () => { rec = null; b.classList.remove('on'); $('span', b).textContent = 'Dictate'; };
      rec.start(); usedMic = true; b.classList.add('on'); $('span', b).textContent = 'Stop';
      return;
    }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const box = a.closest('[data-note]');
    const n = S.data.notes.find((x) => x.id === box.dataset.note);
    try {
      if (a.dataset.act === 'retry' || a.dataset.act === 'resort') return organize(n.id);
      if (a.dataset.act === 'reply') { const v = $('[data-reply]', box).value.trim(); if (v) organize(n.id, v); return; }
      if (a.dataset.act === 'discard') { replace((await api('POST', `/api/crm/notes/${n.id}/discard`)).record); toast('Discarded'); return; }
      if (a.dataset.act === 'save') {
        const updates = collect(box, n);
        if (!updates.length) { toast('Tick at least one update, or discard the note.', true); return; }
        a.disabled = true;
        const r = (await api('POST', `/api/crm/notes/${n.id}/apply`, { updates })).record;
        await load();
        replace(r);
        toast(`Saved ${updates.length} update${updates.length > 1 ? 's' : ''} to the CRM`);
      }
    } catch (err) { a.disabled = false; toast(err.message, true); }
  });

  paintList();
  // Sort anything still waiting (emailed in, or a request that timed out).
  for (const n of notes().filter((x) => x.status === 'pending' && Date.now() - Date.parse(x.at) > 5000).slice(0, 3)) organize(n.id);
}

function accLabel(p) {
  return p.account?.match === 'existing' ? accName(p.account.accountId) : p.account?.match === 'new' ? p.account.newName : 'this customer';
}

function card(n) {
  const [label, tone] = STATUS[n.status] || ['', ''];
  const head = `<div class="hd"><div class="nb-head"><span class="b outline">${esc(SOURCE[n.source] || 'Note')}${n.source === 'email' && n.from ? ` · ${esc(n.from)}` : ''}</span><span class="small muted">${esc(ago(n.at))}</span></div><div class="tools"><span class="b ${tone}">${n._busy ? 'Sorting…' : label}</span></div></div>`;
  const original = `<div class="nb-orig${n.status === 'applied' || n.status === 'discarded' ? ' short' : ''}">${esc(n.text)}${(n.thread || []).map((t) => `<div class="nb-reply">↳ ${esc(t.text)}</div>`).join('')}</div>`;
  if (n.status === 'pending' || n._busy) return `${head}<div class="bd">${original}<div class="nb-wait"><span class="spin"></span>Claude is matching this to your customers…</div></div>`;
  if (n.status === 'failed') return `${head}<div class="bd">${original}<div class="err" style="margin:8px 0">${esc(n.error || 'This note could not be sorted.')}</div><div class="row"><button class="btn primary sm" data-act="retry">${icon('refresh')}Try again</button><button class="btn sm ghost" data-act="discard">Discard</button></div></div>`;
  if (n.status === 'discarded') return `${head}<div class="bd">${original}</div>`;
  if (n.status === 'applied') {
    return `${head}<div class="bd">${original}<div class="nb-done">${(n.results || []).map((r, i) => { const u = (n.updates || [])[i] || {}; return `<div>✓ ${r.accountId ? `<a href="#/accounts/${r.accountId}">${esc(accName(r.accountId))}</a>` : 'General note'}${u.summary ? ` — ${esc(u.summary)}` : ''}${r.created?.length ? ` <span class="small muted">(added ${esc(r.created.join(', '))})</span>` : ''}${r.taskIds?.length ? ` <span class="small muted">· ${r.taskIds.length} task${r.taskIds.length > 1 ? 's' : ''}</span>` : ''}</div>`; }).join('')}</div></div>`;
  }
  const res = n.result || { updates: [], questions: [] };
  const qs = [...(res.questions || []), ...res.updates.flatMap((u) => (u.questions || []).map((q) => `${accLabel(u)}: ${q}`))];
  const accounts = S.data.accounts.filter((a) => a.lifecycle !== 'archived').sort((a, b) => a.name.localeCompare(b.name));
  const upd = (u, i) => {
    const accV = u.account.match === 'existing' ? u.account.accountId : u.account.match === 'new' ? '__new' : '';
    const deal = u.account.match === 'existing' && S.data.deals.find((x) => x.accountId === u.account.accountId && ['open', 'won'].includes(S.data.stages.find((s) => s.id === x.stageId)?.kind));
    const curStage = deal && S.data.stages.find((s) => s.id === deal.stageId);
    return `<div class="nb-upd" data-upd="${i}">
      <div class="nb-uh"><label class="check"><input type="checkbox" data-inc checked></label>
        <select class="in sm" data-f="acc" aria-label="Customer"><option value="">— Not about a customer —</option>${u.account.match === 'new' ? `<option value="__new" selected>New customer</option>` : '<option value="__new">New customer…</option>'}${accounts.map((a) => `<option value="${a.id}"${a.id === accV ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
        <input class="in sm" data-f="newName" value="${esc(u.account.newName || '')}" placeholder="New customer name"${accV === '__new' ? '' : ' hidden'}>
        ${u.account.match === 'new' ? '<span class="b gold">New</span>' : ''}</div>
      ${u.summary ? `<div class="nb-sum">${esc(u.summary)}</div>` : ''}
      <textarea class="in" data-f="note" rows="${Math.min(8, Math.max(2, (u.organizedNote || '').split('\n').length))}">${esc(u.organizedNote)}</textarea>
      <div class="nb-fields">
        <label class="f"><span>Stage${curStage ? ` (now ${esc(curStage.name)})` : ''}</span><select class="in sm" data-f="stage"><option value="">No change</option>${S.data.stages.map((s) => `<option value="${s.id}"${s.id === u.stageId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label class="f" data-why${u.stageId === 'lost' ? '' : ' hidden'}><span>Why not? *</span><select class="in sm" data-f="why"><option value="">Choose…</option>${LOST_REASONS.map(([k, t]) => `<option value="${k}"${k === u.lostReasonCode ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="f"><span>Next follow-up</span><input class="in sm" type="date" data-f="fu" value="${esc(u.nextFollowUp)}"></label>
        <label class="f"><span>Monthly price</span><input class="in sm" data-f="monthly" inputmode="decimal" placeholder="$" value="${u.estimatedMonthlyCents ? (u.estimatedMonthlyCents / 100).toFixed(2).replace(/\.00$/, '') : ''}"></label>
        <label class="f"><span>Logged as</span><select class="in sm" data-f="type">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}"${k === u.activityType ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      ${u.lostReason ? `<div class="small muted">Reason noted: ${esc(u.lostReason)}</div>` : ''}
      ${u.contact.match === 'new' ? `<label class="check small nb-chk"><input type="checkbox" data-f="con" checked><span>Add contact <strong>${esc(`${u.contact.firstName} ${u.contact.lastName}`.trim())}</strong>${[u.contact.phone, u.contact.email].filter(Boolean).map((x) => ` · ${esc(x)}`).join('')}</span></label>` : u.contact.match === 'existing' ? `<div class="small muted">Contact: ${esc((() => { const c = get('contacts', u.contact.contactId); return c ? `${c.firstName} ${c.lastName}`.trim() : ''; })())}</div>` : ''}
      ${u.property.address ? `<label class="check small nb-chk"><input type="checkbox" data-f="prop" checked><span>Add property <strong>${esc(u.property.address)}</strong>${u.property.city ? `, ${esc(u.property.city)}` : ''}${u.property.notes ? ` <span class="muted">— ${esc(u.property.notes)}</span>` : ''}</span></label>` : u.property.notes ? `<div class="small muted">Property notes: ${esc(u.property.notes)}</div>` : ''}
      ${u.tasks.length ? `<div class="flabel">Follow-up tasks</div>${u.tasks.map((t) => `<div class="row nb-task" data-task><input type="checkbox" checked aria-label="Keep task"><input class="in sm grow" data-f="tt" value="${esc(t.title)}"><input class="in sm" type="date" data-f="td" value="${esc(t.due)}"></div>`).join('')}` : ''}
      ${u.servicesOfInterest?.length ? `<div class="small">${u.servicesOfInterest.map((x) => `<span class="b outline">${esc(x)}</span>`).join(' ')}</div>` : ''}
    </div>`;
  };
  return `${head}<div class="bd">
    <details class="nb-src"><summary class="small muted">Your note</summary>${original}</details>
    ${qs.length ? `<div class="nb-q"><div><strong>Claude needs a quick answer:</strong><ul>${qs.map((q) => `<li>${esc(q)}</li>`).join('')}</ul></div><div class="row"><input class="in sm grow" data-reply placeholder="Type your answer…"><button class="btn sm" data-act="reply">Answer &amp; re-sort</button></div></div>` : ''}
    ${res.updates.length ? res.updates.map(upd).join('') : '<div class="empty small">Claude found nothing to file from this note. Add detail, answer above, or discard it.</div>'}
    <div class="row nb-foot"><button class="btn primary" data-act="save"${res.updates.length ? '' : ' disabled'}>${icon('check')}Save to CRM</button><button class="btn" data-act="resort">${icon('refresh')}Re-sort</button><div class="grow"></div><button class="btn ghost" data-act="discard">Discard</button></div>
  </div>`;
}
