// The admin's in-memory copy of the CRM, lookups, and every derived number
// (dashboard, reports). Money stays in integer cents throughout.

import { api, today } from './ui.js';
import { computeProposal, computeProgram } from '/js/proposal-calc.js';

export const S = { data: null, integrations: null, by: {} };

export async function load() {
  S.data = (await api('GET', '/api/crm/data')).data;
  S.by = {};
  for (const k of ['accounts', 'contacts', 'properties', 'deals', 'services', 'neighborhoods', 'proposals', 'agreements', 'tasks', 'stages']) {
    S.by[k] = new Map((S.data[k] || []).map((x) => [x.id, x]));
  }
  return S.data;
}
export async function loadIntegrations() {
  S.integrations = await api('GET', '/api/crm/integrations');
  return S.integrations;
}

export const get = (coll, id) => (id ? S.by[coll]?.get(id) : null);
export const accName = (id) => get('accounts', id)?.name || '—';
export const stage = (id) => get('stages', id);
export const nbName = (id) => get('neighborhoods', id)?.name || '';
export const contactName = (c) => (c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email : '');
export const contactsOf = (accId) => S.data.contacts.filter((c) => c.accountId === accId);
export const propertiesOf = (accId) => S.data.properties.filter((p) => p.accountId === accId);
export const dealsOf = (accId) => S.data.deals.filter((d) => d.accountId === accId);
export const proposalsOf = (accId) => S.data.proposals.filter((p) => p.accountId === accId);
export const agreementsOf = (accId) => S.data.agreements.filter((a) => a.accountId === accId);
export const primaryContact = (accId) => { const cs = contactsOf(accId); return cs.find((c) => c.decisionMaker) || cs[0] || null; };
export const openDeal = (accId) => dealsOf(accId).filter((d) => stage(d.stageId)?.kind === 'open' || stage(d.stageId)?.kind === 'nurture').sort((a, b) => (stage(b.stageId)?.order ?? 0) - (stage(a.stageId)?.order ?? 0))[0] || null;
export function locationOf(acc) {
  const p = propertiesOf(acc.id)[0];
  const market = acc.market || p?.market || p?.city || '';
  const nb = nbName(acc.neighborhoodId || p?.neighborhoodId);
  return [market, nb].filter(Boolean).join(' · ');
}
export const marketOf = (acc) => acc?.market || propertiesOf(acc?.id)[0]?.market || 'Other';
export const nbOf = (acc) => nbName(acc?.neighborhoodId || propertiesOf(acc?.id)[0]?.neighborhoodId) || 'Unassigned';

export const curVersion = (p) => p.versions.find((v) => v.n === p.currentVersion);
export const lockedVersion = (p) => [...p.versions].reverse().find((v) => v.lockedAt && v.status !== 'superseded');
export const proposalTotals = (p) => computeProposal((lockedVersion(p) || curVersion(p)).data);
// Keep in step with LOST_REASONS in src/crm/seed.js.
export const LOST_REASONS = [['price', 'Price too high'], ['competitor', 'Went with another company'], ['diy', 'Doing it themselves'], ['timing', 'Not the right time'], ['no_response', 'Stopped responding'], ['scope', "Needed services we don't offer"], ['other', 'Other']];
export const lostReasonText = (deal) => { const r = LOST_REASONS.find(([k]) => k === deal?.lostReasonCode)?.[1]; return [r, deal?.lostReason].filter(Boolean).join(' — ') || 'No reason recorded'; };
export const OUTSTANDING = ['ready', 'sent', 'viewed', 'awaiting_signature'];
export const PROPOSAL_STATUS = {
  draft: ['Draft', ''], ready: ['Ready to send', 'blue'], sent: ['Sent', 'gold'], viewed: ['Viewed', 'gold'], awaiting_signature: ['Awaiting signature', 'amber'],
  signed: ['Signed', 'green'], declined: ['Declined', 'red'], void: ['Void', 'red'], expired: ['Expired', 'red'],
};
export const AGREEMENT_STATUS = { active: ['Active', 'green'], upcoming: ['Upcoming start', 'blue'], paused: ['Paused', 'amber'], renewal_pending: ['Renewal pending', 'gold'], former: ['Former', ''] };
export const proposalStatus = (p) => {
  const v = lockedVersion(p);
  if (p.status !== 'signed' && OUTSTANDING.includes(p.status) && v?.data.validUntil && v.data.validUntil < today()) return 'expired';
  return p.status;
};

// ---------- revenue maths ----------
const ym = (iso) => iso.slice(0, 7);
function* monthsFrom(startIso, n) {
  let [y, m] = startIso.split('-').map(Number);
  for (let i = 0; i < n; i++) {
    yield `${y}-${String(m).padStart(2, '0')}`;
    m++; if (m > 12) { m = 1; y++; }
  }
}
/** Monthly payments of an agreement, keyed by YYYY-MM, adding up exactly to its recurring total. */
export function paymentsByMonth(a) {
  const out = {};
  if (!a.monthlyCents || !a.months || !a.startDate) return out;
  const recurring = (a.totalCents || 0) - (a.oneTimeCents || 0);
  const regular = a.monthlyCents;
  const last = recurring - regular * (a.months - 1);
  let i = 0;
  for (const k of monthsFrom(a.startDate, a.months)) { out[k] = (i === a.months - 1 ? last : regular); i++; }
  if (a.oneTimeCents) out[ym(a.startDate)] = (out[ym(a.startDate)] || 0) + a.oneTimeCents;
  return out;
}
const isLive = (a) => ['active', 'renewal_pending'].includes(a.computedStatus);

export function metrics() {
  const d = S.data;
  const t = today();
  const month = t.slice(0, 7);
  const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const prospects = d.accounts.filter((a) => a.lifecycle === 'prospect');
  const outstanding = d.proposals.filter((p) => !p.archived && OUTSTANDING.includes(proposalStatus(p)));
  const sentEver = d.proposals.filter((p) => p.sentAt || ['sent', 'viewed', 'awaiting_signature', 'signed', 'declined'].includes(p.status));
  const signed = d.proposals.filter((p) => p.status === 'signed');
  const won = d.deals.filter((x) => stage(x.stageId)?.kind === 'won');
  const live = d.agreements.filter(isLive);
  const mrr = live.reduce((s, a) => s + (a.monthlyCents || 0), 0);
  // Contracted revenue over the next 12 months, from actual payment schedules
  // (an 8-month agreement contributes 8 payments, never 12).
  const window = [...monthsFrom(t, 12)];
  const next12 = d.agreements.filter((a) => a.computedStatus !== 'former').reduce((s, a) => { const pm = paymentsByMonth(a); return s + window.reduce((x, k) => x + (pm[k] || 0), 0); }, 0);
  const customers = d.accounts.filter((a) => a.lifecycle === 'customer' && d.agreements.some((x) => x.accountId === a.id && ['active', 'renewal_pending', 'upcoming'].includes(x.computedStatus)));
  const collected = d.agreements.reduce((s, a) => s + (a.payments || []).reduce((x, p) => x + p.cents, 0), 0);
  const followUps = d.tasks.filter((x) => x.status === 'open' && x.due && x.due <= in7).length + d.deals.filter((x) => x.nextFollowUp && x.nextFollowUp <= in7 && stage(x.stageId)?.kind === 'open').length;
  return {
    activeProspects: prospects.length,
    newProspectsMonth: prospects.filter((a) => (a.createdAt || '').slice(0, 7) === month).length,
    outstandingCount: outstanding.length,
    outstandingValue: outstanding.reduce((s, p) => s + proposalTotals(p).contractValue, 0),
    awaitingSignature: outstanding.filter((p) => p.status === 'awaiting_signature').length,
    closedWonValue: won.reduce((s, x) => s + (x.totalCents || 0), 0),
    mrr, next12, arrRun: mrr * 12,
    contractedTotal: d.agreements.reduce((s, a) => s + (a.totalCents || 0), 0),
    collected,
    residential: customers.filter((a) => a.kind === 'residential').length,
    commercial: customers.filter((a) => a.kind === 'commercial').length,
    followUps,
    renewals: d.agreements.filter((a) => a.computedStatus === 'renewal_pending').length,
    avgDeal: won.length ? Math.round(won.reduce((s, x) => s + (x.totalCents || 0), 0) / won.length) : null,
    conversion: sentEver.length ? Math.round((signed.length / sentEver.length) * 100) : null,
    weightedPipeline: d.deals.filter((x) => stage(x.stageId)?.kind === 'open').reduce((s, x) => s + Math.round(((x.totalCents || 0) * (x.probability ?? stage(x.stageId)?.probability ?? 0)) / 100), 0),
    renewalValue: d.agreements.filter((a) => a.computedStatus === 'renewal_pending').reduce((s, a) => s + (a.totalCents || 0), 0),
  };
}

/** Contracted vs collected by month, from `back` months ago for `n` months. */
export function revenueSeries(back = 5, n = 12) {
  const start = new Date();
  start.setDate(1);
  start.setMonth(start.getMonth() - back);
  const keys = [...monthsFrom(start.toISOString().slice(0, 10), n)];
  const contracted = Object.fromEntries(keys.map((k) => [k, 0]));
  const collected = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const a of S.data.agreements) {
    for (const [k, v] of Object.entries(paymentsByMonth(a))) if (k in contracted) contracted[k] += v;
    for (const p of a.payments || []) { const k = p.date.slice(0, 7); if (k in collected) collected[k] += p.cents; }
  }
  return keys.map((k) => ({ key: k, contracted: contracted[k], collected: collected[k] }));
}

/** Monthly recurring revenue of live agreements grouped by a key function. */
export function groupRevenue(keyFn, { live = true } = {}) {
  const out = new Map();
  for (const a of S.data.agreements) {
    if (live && !isLive(a) && a.computedStatus !== 'upcoming') continue;
    const k = keyFn(a) || 'Other';
    const cur = out.get(k) || { monthly: 0, total: 0, count: 0 };
    cur.monthly += a.monthlyCents || 0;
    cur.total += a.totalCents || 0;
    cur.count++;
    out.set(k, cur);
  }
  return [...out.entries()].map(([k, v]) => ({ key: k, ...v })).sort((a, b) => b.total - a.total);
}

/** Contract value by service category, from the signed proposals' line items. */
export function revenueByCategory() {
  const out = new Map();
  const cat = (it) => get('services', it.serviceId)?.category || S.data.services.find((s) => s.name.toLowerCase() === String(it.name).toLowerCase())?.category || 'Other / custom';
  for (const p of S.data.proposals.filter((x) => x.status === 'signed')) {
    for (const prog of lockedVersion(p).data.programs) {
      const t = computeProgram(prog);
      for (const it of t.items.filter((i) => i.billing === 'recurring' || i.billing === 'one_time')) out.set(cat(it), (out.get(cat(it)) || 0) + (it.amount || 0));
    }
  }
  return [...out.entries()].map(([key, total]) => ({ key, total })).sort((a, b) => b.total - a.total);
}

export function search(q) {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return [];
  const hit = (...xs) => xs.some((x) => String(x || '').toLowerCase().includes(s));
  const d = S.data;
  const out = [];
  for (const a of d.accounts) if (hit(a.name, a.email, a.phone, a.notes, (a.tags || []).join(' '))) out.push({ g: a.lifecycle === 'customer' ? 'Customers' : 'Companies & prospects', label: a.name, sub: locationOf(a), href: `#/accounts/${a.id}` });
  for (const c of d.contacts) if (hit(contactName(c), c.email, c.phone, c.title)) out.push({ g: 'Contacts', label: contactName(c), sub: [c.title, accName(c.accountId)].filter(Boolean).join(' · '), href: c.accountId ? `#/accounts/${c.accountId}` : `#/contacts?c=${c.id}` });
  for (const p of d.properties) if (hit(p.address, p.label, p.city, nbName(p.neighborhoodId))) out.push({ g: 'Properties', label: p.address || p.label, sub: [p.city, accName(p.accountId)].filter(Boolean).join(' · '), href: p.accountId ? `#/accounts/${p.accountId}` : '#/properties' });
  for (const x of d.deals) if (hit(x.name)) out.push({ g: 'Deals', label: x.name, sub: stage(x.stageId)?.name, href: `#/accounts/${x.accountId}` });
  for (const p of d.proposals) if (hit(p.number, p.title, accName(p.accountId))) out.push({ g: 'Quotes & proposals', label: `${p.number} · ${p.title}`, sub: accName(p.accountId), href: `#/proposals/${p.id}` });
  for (const a of d.agreements) if (hit(a.name, a.proposalNumber, accName(a.accountId))) out.push({ g: 'Contracts', label: `${a.proposalNumber} · ${a.name}`, sub: accName(a.accountId), href: '#/contracts' });
  return out.slice(0, 40);
}
