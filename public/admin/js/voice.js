// Voice notes: dictate on the phone, Claude organizes it, one tap logs it.
// Speech is transcribed by the browser (Web Speech API) where available;
// otherwise the phone keyboard's dictation key fills the same box.

import { $, $$, api, esc, icon, toast, fmtDate } from './ui.js';
import { S, load, accName, stage } from './state.js';

const AUTO_KEY = 'ca_voice_auto';
const DRAFT_KEY = 'ca_voice_draft';
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } } };
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const TYPE_LABEL = { call: 'Phone call', email: 'Email', text: 'Text', in_person: 'In person', meeting: 'Meeting', note: 'Note', other: 'Other' };

export function openVoice({ accountId } = {}) {
  document.querySelector('.modal-back.voice')?.remove();
  const back = document.createElement('div');
  back.className = 'modal-back voice';
  back.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-label="Voice note"><div class="mh"><h2>Voice note</h2><button type="button" class="btn ghost icon x" data-x aria-label="Close">${icon('x')}</button></div><div class="mb" id="vbody"></div><div class="mf" id="vfoot"></div></div>`;
  document.body.append(back);
  const body = $('#vbody', back);
  const foot = $('#vfoot', back);
  let rec = null;
  let listening = false;
  let finalText = ls.get(DRAFT_KEY) || '';
  let plan = null;
  const close = () => { try { rec?.stop(); } catch { /* */ } back.remove(); };
  back.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) close(); });

  function captureView() {
    body.innerHTML = `
      ${accountId ? `<div class="small muted" style="margin-bottom:8px">About <strong>${esc(accName(accountId))}</strong> (Claude will confirm)</div>` : ''}
      <div class="voice-rec">
        ${Recognition ? `<button type="button" class="mic${listening ? ' on' : ''}" data-mic aria-label="${listening ? 'Stop' : 'Start'} recording">${micSvg}</button><div class="small muted" id="vstate">${listening ? 'Listening… tap to stop' : 'Tap to start talking'}</div>` : '<div class="small muted">Tap the microphone on your keyboard to dictate, or type.</div>'}
      </div>
      <textarea class="in" id="vtext" rows="7" placeholder="e.g. Just met with Dana at Westhaven Dental, wants weekly mowing and bed cleanup starting March, budget around 800 a month, send a proposal by Friday and follow up Monday.">${esc(finalText)}</textarea>
      <div class="err" id="verr"></div>`;
    foot.innerHTML = `<button type="button" class="btn" data-plain>Save as plain note</button><button type="button" class="btn primary" data-organize>${icon('check')}Organize &amp; log</button>`;
    $('#vtext', body).addEventListener('input', (e) => { finalText = e.target.value; ls.set(DRAFT_KEY, finalText); });
  }

  function startRec() {
    rec = new Recognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    let base = finalText ? `${finalText.trim()} ` : '';
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) base += `${r[0].transcript.trim()} `;
        else interim += r[0].transcript;
      }
      finalText = base;
      ls.set(DRAFT_KEY, finalText);
      const ta = $('#vtext', body);
      if (ta) ta.value = (base + interim).trimStart();
    };
    rec.onerror = (ev) => {
      const msg = ev.error === 'not-allowed' ? 'Microphone access was blocked. Allow it in your browser settings, or use keyboard dictation.' : ev.error === 'no-speech' ? '' : `Speech recognition stopped (${ev.error}).`;
      if (msg) $('#verr', body).textContent = msg;
    };
    rec.onend = () => { listening = false; const b = $('[data-mic]', body); if (b) { b.classList.remove('on'); $('#vstate', body).textContent = 'Tap to keep talking'; } };
    rec.start();
    listening = true;
    $('[data-mic]', body).classList.add('on');
    $('#vstate', body).textContent = 'Listening… tap to stop';
  }

  async function organize() {
    try { rec?.stop(); } catch { /* */ }
    const transcript = ($('#vtext', body)?.value || finalText).trim();
    if (transcript.length < 3) { $('#verr', body).textContent = 'Say or type a note first.'; return; }
    finalText = transcript;
    foot.innerHTML = '';
    body.innerHTML = `<div class="empty"><strong>Organizing your note…</strong>Claude is matching it to your customers and pulling out follow-ups.</div>`;
    try {
      const r = await api('POST', '/api/crm/voice/plan', { transcript, accountId });
      plan = r.plan;
      const confident = !plan.questions?.length && plan.account?.match === 'existing';
      if (ls.get(AUTO_KEY) === '1' && confident) return save();
      reviewView();
    } catch (err) {
      captureView();
      $('#verr', body).textContent = err.status === 409 ? 'AI organizing is not set up yet (Settings → Integrations). You can still save this as a plain note.' : err.message;
    }
  }

  function reviewView() {
    const p = plan;
    const accOpts = S.data.accounts.filter((a) => a.lifecycle !== 'archived').sort((a, b) => a.name.localeCompare(b.name));
    body.innerHTML = `
      ${p.questions?.length ? `<div class="locked-note" style="margin-bottom:10px"><strong>Please check:</strong> ${p.questions.map(esc).join(' · ')}</div>` : ''}
      <div class="grid2">
        <label class="f"><span>Customer</span><select class="in" id="vacc"><option value="">— None —</option>${p.account.match === 'new' ? `<option value="__new" selected>New: ${esc(p.account.newName)} (${esc(p.account.newKind)})</option>` : ''}${accOpts.map((a) => `<option value="${a.id}"${p.account.match === 'existing' && p.account.accountId === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label class="f"><span>Type</span><select class="in" id="vtype">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}"${k === p.activityType ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="f full"><span>Note for the record</span><textarea class="in" id="vnote" rows="6">${esc(p.organizedNote)}</textarea></label>
      </div>
      ${p.contact.match === 'new' ? `<label class="check small" style="margin-top:8px"><input type="checkbox" id="vcon" checked> <span>Add contact <strong>${esc(`${p.contact.firstName} ${p.contact.lastName}`.trim())}</strong>${p.contact.title ? `, ${esc(p.contact.title)}` : ''}${p.contact.email ? ` · ${esc(p.contact.email)}` : ''}${p.contact.phone ? ` · ${esc(p.contact.phone)}` : ''}</span></label>` : ''}
      ${p.property.address ? `<label class="check small" style="margin-top:6px"><input type="checkbox" id="vprop" checked> <span>Add property <strong>${esc(p.property.address)}</strong>${p.property.city ? `, ${esc(p.property.city)}` : ''}</span></label>` : ''}
      ${p.tasks.length ? `<div class="flabel" style="margin-top:12px">Follow-up tasks</div>${p.tasks.map((t, i) => `<div class="row" style="flex-wrap:nowrap;margin-bottom:6px"><input type="checkbox" data-task="${i}" checked><input class="in sm" data-ttitle="${i}" value="${esc(t.title)}"><input class="in sm" type="date" data-tdue="${i}" value="${esc(t.due)}" style="width:150px"></div>`).join('')}` : ''}
      <div class="grid2" style="margin-top:10px">
        <label class="f"><span>Next follow-up</span><input class="in" type="date" id="vfu" value="${esc(p.nextFollowUp)}"></label>
        <label class="f"><span>Move deal to</span><select class="in" id="vstage"><option value="">No change</option>${S.data.stages.map((s) => `<option value="${s.id}"${s.id === p.stageId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      </div>
      ${p.servicesOfInterest.length ? `<div class="small" style="margin-top:8px">Services of interest: ${p.servicesOfInterest.map((x) => `<span class="b outline">${esc(x)}</span>`).join(' ')}</div>` : ''}
      <details style="margin-top:10px"><summary class="small muted">Original transcript</summary><div class="small" style="white-space:pre-wrap;margin-top:6px">${esc(finalText)}</div></details>
      <label class="check small" style="margin-top:12px"><input type="checkbox" id="vauto"${ls.get(AUTO_KEY) === '1' ? ' checked' : ''}> Next time, save confident notes automatically (notes that create a new company still ask first)</label>
      <div class="err" id="verr"></div>`;
    foot.innerHTML = `<button type="button" class="btn" data-back>Back</button><button type="button" class="btn primary" data-save>${icon('check')}Save to CRM</button>`;
  }

  async function save() {
    const p = structuredClone(plan);
    if ($('#vacc', body)) {
      const v = $('#vacc', body).value;
      if (v === '__new') p.account.match = 'new';
      else if (v) { p.account = { ...p.account, match: 'existing', accountId: v }; }
      else p.account.match = 'none';
      if (v !== p.account.accountId && p.contact.match === 'existing') p.contact.match = 'none';
      p.activityType = $('#vtype', body).value;
      p.organizedNote = $('#vnote', body).value;
      if ($('#vcon', body) && !$('#vcon', body).checked) p.contact.match = 'none';
      if ($('#vprop', body) && !$('#vprop', body).checked) p.property.address = '';
      p.tasks = p.tasks.map((t, i) => ({ ...t, title: $(`[data-ttitle="${i}"]`, body).value, due: $(`[data-tdue="${i}"]`, body).value, keep: $(`[data-task="${i}"]`, body).checked })).filter((t) => t.keep);
      p.nextFollowUp = $('#vfu', body).value;
      p.stageId = $('#vstage', body).value;
      ls.set(AUTO_KEY, $('#vauto', body).checked ? '1' : null);
    }
    try {
      const r = await api('POST', '/api/crm/voice/apply', { transcript: finalText, plan: p, allowStageBack: true });
      ls.set(DRAFT_KEY, null);
      await load();
      window.dispatchEvent(new CustomEvent('ca:data'));
      close();
      toast(`Logged${r.accountId ? ` to ${accName(r.accountId)}` : ''}${r.taskIds.length ? ` · ${r.taskIds.length} task${r.taskIds.length > 1 ? 's' : ''}` : ''}${r.created.length ? ` · new ${r.created.join(', ')}` : ''}`);
    } catch (err) {
      if (!$('#vnote', body)) reviewView();
      $('#verr', body).textContent = err.message;
    }
  }

  async function savePlain() {
    const transcript = ($('#vtext', body)?.value || finalText).trim();
    if (!transcript) return;
    try { rec?.stop(); } catch { /* */ }
    await api('POST', '/api/crm/voice/apply', { transcript, plan: { activityType: 'note', organizedNote: transcript, account: { match: accountId ? 'existing' : 'none', accountId: accountId || '' }, contact: { match: 'none' }, property: {}, tasks: [] } });
    ls.set(DRAFT_KEY, null);
    await load();
    window.dispatchEvent(new CustomEvent('ca:data'));
    close();
    toast(`Note saved${accountId ? ` to ${accName(accountId)}` : ''}`);
  }

  back.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.matches('[data-mic]')) { if (listening) { rec?.stop(); } else { try { startRec(); } catch (err) { $('#verr', body).textContent = err.message; } } }
    if (b.matches('[data-organize]')) organize();
    if (b.matches('[data-plain]')) savePlain().catch((err) => { $('#verr', body).textContent = err.message; });
    if (b.matches('[data-save]')) { b.disabled = true; await save(); b.disabled = false; }
    if (b.matches('[data-back]')) captureView();
  });
  captureView();
}

const micSvg = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/></svg>';

export function mountVoiceButton() {
  if (document.querySelector('.voice-fab')) return;
  const b = document.createElement('button');
  b.className = 'voice-fab';
  b.type = 'button';
  b.setAttribute('aria-label', 'Voice note');
  b.title = 'Voice note';
  b.innerHTML = micSvg;
  b.addEventListener('click', () => {
    const m = location.hash.match(/^#\/accounts\/([^/?]+)/);
    openVoice({ accountId: m?.[1] });
  });
  document.body.append(b);
}
