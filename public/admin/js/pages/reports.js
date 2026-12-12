// Revenue & reporting.

import { esc, money, moneyWhole, fmtDate } from '../ui.js';
import { S, get, accName, metrics, groupRevenue, revenueByCategory, revenueSeries, marketOf, nbOf, proposalTotals, proposalStatus, OUTSTANDING, stage, paymentsByMonth, LOST_REASONS, lostReasonText } from '../state.js';
import { bars, revenueChart } from './overview.js';

export function render(el) {
  const m = metrics();
  const d = S.data;
  const table = (head, rows, empty = 'Nothing yet.') => (rows.length ? `<table class="t"><thead><tr>${head.map((h, i) => `<th class="${i ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<div class="empty small">${esc(empty)}</div>`);
  const byCustomer = groupRevenue((a) => accName(a.accountId), { live: false });
  const byProperty = groupRevenue((a) => { const p = get('properties', a.propertyId); return p ? (p.address || p.label) : accName(a.accountId); }, { live: false });
  const kinds = groupRevenue((a) => (get('accounts', a.accountId)?.kind === 'residential' ? 'Residential' : 'Commercial'), { live: false });
  const outstanding = d.proposals.filter((p) => !p.archived && OUTSTANDING.includes(proposalStatus(p)));
  const openDeals = d.deals.filter((x) => stage(x.stageId)?.kind === 'open');
  const lostDeals = d.deals.filter((x) => stage(x.stageId)?.kind === 'lost').sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''));
  const lostWhy = [...LOST_REASONS, ['', 'No reason recorded']].map(([k, t]) => ({ key: t, total: lostDeals.filter((x) => (x.lostReasonCode || '') === k).length, note: '' })).filter((r) => r.total);
  const renewals = d.agreements.filter((a) => a.endDate && a.computedStatus !== 'former').sort((a, b) => a.endDate.localeCompare(b.endDate)).slice(0, 15);
  const seasonal = d.agreements.filter((a) => a.months && a.months < 12 && a.computedStatus !== 'former');

  el.innerHTML = `<div class="ph"><div><h1>Revenue &amp; Reporting</h1><div class="sub">Contracted figures come from signed agreements and their actual payment schedules. Collected figures come only from payments you record.</div></div></div>
    <div class="kpis">
      <div class="kpi accent"><div class="k">Monthly recurring revenue</div><div class="v">${moneyWhole(m.mrr)}</div><div class="n">agreements billing this month</div></div>
      <div class="kpi accent"><div class="k">Contracted, next 12 months</div><div class="v">${moneyWhole(m.next12)}</div><div class="n">scheduled payments only</div></div>
      <div class="kpi"><div class="k">Run-rate (MRR × 12)</div><div class="v">${moneyWhole(m.arrRun)}</div><div class="n">not guaranteed; seasonal agreements end</div></div>
      <div class="kpi"><div class="k">Total contracted revenue</div><div class="v">${moneyWhole(m.contractedTotal)}</div><div class="n">all signed agreements</div></div>
      <div class="kpi"><div class="k">Collected</div><div class="v">${moneyWhole(m.collected)}</div><div class="n">payments recorded</div></div>
      <div class="kpi"><div class="k">Weighted pipeline</div><div class="v">${moneyWhole(m.weightedPipeline)}</div><div class="n">open deals × probability</div></div>
      <div class="kpi"><div class="k">Outstanding proposals</div><div class="v">${moneyWhole(m.outstandingValue)}</div><div class="n">${m.outstandingCount} sent, unsigned</div></div>
      <div class="kpi"><div class="k">Upcoming renewal value</div><div class="v">${moneyWhole(m.renewalValue)}</div><div class="n">${m.renewals} within 45 days</div></div>
    </div>
    ${seasonal.length ? `<p class="small muted" style="margin:10px 2px 0">${seasonal.length} seasonal agreement${seasonal.length > 1 ? 's' : ''} (under 12 months) are counted only for their contracted months, never as a full year.</p>` : ''}
    <div class="dash">
      <div class="panel c12"><div class="hd"><h2>Contracted vs. collected by month</h2></div><div class="bd">${revenueChart(revenueSeries(11, 24))}</div></div>
      <div class="panel c6"><div class="hd"><h2>Revenue by customer</h2></div><div class="bd flush">${table(['Customer', 'Monthly', 'Contract value'], byCustomer.map((r) => [esc(r.key), money(r.monthly), money(r.total)]), 'No signed agreements yet.')}</div></div>
      <div class="panel c6"><div class="hd"><h2>Revenue by property</h2></div><div class="bd flush">${table(['Property', 'Monthly', 'Contract value'], byProperty.map((r) => [esc(r.key), money(r.monthly), money(r.total)]), 'No signed agreements yet.')}</div></div>
      <div class="panel c4"><div class="hd"><h2>By city</h2></div><div class="bd">${bars(groupRevenue((a) => marketOf(get('accounts', a.accountId)), { live: false }), { empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c4"><div class="hd"><h2>By neighborhood</h2></div><div class="bd">${bars(groupRevenue((a) => nbOf(get('accounts', a.accountId)), { live: false }), { empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c4"><div class="hd"><h2>Residential vs. commercial</h2></div><div class="bd">${bars(kinds, { gold: true, empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c6"><div class="hd"><h2>By service category</h2></div><div class="bd">${bars(revenueByCategory(), { empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c6"><div class="hd"><h2>Estimated gross profit by agreement</h2><div class="tools"><span class="int-tag">Internal</span></div></div><div class="bd flush">${table(['Agreement', 'Contract value', 'Est. costs', 'Est. profit'], d.agreements.map((a) => [`${esc(accName(a.accountId))}<div class="sub2">${esc(a.name)}</div>`, money(a.totalCents), a.costCents ? money(a.costCents) : '<span class="faint">no costs entered</span>', a.costCents ? `${money(a.totalCents - a.costCents)} <span class="faint">(${Math.round(((a.totalCents - a.costCents) / Math.max(1, a.totalCents)) * 100)}%)</span>` : '—']), 'No signed agreements yet.')}</div></div>
      <div class="panel c6"><div class="hd"><h2>Outstanding proposals</h2></div><div class="bd flush">${table(['Proposal', 'Monthly', 'Contract value'], outstanding.map((p) => { const t = proposalTotals(p); return [`<a href="#/proposals/${p.id}">${esc(p.number)}</a> · ${esc(accName(p.accountId))}<div class="sub2">${esc(proposalStatus(p).replace('_', ' '))}</div>`, money(t.monthly), money(t.contractValue)]; }), 'No proposals awaiting a decision.')}</div></div>
      <div class="panel c6"><div class="hd"><h2>Weighted pipeline</h2></div><div class="bd flush">${table(['Deal', 'Total', 'Prob.', 'Weighted'], openDeals.map((x) => { const p = x.probability ?? stage(x.stageId)?.probability ?? 0; return [`${esc(accName(x.accountId))}<div class="sub2">${esc(stage(x.stageId)?.name || '')}</div>`, money(x.totalCents, { blank: '—' }), `${p}%`, money(Math.round(((x.totalCents || 0) * p) / 100))]; }), 'No open deals.')}</div></div>
      <div class="panel c6"><div class="hd"><h2>Why they said no</h2></div><div class="bd">${bars(lostWhy, { fmt: (n) => String(n), empty: 'No lost deals yet.' })}</div></div>
      <div class="panel c6"><div class="hd"><h2>Recent no's</h2></div><div class="bd flush">${table(['Customer', 'Reason', 'When'], lostDeals.slice(0, 10).map((x) => [`<a href="#/accounts/${x.accountId}">${esc(accName(x.accountId))}</a>`, esc(lostReasonText(x)), esc(x.closedAt ? fmtDate(x.closedAt, { month: 'short', day: 'numeric' }) : '—')]), 'No lost deals yet.')}</div></div>
      <div class="panel c12"><div class="hd"><h2>Renewals and expirations</h2></div><div class="bd flush">${table(['Agreement', 'Ends', 'Monthly', 'Contract value'], renewals.map((a) => [`${esc(accName(a.accountId))}<div class="sub2">${esc(a.name)}</div>`, esc(fmtDate(a.endDate)), money(a.monthlyCents), money(a.totalCents)]), 'No agreements yet.')}</div></div>
    </div>`;
}
