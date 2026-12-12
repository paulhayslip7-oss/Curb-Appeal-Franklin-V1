// Settings: business details, proposal defaults, pipeline stages, markets &
// neighborhoods, integrations, security, data, email log and audit log.

import { $, $$, esc, icon, api, toast, modal, fieldsHtml, readFields, fmtDate, download, confirmBox } from '../ui.js';
import { S, load, loadIntegrations } from '../state.js';
import { reload } from '../forms.js';
import { makeZip } from '../zip.js';

const TABS = [['business', 'Business'], ['proposals', 'Proposal defaults'], ['pipeline', 'Pipeline stages'], ['areas', 'Markets & neighborhoods'], ['integrations', 'Integrations'], ['security', 'Security'], ['data', 'Import & export'], ['email', 'Email log'], ['audit', 'Audit log']];
let tab = 'business';

export async function render(el, { query } = {}) {
  if (query?.get('tab') && TABS.some(([k]) => k === query.get('tab'))) tab = query.get('tab');
  await loadIntegrations().catch(() => {});
  el.innerHTML = `<div class="ph"><div><h1>Settings</h1></div></div><div class="tabs">${TABS.map(([k, l]) => `<button data-tab="${k}">${esc(l)}</button>`).join('')}</div><div id="tb"></div>`;
  const paint = () => {
    $$('[data-tab]', el).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const box = $('#tb', el);
    box.innerHTML = '';
    ({ business, proposals, pipeline, areas, integrations, security, data, email, audit })[tab](box);
  };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; paint(); } });
  paint();
}

function business(box) {
  const b = S.data.settings.business;
  const fields = [
    { name: 'name', label: 'Company', value: b.name }, { name: 'owner', label: 'Owner', value: b.owner },
    { name: 'email', label: 'Business email', type: 'email', value: b.email }, { name: 'phone', label: 'Phone number', type: 'tel', value: b.phone },
    { name: 'website', label: 'Website', value: b.website }, { name: 'serviceAreas', label: 'Service areas', value: b.serviceAreas },
    { name: 'address', label: 'Business address', value: b.address, span: 'full', hint: 'Shown on proposals when filled in.' },
    { name: 'paymentInstructions', label: 'Payment instructions', type: 'textarea', value: b.paymentInstructions, span: 'full', hint: 'Shown on proposals and unpaid invoices when filled in.' },
    { name: 'otherContact', label: 'Additional contact information', value: b.otherContact, span: 'full' },
    { name: 'notifyEmail', label: 'Send signature notifications to', type: 'email', value: S.data.settings.notifyEmail, span: 'full' },
  ];
  box.innerHTML = `<form class="panel"><div class="hd"><h2>Business information</h2></div><div class="bd">${fieldsHtml(fields, 2)}<div class="row" style="margin-top:12px"><button class="btn primary">Save</button></div></div></form>`;
  $('form', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readFields(e.target, fields);
    const { notifyEmail, ...business } = v;
    await api('PUT', '/api/crm/settings', { business, notifyEmail });
    await reload();
    toast('Saved');
  });
}

function proposals(box) {
  const d = S.data.settings.proposalDefaults;
  const fields = [
    { name: 'validDays', label: 'Proposals valid for (days)', type: 'number', value: d.validDays }, { name: 'linkDays', label: 'Customer links work for (days)', type: 'number', value: d.linkDays },
    { name: 'paymentTerms', label: 'Payment terms', type: 'textarea', value: d.paymentTerms, span: 'full' },
    { name: 'weather', label: 'Weather and scheduling provisions', type: 'textarea', value: d.weather, span: 'full' },
    { name: 'exclusions', label: 'Scope exclusions', type: 'textarea', value: d.exclusions, span: 'full', rows: 4 },
    { name: 'terms', label: 'Terms and conditions', type: 'textarea', value: d.terms, span: 'full', rows: 12 },
  ];
  box.innerHTML = `<form class="panel"><div class="hd"><h2>Defaults for new proposals</h2></div><div class="bd"><p class="small" style="margin-top:0;color:var(--amber)">${esc(d.legalNote || '')}</p>${fieldsHtml(fields, 2)}<div class="row" style="margin-top:12px"><button class="btn primary">Save</button><span class="small muted">Existing proposals keep their own text.</span></div></div></form>`;
  $('form', box).addEventListener('submit', async (e) => { e.preventDefault(); await api('PUT', '/api/crm/settings', { proposalDefaults: readFields(e.target, fields) }); await reload(); toast('Saved'); });
}

function pipeline(box) {
  let stages = S.data.stages.map((s) => ({ ...s }));
  const paint = () => {
    box.innerHTML = `<div class="panel"><div class="hd"><h2>Deal stages</h2><div class="tools"><button class="btn sm" data-add>${icon('plus')}Add stage</button></div></div><div class="bd flush">
      ${stages.map((s, i) => `<div class="list-row"><span class="faint num" style="width:20px">${i + 1}</span><input class="in sm" data-name="${i}" value="${esc(s.name)}" style="max-width:220px"><input class="in sm" data-desc="${i}" value="${esc(s.description)}" placeholder="Description"><input class="in sm" data-prob="${i}" type="number" value="${s.probability}" style="width:70px" title="Default probability %"><span class="b ${s.kind === 'won' ? 'green' : s.kind === 'lost' ? 'red' : ''}">${esc(s.kind)}</span>
        <button class="btn sm ghost icon" data-upst="${i}" title="Move up">↑</button>${s.system ? '<span class="faint small" title="Used by automatic updates">auto</span>' : `<button class="btn sm ghost icon danger" data-rm="${i}">${icon('x')}</button>`}</div>`).join('')}
    </div><div class="bd"><button class="btn primary" data-save>Save stages</button> <span class="small muted">Stages marked "auto" are moved by proposal and DocuSign events; they can be renamed and reordered but not removed.</span></div></div>`;
  };
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.name) stages[t.dataset.name].name = t.value;
    if (t.dataset.desc) stages[t.dataset.desc].description = t.value;
    if (t.dataset.prob) stages[t.dataset.prob].probability = Number(t.value);
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.add !== undefined) { stages.push({ id: '', name: 'New stage', description: '', probability: 20, kind: 'open' }); paint(); }
    if (b.dataset.rm) { stages.splice(Number(b.dataset.rm), 1); paint(); }
    if (b.dataset.upst) { const i = Number(b.dataset.upst); if (i > 0) { [stages[i - 1], stages[i]] = [stages[i], stages[i - 1]]; paint(); } }
    if (b.dataset.save !== undefined) { try { await api('PUT', '/api/crm/stages', { stages }); await reload(); toast('Stages saved'); } catch (err) { toast(err.message, true); } }
  });
  paint();
}

function areas(box) {
  const paint = () => {
    box.innerHTML = `<p class="muted small" style="margin-top:0">Neighborhoods are service areas for grouping routes and reporting. They are separate from the official city on each address, so nearby communities can be grouped without changing anyone's address.</p>
      <div class="dash" style="margin-top:0">${S.data.markets.map((m) => `<div class="panel c6"><div class="hd"><h2>${esc(m)}</h2><div class="tools"><button class="btn sm" data-addnb="${esc(m)}">${icon('plus')}Neighborhood</button></div></div><div class="bd flush">
        ${S.data.neighborhoods.filter((n) => n.market === m).sort((a, b) => a.name.localeCompare(b.name)).map((n) => `<div class="list-row"><span class="grow">${esc(n.name)}</span><span class="small faint">${S.data.properties.filter((p) => p.neighborhoodId === n.id).length + S.data.accounts.filter((a) => a.neighborhoodId === n.id).length || ''}</span><button class="btn sm ghost" data-rennb="${n.id}">Rename</button><button class="btn sm ghost icon danger" data-rmnb="${n.id}">${icon('x')}</button></div>`).join('') || '<div class="empty small">None yet.</div>'}
      </div></div>`).join('')}</div>
      <div class="panel" style="margin-top:14px"><div class="bd row"><input class="in" id="newmarket" placeholder="New market (e.g. Spring Hill)" style="max-width:260px"><button class="btn" data-addmarket>Add market</button></div></div>`;
  };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.addnb) { const r = await modal({ title: `New ${b.dataset.addnb} neighborhood`, body: '<label class="f"><span>Name</span><input class="in" name="n"></label>', onSubmit: (f) => api('POST', '/api/crm/c/neighborhoods', { name: f.elements.n.value, market: b.dataset.addnb }) }); if (r) { await reload(); } }
      if (b.dataset.rennb) { const n = S.data.neighborhoods.find((x) => x.id === b.dataset.rennb); const r = await modal({ title: 'Rename neighborhood', body: `<label class="f"><span>Name</span><input class="in" name="n" value="${esc(n.name)}"></label>`, onSubmit: (f) => api('PATCH', `/api/crm/c/neighborhoods/${n.id}`, { name: f.elements.n.value, market: n.market }) }); if (r) await reload(); }
      if (b.dataset.rmnb) { if (await confirmBox('Remove neighborhood?', 'Properties in it keep their address; they just lose this grouping.', { submit: 'Remove', danger: true })) { await api('DELETE', `/api/crm/c/neighborhoods/${b.dataset.rmnb}`); await reload(); } }
      if (b.dataset.addmarket !== undefined) { const v = $('#newmarket', box).value.trim(); if (v) { await api('PUT', '/api/crm/settings', { markets: [...S.data.markets.filter((m) => m !== 'Other'), v, 'Other'] }); await reload(); } }
    } catch (err) { toast(err.message, true); }
  });
  paint();
}

function integrations(box) {
  const i = S.integrations || {};
  const ds = i.docusign || {};
  const em = i.email || {};
  const site = location.origin;
  box.innerHTML = `<div class="dash" style="margin-top:0">
    <div class="panel c6"><div class="hd"><h2>DocuSign eSignature</h2><div class="tools">${ds.configured ? `<span class="b green">Configured · ${esc(ds.environment)}</span>` : '<span class="b amber">Not connected</span>'}</div></div><div class="bd stack small">
      <div>${ds.configured ? `Automated signing is configured for the <strong>${esc(ds.environment)}</strong> environment. ${ds.environment === 'demo' ? 'Demo envelopes are not legally binding; switch to production after DocuSign approves the integration (go-live).' : ''}` : 'Automated signing is off. Proposals can still be finalized, downloaded and sent through your own DocuSign account, then recorded as manually signed.'}</div>
      ${ds.missing?.length ? `<div><div class="flabel">Missing environment variables</div>${ds.missing.map((m) => `<code>${esc(m)}</code>`).join('<br>')}</div>` : ''}
      <div><div class="flabel">DocuSign Connect webhook URL</div><code>${esc(site)}/api/docusign/connect</code><div class="muted">Each envelope also sets this URL itself; enable HMAC in DocuSign Connect settings and add the key as DOCUSIGN_CONNECT_HMAC_KEY.</div></div>
      ${ds.configured ? '<div class="row"><button class="btn" data-dstest>Test connection</button><span id="dsres"></span></div>' : ''}
    </div></div>
    <div class="panel c6"><div class="hd"><h2>Transactional email (Resend)</h2><div class="tools">${em.configured ? '<span class="b green">Configured</span>' : '<span class="b amber">Not set up</span>'}</div></div><div class="bd stack small">
      <div>${em.configured ? `Sending as <strong>${esc(em.from)}</strong>.` : 'Set RESEND_API_KEY and EMAIL_FROM in Netlify, and verify curbappealfranklin.com in Resend by adding the SPF and DKIM records it gives you. Until then, emails are queued as "not configured" and nothing is sent.'}</div>
      <div><div class="flabel">Template previews</div>${['proposalDelivery', 'proposalReminder', 'ownerSigned', 'customerSigned', 'expiringProposal', 'renewalUpcoming'].map((t) => `<button class="btn sm" data-tpl="${t}" style="margin:0 4px 4px 0">${esc(t.replace(/([A-Z])/g, ' $1').toLowerCase())}</button>`).join('')}</div>
    </div></div>
    <div class="panel c6"><div class="hd"><h2>AI notes (Claude)</h2><div class="tools">${i.ai?.configured ? '<span class="b green">Configured</span>' : '<span class="b amber">Not set up</span>'}</div></div><div class="bd stack small">
      <div>${i.ai?.configured ? `Scratch notes and voice notes are sorted by <strong>${esc(i.ai.model)}</strong> and saved to the CRM after you review them.` : 'Add ANTHROPIC_API_KEY in Netlify (from console.anthropic.com → API keys) and redeploy. Until then, notes are saved but not sorted.'}</div>
      <div class="muted">Each note sends the transcript plus a compact list of your customers (names, contacts, stages) to Anthropic's API to be organized. Usage is billed to your Anthropic account; a typical note costs a few cents.</div>
    </div></div>
    <div class="panel c6"><div class="hd"><h2>Email notes in</h2><div class="tools">${S.data.settings.notesInbound?.token ? '<span class="b green">Address created</span>' : '<span class="b amber">Not set up</span>'}</div></div><div class="bd stack small">
      <div>Forward or send notes from your own email and they land in <a href="#/notes">Scratch Notes</a>, sorted by Claude and waiting for your OK. Only mail from <strong>${esc([i.security?.adminEmail, S.data.settings.notifyEmail, S.data.settings.business?.email].filter(Boolean).filter((x, j, a) => a.indexOf(x) === j).join(', ') || 'your owner email')}</strong> is accepted.</div>
      ${S.data.settings.notesInbound?.token ? `<div><div class="flabel">Inbound webhook URL (keep private)</div><div class="linkbox"><input class="in" readonly id="nin" value="${esc(site)}/api/notes/inbound/${esc(S.data.settings.notesInbound.token)}"><button class="btn icon" data-nincopy title="Copy">${icon('copy')}</button></div></div>` : ''}
      <div class="muted">One-time setup: create a free inbound address with an email-parsing service (Postmark Inbound, CloudMailin or Mailgun Routes). Paste the URL above as its webhook, choose the JSON format, then save that service's email address in your phone contacts as "CRM Notes". ${S.data.settings.notesInbound?.token ? 'Making a new URL turns off the old one.' : ''}</div>
      <div class="row"><button class="btn" data-ninnew>${S.data.settings.notesInbound?.token ? 'Make a new URL' : 'Create my private URL'}</button></div>
    </div></div>
    <div class="panel c6"><div class="hd"><h2>Site</h2></div><div class="bd small">${i.site?.sessionSecret ? '✓ SESSION_SECRET is set in Netlify.' : '✓ Sessions are signed with a random key generated and kept in private site storage (no SESSION_SECRET needed).'} ${i.site?.url ? `SITE_URL: <code>${esc(i.site.url)}</code>` : 'SITE_URL not set: links use the address you are browsing from.'}</div></div>
  </div>`;
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-nincopy]')) { await navigator.clipboard.writeText($('#nin', box).value).catch(() => {}); toast('Copied'); return; }
    if (e.target.closest('[data-ninnew]')) {
      if (S.data.settings.notesInbound?.token && !confirm('Make a new URL? The old one stops working, so update it in your email service.')) return;
      const r = await api('POST', '/api/crm/notes/inbound-token');
      S.data.settings.notesInbound = { ...(S.data.settings.notesInbound || {}), token: r.token };
      toast('Private URL created'); await reload(); return;
    }
    if (e.target.closest('[data-dstest]')) {
      const r = await api('POST', '/api/crm/integrations/docusign/test');
      $('#dsres', box).innerHTML = r.ok ? `<span class="b green">${esc(r.message)}</span>` : `<span class="b red">${esc(r.message)}</span>${r.consentUrl ? ` <a href="${esc(r.consentUrl)}" target="_blank" rel="noopener">Grant consent ↗</a>` : ''}`;
    }
    const t = e.target.closest('[data-tpl]');
    if (t) modal({ title: 'Email preview (sample data)', wide: true, submit: '', cancel: 'Close', body: `<iframe class="mail" title="Email preview" src="/api/crm/email-templates/${t.dataset.tpl}"></iframe>` });
  });
}

function security(box) {
  const s = S.integrations?.security || {};
  box.innerHTML = `<div class="dash" style="margin-top:0">
    <form class="panel c6" id="pw"><div class="hd"><h2>Password</h2></div><div class="bd stack"><div class="small muted">Current source: ${esc(s.passwordSource || '')}${s.passwordChangedAt ? ` · changed ${esc(fmtDate(s.passwordChangedAt))}` : ''}. Changing it signs out every session.</div>
      <label class="f"><span>Current password</span><input class="in" type="password" name="current" autocomplete="current-password"></label>
      <label class="f"><span>New password (12+ characters)</span><input class="in" type="password" name="next" autocomplete="new-password"></label>
      <button class="btn primary">Change password</button></div></form>
    <div class="panel c6"><div class="hd"><h2>Two-step verification</h2><div class="tools">${s.twoFactor ? '<span class="b green">On</span>' : '<span class="b">Off</span>'}</div></div><div class="bd stack small" id="tfa">
      ${s.twoFactor ? '<div>Sign-in requires a code from your authenticator app.</div><button class="btn danger" data-tfa-off>Turn off…</button>' : '<div>Add a second step to sign-in with any authenticator app (Google Authenticator, 1Password, Authy…).</div><button class="btn" data-tfa-on>Set up</button>'}
    </div></div>
    <div class="panel c12"><div class="hd"><h2>Sessions</h2></div><div class="bd row small"><span class="grow">Admin sessions expire after ${s.sessionHours || 12} hours. Repeated failed sign-ins lock that device out for 15 minutes.</span><button class="btn" data-logout-all>Sign out everywhere</button></div></div>
  </div>`;
  $('#pw', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/crm/security/password', { current: e.target.elements.current.value, next: e.target.elements.next.value }); toast('Password changed. Please sign in again.'); setTimeout(() => location.reload(), 1200); } catch (err) { toast(err.message, true); }
  });
  box.addEventListener('click', async (e) => {
    try {
      if (e.target.closest('[data-tfa-on]')) {
        const r = await api('POST', '/api/crm/security/2fa/begin');
        const ok = await modal({ title: 'Set up two-step verification', body: `<ol style="margin-top:0;padding-left:18px"><li>In your authenticator app, add an account and choose <em>enter a setup key</em>.</li><li>Account: <strong>Curb Appeal Admin</strong>. Key: <code style="user-select:all;font-size:14px">${esc(r.secret.replace(/(.{4})/g, '$1 ').trim())}</code> (time-based).</li><li>Enter the 6-digit code it shows.</li></ol><label class="f"><span>Code</span><input class="in" name="code" inputmode="numeric" maxlength="6"></label><div class="small faint" style="margin-top:8px;word-break:break-all">Setup link for apps that accept one: ${esc(r.uri)}</div>`, submit: 'Turn on', onSubmit: (f) => api('POST', '/api/crm/security/2fa/enable', { code: f.elements.code.value }) });
        if (ok) { toast('Two-step verification is on. Please sign in again.'); setTimeout(() => location.reload(), 1200); }
      }
      if (e.target.closest('[data-tfa-off]')) {
        const ok = await modal({ title: 'Turn off two-step verification', danger: true, submit: 'Turn off', body: '<label class="f"><span>Current code from your app</span><input class="in" name="code" inputmode="numeric" maxlength="6"></label>', onSubmit: (f) => api('POST', '/api/crm/security/2fa/disable', { code: f.elements.code.value }) });
        if (ok) { await loadIntegrations(); security(box); toast('Turned off'); }
      }
      if (e.target.closest('[data-logout-all]')) { if (await confirmBox('Sign out everywhere?', 'Every admin session, including this one, ends now.', { submit: 'Sign out everywhere', danger: true })) { await api('POST', '/api/crm/security/logout-all'); location.reload(); } }
    } catch (err) { toast(err.message, true); }
  });
}

function data(box) {
  box.innerHTML = `<div class="dash" style="margin-top:0">
    <div class="panel c12"><div class="hd"><h2>Back up to your computer</h2></div><div class="bd stack small">
      <div>One .zip with everything: clients, quotes, expenses and every receipt, photo and signed PDF, plus spreadsheet (CSV) copies you can open in Excel or Google Sheets. Passwords and sign-in secrets are left out.</div>
      <div class="muted">Save it to a folder that Google Drive syncs and you have a copy on your computer and in Drive. Once a month is plenty.</div>
      <div class="row"><button class="btn primary" data-fullzip>Download full backup</button><span class="muted" id="bk-status">Checking last backup…</span></div></div></div>
    <div class="panel c6"><div class="hd"><h2>Export</h2></div><div class="bd row">${['companies', 'contacts', 'properties', 'deals'].map((k) => `<button class="btn" data-exp="${k}">${icon('pdf')}${k[0].toUpperCase() + k.slice(1)} CSV</button>`).join('')}<button class="btn" data-backup>Admin data only (JSON)</button></div>
      <div class="bd small muted" style="padding-top:0">The site also keeps a daily copy of the admin data, but inside the same Netlify account, so download a full backup too.</div></div>
    <div class="panel c6"><div class="hd"><h2>Import prospects from CSV</h2></div><div class="bd stack small">
      <div class="muted">Columns recognized: company, first_name, last_name (or name), email, phone, title, address, city, state, zip, neighborhood, classification, source, notes, tags. Duplicates (same email, phone, company or address) are skipped unless you choose otherwise.</div>
      <input class="in" type="file" accept=".csv,text/csv" id="csvfile" style="padding-top:5px"><button class="btn" data-preview>Preview import</button><div id="imp"></div></div></div>
  </div>`;
  let csv = '';
  const status = $('#bk-status', box);
  const ago = (iso) => {
    if (!iso) return 'No full backup downloaded yet.';
    const days = Math.floor((Date.now() - new Date(iso)) / 864e5);
    return `Last full backup: ${fmtDate(iso.slice(0, 10))}${days >= 1 ? ` (${days} day${days === 1 ? '' : 's'} ago)` : ''}.`;
  };
  api('GET', '/api/crm/backup/manifest').then((m) => { status.textContent = ago(m.lastBackupAt); }).catch(() => { status.textContent = ''; });
  box.addEventListener('click', async (e) => {
    try {
      const zb = e.target.closest('[data-fullzip]');
      if (zb) {
        zb.disabled = true;
        try { status.textContent = ago((await fullBackup((t) => { status.textContent = t; })).lastAt); toast('Backup downloaded'); } finally { zb.disabled = false; }
      }
      const x = e.target.closest('[data-exp]');
      if (x) await download(`/api/crm/export/${x.dataset.exp}.csv`, `${x.dataset.exp}.csv`);
      if (e.target.closest('[data-backup]')) await download('/api/crm/backup', 'backup.json');
      if (e.target.closest('[data-preview]')) {
        const f = $('#csvfile', box).files[0];
        if (!f) throw new Error('Choose a CSV file.');
        csv = await f.text();
        const r = await api('POST', '/api/crm/import', { csv });
        $('#imp', box).innerHTML = `<div><strong>${r.total}</strong> rows · <strong>${r.duplicates}</strong> possible duplicates</div>
          <div class="tbl-wrap" style="max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:4px;margin:8px 0"><table class="t"><tbody>${r.preview.slice(0, 50).map((row) => `<tr><td>${esc(row.company || `${row.firstName} ${row.lastName}`)}</td><td>${esc(row.email)}</td><td>${row.duplicates.length ? `<span class="b amber">Duplicate: ${esc(row.duplicates[0].match)}</span>` : row.valid ? '<span class="b green">New</span>' : '<span class="b red">Skipped</span>'}</td></tr>`).join('')}</tbody></table></div>
          <label class="check"><input type="checkbox" id="incdup"> Import duplicates too</label><div style="margin-top:8px"><button class="btn primary" data-commit>Import</button></div>`;
      }
      if (e.target.closest('[data-commit]')) {
        const r = await api('POST', '/api/crm/import', { csv, commit: true, skipDuplicates: !$('#incdup', box).checked });
        await reload();
        toast(`Imported ${r.created}, skipped ${r.skipped}`);
      }
    } catch (err) { toast(err.message, true); }
  });
}

function email(box) {
  const rows = [...S.data.emails].reverse();
  const cls = { sent: 'green', queued: 'blue', retrying: 'amber', failed: 'red', not_configured: '' };
  box.innerHTML = `<div class="panel"><div class="hd"><h2>Email log</h2><div class="tools"><button class="btn sm" data-flush>${icon('refresh')}Send queued now</button></div></div><div class="tbl-wrap">${rows.length ? `<table class="t"><thead><tr><th>When</th><th>To</th><th>Subject</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((m) => `<tr><td class="small nowrap">${esc(fmtDate(m.createdAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td class="small">${esc(m.to)}</td><td>${esc(m.subject)}${m.lastError ? `<div class="small" style="color:var(--red)">${esc(m.lastError)}</div>` : ''}</td><td><span class="b ${cls[m.status] || ''}">${esc(m.status.replace('_', ' '))}</span>${m.attempts ? `<div class="small faint">${m.attempts} attempt${m.attempts > 1 ? 's' : ''}</div>` : ''}</td><td class="nowrap"><button class="btn sm ghost" data-view="${m.id}">View</button>${m.status !== 'sent' ? `<button class="btn sm ghost" data-retry="${m.id}">Retry</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No emails yet.</div>'}</div></div>`;
  box.addEventListener('click', async (e) => {
    const v = e.target.closest('[data-view]');
    if (v) modal({ title: 'Email', wide: true, submit: '', cancel: 'Close', body: `<iframe class="mail" title="Email" src="/api/crm/emails/${v.dataset.view}/preview"></iframe>` });
    const r = e.target.closest('[data-retry]');
    if (r) { await api('POST', `/api/crm/emails/${r.dataset.retry}/retry`); await load(); email(box); toast('Retried'); }
    if (e.target.closest('[data-flush]')) { await api('POST', '/api/crm/emails/flush'); await load(); email(box); toast('Done'); }
  });
}

function audit(box) {
  box.innerHTML = `<div class="panel"><div class="hd"><h2>Audit log</h2><div class="tools small muted">Most recent 400 changes</div></div><div class="tbl-wrap"><table class="t"><thead><tr><th>When</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>${[...S.data.audit].reverse().map((a) => `<tr><td class="small nowrap">${esc(fmtDate(a.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td>${esc(a.action)}</td><td class="small">${esc(a.entity)}</td><td class="small muted">${esc(a.detail)}</td></tr>`).join('')}</tbody></table></div></div>`;
}

// Builds the full backup in the browser: records, CSVs, then every stored file
// one at a time (so no single download is large), zipped and saved.
async function fullBackup(progress) {
  progress('Gathering records…');
  const m = await api('GET', '/api/crm/backup/manifest');
  const day = m.createdAt.slice(0, 10);
  const root = `curb-appeal-backup-${day}`;
  const files = [
    { path: `${root}/README.txt`, data: [
      `Curb Appeal full backup, made ${new Date(m.createdAt).toLocaleString()}.`, '',
      'data/admin.json           everything in the admin portal (clients, deals, proposals, expenses, settings)',
      'data/customer-portal.json customer portal properties, visit logs, accounts (no passwords) and site settings',
      'spreadsheets/             CSV copies you can open in Excel or Google Sheets',
      'receipts/, proposals/, agreements/, property-photos/, visit-photos/  the stored files', '',
      'Keep this somewhere private: it has client names, addresses and phone numbers.',
    ].join('\n') },
    { path: `${root}/data/admin.json`, data: JSON.stringify(m.crm, null, 1) },
    { path: `${root}/data/customer-portal.json`, data: JSON.stringify(m.site, null, 1) },
  ];
  for (const k of ['companies', 'contacts', 'properties', 'deals', 'expenses']) {
    const res = await api('GET', `/api/crm/export/${k}.csv`, undefined, { raw: true });
    files.push({ path: `${root}/spreadsheets/${k}.csv`, data: new Uint8Array(await res.arrayBuffer()) });
  }
  const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const missing = [];
  for (const [i, f] of m.files.entries()) {
    progress(`Downloading files ${i + 1} of ${m.files.length}…`);
    try {
      const res = await api('GET', `/api/crm/backup/file?key=${encodeURIComponent(f.key)}`, undefined, { raw: true });
      const type = (res.headers.get('content-type') || '').split(';')[0];
      files.push({ path: `${root}/${f.path.replace(/\.[a-z]+$/, `.${ext[type] || f.path.split('.').pop()}`)}`, data: new Uint8Array(await res.arrayBuffer()) });
    } catch { missing.push(f.path); }
  }
  if (missing.length) files.push({ path: `${root}/MISSING-FILES.txt`, data: `These files could not be downloaded:\n${missing.join('\n')}\n` });
  progress('Saving…');
  const url = URL.createObjectURL(makeZip(files));
  const a = document.createElement('a');
  a.href = url; a.download = `${root}.zip`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return api('POST', '/api/crm/backup/done');
}
