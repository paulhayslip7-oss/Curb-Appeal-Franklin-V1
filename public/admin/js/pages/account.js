// One company / customer / prospect, with everything attached to it.

import { $, esc, icon, money, fmtDate, ago, api, toast, popMenu, fileToBase64, modal } from '../ui.js';
import { S, get, load, nbName, contactName, contactsOf, propertiesOf, dealsOf, proposalsOf, agreementsOf, stage, proposalTotals, proposalStatus, PROPOSAL_STATUS, AGREEMENT_STATUS, locationOf, LOST_REASONS, lostReasonText } from '../state.js';
import { editRecord, deleteRecord, logActivity, newQuote, reload } from '../forms.js';

const mapsUrl = (p) => p.mapsUrl || (p.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.address, p.city, p.state, p.zip].filter(Boolean).join(', '))}` : '');
const ACT = { call: ['Phone call', 'phone'], email: ['Email', 'mail'], text: ['Text', 'chat'], in_person: ['In person', 'users'], meeting: ['Meeting', 'users'], note: ['Note', 'note'], other: ['Other', 'note'], system: ['Update', 'refresh'] };

export function render(el, ctx) {
  const a = get('accounts', ctx.id);
  if (!a) { el.innerHTML = '<div class="panel"><div class="empty"><strong>Record not found.</strong><a href="#/prospects">Back</a></div></div>'; return; }
  const cons = contactsOf(a.id);
  const props = propertiesOf(a.id);
  const deals = dealsOf(a.id);
  const quotes = proposalsOf(a.id);
  const agr = agreementsOf(a.id);
  const acts = S.data.activities.filter((x) => x.accountId === a.id).sort((x, y) => (y.at || '').localeCompare(x.at || ''));
  const tasks = S.data.tasks.filter((t) => t.accountId === a.id).sort((x, y) => (x.status === 'done') - (y.status === 'done') || (x.due || '').localeCompare(y.due || ''));
  const lifeBadge = a.lifecycle === 'customer' ? '<span class="b green">Customer</span>' : a.lifecycle === 'prospect' ? '<span class="b gold">Prospect</span>' : `<span class="b">${esc(a.lifecycle)}</span>`;
  const dl = (pairs) => `<dl class="dl">${pairs.filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;

  el.innerHTML = `<div class="crumb"><a href="#/${a.lifecycle === 'customer' ? 'customers' : a.lifecycle === 'prospect' ? 'prospects' : 'companies'}">${a.lifecycle === 'customer' ? 'Active Customers' : a.lifecycle === 'prospect' ? 'Prospects' : 'Companies'}</a></div>
    <div class="ph"><div><h1>${esc(a.name)}</h1><div class="sub row" style="gap:6px">${lifeBadge}<span class="b ${a.kind === 'commercial' ? 'blue' : 'green'}">${a.kind === 'commercial' ? 'Commercial' : 'Residential'}</span>${locationOf(a) ? `<span class="muted">${esc(locationOf(a))}</span>` : ''}</div></div>
      <div class="actions"><button class="btn" data-a="log">${icon('note')}Log activity</button><button class="btn" data-a="task">${icon('tasks')}Add task</button><button class="btn primary" data-a="quote">${icon('proposals')}New quote</button><button class="btn icon" data-a="more" title="More">⋯</button></div></div>
    <div class="detail">
      <div class="stack">
        <div class="panel"><div class="hd"><h2>Deals</h2><div class="tools"><button class="btn sm" data-a="deal">${icon('plus')}Deal</button></div></div><div class="bd flush">
          ${deals.length ? deals.map((d) => `<div class="list-row"><div class="grow"><div><strong>${esc(d.name)}</strong></div>
            <div class="small muted">${money(d.monthlyCents, { blank: '—' })}/mo est. · ${money(d.totalCents, { blank: '—' })} total · ${d.probability ?? '—'}% · in stage ${Math.max(0, Math.floor((Date.now() - new Date(d.stageEnteredAt || d.createdAt)) / 864e5))}d${d.nextFollowUp ? ` · follow up ${esc(fmtDate(d.nextFollowUp, { month: 'short', day: 'numeric' }))}` : ''}</div>
            ${stage(d.stageId)?.kind === 'lost' ? `<div class="small lost-why">Why not: ${esc(lostReasonText(d))}</div>` : ''}
            ${(d.services || []).length ? `<div class="small" style="margin-top:3px">${d.services.map((s) => `<span class="b outline">${esc(s)}</span>`).join(' ')}</div>` : ''}</div>
            <select class="in sm" style="width:auto" data-stage="${d.id}">${S.data.stages.map((s) => `<option value="${s.id}"${s.id === d.stageId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
            <button class="btn sm ghost" data-edit-deal="${d.id}">Edit</button></div>`).join('') : '<div class="empty small">No deals yet.</div>'}
        </div></div>
        <div class="panel"><div class="hd"><h2>Quotes &amp; proposals</h2><div class="tools"><button class="btn sm" data-a="quote">${icon('plus')}Quote</button></div></div><div class="bd flush">
          ${quotes.length ? `<table class="t"><tbody>${quotes.map((p) => { const t = proposalTotals(p); const [l, c] = PROPOSAL_STATUS[proposalStatus(p)] || [p.status, '']; return `<tr class="click" data-href="#/proposals/${p.id}"><td><div class="name">${esc(p.number)}${p.archived ? ' <span class="faint">(archived)</span>' : ''}</div><div class="sub2">${esc(p.title)}</div></td><td><span class="b ${c}">${esc(l)}</span></td><td class="num">${t.monthly ? `${money(t.monthly)}/mo` : '—'}</td><td class="num hide-m">${money(t.contractValue, { blank: '—' })}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty small">No quotes yet.</div>'}
        </div></div>
        ${agr.length ? `<div class="panel"><div class="hd"><h2>Agreements</h2></div><div class="bd flush"><table class="t"><tbody>${agr.map((x) => { const [l, c] = AGREEMENT_STATUS[x.computedStatus] || ['', '']; return `<tr><td><div class="name">${esc(x.name)}</div><div class="sub2">${esc(x.proposalNumber)} · ${esc(fmtDate(x.startDate))} – ${esc(fmtDate(x.endDate))} · ${x.method === 'docusign' ? 'DocuSign verified' : 'Manual signature'}</div></td><td><span class="b ${c}">${esc(l)}</span></td><td class="num">${money(x.monthlyCents)}/mo</td><td class="num hide-m">${money(x.totalCents)}</td></tr>`; }).join('')}</tbody></table></div></div>` : ''}
        <div class="panel"><div class="hd"><h2>Activity</h2><div class="tools"><button class="btn sm" data-a="log">${icon('plus')}Log</button></div></div><div class="bd flush">
          ${acts.length ? `<ul class="timeline">${acts.slice(0, 60).map((x) => `<li class="${x.type === 'system' ? 'sys' : ''}"><div><strong class="small">${esc(ACT[x.type]?.[0] || x.type)}</strong> ${esc(x.text)}</div><div class="when">${esc(fmtDate(x.at, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}</div></li>`).join('')}</ul>` : '<div class="empty small">No activity logged yet.</div>'}
        </div></div>
      </div>
      <div class="stack">
        <div class="panel"><div class="hd"><h2>Details</h2><div class="tools"><button class="btn sm ghost" data-a="edit">Edit</button></div></div><div class="bd">
          ${dl([['Phone', a.phone && `<a href="tel:${esc(a.phone)}">${esc(a.phone)}</a>`], ['Email', a.email && `<a href="mailto:${esc(a.email)}">${esc(a.email)}</a>`], ['Website', a.website && `<a href="${esc(/^https?:/.test(a.website) ? a.website : `https://${a.website}`)}" target="_blank" rel="noopener">${esc(a.website)}</a>`], ['Industry', esc(a.industry)], ['Market', esc(a.market)], ['Neighborhood', esc(nbName(a.neighborhoodId))], ['Lead source', esc(a.source)], ['Services of interest', esc((a.servicesOfInterest || []).join(', '))], ['Added', esc(fmtDate(a.createdAt))], ['Last contacted', esc(fmtDate(a.lastContactedAt))], ['Next follow-up', esc(fmtDate(a.nextFollowUp))], ['Tags', (a.tags || []).map((t) => `<span class="b outline">${esc(t)}</span>`).join(' ')]])}
          ${a.notes ? `<div class="small" style="margin-top:10px;white-space:pre-wrap">${esc(a.notes)}</div>` : ''}
        </div></div>
        <div class="panel"><div class="hd"><h2>Contacts</h2><div class="tools"><button class="btn sm" data-a="contact">${icon('plus')}</button></div></div><div class="bd flush">
          ${cons.length ? cons.map((c) => `<div class="list-row"><div class="grow"><strong>${esc(contactName(c))}</strong>${c.decisionMaker ? ' <span class="b gold">Decision-maker</span>' : ''}<div class="small muted">${esc(c.title || '')}</div>
            <div class="small">${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}${c.email && c.phone ? ' · ' : ''}${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : ''}${c.preferred && c.preferred !== 'any' ? ` · prefers ${esc(c.preferred)}` : ''}</div></div><button class="btn sm ghost" data-edit-contact="${c.id}">Edit</button></div>`).join('') : '<div class="empty small">No contacts yet.</div>'}
        </div></div>
        <div class="panel"><div class="hd"><h2>Properties</h2><div class="tools"><button class="btn sm" data-a="property">${icon('plus')}</button></div></div><div class="bd flush">
          ${props.length ? props.map((p) => `<div class="list-row"><div class="grow"><strong>${esc(p.address || p.label || 'Property')}</strong><div class="small muted">${esc([p.city, p.state, p.zip].filter(Boolean).join(', '))}${nbName(p.neighborhoodId) ? ` · ${esc(nbName(p.neighborhoodId))}` : ''}</div>
            <div class="small">${esc([p.classification === 'commercial' ? 'Commercial' : 'Residential', p.type, p.lotSize && `lot ${p.lotSize}`, p.lawnSize && `lawn ${p.lawnSize}`].filter(Boolean).join(' · '))}</div>
            ${p.notes ? `<div class="small muted" style="white-space:pre-wrap;margin-top:3px">${esc(p.notes)}</div>` : ''}
            ${(p.photos || []).length ? `<div class="row" style="margin-top:6px;gap:6px">${p.photos.map((ph) => `<a href="/api/crm/photos/${p.id}/${ph.id}" target="_blank" rel="noopener"><img src="/api/crm/photos/${p.id}/${ph.id}" alt="${esc(ph.caption || 'Property photo')}" style="width:64px;height:48px;object-fit:cover;border-radius:3px;border:1px solid var(--line)"></a>`).join('')}</div>` : ''}</div>
            <div class="row" style="gap:2px;flex-direction:column;align-items:flex-end">${mapsUrl(p) ? `<a class="btn sm ghost" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener">${icon('map')}Map</a>` : ''}<button class="btn sm ghost" data-photo="${p.id}">${icon('upload')}Photo</button><button class="btn sm ghost" data-edit-prop="${p.id}">Edit</button></div></div>`).join('') : '<div class="empty small">No properties yet.</div>'}
        </div></div>
        <div class="panel"><div class="hd"><h2>Tasks</h2><div class="tools"><button class="btn sm" data-a="task">${icon('plus')}</button></div></div><div class="bd flush">
          ${tasks.length ? tasks.slice(0, 12).map((t) => `<div class="list-row"><label class="check"><input type="checkbox" data-done="${t.id}"${t.status === 'done' ? ' checked' : ''}></label><div class="grow"${t.status === 'done' ? ' style="text-decoration:line-through;color:var(--faint)"' : ''}>${esc(t.title)}<div class="small muted">${t.due ? esc(fmtDate(t.due)) : ''}${t.repeat ? ` · repeats ${esc(t.repeat)}` : ''}</div></div>${t.priority === 'high' ? '<span class="b red">High</span>' : ''}</div>`).join('') : '<div class="empty small">No tasks.</div>'}
        </div></div>
      </div>
    </div>`;

  el.addEventListener('change', async (e) => {
    const s = e.target.closest('[data-stage]');
    if (s) {
      try { await moveStage(s.dataset.stage, s.value); } catch (err) { toast(err.message, true); }
      await reload();
    }
    const d = e.target.closest('[data-done]');
    if (d) { await api('POST', `/api/crm/tasks/${d.dataset.done}/complete`, d.checked ? {} : { reopen: true }); await reload(); }
  });
  el.addEventListener('click', async (e) => {
    const tr = e.target.closest('tr[data-href]');
    if (tr) location.hash = tr.dataset.href;
    const b = e.target.closest('button');
    if (!b) return;
    const firstDeal = deals.find((x) => stage(x.stageId)?.kind === 'open');
    const act = b.dataset.a;
    try {
      if (act === 'log') logActivity({ accountId: a.id, dealId: firstDeal?.id });
      if (act === 'task') editRecord('tasks', {}, { accountId: a.id, dealId: firstDeal?.id });
      if (act === 'quote') newQuote({ accountId: a.id, dealId: firstDeal?.id });
      if (act === 'edit') editRecord('accounts', a);
      if (act === 'deal') editRecord('deals', {}, { accountId: a.id, name: `${a.name} — Property Maintenance` });
      if (act === 'contact') editRecord('contacts', {}, { accountId: a.id });
      if (act === 'property') editRecord('properties', {}, { accountId: a.id, classification: a.kind, market: a.market, state: 'TN' });
      if (act === 'more') popMenu(b, [
        { label: a.lifecycle === 'archived' ? 'Unarchive' : 'Archive', icon: 'archive', run: async () => { await api('PATCH', `/api/crm/c/accounts/${a.id}`, { lifecycle: a.lifecycle === 'archived' ? 'prospect' : 'archived' }); await reload(); } },
        { label: 'Delete…', icon: 'trash', run: async () => { if (await deleteRecord('accounts', a, 'company')) location.hash = '#/companies'; } },
      ]);
      if (b.dataset.editDeal) editRecord('deals', get('deals', b.dataset.editDeal));
      if (b.dataset.editContact) editRecord('contacts', get('contacts', b.dataset.editContact));
      if (b.dataset.editProp) editRecord('properties', get('properties', b.dataset.editProp));
      if (b.dataset.photo) uploadPhoto(b.dataset.photo);
    } catch (err) { toast(err.message, true); }
  });
}

export async function moveStage(dealId, stageId) {
  const st = get('stages', stageId);
  let body = { stageId };
  if (st?.kind === 'lost') {
    const r = await modal({ title: `Move to “${st.name}”`, body: `<label class="f"><span>Why didn't they go with you? *</span><select class="in" name="code" required><option value="">Choose a reason…</option>${LOST_REASONS.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label><label class="f" style="margin-top:10px"><span>Details (optional)</span><input class="in" name="reason" maxlength="300" placeholder="e.g. Went with a crew $20/mo cheaper"></label>`, submit: 'Save', onSubmit: (f) => { if (!f.elements.code.value) throw new Error('Choose a reason.'); return { code: f.elements.code.value, reason: f.elements.reason.value }; } });
    if (!r) return false;
    body.lostReasonCode = r.code;
    body.lostReason = r.reason;
  }
  try {
    await api('POST', `/api/crm/deals/${dealId}/stage`, body);
  } catch (err) {
    if (err.data?.needsConfirm) {
      const ok = await modal({ title: 'Mark Confirmed without a signature?', danger: true, submit: 'Mark Confirmed', body: '<p style="margin:0">This deal has proposals that are not signed. Deals move to Confirmed automatically when DocuSign confirms the signature. Continue only if the agreement was executed some other way.</p>', onSubmit: () => true });
      if (ok) await api('POST', `/api/crm/deals/${dealId}/stage`, { ...body, confirmUnsigned: true });
    } else throw err;
  }
  toast(`Moved to ${st?.name}`);
  return true;
}

async function uploadPhoto(propertyId) {
  const r = await modal({
    title: 'Add property photo', submit: 'Upload',
    body: '<label class="f"><span>Photo (JPG or PNG, up to 4 MB)</span><input class="in" type="file" name="file" accept="image/jpeg,image/png,image/webp" style="padding-top:5px"></label><label class="f" style="margin-top:10px"><span>Caption</span><input class="in" name="caption"></label>',
    onSubmit: async (f) => {
      const file = f.elements.file.files[0];
      if (!file) throw new Error('Choose a photo.');
      if (file.size > 4 * 1024 * 1024) throw new Error('That photo is larger than 4 MB.');
      return api('POST', `/api/crm/properties/${propertyId}/photos`, { base64: await fileToBase64(file), type: file.type, caption: f.elements.caption.value });
    },
  });
  if (r) { await load(); window.dispatchEvent(new CustomEvent('ca:data')); toast('Photo added'); }
}
