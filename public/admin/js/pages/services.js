// Service catalog: the building blocks for quotes.

import { $, esc, icon, money, api, formModal, toast } from '../ui.js';
import { S, get } from '../state.js';
import { reload, deleteRecord } from '../forms.js';
import { FREQUENCIES } from '/js/proposal-calc.js';

const UNITS = [['per_visit', 'Per visit'], ['per_month', 'Per month'], ['per_application', 'Per application'], ['per_cleanup', 'Per cleanup'], ['per_service', 'Per service'], ['hourly', 'Per hour'], ['per_project', 'Per project'], ['referral', 'Referral (vendor)']];

async function edit(s = {}) {
  const cats = [...new Set(S.data.services.map((x) => x.category))];
  const fields = [
    { name: 'name', label: 'Service name', value: s.name, required: true },
    { name: 'category', label: 'Category', value: s.category || cats[0], hint: `Existing: ${cats.join(', ')}` },
    { name: 'description', label: 'Description (shown on proposals)', type: 'textarea', value: s.description, span: 'full' },
    { name: 'priceCents', label: 'Default price', type: 'money', value: s.priceCents, hint: 'Leave blank to price each quote.' },
    { name: 'unit', label: 'Billing unit', type: 'select', value: s.unit || 'per_visit', options: UNITS },
    { name: 'frequency', label: 'Default frequency', type: 'select', value: s.frequency || 'per_visit', options: Object.entries(FREQUENCIES) },
    { name: 'laborMinutes', label: 'Est. labor (minutes)', type: 'number', value: s.laborMinutes ?? '' },
    { name: 'materialCents', label: 'Material cost (internal)', type: 'money', value: s.materialCents },
    { name: 'active', label: 'Available for new quotes', type: 'checkbox', value: s.active !== false },
    { name: 'regulated', label: 'Licensed trade work: refer to a qualified vendor (never included in handyman agreements)', type: 'checkbox', value: s.regulated, span: 'full' },
    { name: 'internalNotes', label: 'Internal notes', type: 'textarea', value: s.internalNotes, span: 'full' },
  ];
  const r = await formModal(s.id ? 'Edit service' : 'New service', fields, async (v) => (s.id ? api('PATCH', `/api/crm/c/services/${s.id}`, v) : api('POST', '/api/crm/c/services', v)), { wide: true });
  if (r) { await reload(); toast('Saved'); }
}

export function render(el) {
  let q = '';
  el.innerHTML = `<div class="ph"><div><h1>Service Catalog</h1><div class="sub">Default descriptions, prices, units, labor and material estimates for quoting.</div></div>
    <div class="actions"><button class="btn primary" data-new>${icon('plus')}New service</button></div></div>
    <div class="filters"><input class="in q" type="search" placeholder="Search services…" data-q></div><div id="cats" class="stack"></div>`;
  const paint = () => {
    const cats = [...new Set(S.data.services.map((s) => s.category))];
    $('#cats', el).innerHTML = cats.map((c) => {
      const rows = S.data.services.filter((s) => s.category === c && (!q || `${s.name} ${s.description}`.toLowerCase().includes(q)));
      if (!rows.length) return '';
      return `<div class="panel"><div class="hd"><h2>${esc(c)}</h2><div class="tools small muted">${rows.length}</div></div><div class="tbl-wrap"><table class="t"><thead><tr><th>Service</th><th class="hide-m">Unit</th><th class="hide-m">Frequency</th><th class="num">Price</th><th class="num hide-m">Labor</th><th class="num hide-m">Materials</th><th></th></tr></thead><tbody>
        ${rows.map((s) => `<tr class="click" data-id="${s.id}"><td><div class="name">${esc(s.name)} ${s.active === false ? '<span class="b">Inactive</span>' : ''}${s.regulated ? ' <span class="b amber">Referral only</span>' : ''}</div><div class="sub2">${esc(s.description)}</div>${s.internalNotes ? `<div class="small" style="color:var(--gold)">${esc(s.internalNotes)}</div>` : ''}</td>
          <td class="hide-m nowrap">${esc((UNITS.find((u) => u[0] === s.unit) || [, s.unit])[1])}</td><td class="hide-m nowrap">${esc(FREQUENCIES[s.frequency] || s.frequency)}</td>
          <td class="num">${s.priceCents == null ? '<span class="faint">Per quote</span>' : money(s.priceCents)}</td><td class="num hide-m">${s.laborMinutes ? `${s.laborMinutes} min` : '—'}</td><td class="num hide-m">${money(s.materialCents, { blank: '—' })}</td>
          <td><button class="btn sm ghost icon danger" data-del="${s.id}" title="Delete">${icon('trash')}</button></td></tr>`).join('')}</tbody></table></div></div>`;
    }).join('') || '<div class="panel"><div class="empty">No services match.</div></div>';
  };
  el.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value.toLowerCase(); paint(); } });
  el.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) { e.stopPropagation(); deleteRecord('services', get('services', del.dataset.del), 'service'); return; }
    const tr = e.target.closest('tr[data-id]');
    if (tr) edit(get('services', tr.dataset.id));
    if (e.target.closest('[data-new]')) edit();
  });
  paint();
}
