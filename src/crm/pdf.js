// Server-side proposal / agreement PDF (US Letter), built with pdf-lib and the
// site's own fonts. Layout: branded header, then the ten proposal sections,
// with page numbers, no orphaned headings, and rows or signature blocks never
// split across pages. Hidden anchor strings mark where DocuSign places the
// signature, name, title and date fields.

import { PDFDocument, rgb, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as F from './fonts.js';
import { computeProgram, money, qtyText, FREQUENCIES, PROGRAM_KINDS, BILLING, simpleQuote } from '../../public/js/proposal-calc.js';

const C = {
  ink: rgb(0.078, 0.11, 0.09), muted: rgb(0.37, 0.41, 0.38), green: rgb(0.11, 0.26, 0.16), dark: rgb(0.055, 0.133, 0.086),
  gold: rgb(0.5, 0.39, 0.19), line: rgb(0.85, 0.83, 0.77), cream: rgb(0.965, 0.953, 0.925), white: rgb(1, 1, 1), paper: rgb(0.984, 0.98, 0.965),
};
const W = 612, H = 792, M = 54, CW = W - 2 * M;
const fmtDate = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const clean = (s) => String(s ?? '').replace(/\t/g, ' ').replace(/[^\x20-\x7E -ÿ–—‘’“”•…−·→\n]/g, '');

export async function renderProposalPdf({ proposal, version, business, draft = false }) {
  const data = version.data;
  if (data.format === 'simple') return renderSimpleQuotePdf({ proposal, version, business, draft });
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = {};
  for (const k of ['serif', 'serif_semibold', 'serif_italic', 'sans', 'sans_semibold', 'script']) font[k] = await doc.embedFont(Buffer.from(F[k], 'base64'), { subset: true });
  doc.setTitle(`${data.title} — ${proposal.number}`);
  doc.setAuthor(business.name);
  doc.setCreator(`${business.name} proposals`);
  doc.setSubject(`Proposal ${proposal.number} for ${data.company?.name || data.recipient?.name || ''}`);

  let page;
  let y;
  const pages = [];
  const newPage = () => {
    page = doc.addPage([W, H]);
    pages.push(page);
    y = H - M;
    if (pages.length > 1) {
      page.drawText('Curb Appeal', { x: M, y: H - 38, size: 13, font: font.script, color: C.green, rotate: degrees(3) });
      const right = `${proposal.number} · ${clean(data.company?.name || data.recipient?.name || '')}`;
      page.drawText(right, { x: W - M - font.sans.widthOfTextAtSize(right, 8), y: H - 34, size: 8, font: font.sans, color: C.muted });
      page.drawLine({ start: { x: M, y: H - 46 }, end: { x: W - M, y: H - 46 }, thickness: 0.5, color: C.line });
      y = H - 70;
    }
    if (draft) page.drawText('DRAFT — NOT FOR SIGNATURE', { x: W - M - font.sans_semibold.widthOfTextAtSize('DRAFT — NOT FOR SIGNATURE', 8), y: 30, size: 8, font: font.sans_semibold, color: C.gold });
  };
  const need = (h) => { if (y - h < M + 28) newPage(); };

  // word-wrap one paragraph into lines that fit width
  const wrap = (text, f, size, width) => {
    const out = [];
    for (const para of clean(text).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const t = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(t, size) <= width) line = t;
        else { if (line) out.push(line); line = word; }
      }
      out.push(line);
    }
    return out;
  };
  const text = (t, { f = font.sans, size = 10, color = C.ink, x = M, width = CW, lead = 1.45, after = 6, keep = 2 } = {}) => {
    const lines = wrap(t, f, size, width);
    const lh = size * lead;
    need(Math.min(lines.length, keep) * lh);
    for (const l of lines) {
      need(lh);
      page.drawText(l, { x, y: y - size, size, font: f, color });
      y -= lh;
    }
    y -= after;
  };
  const paragraphs = (t, opts) => { for (const p of String(t || '').split(/\n{2,}/).map((s) => s.trim()).filter(Boolean)) text(p, opts); };
  let sectionNo = 0;
  const section = (title) => {
    sectionNo++;
    need(110); // keep a heading with at least a few lines of its content
    y -= 10;
    page.drawText(String(sectionNo).padStart(2, '0'), { x: M, y: y - 15, size: 11, font: font.serif_italic, color: C.gold });
    page.drawText(clean(title), { x: M + 24, y: y - 16, size: 17, font: font.serif_semibold, color: C.dark });
    y -= 24;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: C.ink });
    y -= 12;
  };
  const label = (t, x, yy, color = C.gold) => page.drawText(clean(t).toUpperCase(), { x, y: yy, size: 7, font: font.sans_semibold, color, characterSpacing: 1 });

  // table: cols [{ w, align, head }]; rows of strings; wraps cells, keeps rows whole
  const table = (cols, rows, { head = true, size = 9, zebra = false } = {}) => {
    const pad = 5;
    const drawRow = (cells, { bold = false, fill = null } = {}) => {
      const wrapped = cells.map((c, i) => wrap(c ?? '', bold ? font.sans_semibold : font.sans, size, cols[i].w - pad * 2));
      const h = Math.max(...wrapped.map((w) => w.length)) * size * 1.35 + pad * 2;
      need(h);
      if (fill) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: fill });
      let x = M;
      wrapped.forEach((lines, i) => {
        lines.forEach((l, j) => {
          const f = bold ? font.sans_semibold : font.sans;
          const tw = f.widthOfTextAtSize(l, size);
          const tx = cols[i].align === 'right' ? x + cols[i].w - pad - tw : x + pad;
          page.drawText(l, { x: tx, y: y - pad - size - j * size * 1.35 + 1, size, font: f, color: bold ? C.ink : C.ink });
        });
        x += cols[i].w;
      });
      y -= h;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: C.line });
    };
    if (head) {
      need(40);
      let x = M;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: C.ink });
      for (const c of cols) {
        const tw = font.sans_semibold.widthOfTextAtSize(c.head.toUpperCase(), 7) + c.head.length * 0.8;
        label(c.head, c.align === 'right' ? x + c.w - 5 - tw : x + 5, y - 13, C.muted);
        x += c.w;
      }
      y -= 19;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: C.line });
    }
    rows.forEach((r, i) => (Array.isArray(r) ? drawRow(r, { fill: zebra && i % 2 ? C.paper : null }) : drawRow(r.cells, { bold: r.bold, fill: r.fill || null })));
    y -= 10;
  };

  // ---------------- page 1 header ----------------
  newPage();
  page.drawRectangle({ x: 0, y: H - 150, width: W, height: 150, color: C.dark });
  page.drawText('Curb Appeal', { x: M, y: H - 92, size: 38, font: font.script, color: C.cream, rotate: degrees(3) });
  label('Franklin · Brentwood · Nashville', M + 4, H - 112, rgb(0.85, 0.76, 0.57));
  const info = [`Proposal ${proposal.number}`, `Prepared ${fmtDate((version.lockedAt || version.createdAt || '').slice(0, 10))}`, data.validUntil ? `Valid until ${fmtDate(data.validUntil)}` : ''].filter(Boolean);
  info.forEach((t, i) => page.drawText(clean(t), { x: W - M - font.sans.widthOfTextAtSize(clean(t), 9), y: H - 70 - i * 14, size: 9, font: i ? font.sans : font.sans_semibold, color: i ? rgb(0.76, 0.81, 0.77) : C.cream }));
  y = H - 186;
  text(data.title || 'Property Maintenance Proposal', { f: font.serif_semibold, size: 26, color: C.dark, lead: 1.15, after: 4 });
  text(`Prepared for ${data.company?.name || data.recipient?.name || ''}`, { f: font.serif_italic, size: 14, color: C.gold, after: 18 });

  // ---------------- 1. customer & property ----------------
  section('Customer and Property');
  const r = data.recipient || {};
  const prop = data.property || {};
  const addr = [prop.address, [prop.city, prop.state].filter(Boolean).join(', ') + (prop.zip ? ` ${prop.zip}` : '')].filter((s) => s && s.trim()).join('\n');
  const colW = (CW - 24) / 2;
  const blockTop = y;
  label('Prepared for', M, y - 8);
  y -= 14;
  for (const l of [data.company?.name, r.name && `Attn: ${r.name}${r.title ? `, ${r.title}` : ''}`, r.email].filter(Boolean)) text(l, { width: colW, after: 0, size: 10 });
  const leftEnd = y;
  y = blockTop;
  label('Service property', M + colW + 24, y - 8);
  y -= 14;
  for (const l of (addr || 'Address to be confirmed').split('\n')) text(l, { x: M + colW + 24, width: colW, after: 0, size: 10 });
  y = Math.min(y, leftEnd) - 10;
  label('From', M, y - 8);
  y -= 14;
  text([business.name, business.owner && `${business.owner}, Owner`, [business.phone, business.email].filter(Boolean).join(' · '), business.website?.replace(/^https?:\/\//, ''), business.address].filter(Boolean).join('\n'), { size: 10, after: 4 });

  // ---------------- 2. executive summary ----------------
  section('Executive Summary');
  paragraphs(data.intro, { size: 10.5, f: font.sans });

  const computed = (data.programs || []).map((p) => ({ p, t: computeProgram(p) }));

  // ---------------- 3. recommended program ----------------
  section('Recommended Maintenance Program');
  for (const { p, t } of computed) {
    text(p.name, { f: font.serif_semibold, size: 14, color: C.dark, after: 2 });
    text(`${PROGRAM_KINDS[p.kind] || ''}${t.months ? ` · ${t.months} months` : ''}`, { size: 8.5, color: C.gold, f: font.sans_semibold, after: 4 });
    paragraphs(p.description, { size: 10 });
  }

  // ---------------- 4. scope ----------------
  section('Detailed Scope of Services');
  for (const { p, t } of computed) {
    if (computed.length > 1) text(p.name, { f: font.serif_semibold, size: 13, color: C.dark, after: 4 });
    for (const it of t.items.filter((i) => i.billing !== 'optional')) {
      need(34);
      page.drawCircle({ x: M + 3, y: y - 6, size: 1.8, color: C.gold });
      text(it.name, { x: M + 12, width: CW - 12, f: font.sans_semibold, size: 10, after: 1 });
      if (it.description) text(it.description, { x: M + 12, width: CW - 12, size: 9.5, color: C.muted, after: 6 });
    }
  }

  // ---------------- 5. frequency ----------------
  section('Service Frequency');
  for (const { p, t } of computed) {
    if (computed.length > 1) text(p.name, { f: font.serif_semibold, size: 13, color: C.dark, after: 4 });
    table([{ w: CW * 0.52, head: 'Service' }, { w: CW * 0.3, head: 'Frequency' }, { w: CW * 0.18, head: 'Est. visits', align: 'right' }],
      t.items.filter((i) => i.billing !== 'optional').map((i) => [i.name, i.frequencyNote || FREQUENCIES[i.frequency] || '', i.billing === 'included' && i.qty == null ? 'Included' : qtyText(i.qty) || '—']));
  }

  // ---------------- 6. investment ----------------
  need(200);
  section('Investment and Pricing');
  let grandMonthly = 0;
  let grandTotal = 0;
  for (const { p, t } of computed) {
    grandMonthly += t.monthly || 0;
    grandTotal += t.contractValue;
    need(150);
    if (computed.length > 1) text(p.name, { f: font.serif_semibold, size: 13, color: C.dark, after: 4 });
    if (p.pricingDisplay === 'itemized') {
      const rows = t.items.filter((i) => i.billing === 'recurring' || i.billing === 'one_time').map((i) => [i.name, qtyText(i.qty) || '—', money(i.unitCents, { blank: 'TBD' }), money(i.amount, { blank: 'TBD' })]);
      if (t.discount) rows.push({ cells: ['Discount', '', '', `−${money(t.discount)}`] });
      if (t.tax) rows.push({ cells: [`Tax (${(t.taxBps / 100).toFixed(2)}%)`, '', '', money(t.tax)] });
      table([{ w: CW * 0.5, head: 'Service' }, { w: CW * 0.12, head: 'Qty', align: 'right' }, { w: CW * 0.18, head: 'Unit price', align: 'right' }, { w: CW * 0.2, head: 'Amount', align: 'right' }], rows);
    }
    const lines = [];
    if (t.schedule) {
      lines.push([p.kind === 'retainer' ? 'Monthly retainer' : 'Fixed monthly investment', money(t.schedule.regular)]);
      lines.push(['Payments', t.schedule.even ? `${t.schedule.months} monthly payments` : `${t.schedule.months - 1} × ${money(t.schedule.regular)}, final payment ${money(t.schedule.last)}`]);
    }
    if (t.oneTimeTotal) lines.push(['One-time charges', money(t.oneTimeTotal)]);
    if (p.kind === 'retainer' && Number.isInteger(p.handyman?.hourlyCents)) lines.push(['Additional labor', `${money(p.handyman.hourlyCents)} per hour beyond included hours`]);
    if (p.kind === 'hourly' && Number.isInteger(p.handyman?.hourlyCents)) lines.push(['Hourly rate', `${money(p.handyman.hourlyCents)} per hour`]);
    lines.push([p.kind === 'one_time' ? 'Project total' : 'Total contract value', money(t.contractValue)]);
    need(lines.length * 22 + 10);
    page.drawRectangle({ x: M, y: y - lines.length * 22 - 8, width: CW, height: lines.length * 22 + 8, color: C.cream });
    lines.forEach(([k, v], i) => {
      const last = i === lines.length - 1;
      const yy = y - 18 - i * 22;
      page.drawText(clean(k), { x: M + 12, y: yy, size: 10, font: last ? font.sans_semibold : font.sans, color: C.ink });
      const f = last || i === 0 ? font.serif_semibold : font.sans;
      const s = last || i === 0 ? 14 : 10;
      page.drawText(clean(v), { x: W - M - 12 - f.widthOfTextAtSize(clean(v), s), y: yy, size: s, font: f, color: C.dark });
    });
    y -= lines.length * 22 + 20;
    const optional = t.items.filter((i) => i.billing === 'optional');
    if (optional.length) {
      text('Optional services (not included above)', { f: font.sans_semibold, size: 9.5, after: 2 });
      table([{ w: CW * 0.62, head: 'Service' }, { w: CW * 0.18, head: 'Frequency' }, { w: CW * 0.2, head: 'Price', align: 'right' }], optional.map((i) => [i.name, FREQUENCIES[i.frequency] || '', money(i.amount ?? i.unitCents, { blank: 'On request' })]), { head: true });
    }
  }
  if (computed.length > 1) {
    need(30);
    text(`Combined: ${money(grandMonthly)} per month while all programs are active · ${money(grandTotal)} total contract value`, { f: font.sans_semibold, size: 10, color: C.dark });
  }
  if (data.paymentTerms) { text('Payment terms', { f: font.sans_semibold, size: 9.5, after: 2 }); paragraphs(data.paymentTerms, { size: 9.5, color: C.muted }); }
  if (business.paymentInstructions) { text('Payment instructions', { f: font.sans_semibold, size: 9.5, after: 2 }); paragraphs(business.paymentInstructions, { size: 9.5, color: C.muted }); }

  // ---------------- 7. duration ----------------
  section('Agreement Duration');
  table([{ w: CW * 0.46, head: 'Program' }, { w: CW * 0.2, head: 'Starts' }, { w: CW * 0.2, head: 'Ends' }, { w: CW * 0.14, head: 'Months', align: 'right' }],
    computed.map(({ p, t }) => [p.name, fmtDate(p.startDate) || 'To be confirmed', fmtDate(p.endDate) || 'To be confirmed', t.months ? String(t.months) : '—']));

  // ---------------- 8. terms ----------------
  section('Terms and Conditions');
  for (const { p } of computed) {
    const h = p.handyman;
    if (!h || (p.kind !== 'retainer' && p.kind !== 'hourly')) continue;
    const rows = [
      ['Included labor hours', h.includedHours != null ? `${qtyText(h.includedHours)} hours per month` : ''],
      ['Scheduled visits', h.visitFrequency], ['Additional hourly labor', Number.isInteger(h.hourlyCents) ? `${money(h.hourlyCents)} per hour` : ''],
      ['Materials', h.materialPolicy], ['Emergency or unscheduled service', h.emergencyPolicy], ['Third-party vendor charges', h.thirdPartyPolicy], ['Cancellation', h.cancellation],
    ].filter(([, v]) => v);
    if (rows.length) {
      text(`${p.name}: program terms`, { f: font.sans_semibold, size: 10, after: 2 });
      table([{ w: CW * 0.34, head: 'Term' }, { w: CW * 0.66, head: 'Detail' }], rows, { head: false });
    }
  }
  for (const [k, v] of [['Weather and scheduling', data.weather], ['Scope exclusions', data.exclusions], ['General terms', data.terms]]) {
    if (!v) continue;
    text(k, { f: font.sans_semibold, size: 10, after: 3 });
    paragraphs(v, { size: 9.5, color: C.muted });
  }

  // ---------------- 9. acceptance ----------------
  need(290);
  section('Acceptance and Signature');
  text('By signing below, the customer accepts this proposal and agrees to the scope, pricing and terms described above for the agreement period shown.', { size: 10, after: 14 });
  need(170);
  const colX = [M, M + CW / 2 + 12];
  const sigTop = y;
  const field = (x, yy, labelText, anchorText, value) => {
    page.drawLine({ start: { x, y: yy }, end: { x: x + CW / 2 - 24, y: yy }, thickness: 0.6, color: C.ink });
    label(labelText, x, yy - 11, C.muted);
    if (anchorText) page.drawText(anchorText, { x: x + 2, y: yy + 4, size: 1, font: font.sans, color: C.white }); // DocuSign anchor, invisible
    if (value) page.drawText(clean(value), { x: x + 2, y: yy + 5, size: 10, font: font.sans, color: C.ink });
  };
  label(`Customer: ${data.company?.name || r.name || ''}`, colX[0], sigTop - 6, C.gold);
  label(`${business.name}`, colX[1], sigTop - 6, C.gold);
  field(colX[0], sigTop - 50, 'Signature', '\\sn1\\');
  field(colX[0], sigTop - 86, 'Printed name', '\\fn1\\');
  field(colX[0], sigTop - 122, 'Title', '\\ti1\\');
  field(colX[0], sigTop - 158, 'Date', '\\ds1\\');
  field(colX[1], sigTop - 50, 'Signature', null);
  field(colX[1], sigTop - 86, 'Printed name', null, business.owner);
  field(colX[1], sigTop - 122, 'Title', null, 'Owner');
  field(colX[1], sigTop - 158, 'Date', null);
  y = sigTop - 180;
  if (version.dataHash) text(`Agreement version ${version.n} · reference ${version.dataHash.slice(0, 16)}`, { size: 7, color: C.muted, after: 0 });

  // ---------------- footers ----------------
  const foot = [business.name, business.phone, business.email, business.website?.replace(/^https?:\/\//, '')].filter(Boolean).join('  ·  ');
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.4, color: C.line });
    pg.drawText(clean(foot), { x: M, y: 28, size: 7.5, font: font.sans, color: C.muted });
    const n = `Page ${i + 1} of ${pages.length}`;
    if (!draft) pg.drawText(n, { x: W - M - font.sans.widthOfTextAtSize(n, 7.5), y: 28, size: 7.5, font: font.sans, color: C.muted });
    else pg.drawText(n, { x: W - M - font.sans.widthOfTextAtSize(n, 7.5) - 150, y: 28, size: 7.5, font: font.sans, color: C.muted });
  });
  return doc.save();
}

// ---------------------------------------------------------------- simple quote
// One page, always: header, executive summary, then dates, visit frequency,
// scope of work and the per-visit price. No contract value, terms or
// signature block. If the text runs long, the type steps down until it fits.
export async function renderSimpleQuotePdf({ proposal, version, business, draft = false }) {
  for (const [scale, short] of [[1, false], [0.93, false], [0.86, false], [0.8, false], [0.74, false], [0.68, false], [0.68, true]]) {
    const r = await layoutSimple({ proposal, version, business, draft, scale, short });
    if (r.fits || short) return r.doc.save();
  }
}

async function layoutSimple({ proposal, version, business, draft, scale: k, short }) {
  const data = version.data;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = {};
  for (const f of ['serif', 'serif_semibold', 'serif_italic', 'sans', 'sans_semibold', 'script']) font[f] = await doc.embedFont(Buffer.from(F[f], 'base64'), { subset: true });
  const who = data.company?.name || data.recipient?.name || '';
  doc.setTitle(`${data.title} — ${proposal.number}`);
  doc.setAuthor(business.name);
  doc.setCreator(`${business.name} quotes`);
  doc.setSubject(`Quote ${proposal.number} for ${who}`);
  const page = doc.addPage([W, H]);
  const BOTTOM = 66;
  let fits = true;
  const wrap = (t, f, size, width) => wrapLines(t, f, size, width);
  const label = (t, x, yy, color = C.gold, size = 7) => page.drawText(clean(t).toUpperCase(), { x, y: yy, size, font: font.sans_semibold, color, characterSpacing: 1 });
  let y;
  const text = (t, { f = font.sans, size = 10, color = C.ink, x = M, width = CW, lead = 1.42, after = 4 } = {}) => {
    size *= k;
    for (const l of wrap(t, f, size, width)) {
      if (y - size < BOTTOM) { fits = false; return; }
      page.drawText(l, { x, y: y - size, size, font: f, color });
      y -= size * lead;
    }
    y -= after * k;
  };
  const heading = (t) => {
    y -= 10 * k;
    page.drawText(clean(t), { x: M, y: y - 14 * k, size: 14 * k, font: font.serif_semibold, color: C.dark });
    y -= 20 * k;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: C.gold });
    y -= 9 * k;
  };

  // header band
  const HB = 112;
  page.drawRectangle({ x: 0, y: H - HB, width: W, height: HB, color: C.dark });
  page.drawText('Curb Appeal', { x: M, y: H - 64, size: 32, font: font.script, color: C.cream, rotate: degrees(3) });
  label('Franklin · Brentwood · Nashville', M + 4, H - 84, rgb(0.85, 0.76, 0.57));
  const info = [`Quote ${proposal.number}`, `Prepared ${fmtDate((version.lockedAt || version.createdAt || '').slice(0, 10))}`, data.validUntil ? `Valid until ${fmtDate(data.validUntil)}` : ''].filter(Boolean);
  info.forEach((t, i) => page.drawText(clean(t), { x: W - M - font.sans.widthOfTextAtSize(clean(t), 9), y: H - 50 - i * 14, size: 9, font: i ? font.sans : font.sans_semibold, color: i ? rgb(0.76, 0.81, 0.77) : C.cream }));

  y = H - HB - 26;
  text(data.title || 'Service Quote', { f: font.serif_semibold, size: 22, color: C.dark, lead: 1.15, after: 3 });
  const prop = data.property || {};
  const addr = [prop.address, [prop.city, prop.state].filter(Boolean).join(', ') + (prop.zip ? ` ${prop.zip}` : '')].map((x) => (x || '').trim()).filter(Boolean).join(', ');
  text([`Prepared for ${who}`, addr].filter(Boolean).join(' · '), { f: font.serif_italic, size: 12, color: C.gold, after: 2 });

  if (String(data.intro || '').trim()) {
    heading('Executive Summary');
    for (const para of String(data.intro).split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)) text(para, { size: 10, after: 5 });
  }

  const programs = simpleQuote(data);
  for (const g of programs) {
    heading(programs.length > 1 ? g.name || 'Service' : 'Your Service');
    if (g.description && !short) text(g.description, { size: 9.5, color: C.muted, after: 6 });
    // three tiles: starts, ends, frequency
    const gap = 10;
    const tw = (CW - gap * 2) / 3;
    const tiles = [['Service starts', fmtDate(g.startDate) || 'To be scheduled'], ['Service ends', fmtDate(g.endDate) || 'To be scheduled'], ['Visit frequency', g.frequency || 'As scheduled']];
    const vs = 12 * k;
    const lines = tiles.map(([, v]) => wrap(v, font.serif_semibold, vs, tw - 20));
    const th = 22 * k + Math.max(...lines.map((l) => l.length)) * vs * 1.25 + 8 * k;
    if (y - th < BOTTOM) fits = false;
    tiles.forEach(([l], i) => {
      const x = M + i * (tw + gap);
      page.drawRectangle({ x, y: y - th, width: tw, height: th, color: C.cream });
      label(l, x + 10, y - 13 * k, C.gold, 6.5 * k + 0.5);
      lines[i].forEach((ln, j) => page.drawText(ln, { x: x + 10, y: y - 22 * k - vs - j * vs * 1.25, size: vs, font: font.serif_semibold, color: C.dark }));
    });
    y -= th + 12 * k;

    // scope of work
    label('Scope of work', M, y - 7 * k, C.gold, 7 * k + 0.5);
    y -= 15 * k;
    for (const it of g.scope) {
      if (y - 12 * k < BOTTOM) { fits = false; break; }
      page.drawCircle({ x: M + 3, y: y - 6 * k, size: 1.8, color: C.gold });
      const head = it.name + (it.frequency ? ` (${it.frequency})` : '');
      const body = !short && it.description ? `${head} — ${it.description}` : head;
      // bold name, regular description: wrap as one run, bold the leading name on the first line
      const size = 10 * k;
      const ls = wrap(body, font.sans_semibold, size, CW - 14);
      ls.forEach((l, j) => {
        if (y - size < BOTTOM) { fits = false; return; }
        if (j === 0 && l.startsWith(head)) {
          page.drawText(clean(head), { x: M + 12, y: y - size, size, font: font.sans_semibold, color: C.ink });
          const rest = l.slice(head.length);
          if (rest) page.drawText(rest, { x: M + 12 + font.sans_semibold.widthOfTextAtSize(clean(head), size), y: y - size, size, font: font.sans, color: C.muted });
        } else page.drawText(l, { x: M + 12, y: y - size, size, font: font.sans, color: C.muted });
        y -= size * 1.4;
      });
      y -= 2 * k;
    }
    y -= 6 * k;

    // price
    const rows = g.prices.length ? g.prices : [{ label: 'Per visit', detail: '', cents: null }];
    const rh = 26 * k;
    const bh = rows.length * rh + 12 * k + (g.taxNote ? 12 * k : 0);
    if (y - bh < BOTTOM) fits = false;
    page.drawRectangle({ x: M, y: y - bh, width: CW, height: bh, color: C.dark });
    rows.forEach((r, i) => {
      const yy = y - 6 * k - (i + 1) * rh + 8 * k;
      const big = i === 0;
      page.drawText(clean(r.label), { x: M + 14, y: yy, size: (big ? 12 : 10.5) * k, font: font.sans_semibold, color: C.cream });
      if (r.detail) page.drawText(clean(r.detail).slice(0, 80), { x: M + 14 + font.sans_semibold.widthOfTextAtSize(clean(r.label), (big ? 12 : 10.5) * k) + 8, y: yy, size: 9 * k, font: font.sans, color: rgb(0.76, 0.81, 0.77) });
      const v = money(r.cents, { blank: 'TBD' });
      const vsz = (big ? 22 : 15) * k;
      page.drawText(v, { x: W - M - 14 - font.serif_semibold.widthOfTextAtSize(v, vsz), y: yy - 2, size: vsz, font: font.serif_semibold, color: rgb(0.85, 0.76, 0.57) });
    });
    if (g.taxNote) page.drawText(clean(g.taxNote), { x: M + 14, y: y - bh + 8 * k, size: 8 * k, font: font.sans, color: rgb(0.76, 0.81, 0.77) });
    y -= bh + 8 * k;
  }

  // closing line
  y -= 6 * k;
  const reach = [business.phone && `call or text ${business.phone}`, business.email && `email ${business.email}`].filter(Boolean).join(', or ');
  text(`Ready to get started? ${reach ? `Just ${reach}.` : 'Just reply to this quote.'}${business.owner ? ` Thank you, ${business.owner}` : ''}`, { f: font.serif_italic, size: 11, color: C.dark, after: 0 });

  // footer
  const foot = [business.name, business.phone, business.email, business.website?.replace(/^https?:\/\//, '')].filter(Boolean).join('  ·  ');
  page.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.4, color: C.line });
  page.drawText(clean(foot), { x: M, y: 28, size: 7.5, font: font.sans, color: C.muted });
  if (draft) page.drawText('DRAFT', { x: W - M - font.sans_semibold.widthOfTextAtSize('DRAFT', 8), y: 28, size: 8, font: font.sans_semibold, color: C.gold });
  return { doc, fits };
}

// ---------------------------------------------------------------- invoices
export async function renderInvoicePdf({ invoice, business, billTo, agreement, proposalNumber }) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = {};
  for (const k of ['serif', 'serif_semibold', 'serif_italic', 'sans', 'sans_semibold', 'script']) font[k] = await doc.embedFont(Buffer.from(F[k], 'base64'), { subset: true });
  doc.setTitle(`Invoice ${invoice.number}`);
  doc.setAuthor(business.name);
  const page = doc.addPage([W, H]);
  const text = (t, x, y, { f = font.sans, size = 10, color = C.ink, right = false } = {}) => {
    const s = clean(t);
    page.drawText(s, { x: right ? x - f.widthOfTextAtSize(s, size) : x, y, size, font: f, color });
  };
  const label = (t, x, y, right = false) => text(String(t).toUpperCase(), x, y, { f: font.sans_semibold, size: 7, color: C.gold, right });

  page.drawRectangle({ x: 0, y: H - 130, width: W, height: 130, color: C.dark });
  page.drawText('Curb Appeal', { x: M, y: H - 80, size: 34, font: font.script, color: C.cream, rotate: degrees(3) });
  text('FRANKLIN · BRENTWOOD · NASHVILLE', M + 4, H - 100, { f: font.sans_semibold, size: 7, color: rgb(0.85, 0.76, 0.57) });
  text('INVOICE', W - M, H - 66, { f: font.sans_semibold, size: 11, color: C.cream, right: true });
  text(invoice.number, W - M, H - 84, { f: font.serif_semibold, size: 18, color: C.cream, right: true });

  let y = H - 170;
  label('Bill to', M, y);
  label('Invoice date', W - M, y, true);
  text(fmtDate(invoice.issueDate), W - M, y - 15, { right: true });
  label('Due', W - M, y - 38, true);
  text(fmtDate(invoice.dueDate), W - M, y - 53, { right: true });
  y -= 15;
  for (const l of [billTo.name, billTo.attn && `Attn: ${billTo.attn}`, ...(billTo.address || []), billTo.email].filter(Boolean)) { text(l, M, y, { size: 10.5 }); y -= 14; }
  y -= 8;
  if (agreement) {
    label('Agreement', M, y);
    y -= 14;
    text(`${agreement.name}${proposalNumber ? ` (${proposalNumber})` : ''}`, M, y, { size: 10 });
    y -= 13;
    if (agreement.startDate) { text(`Term ${fmtDate(agreement.startDate)} – ${fmtDate(agreement.endDate)}`, M, y, { size: 9, color: C.muted }); y -= 13; }
  }
  y -= 16;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: C.ink });
  label('Description', M + 4, y - 13);
  label('Amount', W - M - 4, y - 13, true);
  y -= 20;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: C.line });
  for (const l of invoice.lines) {
    y -= 18;
    text(l.description, M + 4, y, { size: 10.5 });
    text(money(l.cents), W - M - 4, y, { size: 10.5, right: true });
    y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: C.line });
  }
  y -= 10;
  page.drawRectangle({ x: W - M - 230, y: y - 34, width: 230, height: 34, color: C.cream });
  text('Total due', W - M - 218, y - 22, { f: font.sans_semibold, size: 10.5 });
  text(invoice.status === 'paid' ? money(0) : money(invoice.totalCents), W - M - 12, y - 23, { f: font.serif_semibold, size: 16, color: C.dark, right: true });
  if (invoice.status === 'paid') text(`Paid ${fmtDate(invoice.paidAt)} · ${money(invoice.totalCents)} received`, W - M - 12, y - 48, { size: 9, color: C.green, right: true });
  y -= 70;
  if (invoice.notes) { label('Notes', M, y); y -= 14; for (const l of wrapLines(invoice.notes, font.sans, 10, CW)) { text(l, M, y, { size: 10, color: C.muted }); y -= 14; } y -= 6; }
  if (business.paymentInstructions && invoice.status !== 'paid') { label('How to pay', M, y); y -= 14; for (const l of wrapLines(business.paymentInstructions, font.sans, 10, CW)) { text(l, M, y, { size: 10, color: C.muted }); y -= 14; } }
  if (invoice.status === 'paid' || invoice.status === 'void') {
    const stamp = invoice.status === 'paid' ? 'PAID' : 'VOID';
    page.drawText(stamp, { x: W - M - 170, y: H - 330, size: 46, font: font.sans_semibold, color: invoice.status === 'paid' ? rgb(0.25, 0.48, 0.31) : rgb(0.61, 0.2, 0.13), opacity: 0.18, rotate: degrees(-14) });
  }
  if (invoice.status === 'draft') text('DRAFT — NOT YET ISSUED', W - M, 52, { f: font.sans_semibold, size: 8, color: C.gold, right: true });
  page.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.4, color: C.line });
  text([business.name, business.phone, business.email, business.website?.replace(/^https?:\/\//, ''), business.address].filter(Boolean).join('  ·  '), M, 28, { size: 7.5, color: C.muted });
  text('Thank you for your business.', W - M, 28, { f: font.serif_italic, size: 9, color: C.gold, right: true });
  return doc.save();
}

function wrapLines(t, f, size, width) {
  const out = [];
  for (const para of clean(t).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const tt = line ? `${line} ${w}` : w;
      if (f.widthOfTextAtSize(tt, size) <= width) line = tt;
      else { if (line) out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}
