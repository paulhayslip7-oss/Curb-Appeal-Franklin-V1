// Executive overview.

import { esc, icon, money, moneyWhole, fmtDate, ago, today } from '../ui.js';
import { S, metrics, revenueSeries, groupRevenue, revenueByCategory, stage, accName, get, marketOf, nbOf } from '../state.js';

export function bars(rows, { valueKey = 'total', fmt = moneyWhole, gold = false, empty = 'Nothing yet.' } = {}) {
  const max = Math.max(1, ...rows.map((r) => r[valueKey] || 0));
  if (!rows.length || rows.every((r) => !r[valueKey] && !r.note)) return `<div class="empty small">${esc(empty)}</div>`;
  return `<div class="bars">${rows.map((r) => `<div class="bar"><span class="lbl" title="${esc(r.key)}">${esc(r.key)}</span><span class="track"><span class="fill${gold ? ' gold' : ''}" style="width:${Math.max(1.5, ((r[valueKey] || 0) / max) * 100)}%"></span></span><span class="num small">${fmt(r[valueKey] || 0)}${r.note ? ` <span class="faint">${esc(r.note)}</span>` : ''}</span></div>`).join('')}</div>`;
}

export function revenueChart(series) {
  const W = 640, H = 200, padL = 46, padB = 24, padT = 10;
  const max = Math.max(1, ...series.flatMap((s) => [s.contracted, s.collected]));
  const step = (W - padL) / series.length;
  const bw = Math.min(18, step / 3);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f));
  const now = today().slice(0, 7);
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Contracted and collected revenue by month">
    ${ticks.map((t) => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="#ebe6d9"/><text x="${padL - 6}" y="${y(t) + 3}" font-size="10" text-anchor="end" fill="#9aa29b">${esc(moneyWhole(t).replace('.00', ''))}</text>`).join('')}
    ${series.map((s, i) => {
      const x = padL + i * step + step / 2;
      const lbl = new Date(`${s.key}-15T12:00:00`).toLocaleDateString('en-US', { month: 'short' });
      return `<rect x="${x - bw - 1}" y="${y(s.contracted)}" width="${bw}" height="${H - padB - y(s.contracted)}" fill="#1c4229"><title>${esc(lbl)} contracted ${esc(money(s.contracted))}</title></rect>
        <rect x="${x + 1}" y="${y(s.collected)}" width="${bw}" height="${H - padB - y(s.collected)}" fill="#a98a4b"><title>${esc(lbl)} collected ${esc(money(s.collected))}</title></rect>
        <text x="${x}" y="${H - 8}" font-size="10" text-anchor="middle" fill="${s.key === now ? '#141c17' : '#9aa29b'}" font-weight="${s.key === now ? 600 : 400}">${esc(lbl)}</text>`;
    }).join('')}
  </svg><div class="legend"><span><i style="background:#1c4229"></i>Contracted (scheduled payments)</span><span><i style="background:#a98a4b"></i>Collected (payments recorded)</span></div></div>`;
}

export function render(el) {
  const m = metrics();
  const d = S.data;
  const pct = (v) => (v === null ? '—' : `${v}%`);
  const kpi = (k, v, n = '', accent = false) => `<div class="kpi${accent ? ' accent' : ''}"><div class="k">${esc(k)}</div><div class="v">${v}</div>${n ? `<div class="n">${esc(n)}</div>` : ''}</div>`;
  const pipe = [...d.stages].sort((a, b) => a.order - b.order).filter((s) => s.kind !== 'lost').map((s) => {
    const deals = d.deals.filter((x) => x.stageId === s.id);
    return { key: s.name, total: deals.reduce((a, x) => a + (x.totalCents || 0), 0), note: deals.length ? `(${deals.length})` : '' };
  }).filter((r) => r.total || r.note);
  const kindRev = groupRevenue((a) => get('accounts', a.accountId)?.kind === 'residential' ? 'Residential' : 'Commercial');
  const expiring = d.agreements.filter((a) => a.endDate && a.computedStatus !== 'former' && a.endDate >= today()).sort((a, b) => a.endDate.localeCompare(b.endDate)).slice(0, 6);
  const tasks = d.tasks.filter((t) => t.status === 'open').sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).slice(0, 6);
  const feed = [
    ...d.activities.map((a) => ({ at: a.at, ic: { call: 'phone', email: 'mail', text: 'chat', meeting: 'users', in_person: 'users' }[a.type] || 'note', text: `${a.accountId ? `<strong>${esc(accName(a.accountId))}</strong> · ` : ''}${esc(a.text)}` })),
    ...d.proposals.flatMap((p) => p.events.filter((e) => ['emailed', 'viewed', 'signed', 'declined', 'finalized'].includes(e.type)).map((e) => ({ at: e.at, ic: e.type === 'signed' ? 'sign' : e.type === 'viewed' ? 'eye' : 'proposals', text: `<a href="#/proposals/${p.id}">${esc(p.number)}</a> · ${esc(e.text)}` }))),
  ].sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 12);

  el.innerHTML = `<div class="ph"><div><h1>Overview</h1><div class="sub">${esc(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }))}</div></div></div>
    <div class="kpis">
      ${kpi('Active prospects', m.activeProspects, `${m.newProspectsMonth} new this month`)}
      ${kpi('Outstanding proposals', m.outstandingCount, `${moneyWhole(m.outstandingValue)} proposed, not earned`)}
      ${kpi('Awaiting signature', m.awaitingSignature)}
      ${kpi('Contracted MRR', moneyWhole(m.mrr), 'live agreements, per month', true)}
      ${kpi('Contracted, next 12 months', moneyWhole(m.next12), 'scheduled payments only', true)}
      ${kpi('Closed-won contract value', moneyWhole(m.closedWonValue), 'signed, not yet collected')}
      ${kpi('Collected revenue', moneyWhole(m.collected), 'payments recorded')}
      ${kpi('Active customers', m.residential + m.commercial, `${m.residential} residential · ${m.commercial} commercial`)}
      ${kpi('Upcoming follow-ups', m.followUps, 'due within 7 days')}
      ${kpi('Renewals approaching', m.renewals, m.renewalValue ? `${moneyWhole(m.renewalValue)} up for renewal` : '')}
      ${kpi('Average deal size', m.avgDeal === null ? '—' : moneyWhole(m.avgDeal), 'closed-won contract value')}
      ${kpi('Proposal conversion', pct(m.conversion), 'signed ÷ sent')}
    </div>
    <div class="dash">
      <div class="panel c8"><div class="hd"><h2>Revenue over time</h2><div class="tools small muted">Contracted vs. collected</div></div><div class="bd">${revenueChart(revenueSeries(5, 12))}</div></div>
      <div class="panel c4"><div class="hd"><h2>Today &amp; upcoming</h2><div class="tools"><a href="#/tasks" class="small">All tasks</a></div></div><div class="bd flush">${tasks.length ? `<ul class="feed">${tasks.map((t) => `<li>${icon('tasks')}<span>${esc(t.title)}${t.accountId ? `<div class="small muted">${esc(accName(t.accountId))}</div>` : ''}</span><time class="${t.due && t.due < today() ? '' : ''}" style="${t.due && t.due < today() ? 'color:var(--red)' : ''}">${t.due ? esc(fmtDate(t.due, { month: 'short', day: 'numeric' })) : ''}</time></li>`).join('')}</ul>` : '<div class="empty small">No open tasks.</div>'}</div></div>
      <div class="panel c6"><div class="hd"><h2>Sales pipeline by stage</h2><div class="tools small muted">Est. total contract value</div></div><div class="bd">${bars(pipe, { empty: 'No open deals yet.' })}</div></div>
      <div class="panel c6"><div class="hd"><h2>Recent activity</h2></div><div class="bd flush">${feed.length ? `<ul class="feed">${feed.map((f) => `<li>${icon(f.ic)}<span>${f.text}</span><time>${esc(ago(f.at))}</time></li>`).join('')}</ul>` : '<div class="empty small">No activity yet.</div>'}</div></div>
      <div class="panel c4"><div class="hd"><h2>Revenue by city</h2><div class="tools small muted">Monthly, live</div></div><div class="bd">${bars(groupRevenue((a) => marketOf(get('accounts', a.accountId))), { valueKey: 'monthly', empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c4"><div class="hd"><h2>Revenue by neighborhood</h2><div class="tools small muted">Monthly, live</div></div><div class="bd">${bars(groupRevenue((a) => nbOf(get('accounts', a.accountId))).slice(0, 8), { valueKey: 'monthly', empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c4"><div class="hd"><h2>Residential vs. commercial</h2><div class="tools small muted">Monthly, live</div></div><div class="bd">${bars(kindRev, { valueKey: 'monthly', gold: true, empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c6"><div class="hd"><h2>Revenue by service category</h2><div class="tools small muted">Signed contract value</div></div><div class="bd">${bars(revenueByCategory(), { empty: 'No signed agreements yet.' })}</div></div>
      <div class="panel c6"><div class="hd"><h2>Upcoming contract expirations</h2><div class="tools"><a href="#/contracts" class="small">Contracts</a></div></div><div class="bd flush">${expiring.length ? `<table class="t"><tbody>${expiring.map((a) => `<tr><td><div class="name">${esc(accName(a.accountId))}</div><div class="sub2">${esc(a.name)}</div></td><td class="num">${esc(fmtDate(a.endDate))}</td><td class="num">${money(a.monthlyCents)}/mo</td></tr>`).join('')}</tbody></table>` : '<div class="empty small">No agreements ending soon.</div>'}</div></div>
    </div>`;
}
