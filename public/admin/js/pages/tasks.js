// Tasks & follow-ups: Today, Upcoming, Overdue, Completed.

import { $, $$, esc, icon, fmtDate, api, today, toast } from '../ui.js';
import { S, get, accName } from '../state.js';
import { editRecord, reload, deleteRecord } from '../forms.js';

const KIND = { follow_up: 'Follow-up', call: 'Call', walkthrough: 'Walkthrough', proposal_follow_up: 'Proposal follow-up', renewal: 'Renewal', maintenance: 'Maintenance', custom: 'Reminder' };
let tab = 'today';

export function render(el) {
  const t = today();
  const groups = {
    today: (x) => x.status === 'open' && x.due === t,
    upcoming: (x) => x.status === 'open' && (!x.due || x.due > t),
    overdue: (x) => x.status === 'open' && x.due && x.due < t,
    completed: (x) => x.status === 'done',
  };
  el.innerHTML = `<div class="ph"><div><h1>Tasks &amp; Follow-Ups</h1><div class="sub">Calls, walkthroughs, proposal follow-ups, renewals and reminders.</div></div>
    <div class="actions"><button class="btn primary" data-new>${icon('plus')}New task</button></div></div>
    <div class="tabs">${Object.keys(groups).map((k) => `<button data-tab="${k}">${k[0].toUpperCase() + k.slice(1)}<span class="cnt">${S.data.tasks.filter(groups[k]).length}</span></button>`).join('')}</div>
    <div class="panel"><div class="bd flush" id="list"></div></div>`;
  const paint = () => {
    $$('[data-tab]', el).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const rows = S.data.tasks.filter(groups[tab]).sort((a, b) => tab === 'completed' ? (b.completedAt || '').localeCompare(a.completedAt || '') : (a.due || '9').localeCompare(b.due || '9') || (b.priority === 'high') - (a.priority === 'high'));
    $('#list', el).innerHTML = rows.length ? rows.map((x) => `<div class="list-row">
      <label class="check"><input type="checkbox" data-done="${x.id}"${x.status === 'done' ? ' checked' : ''} aria-label="Complete"></label>
      <div class="grow"${x.status === 'done' ? ' style="color:var(--faint)"' : ''}><div><strong>${esc(x.title)}</strong> ${x.priority === 'high' ? '<span class="b red">High</span>' : x.priority === 'low' ? '<span class="b">Low</span>' : ''}</div>
        <div class="small muted">${esc(KIND[x.kind] || 'Task')}${x.accountId ? ` · <a href="#/accounts/${x.accountId}">${esc(accName(x.accountId))}</a>` : ''}${x.repeat ? ` · repeats ${esc(x.repeat)}` : ''}${x.completedAt ? ` · done ${esc(fmtDate(x.completedAt))}` : ''}</div>
        ${x.notes ? `<div class="small" style="white-space:pre-wrap;margin-top:3px">${esc(x.notes)}</div>` : ''}</div>
      <div class="right small ${x.status === 'open' && x.due && x.due < t ? '' : 'muted'}" style="${x.status === 'open' && x.due && x.due < t ? 'color:var(--red);font-weight:600' : ''}">${esc(fmtDate(x.due, { weekday: 'short', month: 'short', day: 'numeric' }))}${x.dueTime ? `<div>${esc(x.dueTime)}</div>` : ''}</div>
      <button class="btn sm ghost" data-edit="${x.id}">Edit</button><button class="btn sm ghost icon danger" data-del="${x.id}" title="Delete">${icon('trash')}</button></div>`).join('') : `<div class="empty"><strong>${tab === 'overdue' ? 'Nothing overdue.' : tab === 'today' ? 'Nothing due today.' : 'Nothing here.'}</strong></div>`;
  };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) { tab = b.dataset.tab; paint(); }
    if (e.target.closest('[data-new]')) editRecord('tasks', {});
    const ed = e.target.closest('[data-edit]');
    if (ed) editRecord('tasks', get('tasks', ed.dataset.edit));
    const del = e.target.closest('[data-del]');
    if (del) deleteRecord('tasks', get('tasks', del.dataset.del), 'task');
  });
  el.addEventListener('change', async (e) => {
    const d = e.target.closest('[data-done]');
    if (!d) return;
    const x = get('tasks', d.dataset.done);
    await api('POST', `/api/crm/tasks/${x.id}/complete`, d.checked ? {} : { reopen: true });
    toast(d.checked ? (x.repeat ? 'Done. Next one scheduled.' : 'Done') : 'Reopened');
    await reload();
  });
  paint();
}
