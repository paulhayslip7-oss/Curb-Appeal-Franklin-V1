// Proposal pricing engine, shared by the server, the admin portal and the
// customer-facing proposal page. All money is integer cents; quantities are
// integer hundredths (150 = 1.5). No floating-point money anywhere.
//
// A proposal holds one or more "programs" (e.g. a seasonal lawn program and a
// handyman retainer). Each program has its own dates, length in months and
// line items, and produces its own monthly payment.

export const BILLING = {
  recurring: 'Included in the program price',
  one_time: 'One-time charge',
  optional: 'Optional (not included)',
  included: 'Included at no extra charge',
};

export const FREQUENCIES = {
  weekly: 'Weekly',
  biweekly: 'Every other week',
  monthly: 'Monthly',
  twice_season: 'Twice per season',
  quarterly: 'Quarterly',
  seasonal: 'Seasonally',
  annual: 'Once a year',
  once: 'One time',
  per_visit: 'Each scheduled visit',
  hourly: 'Hourly, as needed',
  as_needed: 'As needed',
  included: 'During scheduled maintenance',
};

export const PROGRAM_KINDS = {
  seasonal: 'Seasonal maintenance agreement',
  annual: 'Annual maintenance agreement',
  monthly: 'Fixed monthly maintenance agreement',
  retainer: 'Monthly handyman retainer',
  hourly: 'Hourly handyman services',
  one_time: 'One-time project',
  per_service: 'Per-service pricing',
};

/** Whole cents from user input like "1,250.5" or 1250.5. Blank -> null. */
export function toCents(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[$,\s]/g, '');
  if (s === '') return null;
  if (!/^-?\d*(\.\d*)?$/.test(s)) return null;
  const neg = s.startsWith('-');
  const [w = '0', f = ''] = s.replace('-', '').split('.');
  const cents = Number(w || 0) * 100 + Number((f + '00').slice(0, 2)) + (Number(f[2] || 0) >= 5 ? 1 : 0);
  return neg ? -cents : cents;
}

/** Quantity in hundredths from input like "35" or "1.5". Blank -> null. */
export function toQty(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const c = toCents(v);
  return c === null ? null : Math.max(0, c);
}

export const qtyText = (q) => (q === null || q === undefined ? '' : (q % 100 === 0 ? String(q / 100) : (q / 100).toFixed(2).replace(/0$/, '')));

export function money(cents, { blank = '—', whole = false } = {}) {
  if (cents === null || cents === undefined) return blank;
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  const c = String(abs % 100).padStart(2, '0');
  return `${neg ? '−' : ''}$${dollars}${whole && c === '00' ? '' : `.${c}`}`;
}

/** cents × hundredths-quantity, rounded half up to a cent, all integer maths. */
export const lineAmount = (unitCents, qtyH) => {
  if (unitCents === null || unitCents === undefined || qtyH === null || qtyH === undefined) return null;
  const p = unitCents * qtyH;
  return p >= 0 ? Math.floor((p + 50) / 100) : -Math.floor((-p + 50) / 100);
};

const parseDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? new Date(`${iso}T12:00:00Z`) : null);

/** Visits on a weekly schedule from start to end inclusive (same weekday as start). */
export function weeklyVisits(startIso, endIso, everyDays = 7) {
  const s = parseDate(startIso);
  const e = parseDate(endIso);
  if (!s || !e || e < s) return null;
  return Math.floor((e - s) / (everyDays * 864e5)) + 1;
}

/** Calendar months covered from start to end (inclusive of partial months). */
export function monthsBetween(startIso, endIso) {
  const s = parseDate(startIso);
  const e = parseDate(endIso);
  if (!s || !e || e < s) return null;
  return (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + (e.getUTCMonth() - s.getUTCMonth()) + 1;
}

/** Split a total into n payments that add up exactly: equal payments, the last one absorbs the odd cents. */
export function paymentSchedule(totalCents, months) {
  if (!months || months < 1 || totalCents === null) return null;
  const regular = Math.round(totalCents / months);
  const last = totalCents - regular * (months - 1);
  return { months, regular, last, even: regular === last };
}

/** Quantity actually used for a line (weekly lines can follow the program dates). */
export function effectiveQty(item, program) {
  if (item.autoQty && (item.frequency === 'weekly' || item.frequency === 'biweekly')) {
    const n = weeklyVisits(program.startDate, program.endDate, item.frequency === 'biweekly' ? 14 : 7);
    if (n !== null) return n * 100;
  }
  if (item.autoQty && item.frequency === 'monthly') {
    const n = program.months || monthsBetween(program.startDate, program.endDate);
    if (n) return n * 100;
  }
  return item.qty ?? null;
}

const COSTS = ['laborCents', 'materialsCents', 'subcontractCents', 'equipmentCents'];

export function computeProgram(program) {
  const items = (program.lineItems || []).map((it) => {
    const qty = effectiveQty(it, program);
    const amount = it.billing === 'included' ? 0 : lineAmount(it.unitCents ?? null, qty);
    const unitCost = COSTS.reduce((a, k) => a + (Number.isInteger(it.cost?.[k]) ? it.cost[k] : 0), 0);
    const cost = it.billing === 'optional' ? 0 : lineAmount(unitCost, qty) ?? 0;
    return { ...it, qty, amount, cost, missingPrice: it.billing !== 'included' && (it.unitCents === null || it.unitCents === undefined) };
  });
  const sum = (b) => items.filter((i) => i.billing === b).reduce((a, i) => a + (i.amount ?? 0), 0);
  const recurringSubtotal = sum('recurring');
  const oneTimeSubtotal = sum('one_time');
  const d = program.discount || {};
  let discount = 0;
  if (d.type === 'percent' && Number.isInteger(d.bps)) discount = Math.round((recurringSubtotal + oneTimeSubtotal) * d.bps / 10000);
  if (d.type === 'amount' && Number.isInteger(d.cents)) discount = d.cents;
  discount = Math.max(0, Math.min(discount, recurringSubtotal + oneTimeSubtotal));
  // The discount comes off the recurring part first, then one-time charges.
  const recurringDiscount = Math.min(discount, recurringSubtotal);
  const oneTimeDiscount = discount - recurringDiscount;
  const taxBps = Number.isInteger(program.taxBps) ? program.taxBps : 0;
  const tax = (v) => Math.round(v * taxBps / 10000);
  const recurringNet = recurringSubtotal - recurringDiscount;
  const oneTimeNet = oneTimeSubtotal - oneTimeDiscount;
  const recurringTotal = recurringNet + tax(recurringNet);
  const oneTimeTotal = oneTimeNet + tax(oneTimeNet);
  const months = program.kind === 'one_time' ? null : (program.months || monthsBetween(program.startDate, program.endDate) || null);
  const schedule = program.kind === 'one_time' || program.kind === 'hourly' || program.kind === 'per_service' ? null : paymentSchedule(recurringTotal, months);
  const costTotal = items.reduce((a, i) => a + (i.cost || 0), 0);
  const revenue = recurringNet + oneTimeNet;
  return {
    items,
    recurringSubtotal, oneTimeSubtotal, discount, taxBps,
    tax: tax(recurringNet) + tax(oneTimeNet),
    recurringTotal, oneTimeTotal, months, schedule,
    monthly: schedule ? schedule.regular : null,
    contractValue: recurringTotal + oneTimeTotal,
    optionalTotal: sum('optional'),
    // Internal only: never sent to the customer.
    costTotal, grossProfit: revenue - costTotal,
    marginBps: revenue > 0 ? Math.round((revenue - costTotal) * 10000 / revenue) : null,
    missingPrices: items.filter((i) => i.missingPrice && i.billing !== 'optional').length,
  };
}

export function computeProposal(data) {
  const programs = (data.programs || []).map((p) => ({ program: p, totals: computeProgram(p) }));
  const sum = (k) => programs.reduce((a, x) => a + (x.totals[k] || 0), 0);
  return {
    programs,
    contractValue: sum('contractValue'),
    monthly: sum('monthly'),
    oneTime: sum('oneTimeTotal'),
    costTotal: sum('costTotal'),
    grossProfit: sum('grossProfit'),
  };
}

/** Everything that must be filled in before a proposal can go to a customer. */
export function sendBlockers(data) {
  const out = [];
  const r = data.recipient || {};
  if (!r.name) out.push('Recipient name');
  // A simple quote can be texted as a PDF, so the email is only needed for full proposals.
  if (data.format !== 'simple' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.email || '')) out.push('Recipient email address');
  if (!data.property?.address) out.push('Service property address');
  if (!data.programs?.length) out.push('At least one program');
  for (const p of data.programs || []) {
    const t = computeProgram(p);
    const label = p.name || 'Program';
    if (p.kind !== 'one_time' && (!p.startDate || !p.endDate)) out.push(`${label}: start and end dates`);
    if (p.kind !== 'one_time' && p.kind !== 'hourly' && p.kind !== 'per_service' && !t.months) out.push(`${label}: contract length in months`);
    if (t.missingPrices) out.push(`${label}: prices for ${t.missingPrices} line item${t.missingPrices > 1 ? 's' : ''}`);
    if (t.contractValue <= 0 && p.kind !== 'hourly') out.push(`${label}: a total above $0`);
    if (p.kind === 'retainer' && !Number.isInteger(p.handyman?.hourlyCents)) out.push(`${label}: additional hourly rate`);
  }
  if (!data.validUntil) out.push('Proposal expiration date');
  return out;
}

// ---------------------------------------------------------------- simple quotes
// A simple quote is one page: dates, how often we come, the scope of work and
// the price per visit. No contract value, payment schedule or terms.

/** Frequencies whose unit price is a price per visit. */
const VISIT_FREQS = ['weekly', 'biweekly', 'monthly', 'per_visit', 'twice_season', 'quarterly', 'seasonal', 'annual', 'as_needed', 'included'];

export function simpleProgram(program) {
  const t = computeProgram(program);
  const shown = t.items.filter((i) => i.billing !== 'optional');
  const recurring = shown.filter((i) => i.billing === 'recurring');
  // Percent discounts come straight off each visit price; a dollar discount is shown on its own line.
  const pct = program.discount?.type === 'percent' && Number.isInteger(program.discount.bps) ? program.discount.bps : 0;
  const off = (c) => (c == null ? null : c - Math.round(c * pct / 10000));
  const groups = [];
  for (const it of recurring) {
    const key = it.frequency || 'per_visit';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, cents: 0, missing: false, names: [] }));
    if (it.unitCents == null) g.missing = true; else g.cents += it.unitCents;
    g.names.push(it.name);
  }
  // Most-used visit frequency first.
  groups.sort((a, b) => b.names.length - a.names.length);
  const freqLabel = (g) => {
    const note = recurring.find((i) => (i.frequency || 'per_visit') === g.key && i.frequencyNote)?.frequencyNote;
    return note || FREQUENCIES[g.key] || '';
  };
  const prices = groups.map((g) => ({
    label: g.key === 'hourly' ? 'Per hour' : g.key === 'once' ? 'One visit' : VISIT_FREQS.includes(g.key) ? 'Per visit' : 'Price',
    detail: groups.length > 1 ? `${freqLabel(g)}: ${g.names.join(', ')}` : '',
    cents: g.missing ? null : off(g.cents),
  }));
  for (const it of shown.filter((i) => i.billing === 'one_time')) prices.push({ label: 'One time', detail: it.name, cents: off(it.amount ?? it.unitCents) });
  if (program.discount?.type === 'amount' && Number.isInteger(program.discount.cents) && program.discount.cents > 0) prices.push({ label: 'Discount', detail: '', cents: -program.discount.cents });
  return {
    name: program.name,
    description: program.description || '',
    startDate: program.startDate || '',
    endDate: program.endDate || '',
    frequency: groups.length ? groups.map(freqLabel).filter(Boolean).join(' · ') : (program.handyman?.visitFrequency || ''),
    scope: shown.map((i) => ({ name: i.name, description: i.description || '', frequency: groups.length + (shown.some((x) => x.billing === 'one_time') ? 1 : 0) > 1 ? (i.billing === 'recurring' ? (i.frequencyNote || FREQUENCIES[i.frequency] || '') : i.billing === 'one_time' ? 'One time' : 'Included') : '' })),
    prices,
    taxNote: t.taxBps ? `Plus ${(t.taxBps / 100).toFixed(2).replace(/\.?0+$/, '')}% sales tax` : '',
  };
}

export const simpleQuote = (data) => (data.programs || []).map(simpleProgram);
