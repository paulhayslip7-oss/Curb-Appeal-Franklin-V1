// Sales pipeline: kanban board (drag and drop) and table view.

import { $, $$, esc, icon, money, moneyWhole, fmtDate, toast, daysSince } from '../ui.js';
import { S, get, accName, stage, locationOf, lostReasonText } from '../state.js';
import { editRecord, reload } from '../forms.js';
import { moveStage } from './account.js';

let view = 'board';

export function render(el) {
  const st = { q: '', market: '', kind: '', showLost: false };
  el.innerHTML = `<div class="ph"><div><h1>Sales Pipeline</h1><div class="sub">Prospects → Verbal Yes → Confirmed. Moving a deal sets its next follow-up; moving it to No asks why.</div></div>
    <div class="actions"><div class="seg"><button data-view="board">Board</button><button data-view="table">Table</button></div><button class="btn primary" data-new>${icon('plus')}New deal</button></div></div>
    <div class="filters"><input class="in q" type="search" placeholder="Filter deals…" data-f="q">
      <select class="in" data-f="market"><option value="">All cities</option>${S.data.markets.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
      <select class="in" data-f="kind"><option value="">Residential &amp; commercial</option><option value="residential">Residential</option><option value="commercial">Commercial</option></select>
      <label class="check small"><input type="checkbox" data-f="showLost"> Show No's</label>
      <span class="small muted" id="sum"></span></div>
    <div id="pv"></div>`;

  const deals = () => S.data.deals.filter((d) => {
    const a = get('accounts', d.accountId);
    if (st.q && !`${d.name} ${a?.name || ''} ${(d.services || []).join(' ')}`.toLowerCase().includes(st.q.toLowerCase())) return false;
    if (st.market && a?.market !== st.market) return false;
    if (st.kind && a?.kind !== st.kind) return false;
    return true;
  });
  const lastAct = (d) => S.data.activities.filter((x) => x.dealId === d.id || (x.accountId === d.accountId && !x.dealId)).map((x) => x.at).sort().at(-1) || d.lastActivityAt;
  const card = (d) => {
    const a = get('accounts', d.accountId);
    const days = daysSince(d.stageEnteredAt || d.createdAt);
    const fu = d.nextFollowUp;
    return `<div class="card" draggable="true" data-deal="${d.id}">
      <div class="nm"><a href="#/accounts/${d.accountId}">${esc(a?.name || d.name)}</a></div>
      <div class="loc">${esc(locationOf(a || {}) || '—')}</div>
      <div class="money"><span><strong>${money(d.monthlyCents, { blank: '—' })}</strong>/mo</span><span class="muted">${moneyWhole(d.totalCents)} total</span></div>
      ${(d.services || []).length ? `<div class="svc">${esc(d.services.slice(0, 3).join(' · '))}</div>` : ''}
      <div class="meta"><span title="Days in this stage">${days}d in stage</span><span>${lastAct(d) ? `Active ${esc(fmtDate(lastAct(d), { month: 'short', day: 'numeric' }))}` : ''}</span></div>
      ${stage(d.stageId)?.kind === 'lost' ? `<div class="meta lost-why">${esc(lostReasonText(d))}</div>` : ''}
      ${fu && stage(d.stageId)?.kind !== 'lost' ? `<div class="meta"><span style="${fu < new Date().toISOString().slice(0, 10) ? 'color:var(--red)' : ''}">Follow up ${esc(fmtDate(fu, { month: 'short', day: 'numeric' }))}</span></div>` : ''}
      <select class="in sm" data-move="${d.id}" aria-label="Move to stage">${S.data.stages.map((s) => `<option value="${s.id}"${s.id === d.stageId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
    </div>`;
  };

  const paint = () => {
    $$('[data-view]', el).forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    const ds = deals();
    const stages = [...S.data.stages].sort((a, b) => a.order - b.order).filter((s) => st.showLost || s.kind !== 'lost');
    const open = ds.filter((d) => stage(d.stageId)?.kind === 'open');
    const won = ds.filter((d) => stage(d.stageId)?.kind === 'won');
    const lost = ds.filter((d) => stage(d.stageId)?.kind === 'lost');
    $('#sum', el).textContent = `${open.length} open · ${moneyWhole(open.reduce((s, d) => s + (d.monthlyCents || 0), 0))}/mo potential · ${won.length} confirmed · ${lost.length} no`;
    if (view === 'board') {
      $('#pv', el).innerHTML = `<div class="board">${stages.map((s) => {
        const list = ds.filter((d) => d.stageId === s.id);
        return `<div class="col ${s.kind === 'won' ? 'won' : s.kind === 'lost' ? 'lost' : ''}" data-col="${s.id}"><div class="ch"><div class="nm">${esc(s.name)} <span class="cnt">${list.length}</span></div>
          <div class="val">${moneyWhole(list.reduce((a, d) => a + (d.monthlyCents || 0), 0))}/mo · ${moneyWhole(list.reduce((a, d) => a + (d.totalCents || 0), 0))} total</div></div>
          <div class="cards">${list.map(card).join('')}</div></div>`;
      }).join('')}</div>`;
    } else {
      const rows = ds.filter((d) => st.showLost || stage(d.stageId)?.kind !== 'lost').sort((a, b) => (stage(a.stageId)?.order ?? 0) - (stage(b.stageId)?.order ?? 0));
      $('#pv', el).innerHTML = `<div class="panel"><div class="tbl-wrap"><table class="t"><thead><tr><th>Deal</th><th>Stage</th><th class="num">Monthly</th><th class="num">Total</th><th class="num hide-m">Prob.</th><th class="hide-m">Days in stage</th><th class="hide-m">Next follow-up</th><th class="hide-m">Expected close</th></tr></thead><tbody>
        ${rows.map((d) => `<tr class="click" data-href="#/accounts/${d.accountId}"><td><div class="name">${esc(accName(d.accountId))}</div><div class="sub2">${esc(d.name)}</div></td><td><span class="b outline">${esc(stage(d.stageId)?.name || '')}</span>${stage(d.stageId)?.kind === 'lost' ? `<div class="sub2 lost-why">${esc(lostReasonText(d))}</div>` : ''}</td><td class="num">${money(d.monthlyCents, { blank: '—' })}</td><td class="num">${money(d.totalCents, { blank: '—' })}</td><td class="num hide-m">${d.probability ?? '—'}%</td><td class="hide-m">${daysSince(d.stageEnteredAt || d.createdAt)}d</td><td class="hide-m">${esc(fmtDate(d.nextFollowUp))}</td><td class="hide-m">${esc(fmtDate(d.expectedClose))}</td></tr>`).join('') || '<tr><td colspan="8"><div class="empty">No deals.</div></td></tr>'}
      </tbody></table></div></div>`;
    }
  };

  // drag and drop
  let dragId = null;
  el.addEventListener('dragstart', (e) => { const c = e.target.closest('[data-deal]'); if (!c) return; dragId = c.dataset.deal; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
  el.addEventListener('dragend', (e) => { e.target.closest('[data-deal]')?.classList.remove('dragging'); $$('.col.over', el).forEach((c) => c.classList.remove('over')); });
  el.addEventListener('dragover', (e) => { const col = e.target.closest('[data-col]'); if (!col || !dragId) return; e.preventDefault(); $$('.col.over', el).forEach((c) => c !== col && c.classList.remove('over')); col.classList.add('over'); });
  el.addEventListener('drop', async (e) => {
    const col = e.target.closest('[data-col]');
    if (!col || !dragId) return;
    e.preventDefault();
    const id = dragId;
    dragId = null;
    if (get('deals', id)?.stageId === col.dataset.col) return paint();
    try { await moveStage(id, col.dataset.col); } catch (err) { toast(err.message, true); }
    await reload();
  });
  el.addEventListener('change', async (e) => {
    const m = e.target.closest('[data-move]');
    if (m) { try { await moveStage(m.dataset.move, m.value); } catch (err) { toast(err.message, true); } await reload(); }
  });
  el.addEventListener('input', (e) => { const k = e.target.dataset.f; if (!k) return; st[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; paint(); });
  el.addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]');
    if (v) { view = v.dataset.view; paint(); }
    if (e.target.closest('[data-new]')) editRecord('deals', {});
    const tr = e.target.closest('tr[data-href]');
    if (tr) location.hash = tr.dataset.href;
  });
  if (matchMedia('(max-width: 860px)').matches && view === 'board') { /* board still works; cards show a stage picker */ }
  paint();
}
