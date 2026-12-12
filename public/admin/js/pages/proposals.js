// Quotes & Proposals: list, and the proposal builder.

import { $, $$, api, esc, icon, toast, modal, confirmBox, money, fmtDate, ago, popMenu, centsInput, toCents, toQty, qtyText, today, addDays, download, fileToBase64 } from '../ui.js';
import { S, load, get, accName, contactName, contactsOf, propertiesOf, curVersion, lockedVersion, proposalTotals, proposalStatus, PROPOSAL_STATUS } from '../state.js';
import { computeProgram, computeProposal, sendBlockers, simpleQuote, FREQUENCIES, PROGRAM_KINDS, BILLING, monthsBetween, weeklyVisits } from '/js/proposal-calc.js';
import { newQuote, editRecord } from '../forms.js';

export function render(el, ctx) {
  return ctx.id ? builder(el, ctx.id) : list(el, ctx);
}

const badge = (p) => { const s = proposalStatus(p); const [l, c] = PROPOSAL_STATUS[s] || [s, '']; return `<span class="b ${c}">${esc(l)}</span>`; };

// ---------------------------------------------------------------- list
function list(el, ctx) {
  const st = { q: '', status: ctx.query.get('status') || '', archived: false };
  el.innerHTML = `<div class="ph"><div><h1>Quotes &amp; Proposals</h1><div class="sub">Build, send and track proposals and agreements.</div></div>
    <div class="actions"><button class="btn" data-combine>${icon('copy')}Combine…</button><button class="btn primary" data-new>${icon('plus')}New quote</button></div></div>
    <div class="filters"><input class="in q" type="search" placeholder="Search number, title, customer…" data-f="q">
      <select class="in" data-f="status"><option value="">All statuses</option>${Object.entries(PROPOSAL_STATUS).map(([k, [l]]) => `<option value="${k}"${st.status === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <label class="check small"><input type="checkbox" data-f="archived"> Show archived</label></div>
    <div class="panel"><div class="tbl-wrap" id="tbl"></div></div>`;
  const paint = () => {
    const rows = S.data.proposals.filter((p) => (st.archived || !p.archived) && (!st.status || proposalStatus(p) === st.status) && (!st.q || `${p.number} ${p.title} ${accName(p.accountId)}`.toLowerCase().includes(st.q.toLowerCase())))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    $('#tbl', el).innerHTML = rows.length ? `<table class="t"><thead><tr><th>Proposal</th><th>Customer</th><th>Status</th><th class="num">Monthly</th><th class="num">Contract value</th><th class="hide-m">Valid until</th><th class="hide-m">Views</th><th class="hide-m">Updated</th><th></th></tr></thead><tbody>${rows.map((p) => {
      const t = proposalTotals(p);
      const v = lockedVersion(p) || curVersion(p);
      return `<tr class="click" data-href="#/proposals/${p.id}"><td><div class="name">${esc(p.number)}</div><div class="sub2">${esc(p.title)}${p.archived ? ' · archived' : ''}${p.currentVersion > 1 ? ` · v${p.currentVersion}` : ''}</div></td>
        <td>${esc(accName(p.accountId))}</td><td>${badge(p)}</td><td class="num">${t.monthly ? money(t.monthly) : '—'}</td><td class="num">${t.contractValue ? money(t.contractValue) : '—'}</td>
        <td class="hide-m">${esc(fmtDate(v.data.validUntil))}</td><td class="hide-m num">${p.views?.length || ''}</td><td class="hide-m small muted">${esc(ago(p.updatedAt))}</td><td class="nowrap">${p.status === 'signed' ? `<button class="btn sm" data-pdf="${p.id}" data-signed title="Export the executed agreement">${icon('pdf')}Export PDF</button>` : lockedVersion(p) ? `<button class="btn sm" data-pdf="${p.id}" title="Export the finalized proposal">${icon('pdf')}Export PDF</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table>` : '<div class="empty"><strong>No proposals match.</strong>Create one with New quote.</div>';
  };
  el.addEventListener('input', (e) => { const f = e.target.dataset.f; if (!f) return; st[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; paint(); });
  el.addEventListener('click', async (e) => {
    const pdf = e.target.closest('[data-pdf]');
    if (pdf) {
      e.stopPropagation();
      const p = get('proposals', pdf.dataset.pdf);
      try { await download(pdf.dataset.signed !== undefined ? `/api/crm/proposals/${p.id}/pdf?doc=signed` : `/api/crm/proposals/${p.id}/pdf?version=${lockedVersion(p).n}&download=1`, `${p.number}.pdf`); } catch (err) { toast(err.message, true); }
      return;
    }
    const tr = e.target.closest('tr[data-href]');
    if (tr) location.hash = tr.dataset.href;
    if (e.target.closest('[data-new]')) newQuote();
    if (e.target.closest('[data-combine]')) combineModal();
  });
  paint();
}

async function combineModal(pre) {
  const candidates = S.data.proposals.filter((p) => !p.archived && p.status !== 'signed' && p.status !== 'void');
  const r = await modal({
    title: 'Combine proposals into one agreement', wide: true, submit: 'Create combined draft',
    body: `<p class="muted" style="margin-top:0">Choose two or more proposals for the same customer. A new draft is created with each as a separate program (each keeps its own dates, length and monthly payment). The originals are not changed.</p>
      <div class="panel"><div class="bd flush">${candidates.map((p) => `<label class="list-row check" style="display:flex"><input type="checkbox" name="ids" value="${p.id}"${pre?.includes(p.id) ? ' checked' : ''}><span class="grow"><strong>${esc(p.number)}</strong> · ${esc(p.title)}<div class="small muted">${esc(accName(p.accountId))} · ${esc((PROPOSAL_STATUS[p.status] || [p.status])[0])}</div></span></label>`).join('') || '<div class="empty">No proposals available.</div>'}</div></div>
      <label class="f" style="margin-top:12px"><span>Title of the combined agreement</span><input class="in" name="title" value="Combined Property Maintenance Agreement"></label>
      <label class="check" style="margin-top:10px"><input type="checkbox" name="archive" checked> Archive the originals so they don't hold up closing the deal</label>`,
    onSubmit: async (form) => {
      const ids = $$('input[name=ids]:checked', form).map((i) => i.value);
      return (await api('POST', '/api/crm/proposals/combine', { ids, title: form.elements.title.value, archiveOriginals: form.elements.archive.checked })).record;
    },
  });
  if (r) { await load(); toast('Combined draft created'); location.hash = `#/proposals/${r.id}`; }
}

// ---------------------------------------------------------------- builder
const setPath = (o, path, val) => { const ks = path.split('.'); let x = o; for (let i = 0; i < ks.length - 1; i++) { x[ks[i]] ??= {}; x = x[ks[i]]; } x[ks.at(-1)] = val; };
const getPath = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
const newLine = (extra = {}) => ({ id: '', serviceId: null, name: '', description: '', frequency: 'per_visit', frequencyNote: '', qty: 100, unitCents: null, billing: 'recurring', autoQty: false, cost: {}, internalNote: '', ...extra });
const FREQ_FROM_SVC = { weekly: 'weekly', monthly: 'monthly', twice_season: 'twice_season', quarterly: 'quarterly', seasonal: 'seasonal', as_needed: 'as_needed', included: 'included' };

function builder(el, id) {
  let p = get('proposals', id);
  if (!p) { el.innerHTML = '<div class="panel"><div class="empty"><strong>Proposal not found.</strong><a href="#/proposals">Back to proposals</a></div></div>'; return; }
  let v = curVersion(p);
  let data = structuredClone(v.data);
  let locked = Boolean(v.lockedAt);
  let saveTimer = null;
  let saving = Promise.resolve();
  let dirty = false;
  const openCosts = new Set();

  const save = () => {
    clearTimeout(saveTimer);
    if (!dirty || locked) return saving;
    dirty = false;
    const body = { data, accountId: p.accountId, contactId: p.contactId, propertyId: p.propertyId };
    status('Saving…');
    saving = saving.then(() => api('PUT', `/api/crm/proposals/${p.id}/draft`, body)).then((r) => {
      p = r.record;
      const idx = S.data.proposals.findIndex((x) => x.id === p.id);
      if (idx >= 0) S.data.proposals[idx] = p;
      S.by.proposals.set(p.id, p);
      // adopt ids assigned by the server to new lines/programs
      const sv = curVersion(p).data;
      sv.programs.forEach((pr, i) => { if (data.programs[i]) { data.programs[i].id = pr.id; pr.lineItems.forEach((li, j) => { if (data.programs[i].lineItems[j]) data.programs[i].lineItems[j].id = li.id; }); } });
      status(`Saved ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
    }).catch((err) => { dirty = true; status(`Not saved: ${err.message}`, true); });
    return saving;
  };
  const touch = () => { dirty = true; status('Unsaved changes'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); };
  const status = (t, bad) => { const s = $('#savestate', el); if (s) { s.textContent = t; s.style.color = bad ? 'var(--red)' : ''; } };

  const dis = locked ? ' disabled' : '';
  const inp = (k, val, { cls = '', ph = '', type = 'text', t = 'str' } = {}) => `<input class="in ${cls}" data-k="${k}" data-t="${t}" type="${type}" value="${esc(val ?? '')}" placeholder="${esc(ph)}"${dis}>`;
  const area = (k, val, rows = 4, ph = '') => `<textarea class="in" data-k="${k}" data-t="str" rows="${rows}" placeholder="${esc(ph)}"${dis}>${esc(val ?? '')}</textarea>`;
  const sel = (k, val, opts, { t = 'str', struct = false } = {}) => `<select class="in" data-k="${k}" data-t="${t}"${struct ? ' data-struct' : ''}${dis}>${opts.map(([ov, ol]) => `<option value="${esc(ov)}"${String(ov) === String(val ?? '') ? ' selected' : ''}>${esc(ol)}</option>`).join('')}</select>`;
  const moneyIn = (k, cents, missing = false) => `<input class="in money${missing ? ' missing' : ''}" data-k="${k}" data-t="money" inputmode="decimal" value="${esc(cents === null || cents === undefined ? '' : centsInput(cents))}" placeholder="0.00"${dis}>`;

  function programHtml(prog, i) {
    const t = computeProgram(prog);
    const k = `programs.${i}`;
    const handy = prog.kind === 'retainer' || prog.kind === 'hourly';
    const autoMonths = monthsBetween(prog.startDate, prog.endDate);
    const svcOpts = S.data.services.filter((s) => s.active !== false).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    let lastCat = '';
    return `<div class="program" data-prog="${i}">
      <div class="phd"><strong class="grow">${esc(prog.name || 'Program')}</strong><span class="b outline">${esc(PROGRAM_KINDS[prog.kind] || prog.kind)}</span>${!locked && data.programs.length > 1 ? `<button type="button" class="btn sm ghost danger" data-del-prog="${i}">${icon('trash')}</button>` : ''}</div>
      <div class="pbd">
        <div class="grid3">
          <label class="f span2"><span>Program name</span>${inp(`${k}.name`, prog.name)}</label>
          <label class="f"><span>Pricing model</span>${sel(`${k}.kind`, prog.kind, Object.entries(PROGRAM_KINDS), { struct: true })}</label>
          <label class="f"><span>Service commencement</span>${inp(`${k}.startDate`, prog.startDate, { type: 'date', t: 'struct' })}</label>
          <label class="f"><span>Contract end</span>${inp(`${k}.endDate`, prog.endDate, { type: 'date', t: 'struct' })}</label>
          ${prog.kind === 'one_time' ? '<div></div>' : `<label class="f"><span>Contract months</span>${inp(`${k}.months`, prog.months, { type: 'number', t: 'int', ph: autoMonths ? `${autoMonths} from dates` : '' })}${autoMonths && prog.months && autoMonths !== prog.months ? `<div class="small" style="color:var(--amber)">Dates span ${autoMonths} months</div>` : ''}</label>`}
          <label class="f full"><span>Program description (shown to the customer)</span>${area(`${k}.description`, prog.description, 3)}</label>
          ${data.format === 'simple' ? '<div></div>' : ''}<label class="f"${data.format === 'simple' ? ' hidden' : ''}><span>Customer sees</span>${sel(`${k}.pricingDisplay`, prog.pricingDisplay, [['summary', 'Scope + one fixed monthly payment'], ['itemized', 'Individual line-item prices']])}</label>
          <label class="f"><span>Discount</span><div class="row" style="flex-wrap:nowrap">${sel(`${k}.discount.type`, prog.discount?.type || '', [['', 'None'], ['percent', '%'], ['amount', '$']], { struct: true })}${prog.discount?.type === 'percent' ? inp(`${k}.discount.bps`, prog.discount.bps ? prog.discount.bps / 100 : '', { t: 'bps', ph: '10' }) : prog.discount?.type === 'amount' ? moneyIn(`${k}.discount.cents`, prog.discount.cents) : ''}</div></label>
          <label class="f"><span>Tax rate %</span>${inp(`${k}.taxBps`, prog.taxBps ? prog.taxBps / 100 : '', { t: 'bps', ph: '0' })}</label>
        </div>
        <div class="tbl-wrap"><table class="items"><thead><tr><th>Service</th><th style="width:150px">Frequency</th><th style="width:92px">Qty / visits</th><th style="width:104px">Unit price</th><th style="width:140px">Billing</th><th class="right" style="width:96px">Amount</th><th style="width:92px"></th></tr></thead><tbody>
        ${t.items.map((it, j) => {
          const lk = `${k}.lineItems.${j}`;
          const autoable = ['weekly', 'biweekly', 'monthly'].includes(it.frequency);
          const autoN = it.frequency === 'monthly' ? (prog.months || autoMonths) : weeklyVisits(prog.startDate, prog.endDate, it.frequency === 'biweekly' ? 14 : 7);
          return `<tr data-line="${i}.${j}" class="li-top">
            <td data-l="Service">${inp(`${lk}.name`, it.name, { ph: 'Service name' })}</td>
            <td data-l="Frequency">${sel(`${lk}.frequency`, it.frequency, Object.entries(FREQUENCIES), { struct: true })}</td>
            <td data-l="Qty / visits">${it.billing === 'included' ? '<span class="muted small">Included</span>' : `${inp(`${lk}.qty`, qtyText(it.qty), { t: 'qty' })}${autoable ? `<label class="check small" style="margin-top:4px"><input type="checkbox" data-k="${lk}.autoQty" data-t="bool" data-struct${it.autoQty ? ' checked' : ''}${dis}> From dates${autoN ? ` (${autoN})` : ''}</label>` : ''}`}</td>
            <td data-l="Unit price">${it.billing === 'included' ? '' : moneyIn(`${lk}.unitCents`, it.unitCents, it.missingPrice && it.billing !== 'optional')}</td>
            <td data-l="Billing">${sel(`${lk}.billing`, it.billing, [['recurring', 'In program price'], ['one_time', 'One-time'], ['optional', 'Optional'], ['included', 'Included']], { struct: true })}</td>
            <td class="amt" data-l="Amount" data-amt="${i}.${j}">${it.billing === 'included' ? '—' : money(it.amount, { blank: '—' })}</td>
            <td>${locked ? '' : `<div class="row" style="gap:2px;flex-wrap:nowrap"><button type="button" class="btn sm ghost icon" title="Internal costs" data-costs="${i}.${j}">$</button><button type="button" class="btn sm ghost icon" title="Move up" data-up="${i}.${j}">↑</button><button type="button" class="btn sm ghost icon danger" title="Remove" data-del-line="${i}.${j}">${icon('x')}</button></div>`}</td></tr>
            <tr class="li-sub"><td colspan="7"><div class="li-subgrid">${area(`${lk}.description`, it.description, 2, 'Description shown to the customer')}${inp(`${lk}.frequencyNote`, it.frequencyNote, { cls: 'sm', ph: 'Frequency note (optional), e.g. subject to seasonal needs' })}</div>
              ${openCosts.has(`${i}.${j}`) ? `<div class="costs"><div style="grid-column:1/-1"><span class="int-tag">Internal costs per unit — never shown to the customer</span></div>${['laborCents', 'materialsCents', 'subcontractCents', 'equipmentCents'].map((c) => `<label class="f"><span class="flabel">${c.replace('Cents', '').replace(/^./, (x) => x.toUpperCase())}</span>${moneyIn(`${lk}.cost.${c}`, it.cost?.[c])}</label>`).join('')}<label class="f" style="grid-column:1/-1"><span class="flabel">Internal note</span>${inp(`${lk}.internalNote`, it.internalNote)}</label></div>` : ''}</td></tr>`;
        }).join('')}</tbody></table></div>
        ${locked ? '' : `<div class="row" style="margin-top:10px"><select class="in" data-add-svc="${i}" style="max-width:340px"><option value="">+ Add from service catalog…</option>${svcOpts.map((s) => `${s.category !== lastCat ? `${lastCat ? '</optgroup>' : ''}<optgroup label="${esc((lastCat = s.category))}">` : ''}<option value="${s.id}">${esc(s.name)}${s.priceCents != null ? ` — ${money(s.priceCents)}` : ''}${s.regulated ? ' (referral only)' : ''}</option>`).join('')}${lastCat ? '</optgroup>' : ''}</select><button type="button" class="btn" data-add-line="${i}">${icon('plus')}Custom line</button></div>`}
        ${handy ? `<div class="grid3" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)"><div class="full flabel">Handyman program terms</div>
          <label class="f"><span>Included labor hours / month</span>${inp(`${k}.handyman.includedHours`, qtyText(prog.handyman?.includedHours), { t: 'qty' })}</label>
          <label class="f"><span>Scheduled visit frequency</span>${inp(`${k}.handyman.visitFrequency`, prog.handyman?.visitFrequency, { ph: 'e.g. Twice a month' })}</label>
          <label class="f"><span>Additional hourly labor rate</span>${moneyIn(`${k}.handyman.hourlyCents`, prog.handyman?.hourlyCents, !Number.isInteger(prog.handyman?.hourlyCents))}</label>
          <label class="f full"><span>Material reimbursement policy</span>${area(`${k}.handyman.materialPolicy`, prog.handyman?.materialPolicy, 2, 'e.g. Materials billed at cost with receipts')}</label>
          <label class="f full"><span>Emergency or unscheduled service policy</span>${area(`${k}.handyman.emergencyPolicy`, prog.handyman?.emergencyPolicy, 2)}</label>
          <label class="f full"><span>Third-party vendor charges</span>${area(`${k}.handyman.thirdPartyPolicy`, prog.handyman?.thirdPartyPolicy, 2)}</label>
          <label class="f full"><span>Cancellation terms</span>${area(`${k}.handyman.cancellation`, prog.handyman?.cancellation, 2)}</label></div>` : ''}
      </div></div>`;
  }

  // What the customer will see on a simple quote, worked out live from the lines below.
  function simpleHint() {
    const qs = simpleQuote(data);
    const opt = data.programs.some((pr) => (pr.lineItems || []).some((i) => i.billing === 'optional'));
    return `<div class="simple-hint"><div class="flabel">The customer sees</div>${qs.map((g) => `<div class="sq-row"><span><strong>${esc(fmtDate(g.startDate) || 'Start date?')} – ${esc(fmtDate(g.endDate) || 'end date?')}</strong> · ${esc(g.frequency || 'frequency?')} · ${g.scope.length} service${g.scope.length === 1 ? '' : 's'} in the scope</span><span>${g.prices.map((x) => `${esc(x.label)} <strong>${money(x.cents, { blank: '—' })}</strong>`).join(' · ') || 'Add a service with a price'}</span></div>`).join('')}
      <div class="small muted">Each line below is a scope item; its description is shown under it. The per-visit price is the unit price of the lines billed "In program price" (included lines add no cost).${opt ? ' Optional lines are left off a simple quote.' : ''}</div></div>`;
  }

  function mainHtml() {
    const acc = get('accounts', p.accountId);
    const cons = contactsOf(p.accountId);
    const props = propertiesOf(p.accountId);
    const simple = data.format === 'simple';
    return `
      ${locked ? `<div class="locked-note" style="margin-bottom:12px">${icon('lock')} Version ${v.n} is finalized and locked${p.status === 'signed' ? ' and signed' : ''}. ${p.status === 'signed' ? '' : 'To change anything, use <strong>Revise</strong>; any open DocuSign request is cancelled.'}</div>` : ''}
      <div class="fmt-pick" role="radiogroup" aria-label="Quote format">
        ${[['simple', 'Simple one-page quote', 'Executive summary, start and end dates, visit frequency, scope of work and the per-visit price. Nothing else.'], ['full', 'Full proposal', 'Everything: monthly payments, contract value, terms and a signature page.']].map(([k, t, d]) => `<label class="fmt${simple === (k === 'simple') ? ' on' : ''}"><input type="radio" name="fmt" data-k="format" data-t="str" data-struct value="${k}"${simple === (k === 'simple') ? ' checked' : ''}${dis}><strong>${t}</strong><span>${d}</span></label>`).join('')}
      </div>
      <section class="sec"><div class="sh"><span class="no">01</span><h3>Customer &amp; property</h3></div><div class="sb"><div class="grid3">
        <label class="f span2"><span>Proposal title</span>${inp('title', data.title)}</label>
        <label class="f"><span>Proposal valid until</span>${inp('validUntil', data.validUntil, { type: 'date' })}</label>
        <label class="f"><span>Company / customer record</span><select class="in" data-ref="accountId"${dis}>${S.data.accounts.filter((a) => a.lifecycle !== 'archived').sort((a, b) => a.name.localeCompare(b.name)).map((a) => `<option value="${a.id}"${a.id === p.accountId ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label class="f"><span>Contact</span><div class="row" style="flex-wrap:nowrap"><select class="in" data-ref="contactId"${dis}><option value="">—</option>${cons.map((c) => `<option value="${c.id}"${c.id === p.contactId ? ' selected' : ''}>${esc(contactName(c))}${c.email ? ` · ${esc(c.email)}` : ''}</option>`).join('')}</select>${locked ? '' : `<button type="button" class="btn icon" title="New contact" data-new-contact>${icon('plus')}</button>`}</div></label>
        <label class="f"><span>Service property</span><div class="row" style="flex-wrap:nowrap"><select class="in" data-ref="propertyId"${dis}><option value="">—</option>${props.map((x) => `<option value="${x.id}"${x.id === p.propertyId ? ' selected' : ''}>${esc(x.address || x.label)}</option>`).join('')}</select>${locked ? '' : `<button type="button" class="btn icon" title="New property" data-new-property>${icon('plus')}</button>`}</div></label>
        <label class="f"><span>Recipient name *</span>${inp('recipient.name', data.recipient.name, { cls: data.recipient.name ? '' : 'missing' })}</label>
        <label class="f"><span>Recipient email${simple ? '' : ' *'}</span>${inp('recipient.email', data.recipient.email, { type: 'email', cls: simple || /@/.test(data.recipient.email) ? '' : 'missing' })}</label>
        <label class="f"><span>Recipient title</span>${inp('recipient.title', data.recipient.title)}</label>
        <label class="f"><span>Company name on proposal</span>${inp('company.name', data.company.name, { ph: acc?.kind === 'residential' ? 'Leave blank for a homeowner' : '' })}</label>
        <label class="f span2"><span>Service address *</span>${inp('property.address', data.property.address, { cls: data.property.address ? '' : 'missing' })}</label>
        <label class="f"><span>City</span>${inp('property.city', data.property.city)}</label>
        <label class="f"><span>State</span>${inp('property.state', data.property.state)}</label>
        <label class="f"><span>ZIP</span>${inp('property.zip', data.property.zip)}</label>
      </div></div></section>
      <section class="sec" style="margin-top:12px"><div class="sh"><span class="no">02</span><h3>Executive summary</h3></div><div class="sb">${area('intro', data.intro, 6, 'A short, personal introduction: what the customer gets and why it matters to them.')}</div></section>
      <section class="sec" style="margin-top:12px"><div class="sh"><span class="no">03</span><h3>${simple ? 'Service, scope &amp; per-visit price' : 'Maintenance program, scope &amp; pricing'}</h3>${locked ? '' : `<div class="grow"></div><button type="button" class="btn sm" data-add-prog>${icon('plus')}Add program</button>`}</div><div class="sb">${simple ? simpleHint() : ''}${data.programs.map(programHtml).join('') || '<div class="empty">No programs yet.</div>'}</div></section>
      ${simple ? `<section class="sec" style="margin-top:12px"><div class="sh"><span class="no">04</span><h3>Footer</h3></div><div class="sb">${area('footer', data.footer, 3, 'Shown at the bottom of the quote. Leave blank for none.')}</div></section>` : ''}
      ${simple ? '' : `<section class="sec" style="margin-top:12px"><div class="sh"><span class="no">04</span><h3>Terms</h3>${locked ? '' : '<div class="grow"></div><button type="button" class="btn sm" data-defaults>Reset to defaults</button>'}</div><div class="sb stack">
        <label class="f"><span>Payment terms</span>${area('paymentTerms', data.paymentTerms, 3)}</label>
        <label class="f"><span>Weather and scheduling provisions</span>${area('weather', data.weather, 3)}</label>
        <label class="f"><span>Scope exclusions</span>${area('exclusions', data.exclusions, 3)}</label>
        <label class="f"><span>Terms and conditions</span>${area('terms', data.terms, 9)}</label>
        <div class="small faint">${esc(S.data.settings.proposalDefaults.legalNote || '')}</div>
      </div></section>`}`;
  }

  function asideHtml() {
    const all = computeProposal(data);
    const blockers = sendBlockers(data);
    const s = proposalStatus(p);
    const link = p.link?.token ? `${location.origin}/proposal/${p.link.token}` : '';
    const ds = S.integrations?.docusign;
    const env = p.envelope;
    const lockedV = lockedVersion(p);
    return `
      <div class="panel"><div class="hd"><h2>Status</h2><div class="tools">${badge(p)}<span class="b outline">v${v.n}</span></div></div><div class="bd stack">
        <div class="saving" id="savestate">${locked ? 'Locked' : 'All changes saved'}</div>
        ${!locked ? (blockers.length ? `<div><div class="flabel">Needed before sending</div><ul class="blockers">${blockers.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>` : '<div class="okline">✓ Ready to finalize</div>') : ''}
        ${!locked ? `<button class="btn primary" style="width:100%;justify-content:center" data-act="finalize"${blockers.length ? ' disabled' : ''}>${icon('lock')}Finalize &amp; create customer link</button>` : ''}
        ${locked && link && p.status !== 'void' ? `<div><div class="flabel">Customer link${p.link.revokedAt ? ' (revoked)' : ''}</div><div class="linkbox"><input class="in" readonly value="${esc(link)}" id="plink"><button class="btn icon" title="Copy" data-act="copy">${icon('copy')}</button><a class="btn icon" title="Open" href="${esc(link)}" target="_blank" rel="noopener">${icon('eye')}</a></div><div class="small faint" style="margin-top:3px">${p.link.revokedAt ? 'This link no longer works.' : `Expires ${esc(fmtDate(p.link.expiresAt))}`}</div></div>` : ''}
        <div class="row"><button class="btn${locked ? ' primary' : ''}" data-act="download">${icon('pdf')}${locked ? 'Download estimate PDF' : 'Download draft'}</button><button class="btn" data-act="preview">${icon('eye')}Preview PDF</button>${p.status === 'signed' ? `<button class="btn" data-act="signed-doc">${icon('pdf')}Export signed PDF</button>` : ''}<button class="btn icon" data-act="more" title="More">⋯</button></div>
        ${locked && p.status !== 'void' ? sentBox(p) : ''}
        ${locked && p.status !== 'signed' && p.status !== 'void' ? `<button class="btn" data-act="revise">${icon('pen')}Revise (new version)</button>` : ''}
      </div></div>
      ${data.format === 'simple' ? `<div class="panel"><div class="hd"><h2>Customer sees</h2><div class="tools"><span class="b outline">One page</span></div></div><div class="bd"><div class="totals">${simpleQuote(data).map((g) => g.prices.map((x) => `<div class="l"><span>${esc(x.label)}${x.detail ? ` <span class="small muted">${esc(x.detail)}</span>` : ''}</span><strong class="num">${money(x.cents, { blank: '—' })}</strong></div>`).join('')).join('')}</div></div></div>` : ''}
      <div class="panel"><div class="hd"><h2>${data.format === 'simple' ? 'Totals (internal)' : 'Investment'}</h2></div><div class="bd"><div class="totals">
        ${all.programs.map(({ program, totals: t }) => `<div class="small muted" style="margin-top:4px">${esc(program.name)}</div>
          ${t.schedule ? `<div class="l"><span>${program.kind === 'retainer' ? 'Monthly retainer' : 'Monthly payment'}</span><strong class="num">${money(t.schedule.regular)}</strong></div><div class="l small muted"><span>${t.schedule.even ? `${t.schedule.months} payments` : `${t.schedule.months - 1} × ${money(t.schedule.regular)} + final ${money(t.schedule.last)}`}</span></div>` : ''}
          ${t.oneTimeTotal ? `<div class="l"><span>One-time</span><span class="num">${money(t.oneTimeTotal)}</span></div>` : ''}
          ${t.discount ? `<div class="l small"><span>Discount</span><span class="num">−${money(t.discount)}</span></div>` : ''}
          <div class="l"><span>Program total</span><span class="num">${money(t.contractValue)}</span></div>
          ${t.missingPrices ? `<div class="small" style="color:var(--amber)">${t.missingPrices} price${t.missingPrices > 1 ? 's' : ''} still blank</div>` : ''}`).join('')}
        <div class="l big"><span>Contract value</span><span class="num">${money(all.contractValue)}</span></div>
        ${all.programs.length > 1 ? `<div class="l"><span>Combined monthly</span><span class="num">${money(all.monthly)}</span></div>` : ''}
        <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line2)"><div class="int-tag">Internal only</div>
          <div class="l int"><span>Estimated costs</span><span class="num">${money(all.costTotal)}</span></div>
          <div class="l int"><span>Estimated gross profit</span><span class="num">${money(all.grossProfit)}</span></div>
          <div class="l int"><span>Margin</span><span class="num">${!all.costTotal ? 'Add costs ($) to see margin' : all.contractValue ? `${Math.round((all.grossProfit / Math.max(1, all.contractValue - all.programs.reduce((s, x) => s + x.totals.tax, 0))) * 100)}%` : '—'}</span></div></div>
      </div></div></div>
      ${locked && data.format === 'simple' ? `<div class="panel"><div class="hd"><h2>Acceptance</h2></div><div class="bd small">A simple quote has no signature page: the customer says yes by phone, text or email. When they do, move the deal to <strong>Confirmed</strong> in the pipeline. To collect a signature instead, choose <strong>Revise</strong> and switch it to a full proposal.</div></div>` : ''}
      ${locked && data.format !== 'simple' ? `<div class="panel"><div class="hd"><h2>Signature</h2><div class="tools">${ds?.configured ? `<span class="b green">DocuSign ${esc(ds.environment)}</span>` : '<span class="b amber">DocuSign not connected</span>'}</div></div><div class="bd stack small">
        ${p.status === 'signed' ? `<div><strong>Signed ${esc(fmtDate(p.signature.signedAt, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}</strong> by ${esc(p.signature.signerName || p.signature.signerEmail)}<div class="muted">${p.signature.method === 'docusign' ? 'Automated: completion verified with DocuSign' : 'Manual DocuSign: recorded by you'}</div></div>
          <div class="row"><button class="btn sm" data-act="signed-doc">${icon('pdf')}Executed agreement</button>${p.signature.certKey ? `<button class="btn sm" data-act="cert-doc">Certificate</button>` : ''}</div>` : ''}
        ${p.status !== 'signed' && ds?.configured ? `<div>${env?.id ? `Envelope <code>${esc(env.id.slice(0, 8))}…</code>: <strong>${esc(env.status)}</strong>${env.versionN !== lockedV?.n ? ' (older version)' : ''}` : 'The DocuSign envelope is created from this exact PDF when the customer chooses <em>Review and Sign</em>, or now:'}</div>
          <div class="row">${!env?.id || ['voided', 'declined'].includes(env.status) ? `<button class="btn sm" data-act="envelope">${icon('sign')}Create envelope now</button>` : `<button class="btn sm" data-act="reconcile">${icon('refresh')}Check status with DocuSign</button>`}</div>` : ''}
        ${p.status !== 'signed' && !ds?.configured ? `<div>Automated signing is off until DocuSign is connected (Settings → Integrations). Meanwhile, use the manual workflow:</div><ol style="margin:0;padding-left:18px"><li>Download this PDF.</li><li>Send it from your DocuSign account.</li><li>When it is complete, record it here.</li></ol>` : ''}
        ${p.status !== 'signed' ? `<button class="btn sm" data-act="manual">${icon('upload')}Record manually signed agreement…</button>` : ''}
      </div></div>` : ''}
      <div class="panel"><div class="hd"><h2>Activity</h2><div class="tools small muted">${p.views?.length ? `${p.views.length} view${p.views.length > 1 ? 's' : ''}` : 'Not viewed'}</div></div><div class="bd flush"><ul class="timeline">${[...p.events].reverse().slice(0, 25).map((e) => `<li class="${['created', 'link'].includes(e.type) ? 'sys' : ''}"><div>${esc(e.text)}</div><div class="when">${esc(fmtDate(e.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</div></li>`).join('')}</ul></div></div>
      <div class="small faint" style="padding:0 4px">Deal: ${p.dealId ? `<a href="#/accounts/${p.accountId}">${esc(get('deals', p.dealId)?.name || '')}</a>` : '—'} · <label class="check"><input type="checkbox" data-required${p.required !== false ? ' checked' : ''}> Required to close the deal</label></div>`;
  }

  function paint() {
    const acc = get('accounts', p.accountId);
    el.innerHTML = `<div class="crumb"><a href="#/proposals">Quotes &amp; Proposals</a> / ${esc(acc?.name || '')}</div>
      <div class="ph"><div><h1>${esc(p.number)} · ${esc(data.title)}</h1><div class="sub">${esc(acc?.name || '')} · created ${esc(fmtDate(p.createdAt))}${p.archived ? ' · <strong>archived</strong>' : ''}</div></div></div>
      <div class="builder"><div id="main">${mainHtml()}</div><div class="aside" id="aside">${asideHtml()}</div></div>`;
  }
  const paintAside = () => { const a = $('#aside', el); const keep = $('#savestate', el)?.textContent; a.innerHTML = asideHtml(); if (keep && !locked) status(keep); };
  const paintMain = () => { const y = window.scrollY; $('#main', el).innerHTML = mainHtml(); window.scrollTo(0, y); };
  function liveAmounts() {
    data.programs.forEach((prog, i) => {
      const t = computeProgram(prog);
      t.items.forEach((it, j) => { const c = $(`[data-amt="${i}.${j}"]`, el); if (c) c.textContent = it.billing === 'included' ? '—' : money(it.amount, { blank: '—' }); });
    });
    const hint = $('.simple-hint', el);
    if (hint) hint.outerHTML = simpleHint();
    paintAside();
  }
  const refreshRecord = async () => { await load(); p = get('proposals', id); v = curVersion(p); data = structuredClone(v.data); locked = Boolean(v.lockedAt); paint(); };

  // ----- editing -----
  el.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.dataset.k || locked) return;
    let val = t.value;
    const ty = t.dataset.t;
    if (ty === 'money') val = t.value.trim() === '' ? null : toCents(t.value);
    else if (ty === 'qty') val = toQty(t.value);
    else if (ty === 'int') val = t.value === '' ? null : Math.round(Number(t.value));
    else if (ty === 'bps') val = t.value === '' ? 0 : Math.round(Number(t.value) * 100);
    else if (ty === 'bool') val = t.checked;
    if (ty === 'qty' && /\.qty$/.test(t.dataset.k)) setPath(data, t.dataset.k.replace(/qty$/, 'autoQty'), false);
    setPath(data, t.dataset.k, val);
    if (t.classList.contains('missing') && val) t.classList.remove('missing');
    // Dates: redrawing mid-typing throws away a half-typed year (2 → 20 → 202 → 2027),
    // so a date only redraws the form once you leave the field (see focusout below).
    if (t.type === 'date') { t.dataset.dirty = '1'; paintAside(); touch(); return; }
    if (t.dataset.struct !== undefined || ty === 'struct' || ty === 'bool') { if (t.dataset.k.endsWith('.kind')) adaptKind(t.dataset.k); syncAuto(); paintMain(); paintAside(); }
    else if (/\.(qty|unitCents|cost\.\w+|cents|bps|taxBps|months|hourlyCents)$/.test(t.dataset.k) || ty === 'money' || ty === 'bps') liveAmounts();
    else if (t.dataset.k === 'title') { $('h1', el).textContent = `${p.number} · ${data.title}`; paintAside(); }
    else paintAside();
    touch();
  });
  el.addEventListener('focusout', (e) => {
    const t = e.target;
    if (t.type !== 'date' || !t.dataset.dirty || locked) return;
    delete t.dataset.dirty;
    if (t.dataset.t !== 'struct') return;
    // keep the cursor in whichever field you moved to
    const next = e.relatedTarget?.dataset?.k;
    syncAuto(); paintMain();
    if (next) el.querySelector(`[data-k="${CSS.escape(next)}"]`)?.focus();
  });
  el.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.k && (t.tagName === 'SELECT' || t.type === 'date' || t.type === 'checkbox')) {
      // selects/dates/checkboxes: handled by 'input', but some browsers only fire change
      if (getPath(data, t.dataset.k) === undefined) t.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (t.dataset.ref) {
      p[t.dataset.ref] = t.value || null;
      if (t.dataset.ref === 'accountId') {
        const a = get('accounts', t.value);
        data.company.name = a?.kind === 'commercial' ? a.name : '';
        p.contactId = null;
        p.propertyId = null;
      }
      if (t.dataset.ref === 'contactId') {
        const c = get('contacts', t.value);
        if (c) data.recipient = { name: contactName(c), email: c.email || '', title: c.title || '' };
      }
      if (t.dataset.ref === 'propertyId') {
        const x = get('properties', t.value);
        if (x) data.property = { address: x.address, city: x.city, state: x.state || 'TN', zip: x.zip };
      }
      paintMain(); paintAside(); touch();
    }
    if (t.dataset.addSvc !== undefined && t.value) {
      const s = get('services', t.value);
      const prog = data.programs[Number(t.dataset.addSvc)];
      const freq = FREQ_FROM_SVC[s.frequency] || 'per_visit';
      prog.lineItems.push(newLine({ serviceId: s.id, name: s.name, description: s.description, frequency: freq, unitCents: s.priceCents ?? null, billing: s.regulated ? 'optional' : freq === 'included' ? 'included' : 'recurring', autoQty: ['weekly', 'monthly'].includes(freq), qty: freq === 'twice_season' ? 200 : 100, cost: { ...(s.materialCents != null ? { materialsCents: s.materialCents } : {}) } }));
      syncAuto(); paintMain(); paintAside(); touch();
    }
    if (t.matches('[data-required]')) { await api('PUT', `/api/crm/proposals/${p.id}/draft`, { required: t.checked }); await load(); toast(t.checked ? 'Required to close the deal' : 'Optional: does not block closing the deal'); }
  });
  function adaptKind(k) {
    const i = Number(k.split('.')[1]);
    const prog = data.programs[i];
    if ((prog.kind === 'retainer' || prog.kind === 'hourly') && !prog.handyman) prog.handyman = { includedHours: null, visitFrequency: '', hourlyCents: null, materialPolicy: '', emergencyPolicy: '', thirdPartyPolicy: '', cancellation: '' };
    if (prog.kind === 'annual' && !prog.months) prog.months = 12;
  }
  // Weekly/monthly lines that follow the dates get their quantity recalculated.
  function syncAuto() {
    for (const prog of data.programs) {
      if (!prog.months && prog.kind !== 'one_time') { const m = monthsBetween(prog.startDate, prog.endDate); if (m) prog.months = m; }
      for (const it of prog.lineItems) {
        if (!it.autoQty) continue;
        const n = it.frequency === 'monthly' ? (prog.months || monthsBetween(prog.startDate, prog.endDate)) : ['weekly', 'biweekly'].includes(it.frequency) ? weeklyVisits(prog.startDate, prog.endDate, it.frequency === 'biweekly' ? 14 : 7) : null;
        if (n) it.qty = n * 100;
      }
    }
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button, a');
    if (!b) return;
    const ds = b.dataset;
    try {
      if (ds.addLine !== undefined) { data.programs[Number(ds.addLine)].lineItems.push(newLine()); paintMain(); touch(); }
      else if (ds.delLine) { const [i, j] = ds.delLine.split('.').map(Number); data.programs[i].lineItems.splice(j, 1); paintMain(); paintAside(); touch(); }
      else if (ds.up) { const [i, j] = ds.up.split('.').map(Number); if (j > 0) { const L = data.programs[i].lineItems; [L[j - 1], L[j]] = [L[j], L[j - 1]]; paintMain(); touch(); } }
      else if (ds.costs) { openCosts.has(ds.costs) ? openCosts.delete(ds.costs) : openCosts.add(ds.costs); paintMain(); }
      else if (ds.delProg !== undefined) { if (await confirmBox('Remove program?', 'This removes the program and its line items from the draft.', { submit: 'Remove', danger: true })) { data.programs.splice(Number(ds.delProg), 1); paintMain(); paintAside(); touch(); } }
      else if (ds.addProg !== undefined) { data.programs.push({ id: '', name: 'Additional program', kind: 'seasonal', months: null, startDate: '', endDate: '', pricingDisplay: 'summary', description: '', discount: null, taxBps: 0, handyman: null, lineItems: [] }); paintMain(); paintAside(); touch(); }
      else if (ds.defaults !== undefined) { const pd = S.data.settings.proposalDefaults; Object.assign(data, { paymentTerms: pd.paymentTerms, weather: pd.weather, exclusions: pd.exclusions, terms: pd.terms }); paintMain(); touch(); }
      else if (ds.newContact !== undefined) { const c = await editRecord('contacts', {}, { accountId: p.accountId, decisionMaker: true }); if (c) { p.contactId = c.id; data.recipient = { name: contactName(c), email: c.email || '', title: c.title || '' }; touch(); await save(); await refreshRecord(); } }
      else if (ds.newProperty !== undefined) { const acc = get('accounts', p.accountId); const x = await editRecord('properties', {}, { accountId: p.accountId, classification: acc?.kind, market: acc?.market, state: 'TN' }); if (x) { p.propertyId = x.id; data.property = { address: x.address, city: x.city, state: x.state, zip: x.zip }; touch(); await save(); await refreshRecord(); } }
      else if (ds.act) await action(ds.act, b);
    } catch (err) {
      toast(err.message, true);
    }
  });

  function sentBox(p) {
    const on = Boolean(p.sentAt);
    const when = on ? new Date(p.sentAt).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const deal = get('deals', p.dealId);
    const fu = deal?.nextFollowUp ? `Follow up ${esc(fmtDate(deal.nextFollowUp))}` : '';
    return `<button type="button" class="sentbox${on ? ' on' : ''}" data-act="sent-toggle"${p.status === 'signed' ? ' disabled' : ''} aria-pressed="${on}"><span class="ck" aria-hidden="true">${on ? '✓' : ''}</span><span><strong>Sent to customer</strong><span class="small muted">${on ? `${esc(when)}${fu ? ` · ${fu}` : ''}` : 'Check after you send the PDF. A follow-up reminder is set for 3 days later.'}</span></span></button>`;
  }

  async function action(act, btn) {
    if (act === 'copy') { await navigator.clipboard.writeText($('#plink', el).value).catch(() => {}); toast('Link copied'); return; }
    if (act === 'preview') { await save(); return modal({ title: `Preview: ${p.number}`, xwide: true, submit: '', cancel: 'Close', body: `<iframe class="pdf" title="Proposal PDF preview" src="/api/crm/proposals/${p.id}/pdf?version=${v.n}&t=${Date.now()}"></iframe>` }); }
    if (act === 'download') { await save(); return download(`/api/crm/proposals/${p.id}/pdf?version=${v.n}&download=1`, `${p.number}.pdf`); }
    if (act === 'signed-doc') return download(`/api/crm/proposals/${p.id}/pdf?doc=signed`, `${p.number}-signed.pdf`);
    if (act === 'cert-doc') return download(`/api/crm/proposals/${p.id}/pdf?doc=certificate`, `${p.number}-certificate.pdf`);
    if (act === 'finalize') {
      await save();
      const ok = await confirmBox('Finalize this version?', `Version ${v.n} will be locked exactly as it is, its PDF generated, and a secure customer link created. Later changes need a revision.`, { submit: 'Finalize' });
      if (!ok) return;
      btn.disabled = true;
      await api('POST', `/api/crm/proposals/${p.id}/finalize`);
      toast('Finalized. Copy the link or email it to the customer.');
      return refreshRecord();
    }
    if (act === 'mark-sent') { await api('POST', `/api/crm/proposals/${p.id}/mark-sent`); toast('Marked sent — follow-up reminder set'); return refreshRecord(); }
    if (act === 'sent-toggle') {
      btn.disabled = true;
      if (p.sentAt) { await api('POST', `/api/crm/proposals/${p.id}/unmark-sent`); toast('Unchecked'); }
      else { await api('POST', `/api/crm/proposals/${p.id}/mark-sent`); toast('Logged as sent — follow-up reminder set'); }
      return refreshRecord();
    }
    if (act === 'email') return emailModal();
    if (act === 'revise') {
      const r = await modal({ title: 'Create a revised version', body: `<p style="margin-top:0">Version ${v.n} stays on record but is superseded. ${p.envelope?.id && !['voided', 'declined', 'completed'].includes(p.envelope.status) ? '<strong>The open DocuSign envelope will be voided.</strong> ' : ''}The customer link shows that the proposal is being updated until you finalize the new version.</p><label class="f"><span>Reason (internal)</span><input class="in" name="reason" placeholder="e.g. Customer asked to add pressure washing"></label>`, submit: 'Create revision', onSubmit: async (f) => api('POST', `/api/crm/proposals/${p.id}/revise`, { reason: f.elements.reason.value }) });
      if (r) { if (r.warning) toast(r.warning, true); else toast(`Version ${r.record.currentVersion} started`); return refreshRecord(); }
      return;
    }
    if (act === 'envelope') { btn.disabled = true; const r = await api('POST', `/api/crm/proposals/${p.id}/docusign`); toast(`Envelope ${r.envelope.status}`); return refreshRecord(); }
    if (act === 'reconcile') { btn.disabled = true; const r = await api('POST', `/api/crm/proposals/${p.id}/reconcile`); toast(`DocuSign status: ${r.status}`); return refreshRecord(); }
    if (act === 'manual') return manualModal();
    if (act === 'more') {
      return popMenu(btn, [
        { label: 'Duplicate as new proposal', icon: 'copy', run: async () => { const r = await api('POST', `/api/crm/proposals/${p.id}/duplicate`); await load(); location.hash = `#/proposals/${r.record.id}`; } },
        { label: 'Combine with another proposal…', icon: 'proposals', run: () => combineModal([p.id]) },
        ...(p.link && !p.link.revokedAt ? [{ label: 'Extend link 30 days', icon: 'clock', run: async () => { await api('POST', `/api/crm/proposals/${p.id}/link`, { action: 'extend', days: 30 }); toast('Link extended'); refreshRecord(); } },
          { label: 'Revoke customer link', icon: 'x', run: async () => { if (await confirmBox('Revoke link?', 'The customer will no longer be able to open this proposal with the current link.', { submit: 'Revoke', danger: true })) { await api('POST', `/api/crm/proposals/${p.id}/link`, { action: 'revoke' }); refreshRecord(); } } }] : []),
        ...(lockedVersion(p) && p.status !== 'signed' ? [{ label: 'Create a new customer link', icon: 'link', run: async () => { await api('POST', `/api/crm/proposals/${p.id}/link`, { action: 'new' }); toast('New link created; the old one stops working'); refreshRecord(); } }] : []),
        { label: p.archived ? 'Restore from archive' : 'Archive', icon: 'archive', run: async () => { await api('POST', `/api/crm/proposals/${p.id}/archive`, { archived: !p.archived }); refreshRecord(); } },
        ...(p.status !== 'signed' && p.status !== 'void' && lockedVersion(p) ? [{ label: 'Void proposal…', icon: 'trash', run: async () => { const r = await modal({ title: 'Void this proposal?', danger: true, submit: 'Void', body: '<p style="margin-top:0">The customer link stops working and any DocuSign envelope is voided.</p><label class="f"><span>Reason</span><input class="in" name="reason"></label>', onSubmit: async (f) => api('POST', `/api/crm/proposals/${p.id}/void`, { reason: f.elements.reason.value }) }); if (r) refreshRecord(); } }] : []),
      ]);
    }
  }

  async function emailModal(reminder = false) {
    const prev = await api('POST', `/api/crm/proposals/${p.id}/email`, { preview: true, reminder });
    const sent = await modal({
      title: reminder ? 'Send reminder' : 'Email proposal to customer', wide: true, submit: prev.emailConfigured ? 'Send to customer' : '',
      body: `${prev.emailConfigured ? '' : '<div class="locked-note" style="margin-bottom:10px">Email is not set up yet (Settings → Integrations). Copy the link and send it from your own email, then press <strong>Mark as sent</strong>.</div>'}
        <div class="dl" style="margin-bottom:10px"><dt>To</dt><dd><strong>${esc(prev.to)}</strong></dd><dt>Subject</dt><dd>${esc(prev.subject)}</dd></div>
        <label class="f"><span>Personal message (optional)</span><textarea class="in" name="message" rows="3" placeholder="e.g. Great meeting you on site Tuesday…"></textarea></label>
        <div class="row" style="margin:8px 0"><button type="button" class="btn sm" data-refresh>Update preview</button>${prev.emailConfigured ? '' : ''}</div>
        <iframe class="mail" title="Email preview" sandbox="" srcdoc="${esc(prev.html)}"></iframe>
        ${prev.emailConfigured ? `<label class="check" style="margin-top:10px"><input type="checkbox" name="confirm"> I'm ready to send this to ${esc(prev.to)}</label>` : ''}`,
      onOpen: (form) => form.addEventListener('click', async (e) => {
        if (!e.target.closest('[data-refresh]')) return;
        const r = await api('POST', `/api/crm/proposals/${p.id}/email`, { preview: true, reminder, message: form.elements.message.value });
        $('iframe', form).srcdoc = r.html;
      }),
      onSubmit: async (form) => {
        if (!form.elements.confirm?.checked) throw new Error('Tick the box to confirm sending to the customer.');
        return api('POST', `/api/crm/proposals/${p.id}/email`, { message: form.elements.message.value, reminder, confirm: true });
      },
    });
    if (sent) { toast(sent.email?.status === 'sent' ? 'Email sent' : `Email ${sent.email?.status || 'queued'}`); refreshRecord(); }
  }

  async function manualModal() {
    const r = await modal({
      title: 'Record a manually signed agreement', wide: true, submit: 'Record signature',
      body: `<p style="margin-top:0" class="muted">Use this when you sent the PDF from your own DocuSign account. It is recorded as <strong>Manual (recorded by you)</strong>, separate from automated, DocuSign-verified signings.</p>
        <div class="grid2"><label class="f full"><span>Completed agreement PDF from DocuSign *</span><input class="in" type="file" name="pdf" accept="application/pdf" style="padding-top:5px"></label>
        <label class="f full"><span>Certificate of completion (optional)</span><input class="in" type="file" name="cert" accept="application/pdf" style="padding-top:5px"></label>
        <label class="f"><span>Signed by</span><input class="in" name="name" value="${esc(lockedVersion(p)?.data.recipient.name || '')}"></label>
        <label class="f"><span>Date signed</span><input class="in" type="date" name="date" value="${today()}"></label>
        <label class="f full"><span>DocuSign envelope ID (optional)</span><input class="in" name="envelope"></label></div>
        <label class="check" style="margin-top:10px"><input type="checkbox" name="confirm"> The customer fully signed this agreement (version ${lockedVersion(p)?.n}) in DocuSign.</label>`,
      onSubmit: async (f) => {
        const file = f.elements.pdf.files[0];
        if (!file) throw new Error('Choose the completed PDF.');
        if (!f.elements.confirm.checked) throw new Error('Tick the box to confirm.');
        const cert = f.elements.cert.files[0];
        return api('POST', `/api/crm/proposals/${p.id}/manual-signed`, { pdfBase64: await fileToBase64(file), certificateBase64: cert ? await fileToBase64(cert) : null, signerName: f.elements.name.value, signedAt: f.elements.date.value, envelopeId: f.elements.envelope.value, confirm: true });
      },
    });
    if (r) { toast('Signature recorded'); refreshRecord(); }
  }

  paint();
  const onLeave = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onLeave);
  return () => { window.removeEventListener('beforeunload', onLeave); if (dirty) save(); };
}
