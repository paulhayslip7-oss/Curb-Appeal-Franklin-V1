// Notifications: follow-ups that need attention now, estimates that were never
// marked sent, and open deals with no next step. The badge counts "now" items.

import { $, esc, icon, fmtDate, api, today, toast } from '../ui.js';
import { S, get, accName, stage, lockedVersion, contactsOf } from '../state.js';
import { editRecord } from '../forms.js';

const DAY = 864e5;
const reload = async () => { const { load } = await import('../state.js'); await load(); window.dispatchEvent(new CustomEvent('ca:data')); };

/** Everything the page shows, also used for the sidebar and bell counts. */
export function notifications(d = S.data) {
  const t = today();
  const week = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
  const open = d.tasks.filter((x) => x.status === 'open' && x.due);
  const overdue = open.filter((x) => x.due < t).sort((a, b) => a.due.localeCompare(b.due));
  const dueToday = open.filter((x) => x.due === t);
  const soon = open.filter((x) => x.due > t && x.due <= week).sort((a, b) => a.due.localeCompare(b.due));
  const unsent = d.proposals.filter((p) => !p.archived && p.status === 'ready' && !p.sentAt && lockedVersion(p) && Date.now() - Date.parse(lockedVersion(p).lockedAt) > DAY);
  const stageOf = (x) => d.stages.find((s) => s.id === x.stageId);
  const noStep = d.deals.filter((x) => stageOf(x)?.kind === 'open' && !open.some((k) => k.dealId === x.id) && !d.tasks.some((k) => k.status === 'open' && k.accountId === x.accountId));
  const notes = (d.notes || []).filter((n) => n.status === 'review' || n.status === 'failed');
  return { overdue, dueToday, soon, unsent, noStep, notes, now: overdue.length + dueToday.length + unsent.length + notes.length };
}

const phoneOf = (accountId) => {
  const a = get('accounts', accountId);
  const cs = contactsOf(accountId);
  return (cs.find((c) => c.decisionMaker && c.phone) || cs.find((c) => c.phone))?.phone || a?.phone || '';
};
const contactLinks = (accountId) => {
  const ph = phoneOf(accountId).replace(/[^\d+]/g, '');
  return ph ? `<a class="btn sm" href="tel:${esc(ph)}">${icon('phone')}Call</a><a class="btn sm" href="sms:${esc(ph)}">${icon('chat')}Text</a>` : '';
};

export function render(el) {
  const n = notifications();
  const t = today();
  const task = (x) => {
    const late = x.due < t ? Math.round((Date.parse(t) - Date.parse(x.due)) / DAY) : 0;
    const deal = x.dealId && get('deals', x.dealId);
    return `<div class="list-row nt">
      <div class="grow"><div><strong>${x.accountId ? `<a href="#/accounts/${x.accountId}">${esc(accName(x.accountId))}</a> · ` : ''}${esc(x.title.replace(/:\s*[^:]*$/, '') || x.title)}</strong></div>
        <div class="small muted">${late ? `<span class="late">${late} day${late > 1 ? 's' : ''} overdue</span> · ` : ''}${esc(fmtDate(x.due, { weekday: 'short', month: 'short', day: 'numeric' }))}${deal ? ` · ${esc(stage(deal.stageId)?.name || '')}` : ''}</div>
        ${x.notes ? `<div class="small" style="white-space:pre-wrap;margin-top:3px">${esc(x.notes)}</div>` : ''}</div>
      <div class="nt-act">${contactLinks(x.accountId)}
        <button class="btn sm" data-snooze="${x.id}" title="Remind me later">${icon('clock')}Snooze</button>
        <button class="btn sm primary" data-done="${x.id}">✓ Done</button></div></div>`;
  };
  const section = (title, rows, empty, cls = '') => `<div class="panel ${cls}"><div class="hd"><h2>${title} <span class="cnt">${rows.length}</span></h2></div><div class="bd flush">${rows.length ? rows.join('') : `<div class="empty small">${empty}</div>`}</div></div>`;
  const unsent = n.unsent.map((p) => `<div class="list-row nt"><div class="grow"><div><strong><a href="#/accounts/${p.accountId}">${esc(accName(p.accountId))}</a> · Estimate finalized but not marked sent</strong></div>
      <div class="small muted">${esc(p.number)} · finalized ${esc(fmtDate(lockedVersion(p).lockedAt, { month: 'short', day: 'numeric' }))}</div></div>
      <div class="nt-act"><a class="btn sm primary" href="#/proposals/${p.id}">Open estimate</a></div></div>`);
  const noStep = n.noStep.map((x) => `<div class="list-row nt"><div class="grow"><div><strong><a href="#/accounts/${x.accountId}">${esc(accName(x.accountId))}</a> · No follow-up scheduled</strong></div>
      <div class="small muted">${esc(stage(x.stageId)?.name || '')} · in stage ${Math.max(0, Math.floor((Date.now() - Date.parse(x.stageEnteredAt || x.createdAt)) / DAY))}d</div></div>
      <div class="nt-act">${contactLinks(x.accountId)}<button class="btn sm" data-plan="${x.id}">${icon('plus')}Set follow-up</button></div></div>`);

  const notesRows = n.notes.map((x) => `<div class="list-row nt"><div class="grow"><div><strong>${x.status === 'failed' ? 'Scratch note could not be sorted' : `Scratch note ready to review${x.result?.updates?.length ? ` (${x.result.updates.length} customer${x.result.updates.length > 1 ? 's' : ''})` : ''}`}</strong></div>
      <div class="small muted">${esc(x.source === 'email' ? 'Emailed' : 'Typed')} · ${esc(x.text.slice(0, 90))}${x.text.length > 90 ? '…' : ''}</div></div>
      <div class="nt-act"><a class="btn sm primary" href="#/notes">Review</a></div></div>`);
  el.innerHTML = `<div class="ph"><div><h1>Notifications</h1><div class="sub">${n.now ? `${n.now} thing${n.now > 1 ? 's' : ''} need${n.now === 1 ? 's' : ''} your attention.` : 'You are all caught up.'}</div></div></div>
    <div class="stack">
      ${section('Needs attention', [...notesRows, ...n.overdue.map(task), ...n.dueToday.map(task), ...unsent], 'Nothing due. Nice work.', 'nt-now')}
      ${section('Coming up this week', n.soon.map(task), 'No follow-ups in the next 7 days.')}
      ${noStep.length ? section('Open deals with no next step', noStep, '') : ''}
    </div>`;

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.done) { b.disabled = true; await api('POST', `/api/crm/tasks/${b.dataset.done}/complete`, {}); toast('Done'); await reload(); }
      if (b.dataset.snooze) {
        const { popMenu } = await import('../ui.js');
        popMenu(b, [[1, 'Tomorrow'], [3, 'In 3 days'], [7, 'Next week']].map(([days, label]) => ({ label, icon: 'clock', run: async () => { await api('POST', `/api/crm/tasks/${b.dataset.snooze}/snooze`, { days }); toast(`Snoozed — ${label.toLowerCase()}`); await reload(); } })));
      }
      if (b.dataset.plan) { const x = get('deals', b.dataset.plan); editRecord('tasks', {}, { title: `Follow up: ${accName(x.accountId)}`, kind: 'follow_up', priority: 'high', accountId: x.accountId, dealId: x.id, due: t }); }
    } catch (err) { toast(err.message, true); }
  });
}
