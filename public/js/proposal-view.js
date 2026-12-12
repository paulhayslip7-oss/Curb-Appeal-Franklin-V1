// Customer proposal page: /proposal/<token>. No account needed.

import { money, qtyText, FREQUENCIES, PROGRAM_KINDS } from './proposal-calc.js';

const token = location.pathname.split('/').filter(Boolean)[1] || '';
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
const paras = (t) => String(t || '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join('');
async function call(method, path, body) {
  const res = await fetch(`/api/p/${encodeURIComponent(token)}${path}`, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Something went wrong. Please try again.'); e.status = res.status; throw e; }
  return data;
}

let state;
async function load() {
  try {
    state = await call('GET', '');
  } catch (err) {
    app.innerHTML = `<div class="pv-hero"><h1>${err.status === 410 ? 'This link is no longer active' : 'Proposal not found'}</h1><p>${esc(err.message)}</p><p style="margin-top:14px">Questions? Email <a href="mailto:paul@curbappealfranklin.com">paul@curbappealfranklin.com</a>.</p></div>`;
    return;
  }
  render();
  const q = new URLSearchParams(location.search);
  if (q.get('signing') === 'done') afterSigning(q.get('event'));
  else trackView();
}

function trackView() {
  // Count a view only when a person actually has the page on screen for a
  // moment; link scanners in email systems don't run this script.
  let shown = 0;
  let since = document.visibilityState === 'visible' ? Date.now() : 0;
  const tick = () => {
    if (since) shown += Date.now() - since;
    since = document.visibilityState === 'visible' ? Date.now() : 0;
    if (shown >= 2000) { call('POST', '/view', { visibleMs: shown }).catch(() => {}); return true; }
    return false;
  };
  const t = setInterval(() => { if (tick()) clearInterval(t); }, 1000);
  document.addEventListener('visibilitychange', tick);
}

function render() {
  const { proposal: p, status: s } = state;
  document.getElementById('num').textContent = p.number ? `Proposal ${p.number}` : '';
  document.title = `${p.title} — ${p.business?.name || 'Curb Appeal'}`;
  const b = p.business || {};
  const contact = `<a class="btn" href="mailto:${esc(b.email)}?subject=${encodeURIComponent(`Question about proposal ${p.number}`)}">Contact Curb Appeal</a>`;
  if (s.state === 'revising') {
    app.innerHTML = `<div class="pv-hero"><span class="pv-status warn">Being updated</span><h1>${esc(p.title)}</h1><p>This proposal is being revised. You'll receive the updated version shortly.</p><div class="pv-actions" style="background:none;padding:18px 0">${contact}</div></div>`;
    return;
  }
  if (p.format === 'simple') return renderSimple(p, s, contact);
  const first = (p.recipient?.name || '').split(' ')[0];
  const badge = { signed: ['Signed', ''], open: ['Ready for your review', ''], expired: ['Expired', 'warn'], void: ['Withdrawn', 'bad'], declined: ['Declined', 'bad'] }[s.state] || ['', ''];
  const term = p.programs.map((g) => g.months).filter(Boolean);
  const addr = [p.property.address, [p.property.city, p.property.state].filter(Boolean).join(', ') + (p.property.zip ? ` ${p.property.zip}` : '')].filter((x) => x && x.trim());
  let n = 0;
  const sec = (title, body) => `<section class="pv"><h2><span class="no">${String(++n).padStart(2, '0')}</span>${esc(title)}</h2>${body}</section>`;
  const signBtn = s.canSign ? '<button class="btn primary" data-sign>Review and Sign Agreement</button>' : '';
  const pdfBtn = `<a class="btn" href="/api/p/${encodeURIComponent(token)}/pdf${s.state === 'signed' ? '?signed=1' : '?download=1'}">Download ${s.state === 'signed' ? 'signed agreement' : 'PDF'}</a>`;

  app.innerHTML = `
    <div class="pv-hero">
      ${badge[0] ? `<span class="pv-status ${badge[1]}">${esc(badge[0])}${s.state === 'signed' && s.signedAt ? ` · ${esc(fmtDate(s.signedAt))}` : ''}</span>` : ''}
      ${first ? `<p class="hello">Hello ${esc(first)},</p>` : ''}
      <h1>${esc(p.title)}</h1>
      <p>Prepared for ${esc(p.company?.name || p.recipient?.name || '')}${p.validUntil && s.state !== 'signed' ? ` · valid until ${esc(fmtDate(p.validUntil))}` : ''}</p>
    </div>
    <div class="pv-sum"><div class="nums">
      ${p.monthly ? `<div class="n"><div class="k">Monthly investment</div><div class="v">${money(p.monthly)}<small> / month</small></div></div>` : ''}
      <div class="n"><div class="k">Total contract value</div><div class="v">${money(p.contractValue)}</div></div>
      ${term.length ? `<div class="n"><div class="k">Agreement</div><div class="v">${esc(term.join(' + '))}<small> months</small></div></div>` : ''}
    </div><div class="pv-actions">${signBtn}${pdfBtn}${contact}</div></div>
    ${s.state === 'expired' ? '<p class="pv-status warn">The pricing in this proposal has expired. Please contact Curb Appeal for an updated proposal.</p>' : ''}
    ${sec('Customer and Property', `<div class="pv-cols"><div><div class="lbl">Prepared for</div>${esc(p.company?.name || '')}${p.recipient?.name ? `<br>Attn: ${esc(p.recipient.name)}${p.recipient.title ? `, ${esc(p.recipient.title)}` : ''}` : ''}</div><div><div class="lbl">Service property</div>${addr.map(esc).join('<br>')}</div>
      <div><div class="lbl">From</div>${esc(b.name)}<br>${esc(b.owner)}, Owner<br>${[b.phone, b.email].filter(Boolean).map(esc).join(' · ')}</div></div>`)}
    ${sec('Executive Summary', paras(p.intro))}
    ${sec('Recommended Maintenance Program', p.programs.map((g) => `<h3>${esc(g.name)}</h3><div class="kicker">${esc(PROGRAM_KINDS[g.kind] || '')}${g.months ? ` · ${g.months} months` : ''}</div>${paras(g.description)}`).join(''))}
    ${sec('Scope of Services', p.programs.map((g) => `${p.programs.length > 1 ? `<h3>${esc(g.name)}</h3>` : ''}<ul class="scope">${g.items.filter((i) => i.billing !== 'optional').map((i) => `<li><div class="nm">${esc(i.name)}</div><div class="fq">${esc(i.frequencyNote || FREQUENCIES[i.frequency] || '')}${i.qty && i.billing !== 'included' ? ` · about ${esc(qtyText(i.qty))} ${i.frequency === 'monthly' && g.kind === 'retainer' ? 'months' : 'visits'}` : ''}</div>${i.description ? `<div class="ds">${esc(i.description)}</div>` : ''}</li>`).join('')}</ul>`).join(''))}
    ${sec('Investment', p.programs.map((g) => {
      const t = g.totals;
      const itemized = g.pricingDisplay === 'itemized';
      const opt = g.items.filter((i) => i.billing === 'optional');
      return `${p.programs.length > 1 ? `<h3>${esc(g.name)}</h3>` : ''}
        ${itemized ? `<table class="pv-t"><thead><tr><th>Service</th><th class="r">Qty</th><th class="r">Unit</th><th class="r">Amount</th></tr></thead><tbody>${g.items.filter((i) => i.billing === 'recurring' || i.billing === 'one_time').map((i) => `<tr><td>${esc(i.name)}</td><td class="r">${esc(qtyText(i.qty))}</td><td class="r">${money(i.unitCents)}</td><td class="r">${money(i.amount)}</td></tr>`).join('')}${t.discount ? `<tr><td colspan="3">Discount</td><td class="r">−${money(t.discount)}</td></tr>` : ''}${t.tax ? `<tr><td colspan="3">Tax</td><td class="r">${money(t.tax)}</td></tr>` : ''}</tbody></table>` : ''}
        <div class="pv-box">
          ${t.schedule ? `<div class="l"><span>${g.kind === 'retainer' ? 'Monthly retainer' : 'Fixed monthly investment'}</span><strong>${money(t.schedule.regular)}</strong></div><div class="l pv-muted"><span>Payments</span><span>${t.schedule.even ? `${t.schedule.months} monthly payments` : `${t.schedule.months - 1} × ${money(t.schedule.regular)}, final ${money(t.schedule.last)}`}</span></div>` : ''}
          ${t.oneTimeTotal ? `<div class="l"><span>One-time charges</span><span>${money(t.oneTimeTotal)}</span></div>` : ''}
          ${g.handyman?.hourlyCents != null ? `<div class="l pv-muted"><span>Additional labor</span><span>${money(g.handyman.hourlyCents)}/hour</span></div>` : ''}
          <div class="l"><span><strong style="font:600 15px Instrument,sans-serif">Total contract value</strong></span><strong>${money(t.contractValue)}</strong></div>
        </div>
        ${opt.length ? `<div class="kicker" style="margin-top:12px">Optional services</div><table class="pv-t"><tbody>${opt.map((i) => `<tr><td>${esc(i.name)}<div class="pv-muted" style="font-size:13px">${esc(FREQUENCIES[i.frequency] || '')}</div></td><td class="r">${i.amount != null ? money(i.amount) : i.unitCents != null ? money(i.unitCents) : 'On request'}</td></tr>`).join('')}</tbody></table>` : ''}`;
    }).join('') + (p.paymentTerms ? `<p class="pv-muted" style="font-size:14.5px">${esc(p.paymentTerms)}</p>` : '') + (b.paymentInstructions ? `<p class="pv-muted" style="font-size:14.5px">${esc(b.paymentInstructions)}</p>` : ''))}
    ${sec('Agreement Duration', `<table class="pv-t"><thead><tr><th>Program</th><th>Starts</th><th>Ends</th></tr></thead><tbody>${p.programs.map((g) => `<tr><td>${esc(g.name)}${g.months ? `<div class="pv-muted" style="font-size:13px">${g.months} months</div>` : ''}</td><td>${esc(fmtDate(g.startDate))}</td><td>${esc(fmtDate(g.endDate))}</td></tr>`).join('')}</tbody></table>`)}
    ${sec('Terms and Conditions', [
      ...p.programs.filter((g) => g.handyman).map((g) => { const h = g.handyman; const rows = [['Included labor', h.includedHours != null ? `${qtyText(h.includedHours)} hours per month` : ''], ['Scheduled visits', h.visitFrequency], ['Additional labor', h.hourlyCents != null ? `${money(h.hourlyCents)} per hour` : ''], ['Materials', h.materialPolicy], ['Emergency service', h.emergencyPolicy], ['Third-party vendors', h.thirdPartyPolicy], ['Cancellation', h.cancellation]].filter(([, v]) => v); return rows.length ? `<details class="pv-terms"><summary>${esc(g.name)}</summary><div class="tx">${rows.map(([k, v]) => `<strong>${esc(k)}:</strong> ${esc(v)}`).join('\n')}</div></details>` : ''; }),
      p.weather ? `<details class="pv-terms"><summary>Weather and scheduling</summary><div class="tx">${esc(p.weather)}</div></details>` : '',
      p.exclusions ? `<details class="pv-terms"><summary>What's not included</summary><div class="tx">${esc(p.exclusions)}</div></details>` : '',
      p.terms ? `<details class="pv-terms"><summary>General terms</summary><div class="tx">${esc(p.terms)}</div></details>` : '',
    ].join(''))}
    <div class="pv-sign" id="sign">
      <h2>${s.state === 'signed' ? 'Agreement signed' : 'Acceptance and signature'}</h2>
      <p>${s.state === 'signed' ? `Signed ${esc(fmtDate(s.signedAt))}. Thank you for choosing ${esc(b.name)}. A copy of the executed agreement is available below.` : s.canSign ? (s.onlineSigning ? 'When you are ready, review and sign the agreement securely through DocuSign. You will first confirm your email address.' : `${esc(b.owner)} will send this agreement to you for signature through DocuSign. Reply or call with any questions.`) : 'This agreement is not open for signing.'}</p>
      <div class="pv-actions" style="background:none;padding:6px 0 0">${s.canSign && s.onlineSigning ? '<button class="btn primary" data-sign>Review and Sign Agreement</button>' : ''}${pdfBtn}${contact}</div>
    </div>
    <p class="pv-foot">${esc(b.name)} · ${esc(b.serviceAreas || '')} · <a href="${esc(b.website)}">${esc((b.website || '').replace(/^https?:\/\//, ''))}</a></p>`;
}

// One-page quote: summary, dates, frequency, scope and per-visit price. Accepted by phone, text or email.
function renderSimple(p, s, contact) {
  const b = p.business || {};
  document.getElementById('num').textContent = p.number ? `Quote ${p.number}` : '';
  const first = (p.recipient?.name || '').split(' ')[0];
  const badge = { signed: ['Accepted', ''], open: ['Ready for your review', ''], expired: ['Expired', 'warn'], void: ['Withdrawn', 'bad'], declined: ['Declined', 'bad'] }[s.state] || ['', ''];
  const addr = [p.property.address, [p.property.city, p.property.state].filter(Boolean).join(', ') + (p.property.zip ? ` ${p.property.zip}` : '')].map((x) => (x || '').trim()).filter(Boolean).join(', ');
  const pdfBtn = `<a class="btn" href="/api/p/${encodeURIComponent(token)}/pdf?download=1">Download PDF</a>`;
  const tel = (b.phone || '').replace(/[^\d+]/g, '');
  const callBtn = tel ? `<a class="btn primary" href="tel:${esc(tel)}">Call ${esc(b.phone)}</a><a class="btn" href="sms:${esc(tel)}">Text</a>` : '';
  const sec = (title, body) => `<section class="pv"><h2>${esc(title)}</h2>${body}</section>`;
  const block = (g) => `
    <div class="pv-cols" style="margin-bottom:14px">
      <div><div class="lbl">Service starts</div><strong>${esc(fmtDate(g.startDate) || 'To be scheduled')}</strong></div>
      <div><div class="lbl">Service ends</div><strong>${esc(fmtDate(g.endDate) || 'To be scheduled')}</strong></div>
      <div><div class="lbl">Visit frequency</div><strong>${esc(g.frequency || 'As scheduled')}</strong></div>
    </div>
    ${g.description ? paras(g.description) : ''}
    <div class="pv-cols" style="margin:6px 0 0"><div><div class="lbl">Scope of work</div></div></div>
    <ul class="scope">${g.scope.map((i) => `<li><div class="nm">${esc(i.name)}${i.frequency ? ` <span class="pv-muted" style="font-weight:400">(${esc(i.frequency)})</span>` : ''}</div>${i.description ? `<div class="pv-muted">${esc(i.description)}</div>` : ''}</li>`).join('')}</ul>
    <div class="pv-box">${(g.prices.length ? g.prices : [{ label: 'Per visit', cents: null, detail: '' }]).map((x, i) => `<div class="l"><span>${i ? esc(x.label) : `<strong style="font:600 15px Instrument,sans-serif">${esc(x.label)}</strong>`}${x.detail ? ` <span class="pv-muted">· ${esc(x.detail)}</span>` : ''}</span><strong>${money(x.cents, { blank: 'To be confirmed' })}</strong></div>`).join('')}
      ${g.taxNote ? `<div class="l pv-muted"><span>${esc(g.taxNote)}</span><span></span></div>` : ''}</div>`;
  app.innerHTML = `
    <div class="pv-hero">
      ${badge[0] ? `<span class="pv-status ${badge[1]}">${esc(badge[0])}</span>` : ''}
      ${first ? `<p class="hello">Hello ${esc(first)},</p>` : ''}
      <h1>${esc(p.title)}</h1>
      <p>Prepared for ${esc(p.company?.name || p.recipient?.name || '')}${addr ? ` · ${esc(addr)}` : ''}${p.validUntil && s.state === 'open' ? ` · valid until ${esc(fmtDate(p.validUntil))}` : ''}</p>
    </div>
    ${s.state === 'expired' ? '<p class="pv-status warn">The pricing in this quote has expired. Please contact Curb Appeal for an updated quote.</p>' : ''}
    ${p.intro ? sec('Executive Summary', paras(p.intro)) : ''}
    ${p.programs.map((g) => sec(p.programs.length > 1 ? g.name || 'Service' : 'Your Service', block(g))).join('')}
    <div class="pv-sign">
      <h2>${s.state === 'signed' ? 'Thank you!' : 'Ready to get started?'}</h2>
      <p>${s.state === 'signed' ? `You're on the schedule. ${esc(b.owner || '')} will be in touch before the first visit.` : `Just call or text ${esc(b.owner || 'us')}${b.phone ? ` at ${esc(b.phone)}` : ''}, or reply to the email this came in.`}</p>
      <div class="pv-actions" style="background:none;padding:6px 0 0">${s.state === 'signed' ? '' : callBtn}${pdfBtn}${contact}</div>
    </div>
    <p class="pv-foot">${esc(b.name)} · ${esc(b.serviceAreas || '')} · <a href="${esc(b.website)}">${esc((b.website || '').replace(/^https?:\/\//, ''))}</a></p>`;
}

app.addEventListener('click', (e) => { if (e.target.closest('[data-sign]')) startSigning(); });

function sheet(inner) {
  document.querySelector('.modal-back')?.remove();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<form class="modal" novalidate>${inner}<div class="err" role="alert"></div></form>`;
  back.addEventListener('mousedown', (e) => { if (e.target === back) back.remove(); });
  back.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) back.remove(); });
  document.body.append(back);
  back.querySelector('input')?.focus();
  return back;
}

function startSigning() {
  if (!state.status.onlineSigning) {
    const back = sheet(`<h2>Signing</h2><p>Online signing isn't switched on yet. ${esc(state.proposal.business.owner)} will send this agreement to you through DocuSign.</p><div class="row"><button type="button" class="btn" data-cancel>Close</button></div>`);
    return back;
  }
  const back = sheet(`<h2>Confirm it's you</h2><p>Enter the email address this proposal was sent to.</p><input type="email" name="email" autocomplete="email" inputmode="email" required><div class="row"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary">Continue</button></div>`);
  const form = back.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('.primary');
    btn.disabled = true;
    form.querySelector('.err').textContent = '';
    try {
      const r = await call('POST', '/verify', { email: form.elements.email.value });
      if (r.ticket) return openDocuSign(r.ticket, back);
      askCode(back);
    } catch (err) { form.querySelector('.err').textContent = err.message; btn.disabled = false; }
  });
}
function askCode(back) {
  back.querySelector('form').innerHTML = `<h2>Check your email</h2><p>We sent a 6-digit code to your email. It expires in 10 minutes.</p><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required><div class="err" role="alert"></div><div class="row"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary">Continue to DocuSign</button></div>`;
  const form = back.querySelector('form');
  form.elements.code.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('.primary');
    btn.disabled = true;
    try {
      const r = await call('POST', '/verify-code', { code: form.elements.code.value });
      openDocuSign(r.ticket, back);
    } catch (err) { form.querySelector('.err').textContent = err.message; btn.disabled = false; }
  };
}
async function openDocuSign(ticket, back) {
  back.querySelector('form').innerHTML = '<h2>Opening DocuSign…</h2><p>One moment while we prepare your secure signing session.</p><div class="err" role="alert"></div>';
  try {
    const r = await call('POST', '/sign', { ticket });
    location.href = r.url; // DocuSign's own signing page; it returns here when done
  } catch (err) {
    back.querySelector('.err').textContent = err.message;
    back.querySelector('form').insertAdjacentHTML('beforeend', '<div class="row"><button type="button" class="btn" data-cancel>Close</button></div>');
  }
}

// Back from DocuSign: the redirect alone proves nothing, so ask the server,
// which checks the envelope with DocuSign directly.
async function afterSigning(event) {
  history.replaceState(null, '', location.pathname);
  if (event && event !== 'signing_complete') {
    const msg = { decline: 'You declined to sign. If that was a mistake or you have questions, please contact Curb Appeal.', cancel: 'Signing was not finished. You can come back and sign any time before the proposal expires.', ttl_expired: 'The signing session timed out. Please choose Review and Sign again.', session_timeout: 'The signing session timed out. Please choose Review and Sign again.' }[event] || 'Signing was not completed.';
    app.insertAdjacentHTML('afterbegin', `<p class="pv-status warn" style="margin-top:18px">${esc(msg)}</p>`);
    return;
  }
  app.insertAdjacentHTML('afterbegin', '<p class="pv-status" id="confirming" style="margin-top:18px">Thank you! Confirming your signature with DocuSign…</p>');
  for (let i = 0; i < 8; i++) {
    try {
      const r = await call('POST', '/check');
      if (r.state === 'signed') { await load(); return; }
    } catch { /* keep trying */ }
    await new Promise((res) => setTimeout(res, 3000));
  }
  const c = document.getElementById('confirming');
  if (c) c.textContent = "Thank you! DocuSign is still finalizing your agreement. You'll receive a confirmation email when it's complete.";
}

load();
