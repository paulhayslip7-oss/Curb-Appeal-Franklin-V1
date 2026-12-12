// Create / edit forms shared by every page.

import { api, esc, formModal, modal, fieldsHtml, readFields, toast, today, money } from './ui.js';
import { S, load, contactName, accName } from './state.js';

const reload = async () => { await load(); window.dispatchEvent(new CustomEvent('ca:data')); };
const marketOpts = () => [['', '—'], ...S.data.markets.map((m) => [m, m])];
const nbOpts = (market) => [['', '—'], ...S.data.neighborhoods.filter((n) => !market || n.market === market).sort((a, b) => a.market.localeCompare(b.market) || a.name.localeCompare(b.name)).map((n) => [n.id, market ? n.name : `${n.market} · ${n.name}`])];
const accOpts = (blank = '— None —') => [['', blank], ...S.data.accounts.filter((a) => a.lifecycle !== 'archived').sort((a, b) => a.name.localeCompare(b.name)).map((a) => [a.id, a.name])];
const stageOpts = () => S.data.stages.map((s) => [s.id, s.name]);
const firstStage = () => [...S.data.stages].sort((a, b) => a.order - b.order)[0]?.id || '';
const SOURCES = ['', 'Referral', 'Door-to-door', 'Website', 'Google Business Profile', 'Networking', 'Existing customer', 'Cold outreach', 'Social media', 'Other'];
const serviceInterest = () => [...new Set(S.data.services.filter((s) => s.active !== false).map((s) => s.category))];

// Keep the neighborhood list in step with the chosen market.
function linkMarket(form) {
  const m = form.elements.market;
  const n = form.elements.neighborhoodId;
  if (!m || !n) return;
  m.addEventListener('change', () => {
    const cur = n.value;
    n.innerHTML = nbOpts(m.value).map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
  });
}

export const accountFields = (a = {}) => [
  { name: 'name', label: a.kind === 'residential' ? 'Name (household)' : 'Company or customer name', value: a.name, required: true, span: 2 },
  { name: 'kind', label: 'Classification', type: 'select', value: a.kind || 'commercial', options: [['commercial', 'Commercial'], ['residential', 'Residential']] },
  { name: 'lifecycle', label: 'Lifecycle', type: 'select', value: a.lifecycle || 'prospect', options: [['prospect', 'Prospect'], ['customer', 'Customer'], ['former', 'Former customer'], ['archived', 'Archived']] },
  { name: 'market', label: 'Market', type: 'select', value: a.market, options: marketOpts() },
  { name: 'neighborhoodId', label: 'Neighborhood / service area', type: 'select', value: a.neighborhoodId, options: nbOpts(a.market) },
  { name: 'phone', label: 'Main phone', type: 'tel', value: a.phone },
  { name: 'email', label: 'Main email', type: 'email', value: a.email },
  { name: 'website', label: 'Website', value: a.website },
  { name: 'industry', label: 'Industry', value: a.industry },
  { name: 'source', label: 'Lead source', type: 'select', value: a.source, options: SOURCES.map((s) => [s, s || '—']) },
  { name: 'nextFollowUp', label: 'Next follow-up', type: 'date', value: a.nextFollowUp },
  { name: 'customerStatus', label: 'Customer status (override)', type: 'select', value: a.customerStatus || '', options: [['', 'Automatic from agreements'], ['active', 'Active'], ['upcoming', 'Upcoming start'], ['paused', 'Paused'], ['renewal_pending', 'Renewal pending'], ['former', 'Former customer']] },
  { name: 'servicesOfInterest', label: 'Services of interest', type: 'tags', value: a.servicesOfInterest, placeholder: serviceInterest().join(', ') },
  { name: 'tags', label: 'Tags', type: 'tags', value: a.tags, span: 'full' },
  { name: 'notes', label: 'Notes', type: 'textarea', value: a.notes, span: 'full' },
];
export const contactFields = (c = {}) => [
  { name: 'firstName', label: 'First name', value: c.firstName },
  { name: 'lastName', label: 'Last name', value: c.lastName },
  { name: 'accountId', label: 'Company / customer', type: 'select', value: c.accountId, options: accOpts() },
  { name: 'title', label: 'Job title', value: c.title },
  { name: 'email', label: 'Email', type: 'email', value: c.email },
  { name: 'phone', label: 'Phone', type: 'tel', value: c.phone },
  { name: 'preferred', label: 'Preferred contact', type: 'select', value: c.preferred || 'any', options: [['any', 'No preference'], ['email', 'Email'], ['phone', 'Phone call'], ['text', 'Text message']] },
  { name: 'decisionMaker', label: 'Decision-maker', type: 'checkbox', value: c.decisionMaker },
  { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes, span: 'full' },
];
export const propertyFields = (p = {}) => [
  { name: 'label', label: 'Label', value: p.label, placeholder: 'e.g. Main office' },
  { name: 'accountId', label: 'Company / customer', type: 'select', value: p.accountId, options: accOpts() },
  { name: 'address', label: 'Street address', value: p.address, span: 'full' },
  { name: 'city', label: 'City', value: p.city },
  { name: 'state', label: 'State', value: p.state || 'TN' },
  { name: 'zip', label: 'ZIP', value: p.zip },
  { name: 'classification', label: 'Classification', type: 'select', value: p.classification || 'residential', options: [['residential', 'Residential'], ['commercial', 'Commercial']] },
  { name: 'market', label: 'Market', type: 'select', value: p.market, options: marketOpts() },
  { name: 'neighborhoodId', label: 'Neighborhood / service area', type: 'select', value: p.neighborhoodId, options: nbOpts(p.market), hint: 'Grouping for routes; separate from the official city.' },
  { name: 'type', label: 'Property type', value: p.type, placeholder: 'Office, single-family, HOA…' },
  { name: 'lotSize', label: 'Estimated property size', value: p.lotSize, placeholder: 'e.g. 0.6 acre' },
  { name: 'lawnSize', label: 'Estimated lawn size', value: p.lawnSize, placeholder: 'e.g. 12,000 sq ft' },
  { name: 'mapsUrl', label: 'Google Maps link (optional)', value: p.mapsUrl, span: 'full', hint: 'Left blank, a link is built from the address.' },
  { name: 'notes', label: 'Property notes', type: 'textarea', value: p.notes, span: 'full' },
];
export const dealFields = (x = {}) => [
  { name: 'name', label: 'Deal name', value: x.name, required: true, span: 'full' },
  { name: 'accountId', label: 'Company / customer', type: 'select', value: x.accountId, options: accOpts('— Choose —') },
  ...(x.id ? [] : [{ name: 'stageId', label: 'Stage', type: 'select', value: x.stageId || firstStage(), options: stageOpts() }]),
  { name: 'monthlyCents', label: 'Est. monthly value', type: 'money', value: x.monthlyCents },
  { name: 'totalCents', label: 'Est. total contract value', type: 'money', value: x.totalCents },
  { name: 'probability', label: 'Probability of closing (%)', type: 'number', value: x.probability ?? '' },
  { name: 'expectedClose', label: 'Expected close', type: 'date', value: x.expectedClose },
  { name: 'nextFollowUp', label: 'Next follow-up', type: 'date', value: x.nextFollowUp },
  { name: 'source', label: 'Lead source', type: 'select', value: x.source, options: SOURCES.map((s) => [s, s || '—']) },
  { name: 'services', label: 'Services being considered', type: 'tags', value: x.services, span: 'full' },
  { name: 'tags', label: 'Tags', type: 'tags', value: x.tags },
  { name: 'notes', label: 'Notes', type: 'textarea', value: x.notes, span: 'full' },
];
export const taskFields = (t = {}) => [
  { name: 'title', label: 'Task', value: t.title, required: true, span: 'full' },
  { name: 'due', label: 'Due', type: 'date', value: t.due || today() },
  { name: 'dueTime', label: 'Time (optional)', type: 'time', value: t.dueTime },
  { name: 'kind', label: 'Type', type: 'select', value: t.kind || 'follow_up', options: [['follow_up', 'Follow-up'], ['call', 'Phone call'], ['walkthrough', 'Property walkthrough'], ['proposal_follow_up', 'Proposal follow-up'], ['renewal', 'Contract renewal'], ['maintenance', 'Maintenance task'], ['custom', 'Custom reminder']] },
  { name: 'priority', label: 'Priority', type: 'select', value: t.priority || 'normal', options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High']] },
  { name: 'repeat', label: 'Repeats', type: 'select', value: t.repeat || '', options: [['', 'Does not repeat'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['yearly', 'Yearly']] },
  { name: 'accountId', label: 'Related company / customer', type: 'select', value: t.accountId, options: accOpts() },
  { name: 'notes', label: 'Notes', type: 'textarea', value: t.notes, span: 'full' },
];

const clean = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === '' && ['neighborhoodId', 'accountId', 'repeat', 'customerStatus', 'nextFollowUp'].includes(k) ? null : v]));

export async function editRecord(coll, rec = {}, extra = {}) {
  const spec = { accounts: accountFields, contacts: contactFields, properties: propertyFields, deals: dealFields, tasks: taskFields }[coll];
  const title = { accounts: 'company / customer', contacts: 'contact', properties: 'property', deals: 'deal', tasks: 'task' }[coll];
  const fields = spec({ ...extra, ...rec });
  const saved = await formModal(`${rec.id ? 'Edit' : 'New'} ${title}`, fields, async (v) => {
    const body = clean({ ...extra, ...v });
    const r = rec.id ? await api('PATCH', `/api/crm/c/${coll}/${rec.id}`, body) : await api('POST', `/api/crm/c/${coll}`, body);
    return r.record;
  }, { wide: true, onOpen: linkMarket, draft: `${coll}:${rec.id || `new:${extra.accountId || ''}`}` });
  if (saved) { await reload().catch(() => {}); toast('Saved'); }
  return saved;
}

export async function deleteRecord(coll, rec, label) {
  const ok = await modal({ title: `Delete ${label}?`, body: `<p style="margin:0">This permanently removes <strong>${esc(rec.name || rec.title || contactName(rec) || rec.address || label)}</strong>.</p>`, submit: 'Delete', danger: true, onSubmit: async () => { await api('DELETE', `/api/crm/c/${coll}/${rec.id}`); return true; } });
  if (ok) { await reload(); toast('Deleted'); }
  return ok;
}

/** One form for a new prospect: company, main contact, property and deal, with duplicate warning. */
export async function newProspect() {
  const fields = [
    { name: 'kind', label: 'Classification', type: 'select', value: 'commercial', options: [['commercial', 'Commercial'], ['residential', 'Residential']] },
    { name: 'company', label: 'Company name (or household)', span: 1 },
    { name: 'firstName', label: 'Contact first name' },
    { name: 'lastName', label: 'Contact last name' },
    { name: 'title', label: 'Job title' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'preferred', label: 'Preferred contact', type: 'select', options: [['any', 'No preference'], ['email', 'Email'], ['phone', 'Phone call'], ['text', 'Text message']] },
    { name: 'address', label: 'Property street address', span: 'full' },
    { name: 'city', label: 'City' },
    { name: 'zip', label: 'ZIP' },
    { name: 'market', label: 'Market', type: 'select', options: marketOpts() },
    { name: 'neighborhoodId', label: 'Neighborhood', type: 'select', options: nbOpts('') },
    { name: 'source', label: 'Lead source', type: 'select', options: SOURCES.map((s) => [s, s || '—']) },
    { name: 'stageId', label: 'Deal stage', type: 'select', value: firstStage(), options: stageOpts() },
    { name: 'monthlyCents', label: 'Est. monthly value', type: 'money' },
    { name: 'nextFollowUp', label: 'Next follow-up', type: 'date' },
    { name: 'services', label: 'Services of interest', type: 'tags', span: 'full', placeholder: serviceInterest().join(', ') },
    { name: 'notes', label: 'Notes', type: 'textarea', span: 'full' },
  ];
  let confirmedDupes = false;
  // Steps already saved, so pressing Save again after an error continues instead of duplicating.
  const done = { account: null, contact: false, property: null, deal: false };
  const acc = await modal({
    title: 'New prospect', wide: true, submit: 'Create prospect', draft: 'prospect:new',
    body: `<div id="dupes"></div>${fieldsHtml(fields, 2)}`,
    onOpen: linkMarket,
    onSubmit: async (form) => {
      const v = readFields(form, fields);
      const name = v.company || `${v.firstName} ${v.lastName}`.trim();
      if (!name) throw new Error('Enter a company name or a contact name.');
      if (!confirmedDupes && !done.account) {
        const { matches } = await api('POST', '/api/crm/duplicates', { email: v.email, phone: v.phone, company: v.company, address: v.address });
        if (matches.length) {
          confirmedDupes = true;
          form.querySelector('#dupes').innerHTML = `<div class="locked-note" style="margin-bottom:12px"><strong>Possible duplicates found.</strong> ${matches.slice(0, 5).map((m) => `<div><a href="#/accounts/${esc(m.accountId)}" data-close>${esc(m.label)}</a> <span class="muted">(${esc(m.kind)}, same ${esc(m.match)})</span></div>`).join('')}<div style="margin-top:6px">Press <strong>Create prospect</strong> again to add it anyway.</div></div>`;
          form.querySelector('button[type=submit]').textContent = 'Create anyway';
          return false;
        }
      }
      const market = v.market || (['Franklin', 'Brentwood', 'Nashville'].find((m) => m.toLowerCase() === v.city.toLowerCase()) || '');
      const a = done.account || (done.account = (await api('POST', '/api/crm/c/accounts', clean({ name, kind: v.kind, lifecycle: 'prospect', market, neighborhoodId: v.neighborhoodId, source: v.source, notes: v.notes, servicesOfInterest: v.services, nextFollowUp: v.nextFollowUp, email: v.company ? '' : v.email, phone: v.company ? '' : v.phone }))).record);
      if (!done.contact && (v.firstName || v.lastName || v.email)) done.contact = await api('POST', '/api/crm/c/contacts', clean({ firstName: v.firstName, lastName: v.lastName, email: v.email, phone: v.phone, title: v.title, preferred: v.preferred, accountId: a.id, decisionMaker: true }));
      let prop = done.property;
      if (v.address && !prop) prop = done.property = (await api('POST', '/api/crm/c/properties', clean({ accountId: a.id, address: v.address, city: v.city, state: 'TN', zip: v.zip, market, neighborhoodId: v.neighborhoodId, classification: v.kind }))).record;
      if (!done.deal) done.deal = await api('POST', '/api/crm/c/deals', clean({ name: `${name} — ${v.kind === 'commercial' ? 'Commercial' : 'Residential'} Property Maintenance`, accountId: a.id, stageId: v.stageId, monthlyCents: v.monthlyCents, services: v.services, source: v.source, nextFollowUp: v.nextFollowUp, propertyIds: prop ? [prop.id] : [] }));
      return a;
    },
  });
  if (acc) { await reload().catch(() => {}); toast('Prospect created'); location.hash = `#/accounts/${acc.id}`; }
}

export async function logActivity(ctx = {}) {
  const fields = [
    { name: 'type', label: 'Type', type: 'select', value: ctx.type || 'call', options: [['call', 'Phone call'], ['email', 'Email'], ['text', 'Text message'], ['in_person', 'In-person conversation'], ['meeting', 'Meeting'], ['note', 'Note'], ['other', 'Other']] },
    { name: 'at', label: 'When', type: 'datetime-local', value: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) },
    { name: 'text', label: 'What happened', type: 'textarea', span: 'full', required: true, rows: 4 },
    { name: 'followUp', label: 'Set a follow-up date (optional)', type: 'date' },
  ];
  const ok = await formModal(`Log activity${ctx.accountId ? ` — ${accName(ctx.accountId)}` : ''}`, fields, async (v) => {
    await api('POST', '/api/crm/c/activities', { type: v.type, text: v.text, at: v.at ? new Date(v.at).toISOString() : undefined, accountId: ctx.accountId, dealId: ctx.dealId, contactId: ctx.contactId });
    if (v.followUp) {
      await api('POST', '/api/crm/c/tasks', { title: `Follow up${ctx.accountId ? `: ${accName(ctx.accountId)}` : ''}`, due: v.followUp, kind: 'follow_up', accountId: ctx.accountId, dealId: ctx.dealId });
      if (ctx.dealId) await api('PATCH', `/api/crm/c/deals/${ctx.dealId}`, { nextFollowUp: v.followUp });
    }
    return true;
  }, { draft: `activity:${ctx.accountId || ''}` });
  if (ok) { await reload().catch(() => {}); toast('Activity logged'); }
}

export async function newQuote(pre = {}) {
  const accs = accOpts('— Create a new company —');
  const fields = [
    { name: 'accountId', label: 'Customer or prospect', type: 'select', value: pre.accountId || '', options: accs, span: 'full' },
    { name: 'newName', label: 'New company name', span: 'full', hint: 'Only if creating a new one.' },
    { name: 'newKind', label: 'New company classification', type: 'select', options: [['commercial', 'Commercial'], ['residential', 'Residential']] },
    { name: 'format', label: 'Format', type: 'select', value: 'simple', options: [['simple', 'Simple one-page quote (dates, frequency, scope, per-visit price)'], ['full', 'Full proposal (payments, contract value, terms, signature)']], span: 'full' },
    { name: 'kind', label: 'Pricing model', type: 'select', value: 'seasonal', options: [['seasonal', 'Seasonal maintenance agreement'], ['annual', 'Annual maintenance agreement'], ['monthly', 'Fixed monthly maintenance agreement'], ['retainer', 'Monthly handyman retainer'], ['hourly', 'Hourly handyman services'], ['one_time', 'One-time project'], ['per_service', 'Per-service pricing']] },
    { name: 'title', label: 'Title', span: 'full', value: '', hint: 'Leave blank for "Service Quote" (simple) or "Property Maintenance Proposal" (full).' },
  ];
  const rec = await formModal('New quote / proposal', fields, async (v) => {
    if (!v.accountId && !v.newName) throw new Error('Choose a customer, or enter a new company name.');
    return (await api('POST', '/api/crm/proposals', { accountId: v.accountId || null, newAccount: v.accountId ? null : { name: v.newName, kind: v.newKind }, kind: v.kind, format: v.format, title: v.title, dealId: pre.dealId })).record;
  }, { submit: 'Create draft', draft: 'quote:new' });
  if (rec) { await reload(); location.hash = `#/proposals/${rec.id}`; }
}

export { reload, money };
