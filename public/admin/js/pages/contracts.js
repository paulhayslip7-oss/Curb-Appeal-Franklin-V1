// Contracts: every signed agreement, its status, documents and payments.

import { $, esc, icon, money, fmtDate, api, modal, toast, download, toCents, today, formModal } from '../ui.js';
import { S, get, accName, AGREEMENT_STATUS } from '../state.js';
import { reload } from '../forms.js';

export function render(el) {
  const st = { status: '', q: '' };
  el.innerHTML = `<div class="ph"><div><h1>Contracts</h1><div class="sub">Executed agreements. Contracted value is not the same as collected: record payments as they arrive.</div></div></div>
    <div class="filters"><input class="in q" type="search" placeholder="Search…" data-f="q"><select class="in" data-f="status"><option value="">Any status</option>${Object.entries(AGREEMENT_STATUS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="panel"><div class="tbl-wrap" id="tbl"></div></div>`;
  const paint = () => {
    const rows = S.data.agreements.filter((a) => (!st.status || a.computedStatus === st.status) && (!st.q || `${a.name} ${a.proposalNumber} ${accName(a.accountId)}`.toLowerCase().includes(st.q.toLowerCase())))
      .sort((a, b) => (a.endDate || '9').localeCompare(b.endDate || '9'));
    $('#tbl', el).innerHTML = rows.length ? `<table class="t"><thead><tr><th>Customer &amp; program</th><th>Status</th><th class="hide-m">Term</th><th class="num">Monthly</th><th class="num">Contract value</th><th class="num hide-m">Collected</th><th class="hide-m">Signed</th><th></th></tr></thead><tbody>
      ${rows.map((a) => {
        const [l, c] = AGREEMENT_STATUS[a.computedStatus] || [a.computedStatus, ''];
        const paid = (a.payments || []).reduce((s, p) => s + p.cents, 0);
        return `<tr><td><div class="name"><a href="#/accounts/${a.accountId}">${esc(accName(a.accountId))}</a></div><div class="sub2">${esc(a.name)} · <a href="#/proposals/${a.proposalId}">${esc(a.proposalNumber)}</a></div></td>
          <td><span class="b ${c}">${esc(l)}</span></td><td class="hide-m small">${esc(fmtDate(a.startDate))} – ${esc(fmtDate(a.endDate))}<div class="muted">${a.months ? `${a.months} months` : ''}</div></td>
          <td class="num">${money(a.monthlyCents, { blank: '—' })}</td><td class="num">${money(a.totalCents)}</td><td class="num hide-m">${money(paid)}</td>
          <td class="hide-m small">${esc(fmtDate(a.signedAt))}<div>${a.method === 'docusign' ? '<span class="b green">DocuSign verified</span>' : '<span class="b">Manual</span>'}</div></td>
          <td class="nowrap"><button class="btn sm" data-doc="${a.proposalId}">${icon('pdf')}</button><button class="btn sm" data-pay="${a.id}">Payment</button><button class="btn sm ghost" data-edit="${a.id}">Edit</button></td></tr>`;
      }).join('')}</tbody></table>` : '<div class="empty"><strong>No signed agreements yet.</strong>They appear here automatically when a proposal is signed.</div>';
  };
  el.addEventListener('input', (e) => { const k = e.target.dataset.f; if (k) { st[k] = e.target.value; paint(); } });
  el.addEventListener('click', async (e) => {
    try {
      const doc = e.target.closest('[data-doc]');
      if (doc) await download(`/api/crm/proposals/${doc.dataset.doc}/pdf?doc=signed`, 'agreement.pdf');
      const pay = e.target.closest('[data-pay]');
      if (pay) {
        const a = get('agreements', pay.dataset.pay);
        const r = await modal({ title: `Record payment — ${accName(a.accountId)}`, submit: 'Record',
          body: `<div class="grid2"><label class="f"><span>Amount received</span><input class="in money" name="amt" inputmode="decimal" value="${a.monthlyCents ? (a.monthlyCents / 100).toFixed(2) : ''}"></label><label class="f"><span>Date</span><input class="in" type="date" name="date" value="${today()}"></label><label class="f full"><span>Note</span><input class="in" name="note" placeholder="e.g. Check #1042"></label></div>
            ${(a.payments || []).length ? `<div class="flabel" style="margin-top:12px">Recorded</div>${a.payments.map((p) => `<div class="small">${esc(fmtDate(p.date))} · ${money(p.cents)} ${esc(p.note || '')}</div>`).join('')}` : ''}`,
          onSubmit: async (f) => api('POST', `/api/crm/agreements/${a.id}/payments`, { cents: toCents(f.elements.amt.value), date: f.elements.date.value, note: f.elements.note.value }) });
        if (r) { await reload(); toast('Payment recorded'); }
      }
      const ed = e.target.closest('[data-edit]');
      if (ed) {
        const a = get('agreements', ed.dataset.edit);
        const r = await formModal('Edit agreement', [
          { name: 'status', label: 'Status override', type: 'select', value: ['paused', 'former'].includes(a.status) ? a.status : '', options: [['', 'Automatic from dates'], ['paused', 'Paused'], ['former', 'Former customer']] },
          { name: 'renewalDate', label: 'Renewal date', type: 'date', value: a.renewalDate },
          { name: 'schedule', label: 'Service schedule', type: 'textarea', value: a.schedule, span: 'full', placeholder: 'e.g. Mondays, weekly Mar–Nov' },
          { name: 'notes', label: 'Notes', type: 'textarea', value: a.notes, span: 'full' },
        ], async (v) => api('PATCH', `/api/crm/c/agreements/${a.id}`, { ...v, status: v.status || 'active' }));
        if (r) { await reload(); toast('Saved'); }
      }
    } catch (err) { toast(err.message, true); }
  });
  paint();
}
