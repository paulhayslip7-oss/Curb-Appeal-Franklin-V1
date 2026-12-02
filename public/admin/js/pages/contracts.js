// Contracts: signed agreements and their invoices.

import { $, $$, esc, icon, money, fmtDate, api, modal, toast, download, toCents, today, formModal, centsInput, confirmBox } from '../ui.js';
import { S, get, accName, AGREEMENT_STATUS, paymentsByMonth } from '../state.js';
import { reload } from '../forms.js';

let tab = 'agreements';
const INV = { draft: ['Draft', ''], issued: ['Issued', 'gold'], paid: ['Paid', 'green'], void: ['Void', 'red'] };

export function render(el, ctx) {
  if (ctx.query.get('tab') === 'invoices') tab = 'invoices';
  const st = { status: '', q: '' };
  const invoices = () => S.data.invoices || [];
  el.innerHTML = `<div class="ph"><div><h1>Contracts</h1><div class="sub">Executed agreements and invoices. Contracted value is not the same as collected: invoices marked paid and payments you record count as collected.</div></div></div>
    <div class="tabs"><button data-tab="agreements">Agreements<span class="cnt">${S.data.agreements.length}</span></button><button data-tab="invoices">Invoices<span class="cnt">${invoices().length}</span></button></div>
    <div class="filters"><input class="in q" type="search" placeholder="Search…" data-f="q"><select class="in" data-f="status" id="statusf"></select></div>
    <div class="panel"><div class="tbl-wrap" id="tbl"></div></div>`;

  const paint = () => {
    $$('[data-tab]', el).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('#statusf', el).innerHTML = `<option value="">Any status</option>${Object.entries(tab === 'agreements' ? AGREEMENT_STATUS : INV).map(([k, [l]]) => `<option value="${k}"${st.status === k ? ' selected' : ''}>${l}</option>`).join('')}`;
    if (tab === 'agreements') {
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
            <td class="nowrap"><button class="btn sm" data-doc="${a.proposalId}" title="Export the executed agreement">${icon('pdf')}Export PDF</button><button class="btn sm" data-inv="${a.id}">New invoice</button><button class="btn sm ghost" data-pay="${a.id}">Payment</button><button class="btn sm ghost" data-edit="${a.id}">Edit</button></td></tr>`;
        }).join('')}</tbody></table>` : '<div class="empty"><strong>No signed agreements yet.</strong>They appear here automatically when a proposal is signed.</div>';
    } else {
      const rows = invoices().filter((i) => (!st.status || i.status === st.status) && (!st.q || `${i.number} ${accName(i.accountId)}`.toLowerCase().includes(st.q.toLowerCase())))
        .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || '') || b.number.localeCompare(a.number));
      $('#tbl', el).innerHTML = rows.length ? `<table class="t"><thead><tr><th>Invoice</th><th>Customer</th><th>Status</th><th class="hide-m">Issued</th><th class="hide-m">Due</th><th class="num">Amount</th><th></th></tr></thead><tbody>
        ${rows.map((i) => {
          const [l, c] = INV[i.status] || [i.status, ''];
          const overdue = i.status === 'issued' && i.dueDate < today();
          return `<tr><td><div class="name">${esc(i.number)}</div><div class="sub2">${esc(i.lines[0]?.description || '')}${i.lines.length > 1 ? ` +${i.lines.length - 1}` : ''}</div></td><td><a href="#/accounts/${i.accountId}">${esc(accName(i.accountId))}</a></td>
            <td><span class="b ${overdue ? 'red' : c}">${overdue ? 'Overdue' : esc(l)}</span>${i.paidAt ? `<div class="small muted">${esc(fmtDate(i.paidAt))}</div>` : ''}</td>
            <td class="hide-m">${esc(fmtDate(i.issueDate))}</td><td class="hide-m">${esc(fmtDate(i.dueDate))}</td><td class="num">${money(i.totalCents)}</td>
            <td class="nowrap">${i.status === 'draft' ? `<button class="btn sm" data-ipdf="${i.id}">${icon('eye')}Preview</button><button class="btn sm primary" data-issue="${i.id}">Issue</button>` : `<button class="btn sm" data-ipdf="${i.id}" data-dl>${icon('pdf')}Export PDF</button>`}${i.status === 'issued' ? `<button class="btn sm" data-paid="${i.id}">Mark paid</button>` : ''}${['draft', 'issued'].includes(i.status) ? `<button class="btn sm ghost danger" data-void="${i.id}">Void</button>` : ''}</td></tr>`;
        }).join('')}</tbody></table>` : '<div class="empty"><strong>No invoices yet.</strong>Create one from an agreement with <em>New invoice</em>.</div>';
    }
  };

  async function newInvoice(a) {
    const pm = paymentsByMonth(a);
    const months = Object.keys(pm);
    const now = today().slice(0, 7);
    const defMonth = months.includes(now) ? now : months.find((k) => k > now) || months[0] || now;
    const label = (k) => new Date(`${k}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const r = await modal({
      title: `New invoice — ${accName(a.accountId)}`, wide: true, submit: 'Create draft',
      body: `<div class="grid3">
        <label class="f"><span>Billing month</span><select class="in" name="period">${(months.length ? months : [now]).map((k) => `<option value="${k}"${k === defMonth ? ' selected' : ''}>${label(k)}${pm[k] != null ? ` · ${money(pm[k])}` : ''}</option>`).join('')}</select></label>
        <label class="f"><span>Invoice date</span><input class="in" type="date" name="issue" value="${today()}"></label>
        <label class="f"><span>Due date</span><input class="in" type="date" name="due" value="${today()}"></label>
        <label class="f span2"><span>Description</span><input class="in" name="desc" value="${esc(`${a.name} — ${label(defMonth)}`)}"></label>
        <label class="f"><span>Amount</span><input class="in money" name="amt" inputmode="decimal" value="${esc(centsInput(pm[defMonth] ?? a.monthlyCents))}"></label>
        <label class="f full"><span>Additional line (optional)</span><div class="row" style="flex-wrap:nowrap"><input class="in" name="desc2" placeholder="e.g. Additional labor, 2 hours"><input class="in money" name="amt2" inputmode="decimal" placeholder="0.00" style="max-width:130px"></div></label>
        <label class="f full"><span>Notes (shown on the invoice)</span><input class="in" name="notes"></label></div>`,
      onOpen: (f) => f.elements.period.addEventListener('change', () => { const k = f.elements.period.value; f.elements.desc.value = `${a.name} — ${label(k)}`; f.elements.amt.value = centsInput(pm[k] ?? a.monthlyCents); }),
      onSubmit: async (f) => {
        const lines = [{ description: f.elements.desc.value, cents: toCents(f.elements.amt.value) ?? 0 }];
        if (f.elements.desc2.value.trim()) lines.push({ description: f.elements.desc2.value, cents: toCents(f.elements.amt2.value) ?? 0 });
        return api('POST', '/api/crm/invoices', { agreementId: a.id, period: f.elements.period.value, issueDate: f.elements.issue.value, dueDate: f.elements.due.value, lines, notes: f.elements.notes.value });
      },
    });
    if (r) { await reload(); tab = 'invoices'; toast(`${r.record.number} created as a draft`); }
  }

  el.addEventListener('input', (e) => { const k = e.target.dataset.f; if (k) { st[k] = e.target.value; paint(); } });
  el.addEventListener('click', async (e) => {
    try {
      const t = e.target.closest('[data-tab]');
      if (t) { tab = t.dataset.tab; st.status = ''; paint(); return; }
      const doc = e.target.closest('[data-doc]');
      if (doc) await download(`/api/crm/proposals/${doc.dataset.doc}/pdf?doc=signed`, 'agreement.pdf');
      const inv = e.target.closest('[data-inv]');
      if (inv) await newInvoice(get('agreements', inv.dataset.inv));
      const ip = e.target.closest('[data-ipdf]');
      if (ip) {
        const i = invoices().find((x) => x.id === ip.dataset.ipdf);
        if (ip.dataset.dl !== undefined) await download(`/api/crm/invoices/${i.id}/pdf?download=1`, `${i.number}.pdf`);
        else modal({ title: `Preview: ${i.number}`, xwide: true, submit: '', cancel: 'Close', body: `<iframe class="pdf" title="Invoice PDF" src="/api/crm/invoices/${i.id}/pdf?t=${Date.now()}"></iframe>` });
      }
      const is = e.target.closest('[data-issue]');
      if (is) { await api('POST', `/api/crm/invoices/${is.dataset.issue}/status`, { status: 'issued' }); await reload(); toast('Issued. Export the PDF to send it.'); }
      const pd = e.target.closest('[data-paid]');
      if (pd) {
        const i = invoices().find((x) => x.id === pd.dataset.paid);
        const r = await modal({ title: `Mark ${i.number} paid`, submit: 'Mark paid', body: `<p style="margin-top:0">${money(i.totalCents)} from ${esc(accName(i.accountId))}. This also records the payment as collected revenue.</p><div class="grid2"><label class="f"><span>Date received</span><input class="in" type="date" name="date" value="${today()}"></label><label class="f"><span>Note</span><input class="in" name="note" placeholder="e.g. Check #1042"></label></div>`, onSubmit: (f) => api('POST', `/api/crm/invoices/${i.id}/status`, { status: 'paid', date: f.elements.date.value, note: f.elements.note.value }) });
        if (r) { await reload(); toast('Marked paid'); }
      }
      const vd = e.target.closest('[data-void]');
      if (vd && await confirmBox('Void invoice?', 'The invoice stays on record, marked void.', { submit: 'Void', danger: true })) { await api('POST', `/api/crm/invoices/${vd.dataset.void}/status`, { status: 'void' }); await reload(); }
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
