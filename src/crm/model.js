// Validation and shaping for every CRM table. Everything that reaches the
// database passes through these cleaners; the browser is never trusted.

import { id, LOST_REASONS } from './seed.js';
import { computeProgram, computeProposal, toCents, simpleQuote } from '../../public/js/proposal-calc.js';

export const COLLECTIONS = ['accounts', 'contacts', 'properties', 'deals', 'activities', 'tasks', 'services', 'neighborhoods', 'agreements', 'expenses'];

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : v === null || v === undefined ? '' : String(v).trim().slice(0, max));
const text = (v, max = 8000) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
const intOrNull = (v, lo = -1e12, hi = 1e12) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : null;
};
const centsIn = (v) => (typeof v === 'number' ? intOrNull(v, -1e11, 1e11) : (v === '' || v === null || v === undefined ? null : toCents(v)));
const idRef = (v) => (typeof v === 'string' && /^[a-z]+_[a-f0-9]{16}$|^[a-z_]{2,40}$/.test(v) ? v : null);
const tags = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((t) => str(t, 40).toLowerCase()).filter(Boolean).slice(0, 20);
const list = (v, max = 30, len = 80) => (Array.isArray(v) ? v : String(v || '').split(',')).map((t) => str(t, len)).filter(Boolean).slice(0, max);
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v || '');

export const KINDS = ['commercial', 'residential'];
export const LIFECYCLE = ['prospect', 'customer', 'former', 'archived'];
export const CUSTOMER_STATUS = ['active', 'upcoming', 'paused', 'renewal_pending', 'former'];
export const TASK_KINDS = ['follow_up', 'call', 'walkthrough', 'proposal_follow_up', 'renewal', 'maintenance', 'custom'];
export const ACTIVITY_TYPES = ['call', 'email', 'text', 'in_person', 'meeting', 'note', 'other', 'system'];
// Expense categories follow IRS Schedule C lines, so the year-end totals drop
// straight onto the tax form (or into a CPA's spreadsheet).
export const EXPENSE_CATEGORIES = [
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
export const PAYMENT_METHODS = ['card', 'bank', 'cash', 'check', 'other'];
/** Total of an expense: the entered total, or subtotal + shipping + tax. */
export const expenseTotal = (e) => (e.totalCents ?? ((e.subtotalCents || 0) + (e.shippingCents || 0) + (e.taxCents || 0)));

/** Field cleaners. Each returns only the fields present in `b` (for PATCH). */
const CLEAN = {
  accounts: (b) => ({
    name: str(b.name, 120), kind: oneOf(b.kind, KINDS, 'commercial'), lifecycle: oneOf(b.lifecycle, LIFECYCLE, 'prospect'),
    customerStatus: b.customerStatus === null ? null : oneOf(b.customerStatus, CUSTOMER_STATUS, null), industry: str(b.industry, 80), website: str(b.website, 200),
    phone: str(b.phone, 40), email: str(b.email, 120).toLowerCase(), market: str(b.market, 40), neighborhoodId: idRef(b.neighborhoodId), source: str(b.source, 80),
    tags: tags(b.tags), notes: text(b.notes), nextFollowUp: isoDate(b.nextFollowUp) || null, lastContactedAt: isoDate(b.lastContactedAt) || null,
    servicesOfInterest: list(b.servicesOfInterest),
  }),
  contacts: (b) => ({
    firstName: str(b.firstName, 60), lastName: str(b.lastName, 60), accountId: idRef(b.accountId), title: str(b.title, 80), email: str(b.email, 120).toLowerCase(),
    phone: str(b.phone, 40), preferred: oneOf(b.preferred, ['email', 'phone', 'text', 'any'], 'any'), decisionMaker: Boolean(b.decisionMaker), notes: text(b.notes, 4000), tags: tags(b.tags),
  }),
  properties: (b) => ({
    accountId: idRef(b.accountId), label: str(b.label, 80), address: str(b.address, 160), city: str(b.city, 60), state: str(b.state, 2).toUpperCase(), zip: str(b.zip, 10),
    market: str(b.market, 40), neighborhoodId: idRef(b.neighborhoodId), classification: oneOf(b.classification, KINDS, 'residential'), type: str(b.type, 60),
    lotSize: str(b.lotSize, 40), lawnSize: str(b.lawnSize, 40), notes: text(b.notes, 4000), mapsUrl: str(b.mapsUrl, 300),
  }),
  deals: (b) => ({
    name: str(b.name, 140), accountId: idRef(b.accountId), propertyIds: Array.isArray(b.propertyIds) ? b.propertyIds.map(idRef).filter(Boolean).slice(0, 20) : undefined,
    contactId: idRef(b.contactId), services: list(b.services), monthlyCents: centsIn(b.monthlyCents), totalCents: centsIn(b.totalCents),
    probability: intOrNull(b.probability, 0, 100), expectedClose: isoDate(b.expectedClose), source: str(b.source, 80), notes: text(b.notes), tags: tags(b.tags),
    nextFollowUp: isoDate(b.nextFollowUp) || null, lostReason: str(b.lostReason, 200),
    lostReasonCode: b.lostReasonCode === undefined ? undefined : oneOf(b.lostReasonCode, LOST_REASONS.map(([k]) => k), ''),
  }),
  activities: (b) => ({
    type: oneOf(b.type, ACTIVITY_TYPES, 'note'), text: text(b.text, 4000), at: /^\d{4}-\d{2}-\d{2}/.test(b.at || '') ? new Date(b.at).toISOString() : undefined,
    accountId: idRef(b.accountId), dealId: idRef(b.dealId), contactId: idRef(b.contactId), propertyId: idRef(b.propertyId),
  }),
  tasks: (b) => ({
    title: str(b.title, 160), due: isoDate(b.due), dueTime: /^\d{2}:\d{2}$/.test(b.dueTime || '') ? b.dueTime : '', priority: oneOf(b.priority, ['low', 'normal', 'high'], 'normal'),
    kind: oneOf(b.kind, TASK_KINDS, 'custom'), notes: text(b.notes, 4000), repeat: oneOf(b.repeat, ['daily', 'weekly', 'monthly', 'quarterly', 'yearly', null], null),
    accountId: idRef(b.accountId), dealId: idRef(b.dealId), contactId: idRef(b.contactId), propertyId: idRef(b.propertyId), agreementId: idRef(b.agreementId),
  }),
  services: (b) => ({
    name: str(b.name, 120), category: str(b.category, 80), description: text(b.description, 1500), unit: str(b.unit, 40), frequency: str(b.frequency, 40),
    priceCents: centsIn(b.priceCents), laborMinutes: intOrNull(b.laborMinutes, 0, 100000), materialCents: centsIn(b.materialCents), internalNotes: text(b.internalNotes, 2000),
    active: b.active === undefined ? undefined : Boolean(b.active), regulated: b.regulated === undefined ? undefined : Boolean(b.regulated),
  }),
  neighborhoods: (b) => ({ name: str(b.name, 80), market: str(b.market, 40) }),
  expenses: (b) => ({
    date: isoDate(b.date), vendor: str(b.vendor, 120), description: str(b.description, 300),
    category: oneOf(b.category, EXPENSE_CATEGORIES.map((c) => c[0]), 'other'), paymentMethod: oneOf(b.paymentMethod, PAYMENT_METHODS, 'card'),
    paidWith: str(b.paidWith, 60), reference: str(b.reference, 80),
    subtotalCents: centsIn(b.subtotalCents), shippingCents: centsIn(b.shippingCents), taxCents: centsIn(b.taxCents), totalCents: centsIn(b.totalCents),
    notes: text(b.notes, 4000),
  }),
  agreements: (b) => ({
    status: oneOf(b.status, CUSTOMER_STATUS, undefined), startDate: isoDate(b.startDate), endDate: isoDate(b.endDate), renewalDate: isoDate(b.renewalDate), notes: text(b.notes, 4000),
    schedule: text(b.schedule, 2000),
  }),
};

export function cleanFields(collection, body, { partial }) {
  const all = CLEAN[collection](body || {});
  const out = {};
  for (const [k, v] of Object.entries(all)) {
    if (v === undefined) continue;
    if (partial && !(k in (body || {}))) continue;
    out[k] = v;
  }
  return out;
}

export function requiredError(collection, rec) {
  if (collection === 'accounts' && !rec.name) return 'Enter a name.';
  if (collection === 'contacts' && !rec.firstName && !rec.lastName && !rec.email) return 'Enter a name or email.';
  if (collection === 'contacts' && rec.email && !isEmail(rec.email)) return 'That email address does not look right.';
  if (collection === 'properties' && !rec.address && !rec.label) return 'Enter an address or a label.';
  if (collection === 'deals' && !rec.name) return 'Enter a deal name.';
  if (collection === 'tasks' && !rec.title) return 'Enter a task title.';
  if (collection === 'services' && !rec.name) return 'Enter a service name.';
  if (collection === 'neighborhoods' && (!rec.name || !rec.market)) return 'Enter a name and market.';
  if (collection === 'activities' && !rec.text) return 'Write a note for this activity.';
  if (collection === 'expenses' && !rec.date) return 'Enter the date of the expense.';
  if (collection === 'expenses' && !rec.vendor) return 'Enter who you paid.';
  if (collection === 'expenses' && !(expenseTotal(rec) > 0)) return 'Enter the amount.';
  return null;
}

export const PREFIX = { accounts: 'acc', contacts: 'con', properties: 'prp', deals: 'deal', activities: 'act', tasks: 'tsk', services: 'svc', neighborhoods: 'nbh', agreements: 'agr', expenses: 'exp' };
export const newRecord = (collection, fields) => ({ id: id(PREFIX[collection]), ...fields, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });

// ---------- proposals ----------
const BILLINGS = ['recurring', 'one_time', 'optional', 'included'];
const FREQS = ['weekly', 'biweekly', 'monthly', 'twice_season', 'quarterly', 'seasonal', 'annual', 'once', 'per_visit', 'hourly', 'as_needed', 'included'];
const PKINDS = ['seasonal', 'annual', 'monthly', 'retainer', 'hourly', 'one_time', 'per_service'];

const cleanItem = (it) => ({
  id: /^li_[a-f0-9]{16}$/.test(it?.id || '') ? it.id : id('li'),
  serviceId: idRef(it?.serviceId), name: str(it?.name, 160), description: text(it?.description, 1500), frequency: oneOf(it?.frequency, FREQS, 'per_visit'),
  frequencyNote: str(it?.frequencyNote, 80), qty: intOrNull(it?.qty, 0, 10_000_00), unitCents: centsIn(it?.unitCents), billing: oneOf(it?.billing, BILLINGS, 'recurring'),
  autoQty: Boolean(it?.autoQty), internalNote: text(it?.internalNote, 1000),
  cost: Object.fromEntries(['laborCents', 'materialsCents', 'subcontractCents', 'equipmentCents'].map((k) => [k, centsIn(it?.cost?.[k])]).filter(([, v]) => v !== null)),
});

const cleanProgram = (p) => ({
  id: /^prg_[a-f0-9]{16}$/.test(p?.id || '') ? p.id : id('prg'),
  name: str(p?.name, 140) || 'Maintenance program', kind: oneOf(p?.kind, PKINDS, 'seasonal'), description: text(p?.description, 3000),
  startDate: isoDate(p?.startDate), endDate: isoDate(p?.endDate), months: intOrNull(p?.months, 1, 120),
  pricingDisplay: oneOf(p?.pricingDisplay, ['summary', 'itemized'], 'summary'), taxBps: intOrNull(p?.taxBps, 0, 5000) || 0,
  discount: p?.discount?.type === 'percent' ? { type: 'percent', bps: intOrNull(p.discount.bps, 0, 10000) || 0 } : p?.discount?.type === 'amount' ? { type: 'amount', cents: centsIn(p.discount.cents) || 0 } : null,
  handyman: p?.handyman ? {
    includedHours: intOrNull(p.handyman.includedHours, 0, 100000), visitFrequency: str(p.handyman.visitFrequency, 120), hourlyCents: centsIn(p.handyman.hourlyCents),
    materialPolicy: text(p.handyman.materialPolicy, 1000), emergencyPolicy: text(p.handyman.emergencyPolicy, 1000), thirdPartyPolicy: text(p.handyman.thirdPartyPolicy, 1000), cancellation: text(p.handyman.cancellation, 1000),
  } : null,
  lineItems: (Array.isArray(p?.lineItems) ? p.lineItems : []).slice(0, 80).map(cleanItem),
});

export function cleanProposalData(d) {
  return {
    title: str(d?.title, 160) || 'Property Maintenance Proposal',
    // 'simple' = one-page quote (dates, frequency, scope, per-visit price); 'full' = the complete proposal.
    format: d?.format === 'simple' ? 'simple' : 'full',
    intro: text(d?.intro, 6000),
    footer: text(d?.footer, 1500),
    recipient: { name: str(d?.recipient?.name, 120), email: str(d?.recipient?.email, 160).toLowerCase(), title: str(d?.recipient?.title, 80) },
    company: { name: str(d?.company?.name, 140) },
    property: { address: str(d?.property?.address, 160), city: str(d?.property?.city, 60), state: str(d?.property?.state, 2).toUpperCase(), zip: str(d?.property?.zip, 10) },
    validUntil: isoDate(d?.validUntil),
    paymentTerms: text(d?.paymentTerms, 3000), weather: text(d?.weather, 3000), exclusions: text(d?.exclusions, 4000), terms: text(d?.terms, 20000),
    programs: (Array.isArray(d?.programs) ? d.programs : []).slice(0, 6).map(cleanProgram),
  };
}

/** What a customer may see: no costs, margins, internal notes or ids of other records. */
export function publicProposal(p, version, business) {
  const d = version.data;
  if (d.format === 'simple') {
    // A simple quote shows only dates, frequency, scope and per-visit price: no totals or terms.
    return {
      format: 'simple', number: p.number, title: d.title, intro: d.intro, recipient: { name: d.recipient.name, title: d.recipient.title }, company: d.company, property: d.property,
      validUntil: d.validUntil, footer: d.footer || '', programs: simpleQuote(d), version: version.n, preparedAt: version.lockedAt || version.createdAt,
      business: { name: business.name, owner: business.owner, email: business.email, phone: business.phone, website: business.website, serviceAreas: business.serviceAreas },
    };
  }
  const programs = d.programs.map((prog) => {
    const t = computeProgram(prog);
    const itemized = prog.pricingDisplay === 'itemized';
    return {
      name: prog.name, kind: prog.kind, description: prog.description, startDate: prog.startDate, endDate: prog.endDate, months: t.months,
      pricingDisplay: prog.pricingDisplay,
      handyman: prog.handyman ? { includedHours: prog.handyman.includedHours, visitFrequency: prog.handyman.visitFrequency, hourlyCents: prog.handyman.hourlyCents, materialPolicy: prog.handyman.materialPolicy, emergencyPolicy: prog.handyman.emergencyPolicy, thirdPartyPolicy: prog.handyman.thirdPartyPolicy, cancellation: prog.handyman.cancellation } : null,
      items: t.items.map((i) => ({ name: i.name, description: i.description, frequency: i.frequency, frequencyNote: i.frequencyNote, billing: i.billing, qty: i.qty, ...(itemized || i.billing === 'optional' ? { unitCents: i.unitCents, amount: i.amount } : {}) })),
      totals: { recurringSubtotal: itemized ? t.recurringSubtotal : undefined, discount: t.discount, tax: t.tax, taxBps: t.taxBps, recurringTotal: t.recurringTotal, oneTimeTotal: t.oneTimeTotal, monthly: t.monthly, schedule: t.schedule, contractValue: t.contractValue },
    };
  });
  const all = computeProposal(d);
  return {
    number: p.number, title: d.title, intro: d.intro, recipient: { name: d.recipient.name, title: d.recipient.title }, company: d.company, property: d.property,
    validUntil: d.validUntil, paymentTerms: d.paymentTerms, weather: d.weather, exclusions: d.exclusions, terms: d.terms,
    programs, monthly: all.monthly, contractValue: all.contractValue, version: version.n, preparedAt: version.lockedAt || version.createdAt,
    business: { name: business.name, owner: business.owner, email: business.email, phone: business.phone, website: business.website, serviceAreas: business.serviceAreas, address: business.address, paymentInstructions: business.paymentInstructions },
  };
}

/** Status of an agreement from its dates, unless set by hand to paused or former. */
export function agreementStatus(a, today = new Date().toISOString().slice(0, 10)) {
  if (a.status === 'paused' || a.status === 'former') return a.status;
  if (a.startDate && a.startDate > today) return 'upcoming';
  if (a.endDate && a.endDate < today) return 'former';
  if (a.endDate) {
    const days = (new Date(`${a.endDate}T12:00:00Z`) - new Date(`${today}T12:00:00Z`)) / 864e5;
    if (days <= 45) return 'renewal_pending';
  }
  return 'active';
}

const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const normCo = (s) => norm(String(s || '').replace(/\b(llc|inc|incorporated|co|company|corp|corporation|ltd|pllc|pc)\b\.?/gi, ''));

/** Possible duplicates by email, phone, company name or property address. */
export function findDuplicates(db, { email, phone, company, address, excludeId }) {
  const out = [];
  const e = String(email || '').toLowerCase().trim();
  const ph = digits(phone);
  const co = normCo(company);
  const ad = norm(address);
  for (const c of db.contacts) {
    if (c.id === excludeId) continue;
    if (e && c.email === e) out.push({ kind: 'contact', id: c.id, accountId: c.accountId, match: 'email', label: `${c.firstName} ${c.lastName}`.trim() || c.email });
    else if (ph.length === 10 && digits(c.phone) === ph) out.push({ kind: 'contact', id: c.id, accountId: c.accountId, match: 'phone', label: `${c.firstName} ${c.lastName}`.trim() || c.phone });
  }
  for (const a of db.accounts) {
    if (a.id === excludeId) continue;
    if (co.length > 2 && normCo(a.name) === co) out.push({ kind: 'account', id: a.id, accountId: a.id, match: 'company name', label: a.name });
    else if (e && a.email === e) out.push({ kind: 'account', id: a.id, accountId: a.id, match: 'email', label: a.name });
    else if (ph.length === 10 && digits(a.phone) === ph) out.push({ kind: 'account', id: a.id, accountId: a.id, match: 'phone', label: a.name });
  }
  for (const p of db.properties) {
    if (p.id === excludeId) continue;
    if (ad.length > 5 && norm(p.address) === ad) out.push({ kind: 'property', id: p.id, accountId: p.accountId, match: 'property address', label: p.address });
  }
  return out;
}
