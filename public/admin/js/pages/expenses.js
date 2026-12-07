// Expenses: the business's bookkeeping for money going out. Every purchase is
// one record (date, vendor, category, amounts) with its receipt attached.
// Categories follow IRS Schedule C lines so year-end totals drop onto the
// tax return. Money stays in integer cents.

import { $, $$, esc, icon, money, fmtDate, api, today, toast, modal, fieldsHtml, readFields, fileToBase64, download } from '../ui.js';
import { S } from '../state.js';
import { reload, deleteRecord } from '../forms.js';
import { bars } from './overview.js';

export const CATEGORIES = [
  ['advertising', 'Advertising & marketing'],
  ['vehicle', 'Car & truck (gas, repairs)'],
  ['contract_labor', 'Contract labor'],
  ['equipment', 'Equipment & tools'],
  ['insurance', 'Insurance'],
  ['fees', 'Licenses, fees & bank charges'],
  ['office', 'Office, software & phone'],
  ['professional', 'Legal & professional'],
  ['rent', 'Rent & storage'],
  ['repairs', 'Equipment repairs & maintenance'],
  ['supplies', 'Materials & supplies'],
  ['meals', 'Meals (50% deductible)'],
  ['travel', 'Travel'],
  ['other', 'Other'],
];
const CAT = Object.fromEntries(CATEGORIES);
const METHODS = [['card', 'Card'], ['bank', 'Bank transfer'], ['cash', 'Cash'], ['check', 'Check'], ['other', 'Other']];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';

const view = { year: today().slice(0, 4), category: '', q: '' };

const fields = (e = {}) => [
  { name: 'date', label: 'Date', type: 'date', value: e.date || today(), required: true },
  { name: 'vendor', label: 'Paid to (vendor)', value: e.vendor, required: true, placeholder: 'e.g. MOO, Home Depot' },
  { name: 'description', label: 'What it was for', value: e.description, span: 'full', placeholder: 'e.g. Business cards, 100' },
  { name: 'category', label: 'Category', type: 'select', value: e.category || 'supplies', options: CATEGORIES },
  { name: 'reference', label: 'Order / receipt #', value: e.reference },
  { name: 'paymentMethod', label: 'Paid by', type: 'select', value: e.paymentMethod || 'card', options: METHODS },
  { name: 'paidWith', label: 'Card or account', value: e.paidWith, placeholder: 'e.g. Visa 0956' },
  { name: 'subtotalCents', label: 'Subtotal', type: 'money', value: e.subtotalCents },
  { name: 'shippingCents', label: 'Shipping', type: 'money', value: e.shippingCents },
  { name: 'taxCents', label: 'Sales tax', type: 'money', value: e.taxCents },
  { name: 'totalCents', label: 'Total paid', type: 'money', value: e.totalCents, required: true, hint: 'Fills in from the lines above; change it if the charge was different.' },
  { name: 'notes', label: 'Notes', type: 'textarea', value: e.notes, span: 'full' },
];

/** The add / edit form. `file` is a receipt already chosen (from "Add from receipt"). */
async function editExpense(e = {}, { file = null } = {}) {
  const fs = fields(e);
  const receiptRow = (f) => (f ? `<div class="small">${icon('pdf')} <strong>${esc(f.name)}</strong> will be attached. <a href="#" data-clear-file>Remove</a></div>`
    : e.receipt ? `<div class="small">${icon('pdf')} <a href="/api/crm/expenses/${e.id}/receipt" target="_blank" rel="noopener">${esc(e.receipt.name)}</a> attached. Choose a file to replace it.</div>` : '<div class="small muted">No receipt attached yet.</div>');
  let chosen = file;
  let savedId = e.id || null;
  const saved = await modal({
    title: e.id ? 'Edit expense' : 'New expense',
    wide: true,
    body: `${fieldsHtml(fs, 2)}<div class="f" style="margin-top:12px"><span>Receipt (PDF or photo)</span><div data-receipt>${receiptRow(chosen)}</div><input class="in" type="file" name="receiptFile" accept="${ACCEPT}" style="margin-top:6px"></div>`,
    submit: 'Save expense',
    onOpen: (form) => {
      const parts = ['subtotalCents', 'shippingCents', 'taxCents'].map((n) => form.elements[n]);
      const total = form.elements.totalCents;
      let touched = Boolean(e.totalCents) && e.totalCents !== (e.subtotalCents || 0) + (e.shippingCents || 0) + (e.taxCents || 0);
      total.addEventListener('input', () => { touched = total.value.trim() !== ''; });
      const sum = () => {
        if (touched) return;
        const cents = parts.reduce((s, el) => s + Math.round((Number(el.value.replace(/[$,\s]/g, '')) || 0) * 100), 0);
        total.value = cents ? (cents / 100).toFixed(2) : '';
      };
      parts.forEach((el) => el.addEventListener('input', sum));
      const box = $('[data-receipt]', form);
      form.elements.receiptFile.addEventListener('change', () => { chosen = form.elements.receiptFile.files[0] || null; box.innerHTML = receiptRow(chosen); });
      box.addEventListener('click', (ev) => { if (ev.target.closest('[data-clear-file]')) { ev.preventDefault(); chosen = null; form.elements.receiptFile.value = ''; box.innerHTML = receiptRow(null); } });
    },
    onSubmit: async (form) => {
      const v = readFields(form, fs);
      if (chosen && chosen.size > 4 * 1024 * 1024) throw new Error('Receipts must be under 4 MB.');
      // a retry after a failed receipt upload updates the expense just created instead of adding it twice
      let r = savedId ? await api('PATCH', `/api/crm/c/expenses/${savedId}`, v) : await api('POST', '/api/crm/c/expenses', v);
      savedId = r.record.id;
      if (chosen) {
        try { r = await api('POST', `/api/crm/expenses/${savedId}/receipt`, { base64: await fileToBase64(chosen), name: chosen.name }); } catch (err) { throw new Error(`The expense was saved, but the receipt did not upload: ${err.message}`); }
        chosen = null;
      }
      return r.record;
    },
  });
  if (saved) { await reload(); toast('Expense saved'); }
  return saved;
}

/** Pick a receipt, let Claude read it, then open the form filled in to check and save. */
function addFromReceipt() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPT;
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) { toast('Receipts must be under 4 MB.', true); return; }
    let prefill = {};
    if (S.integrations?.ai?.configured) {
      toast('Reading the receipt…');
      try { prefill = (await api('POST', '/api/crm/expenses/read-receipt', { base64: await fileToBase64(file) })).fields; } catch (err) { toast(`${err.message} Fill it in by hand.`, true); }
    }
    const dup = prefill.reference && S.data.expenses.find((x) => x.reference && x.reference === prefill.reference && x.vendor.toLowerCase() === String(prefill.vendor).toLowerCase());
    if (dup) toast(`Heads up: ${dup.vendor} #${dup.reference} is already in your expenses (${fmtDate(dup.date)}).`, true);
    editExpense(prefill, { file });
  });
  input.click();
}

export function render(el) {
  const all = S.data.expenses || [];
  const years = [...new Set([today().slice(0, 4), ...all.map((x) => x.date.slice(0, 4))])].sort().reverse();
  if (!years.includes(view.year)) view.year = years[0];

  el.innerHTML = `<div class="ph"><div><h1>Expenses</h1><div class="sub">Everything the business spends, with receipts. Categories match the IRS Schedule C lines for tax time.</div></div>
    <div class="actions">
      <button class="btn" data-export>${icon('arrow')}Export CSV</button>
      <button class="btn" data-new>${icon('plus')}New expense</button>
      <button class="btn primary" data-scan>${icon('upload')}Add from receipt</button>
    </div></div>
    <div class="panel"><div class="bd row" style="gap:12px;align-items:flex-end;flex-wrap:wrap">
      <label class="f" style="min-width:110px"><span>Year</span><select class="in" name="year">${years.map((y) => `<option${y === view.year ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
      <label class="f" style="min-width:220px"><span>Category</span><select class="in" name="category"><option value="">All categories</option>${CATEGORIES.map(([k, l]) => `<option value="${k}"${view.category === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="f grow" style="flex:1;min-width:200px"><span>Search</span><input class="in" name="q" value="${esc(view.q)}" placeholder="Vendor, description, order #"></label>
    </div></div>
    <div id="body"></div>`;

  const paint = () => {
    const yearRows = all.filter((x) => x.date.startsWith(view.year));
    const q = view.q.toLowerCase();
    const rows = yearRows.filter((x) => (!view.category || x.category === view.category) && (!q || `${x.vendor} ${x.description} ${x.reference} ${x.notes}`.toLowerCase().includes(q)))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    const sum = (list, k = 'totalCents') => list.reduce((s, x) => s + (x[k] || 0), 0);
    const thisMonth = today().slice(0, 7);
    const monthTotal = sum(all.filter((x) => x.date.startsWith(thisMonth)));
    const missing = yearRows.filter((x) => !x.receipt).length;
    const byCat = CATEGORIES.map(([k, l]) => ({ key: l, total: sum(yearRows.filter((x) => x.category === k)), n: yearRows.filter((x) => x.category === k).length })).filter((r) => r.n).sort((a, b) => b.total - a.total);
    const byMonth = MONTHS.map((m, i) => ({ key: m, total: sum(yearRows.filter((x) => Number(x.date.slice(5, 7)) === i + 1)) }));

    $('#body', el).innerHTML = `<div class="kpis" style="margin-top:14px">
        <div class="kpi accent"><div class="k">Spent in ${esc(view.year)}</div><div class="v">${money(sum(yearRows))}</div><div class="n">${yearRows.length} expense${yearRows.length === 1 ? '' : 's'}</div></div>
        <div class="kpi"><div class="k">This month</div><div class="v">${money(monthTotal)}</div><div class="n">${esc(fmtDate(`${thisMonth}-01`, { month: 'long', year: 'numeric' }))}</div></div>
        <div class="kpi"><div class="k">Sales tax paid in ${esc(view.year)}</div><div class="v">${money(sum(yearRows, 'taxCents'))}</div><div class="n">included in the totals</div></div>
        <div class="kpi"><div class="k">Missing receipts</div><div class="v"${missing ? ' style="color:var(--red)"' : ''}>${missing}</div><div class="n">${missing ? 'attach them for your records' : 'all receipts on file'}</div></div>
      </div>
      <div class="dash">
        <div class="panel c6"><div class="hd"><h2>By category, ${esc(view.year)}</h2></div><div class="bd">${bars(byCat.map((r) => ({ ...r, note: `· ${r.n}` })), { fmt: (c) => money(c), empty: 'No expenses this year yet.' })}</div></div>
        <div class="panel c6"><div class="hd"><h2>By month, ${esc(view.year)}</h2></div><div class="bd">${bars(byMonth, { fmt: (c) => (c ? money(c) : '—'), gold: true, empty: 'No expenses this year yet.' })}</div></div>
        <div class="panel c12"><div class="hd"><h2>Ledger</h2><div class="tools small muted">${rows.length} shown${rows.length !== yearRows.length ? ` of ${yearRows.length}` : ''}</div></div><div class="bd flush">${rows.length ? `<table class="t"><thead><tr><th>Date</th><th>Paid to</th><th>Category</th><th>Paid by</th><th class="num">Tax</th><th class="num">Total</th><th>Receipt</th><th></th></tr></thead><tbody>
          ${rows.map((x) => `<tr>
            <td style="white-space:nowrap">${esc(fmtDate(x.date))}</td>
            <td><strong>${esc(x.vendor)}</strong>${x.reference ? ` <span class="faint small">#${esc(x.reference)}</span>` : ''}<div class="sub2">${esc(x.description)}</div></td>
            <td class="small">${esc(CAT[x.category] || x.category)}</td>
            <td class="small">${esc(x.paidWith || METHODS.find((m) => m[0] === x.paymentMethod)?.[1] || '')}</td>
            <td class="num small">${x.taxCents ? money(x.taxCents) : '<span class="faint">—</span>'}</td>
            <td class="num"><strong>${money(x.totalCents)}</strong></td>
            <td>${x.receipt ? `<a class="small" href="/api/crm/expenses/${x.id}/receipt" target="_blank" rel="noopener">${icon('pdf')} View</a>` : '<span class="b red">Missing</span>'}</td>
            <td style="white-space:nowrap;text-align:right"><button class="btn sm ghost" data-edit="${x.id}">Edit</button><button class="btn sm ghost icon danger" data-del="${x.id}" title="Delete">${icon('trash')}</button></td></tr>`).join('')}
          <tr><td colspan="4"><strong>Total</strong></td><td class="num small">${money(sum(rows, 'taxCents'))}</td><td class="num"><strong>${money(sum(rows))}</strong></td><td colspan="2"></td></tr>
        </tbody></table>` : `<div class="empty"><strong>${all.length ? 'No expenses match.' : 'No expenses yet.'}</strong>Use <em>Add from receipt</em> to upload a PDF or photo of a receipt.</div>`}</div></div>
      </div>`;
  };

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) editExpense();
    if (e.target.closest('[data-scan]')) addFromReceipt();
    if (e.target.closest('[data-export]')) download('/api/crm/export/expenses.csv', 'curb-appeal-expenses.csv').catch((err) => toast(err.message, true));
    const ed = e.target.closest('[data-edit]');
    if (ed) editExpense(S.data.expenses.find((x) => x.id === ed.dataset.edit));
    const del = e.target.closest('[data-del]');
    if (del) { const x = S.data.expenses.find((y) => y.id === del.dataset.del); deleteRecord('expenses', { ...x, title: `${x.vendor} ${money(x.totalCents)}` }, 'expense'); }
  });
  el.addEventListener('change', (e) => {
    if (e.target.name === 'year') { view.year = e.target.value; paint(); }
    if (e.target.name === 'category') { view.category = e.target.value; paint(); }
  });
  let t;
  el.addEventListener('input', (e) => { if (e.target.name === 'q') { clearTimeout(t); t = setTimeout(() => { view.q = e.target.value.trim(); paint(); }, 200); } });
  paint();
}
