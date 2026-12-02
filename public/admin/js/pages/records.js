// List pages: Prospects, Contacts, Companies, Properties, Active Customers.

import { $, esc, icon, money, fmtDate, ago, download, toast } from '../ui.js';
import { S, get, accName, nbName, contactName, primaryContact, openDeal, stage, locationOf, agreementsOf, AGREEMENT_STATUS } from '../state.js';
import { editRecord, newProspect } from '../forms.js';

const statusBadge = (s) => { const [l, c] = AGREEMENT_STATUS[s] || [s || '—', '']; return `<span class="b ${c}">${esc(l)}</span>`; };
const customerStatus = (a) => {
  if (a.customerStatus) return a.customerStatus;
  const st = agreementsOf(a.id).map((x) => x.computedStatus);
  return ['active', 'renewal_pending', 'upcoming', 'paused', 'former'].find((k) => st.includes(k)) || 'active';
};
const mapsUrl = (p) => p.mapsUrl || (p.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.address, p.city, p.state, p.zip].filter(Boolean).join(', '))}` : '');

const VIEWS = {
  prospects: {
    title: 'Prospects', sub: 'Companies and households you are working to win.', export: 'companies', create: 'New prospect',
    rows: () => S.data.accounts.filter((a) => a.lifecycle === 'prospect'),
    filters: ['market', 'neighborhood', 'kind', 'stage', 'service', 'minValue'],
    cols: [
      ['Name', (a) => `<div class="name">${esc(a.name)}</div><div class="sub2">${esc(locationOf(a))}</div>`, (a) => a.name],
      ['Type', (a) => `<span class="b ${a.kind === 'commercial' ? 'blue' : 'green'}">${a.kind === 'commercial' ? 'Commercial' : 'Residential'}</span>`, (a) => a.kind, 'hide-m'],
      ['Primary contact', (a) => { const c = primaryContact(a.id); return c ? `${esc(contactName(c))}<div class="sub2">${esc(c.email || c.phone || '')}</div>` : '<span class="faint">—</span>'; }, (a) => contactName(primaryContact(a.id)), 'hide-m'],
      ['Stage', (a) => { const d = openDeal(a.id); return d ? `<span class="b outline">${esc(stage(d.stageId)?.name || '')}</span>` : '<span class="faint">No open deal</span>'; }, (a) => stage(openDeal(a.id)?.stageId)?.order ?? -1],
      ['Est. monthly', (a) => money(openDeal(a.id)?.monthlyCents, { blank: '—' }), (a) => openDeal(a.id)?.monthlyCents ?? -1, 'num'],
      ['Next follow-up', (a) => { const f = openDeal(a.id)?.nextFollowUp || a.nextFollowUp; return f ? `<span style="${f < new Date().toISOString().slice(0, 10) ? 'color:var(--red)' : ''}">${esc(fmtDate(f, { month: 'short', day: 'numeric' }))}</span>` : '—'; }, (a) => openDeal(a.id)?.nextFollowUp || a.nextFollowUp || '9', 'hide-m'],
      ['Last contacted', (a) => esc(a.lastContactedAt ? fmtDate(a.lastContactedAt, { month: 'short', day: 'numeric' }) : '—'), (a) => a.lastContactedAt || '', 'hide-m'],
    ],
    href: (a) => `#/accounts/${a.id}`,
  },
  customers: {
    title: 'Active Customers', sub: 'Everyone with a signed agreement.', export: 'companies',
    rows: () => S.data.accounts.filter((a) => a.lifecycle === 'customer' || a.lifecycle === 'former'),
    filters: ['market', 'neighborhood', 'kind', 'status'],
    cols: [
      ['Customer', (a) => `<div class="name">${esc(a.name)}</div><div class="sub2">${esc(locationOf(a))}</div>`, (a) => a.name],
      ['Status', (a) => statusBadge(customerStatus(a)), (a) => customerStatus(a)],
      ['Type', (a) => (a.kind === 'commercial' ? 'Commercial' : 'Residential'), (a) => a.kind, 'hide-m'],
      ['Agreements', (a) => agreementsOf(a.id).length, (a) => agreementsOf(a.id).length, 'num hide-m'],
      ['Monthly', (a) => money(agreementsOf(a.id).filter((x) => ['active', 'renewal_pending'].includes(x.computedStatus)).reduce((s, x) => s + (x.monthlyCents || 0), 0)), (a) => agreementsOf(a.id).reduce((s, x) => s + (x.monthlyCents || 0), 0), 'num'],
      ['Contract value', (a) => money(agreementsOf(a.id).reduce((s, x) => s + (x.totalCents || 0), 0)), (a) => agreementsOf(a.id).reduce((s, x) => s + (x.totalCents || 0), 0), 'num hide-m'],
      ['Renewal', (a) => esc(fmtDate(agreementsOf(a.id).map((x) => x.endDate).filter(Boolean).sort()[0])), (a) => agreementsOf(a.id).map((x) => x.endDate).filter(Boolean).sort()[0] || '9', 'hide-m'],
    ],
    href: (a) => `#/accounts/${a.id}`,
  },
  companies: {
    title: 'Companies', sub: 'Every company and household on record.', export: 'companies', create: 'New company',
    rows: () => S.data.accounts.filter((a) => a.lifecycle !== 'archived' || VIEWS.companies.showArchived),
    filters: ['market', 'neighborhood', 'kind', 'lifecycle'],
    cols: [
      ['Name', (a) => `<div class="name">${esc(a.name)}</div><div class="sub2">${esc(a.industry || '')}</div>`, (a) => a.name],
      ['Type', (a) => (a.kind === 'commercial' ? 'Commercial' : 'Residential'), (a) => a.kind],
      ['Lifecycle', (a) => `<span class="b ${a.lifecycle === 'customer' ? 'green' : a.lifecycle === 'prospect' ? 'gold' : ''}">${esc(a.lifecycle)}</span>`, (a) => a.lifecycle],
      ['Location', (a) => esc(locationOf(a)), (a) => locationOf(a), 'hide-m'],
      ['Contacts', (a) => S.data.contacts.filter((c) => c.accountId === a.id).length, (a) => S.data.contacts.filter((c) => c.accountId === a.id).length, 'num hide-m'],
      ['Properties', (a) => S.data.properties.filter((p) => p.accountId === a.id).length, (a) => S.data.properties.filter((p) => p.accountId === a.id).length, 'num hide-m'],
      ['Added', (a) => esc(fmtDate(a.createdAt)), (a) => a.createdAt, 'hide-m'],
    ],
    href: (a) => `#/accounts/${a.id}`,
  },
  contacts: {
    title: 'Contacts', sub: 'People at your customers and prospects.', export: 'contacts', create: 'New contact',
    rows: () => S.data.contacts,
    filters: ['decision'],
    cols: [
      ['Name', (c) => `<div class="name">${esc(contactName(c))}${c.decisionMaker ? ' <span class="b gold">Decision-maker</span>' : ''}</div><div class="sub2">${esc(c.title || '')}</div>`, (c) => contactName(c)],
      ['Company', (c) => esc(accName(c.accountId)), (c) => accName(c.accountId)],
      ['Email', (c) => (c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '—'), (c) => c.email, 'hide-m'],
      ['Phone', (c) => (c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'), (c) => c.phone],
      ['Prefers', (c) => esc({ any: '—', email: 'Email', phone: 'Phone', text: 'Text' }[c.preferred] || '—'), (c) => c.preferred, 'hide-m'],
    ],
    click: (c) => (c.accountId ? (location.hash = `#/accounts/${c.accountId}`) : editRecord('contacts', c)),
  },
  properties: {
    title: 'Properties', sub: 'Service locations, grouped by market and neighborhood.', export: 'properties', create: 'New property',
    rows: () => S.data.properties,
    filters: ['market', 'neighborhood', 'kind'],
    cols: [
      ['Address', (p) => `<div class="name">${esc(p.address || p.label || '—')}</div><div class="sub2">${esc([p.label && p.address ? p.label : '', p.city, p.state, p.zip].filter(Boolean).join(', '))}</div>`, (p) => p.address || p.label],
      ['Customer', (p) => esc(accName(p.accountId)), (p) => accName(p.accountId)],
      ['Market · neighborhood', (p) => esc([p.market, nbName(p.neighborhoodId)].filter(Boolean).join(' · ') || '—'), (p) => `${p.market}${nbName(p.neighborhoodId)}`, 'hide-m'],
      ['Type', (p) => esc([p.classification === 'commercial' ? 'Commercial' : 'Residential', p.type].filter(Boolean).join(' · ')), (p) => p.classification, 'hide-m'],
      ['Lawn', (p) => esc(p.lawnSize || '—'), (p) => p.lawnSize, 'hide-m'],
      ['Map', (p) => (mapsUrl(p) ? `<a href="${esc(mapsUrl(p))}" target="_blank" rel="noopener" data-stop>${icon('map')}</a>` : ''), () => 0],
    ],
    click: (p) => (p.accountId ? (location.hash = `#/accounts/${p.accountId}`) : editRecord('properties', p)),
  },
};

export function render(el, ctx) {
  const view = VIEWS[ctx.name];
  const st = { q: '', market: '', neighborhood: '', kind: '', stage: '', service: '', minValue: '', status: '', lifecycle: '', decision: '', sort: 0, dir: 1 };
  const allServices = [...new Set(S.data.accounts.flatMap((a) => a.servicesOfInterest || []).concat(S.data.deals.flatMap((d) => d.services || [])))].sort();
  const f = view.filters;
  el.innerHTML = `<div class="ph"><div><h1>${esc(view.title)}</h1><div class="sub">${esc(view.sub)}</div></div>
    <div class="actions"><button class="btn" data-export>${icon('pdf')}Export CSV</button>${view.create ? `<button class="btn primary" data-create>${icon('plus')}${esc(view.create)}</button>` : ''}</div></div>
    <div class="filters">
      <input class="in q" type="search" placeholder="Search…" data-f="q">
      ${f.includes('market') ? `<select class="in" data-f="market"><option value="">All cities</option>${S.data.markets.map((m) => `<option>${esc(m)}</option>`).join('')}</select>` : ''}
      ${f.includes('neighborhood') ? `<select class="in" data-f="neighborhood"><option value="">All neighborhoods</option>${S.data.neighborhoods.slice().sort((a, b) => a.market.localeCompare(b.market) || a.name.localeCompare(b.name)).map((n) => `<option value="${n.id}">${esc(n.market)} · ${esc(n.name)}</option>`).join('')}</select>` : ''}
      ${f.includes('kind') ? '<select class="in" data-f="kind"><option value="">Residential &amp; commercial</option><option value="residential">Residential</option><option value="commercial">Commercial</option></select>' : ''}
      ${f.includes('stage') ? `<select class="in" data-f="stage"><option value="">Any stage</option>${S.data.stages.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>` : ''}
      ${f.includes('service') && allServices.length ? `<select class="in" data-f="service"><option value="">Any service interest</option>${allServices.map((s) => `<option>${esc(s)}</option>`).join('')}</select>` : ''}
      ${f.includes('minValue') ? '<select class="in" data-f="minValue"><option value="">Any monthly value</option><option value="50000">$500+/mo</option><option value="100000">$1,000+/mo</option><option value="250000">$2,500+/mo</option></select>' : ''}
      ${f.includes('status') ? `<select class="in" data-f="status"><option value="">Any status</option>${Object.entries(AGREEMENT_STATUS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select>` : ''}
      ${f.includes('lifecycle') ? '<select class="in" data-f="lifecycle"><option value="">Any lifecycle</option><option value="prospect">Prospect</option><option value="customer">Customer</option><option value="former">Former</option><option value="archived">Archived</option></select>' : ''}
      ${f.includes('decision') ? '<label class="check small"><input type="checkbox" data-f="decision"> Decision-makers only</label>' : ''}
      <span class="small muted" id="cnt"></span>
    </div>
    <div class="panel"><div class="tbl-wrap" id="tbl"></div></div>`;

  const accOf = (r) => (ctx.name === 'contacts' || ctx.name === 'properties' ? get('accounts', r.accountId) : r);
  const matches = (r) => {
    const a = accOf(r) || {};
    const text = view.cols.map((c) => String(c[2](r) ?? '')).join(' ') + (a.notes || '') + (a.tags || []).join(' ') + (r.email || '') + (r.phone || '');
    if (st.q && !text.toLowerCase().includes(st.q.toLowerCase())) return false;
    if (st.market && (r.market || a.market || '') !== st.market && !S.data.properties.some((p) => p.accountId === a.id && p.market === st.market)) return false;
    if (st.neighborhood && (r.neighborhoodId || a.neighborhoodId) !== st.neighborhood && !S.data.properties.some((p) => p.accountId === a.id && p.neighborhoodId === st.neighborhood)) return false;
    if (st.kind && (r.classification || a.kind) !== st.kind) return false;
    if (st.stage && openDeal(a.id)?.stageId !== st.stage) return false;
    if (st.service && ![...(a.servicesOfInterest || []), ...(openDeal(a.id)?.services || [])].includes(st.service)) return false;
    if (st.minValue && (openDeal(a.id)?.monthlyCents || 0) < Number(st.minValue)) return false;
    if (st.status && customerStatus(a) !== st.status) return false;
    if (st.lifecycle && a.lifecycle !== st.lifecycle) return false;
    if (st.decision && !r.decisionMaker) return false;
    return true;
  };
  const paint = () => {
    const col = view.cols[st.sort];
    const rows = view.rows().filter(matches).sort((x, y) => { const a = col[2](x); const b = col[2](y); return (typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''))) * st.dir; });
    $('#cnt', el).textContent = `${rows.length} ${rows.length === 1 ? 'record' : 'records'}`;
    $('#tbl', el).innerHTML = rows.length ? `<table class="t"><thead><tr>${view.cols.map((c, i) => `<th class="sortable ${c[3] || ''}" data-sort="${i}">${esc(c[0])}${st.sort === i ? (st.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr class="click" data-id="${r.id}">${view.cols.map((c) => `<td class="${c[3] || ''}">${c[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : `<div class="empty"><strong>Nothing here yet.</strong>${view.create ? `Use <em>${esc(view.create)}</em> to add one.` : 'Signed agreements will appear here.'}</div>`;
  };
  el.addEventListener('input', (e) => { const k = e.target.dataset.f; if (!k) return; st[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; paint(); });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-stop]')) return;
    const th = e.target.closest('[data-sort]');
    if (th) { const i = Number(th.dataset.sort); st.dir = st.sort === i ? -st.dir : 1; st.sort = i; paint(); return; }
    const tr = e.target.closest('tr[data-id]');
    if (tr) { const r = view.rows().find((x) => x.id === tr.dataset.id); if (view.click) view.click(r); else location.hash = view.href(r); }
    if (e.target.closest('[data-create]')) {
      if (ctx.name === 'prospects') newProspect();
      else editRecord({ companies: 'accounts', contacts: 'contacts', properties: 'properties' }[ctx.name], {});
    }
    if (e.target.closest('[data-export]')) { try { await download(`/api/crm/export/${view.export}.csv`, `${view.export}.csv`); } catch (err) { toast(err.message, true); } }
  });
  paint();
}
