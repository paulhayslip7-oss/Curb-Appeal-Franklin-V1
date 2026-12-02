// Printed marketing collateral, built on demand as print-ready PDFs:
//   flyer          half-letter 5.5 x 8.5 in
//   door-hanger    4.25 x 11 in, front and back (standard 1.25 in hole at top)
//   business-card  3.5 x 2 in, front and back
//
// format "shop": trim size plus 0.125 in bleed on every side (TrimBox/BleedBox
//   set), for a print shop. format "sheet": US Letter for printing at home,
//   with cut marks (flyer 2-up; cards 10-up on Avery 8371/28371-style stock).
//
// Copy uses only facts from the website. Campaign "franklin" speaks as a
// Franklin neighbor; "brentwood" and "general" are for everyone else.

import { PDFDocument, rgb, degrees, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, moveTo, appendBezierCurve, closePath } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import * as F from './fonts.js';
import * as ART from './marketing-art.js';

const IN = 72;
const BLEED = 0.125 * IN;
const C = {
  dark: rgb(0.055, 0.133, 0.086), green: rgb(0.11, 0.26, 0.16), mid: rgb(0.25, 0.48, 0.31), sage: rgb(0.89, 0.92, 0.86),
  cream: rgb(0.965, 0.953, 0.925), paper: rgb(0.99, 0.985, 0.97), gold: rgb(0.5, 0.39, 0.19), goldLight: rgb(0.86, 0.77, 0.58),
  ink: rgb(0.078, 0.11, 0.09), muted: rgb(0.36, 0.4, 0.37), white: rgb(1, 1, 1), line: rgb(0.85, 0.83, 0.77),
};

export const CAMPAIGNS = {
  franklin: {
    label: 'Franklin neighbors',
    eyebrow: 'From one Franklin neighbor to another',
    headline: 'Hi, neighbor!',
    intro: "I'm Paul Hayslip. I grew up right here in Franklin and still call it home. Curb Appeal Franklin looks after lawns and landscapes all year, so your yard is one less thing to think about.",
    sign: 'Paul Hayslip, your Franklin neighbor',
    art: 'franklinStreet', photo: true,
  },
  brentwood: {
    label: 'Brentwood',
    eyebrow: 'Lawn care from just down the road',
    headline: 'Hello, Brentwood!',
    intro: "I'm Paul Hayslip, a Franklin native and owner of Curb Appeal Franklin. We keep Brentwood lawns and landscapes sharp in every season, with one point of contact and one predictable monthly price.",
    sign: 'Paul Hayslip, owner',
    art: 'brentwoodHome', photo: true,
  },
  general: {
    label: 'General',
    eyebrow: 'Franklin · Brentwood · Nashville',
    headline: 'Lawns and landscapes, always looked after.',
    intro: 'Year-round lawn and landscape maintenance for homes and businesses. One trusted partner, one predictable monthly price, and communication you never have to chase.',
    sign: 'Paul Hayslip, owner',
    art: 'nashvillePark', photo: false,
  },
};

const PERKS = [
  ['Text Paul directly', 'one point of contact, always'],
  ['A photo report after every visit', 'see exactly what was done'],
  ['One predictable monthly price', 'set once, for the whole year'],
  ['Every season handled', 'no big cleanup bills, ever'],
];
const SERVICES = ['Lawn mowing', 'Bed maintenance', 'Hedge & shrub trimming', 'Mulch', 'Aeration & overseeding', 'Leaf removal', 'Seasonal cleanups'];
const SEASONS = [
  ['Spring', 'Mar–May', 'Cleanup, fresh mulch and crisp edges as mowing begins.'],
  ['Summer', 'Jun–Aug', 'Heat-conscious mowing and clean, weed-free beds.'],
  ['Fall', 'Sep–Nov', 'Aeration, overseeding and leaf removal.'],
  ['Winter', 'Dec–Feb', 'Debris cleanup, dormant pruning and spring planning.'],
];

export const ITEMS = {
  flyer: { label: 'Half-page flyer', size: '5.5 × 8.5 in', formats: ['shop', 'sheet'] },
  'door-hanger': { label: 'Door hanger', size: '4.25 × 11 in, 2-sided', formats: ['shop'] },
  'business-card': { label: 'Business cards', size: '3.5 × 2 in, 2-sided', formats: ['shop', 'sheet'] },
};

const clean = (s) => String(s ?? '').replace(/[^\x20-\x7E -ÿ–—‘’“”•…·×]/g, '').trim();
const host = (url) => String(url || 'https://curbappealfranklin.com').replace(/^https?:\/\//, '').replace(/\/$/, '');

async function setup(title, business) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = {};
  for (const k of ['serif', 'serif_semibold', 'serif_italic', 'sans', 'sans_semibold', 'script']) font[k] = await doc.embedFont(Buffer.from(F[k], 'base64'), { subset: true });
  const img = {};
  const image = async (k) => (img[k] ??= await doc.embedJpg(Buffer.from(ART[k], 'base64')));
  doc.setTitle(title);
  doc.setAuthor(clean(business.owner || 'Curb Appeal Franklin'));
  doc.setCreator('Curb Appeal Franklin marketing');
  return { doc, font, image };
}

/** Drawing helpers bound to one page and an origin (the trim's lower-left corner). */
function pen(page, font, ox, oy) {
  const t = (s, x, y, { f = font.sans, size = 10, color = C.ink, align = 'left', spacing = 0, rotate } = {}) => {
    s = clean(s);
    let w = f.widthOfTextAtSize(s, size) + spacing * Math.max(0, s.length - 1);
    let sx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    if (!spacing) return page.drawText(s, { x: ox + sx, y: oy + y, size, font: f, color, rotate });
    for (const ch of s) { page.drawText(ch, { x: ox + sx, y: oy + y, size, font: f, color }); sx += f.widthOfTextAtSize(ch, size) + spacing; }
    return w;
  };
  const wrap = (s, f, size, width) => {
    const out = [];
    let line = '';
    for (const word of clean(s).split(/\s+/)) {
      const tt = line ? `${line} ${word}` : word;
      if (f.widthOfTextAtSize(tt, size) <= width) line = tt; else { out.push(line); line = word; }
    }
    if (line) out.push(line);
    return out;
  };
  const para = (s, x, y, width, { f = font.sans, size = 10, lead = size * 1.42, color = C.ink, align = 'left' } = {}) => {
    for (const l of wrap(s, f, size, width)) { t(l, align === 'center' ? x + width / 2 : x, y, { f, size, color, align }); y -= lead; }
    return y;
  };
  const rect = (x, y, w, h, color, extra = {}) => page.drawRectangle({ x: ox + x, y: oy + y, width: w, height: h, color, ...extra });
  const clipRect = (x, y, w, h, fn) => { page.pushOperators(pushGraphicsState(), rectangle(ox + x, oy + y, w, h), clip(), endPath()); fn(); page.pushOperators(popGraphicsState()); };
  const clipCircle = (cx, cy, r, fn) => {
    const k = 0.5523 * r; const X = ox + cx; const Y = oy + cy;
    page.pushOperators(pushGraphicsState(), moveTo(X + r, Y), appendBezierCurve(X + r, Y + k, X + k, Y + r, X, Y + r), appendBezierCurve(X - k, Y + r, X - r, Y + k, X - r, Y),
      appendBezierCurve(X - r, Y - k, X - k, Y - r, X, Y - r), appendBezierCurve(X + k, Y - r, X + r, Y - k, X + r, Y), closePath(), clip(), endPath());
    fn();
    page.pushOperators(popGraphicsState());
  };
  // Draw an image to cover the box (like CSS object-fit: cover), anchored by fx/fy.
  const cover = (im, x, y, w, h, fx = 0.5, fy = 0.5) => {
    const s = Math.max(w / im.width, h / im.height);
    const iw = im.width * s; const ih = im.height * s;
    clipRect(x, y, w, h, () => page.drawImage(im, { x: ox + x - (iw - w) * fx, y: oy + y - (ih - h) * fy, width: iw, height: ih }));
  };
  const check = (x, y, r = 6, bg = C.green, fg = C.cream) => {
    page.drawCircle({ x: ox + x, y: oy + y, size: r, color: bg });
    page.drawLine({ start: { x: ox + x - r * 0.45, y: oy + y }, end: { x: ox + x - r * 0.1, y: oy + y - r * 0.38 }, thickness: r * 0.28, color: fg });
    page.drawLine({ start: { x: ox + x - r * 0.1, y: oy + y - r * 0.38 }, end: { x: ox + x + r * 0.5, y: oy + y + r * 0.38 }, thickness: r * 0.28, color: fg });
  };
  // "Curb Appeal" script logo with the Franklin · Brentwood · Nashville line.
  const logo = (x, y, size, { color = C.green, sub = C.gold, align = 'left' } = {}) => {
    const w = font.script.widthOfTextAtSize('Curb Appeal', size);
    const lx = align === 'center' ? x - w / 2 : x;
    page.drawText('Curb Appeal', { x: ox + lx, y: oy + y, size, font: font.script, color, rotate: degrees(3) });
    const subSize = size * 0.2;
    const label = 'FRANKLIN · BRENTWOOD · NASHVILLE';
    const sw = font.sans_semibold.widthOfTextAtSize(label, subSize) + subSize * 0.18 * (label.length - 1);
    t(label, align === 'center' ? x - sw / 2 : lx + size * 0.08, y - size * 0.52, { f: font.sans_semibold, size: subSize, color: sub, spacing: subSize * 0.18 });
    return w;
  };
  return { t, wrap, para, rect, clipRect, clipCircle, cover, check, logo, page };
}

async function qr(page, url, x, y, size, { dark = C.dark, light = C.cream } = {}) {
  const q = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const n = q.modules.size; const quiet = 2; const cell = size / (n + quiet * 2);
  page.drawRectangle({ x, y, width: size, height: size, color: light });
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (q.modules.get(r, c)) page.drawRectangle({ x: x + (c + quiet) * cell, y: y + size - (r + quiet + 1) * cell, width: cell + 0.05, height: cell + 0.05, color: dark });
    }
  }
}

const qrUrl = (business, item, campaign) => `${String(business.website || 'https://curbappealfranklin.com').replace(/\/$/, '')}/get-started.html?src=${item}-${campaign}`;

// Page for a design: with bleed for "shop" (and trim/bleed boxes), plain otherwise.
function addDesignPage(doc, w, h, bleed) {
  const page = doc.addPage([w + 2 * bleed, h + 2 * bleed]);
  if (bleed) {
    page.setBleedBox(0, 0, w + 2 * bleed, h + 2 * bleed);
    page.setTrimBox(bleed, bleed, w, h);
  }
  return page;
}

function cutMarks(page, x, y, w, h, len = 12, gap = 4) {
  const ln = (x1, y1, x2, y2) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.4, color: rgb(0.4, 0.4, 0.4) });
  for (const [cx, sx] of [[x, -1], [x + w, 1]]) for (const [cy, sy] of [[y, -1], [y + h, 1]]) {
    ln(cx + sx * gap, cy, cx + sx * (gap + len), cy);
    ln(cx, cy + sy * gap, cx, cy + sy * (gap + len));
  }
}

// ---------------------------------------------------------------- flyer
const FW = 5.5 * IN; const FH = 8.5 * IN;

async function drawFlyer(ctx, page, ox, oy, b, { campaign, offer, business }) {
  const { font, image } = ctx;
  const cp = CAMPAIGNS[campaign];
  const p = pen(page, font, ox, oy);
  const phone = clean(business.phone || '(615) 945-1614');
  // background (bleeds)
  p.rect(-b, -b, FW + 2 * b, FH + 2 * b, C.paper);
  // art band
  const artH = 215;
  p.cover(await image(cp.art), -b, FH - artH, FW + 2 * b, artH + b, 0.5, 0.78);
  // logo plate overlapping the art
  p.rect(18, FH - artH - 26, 176, 56, C.paper);
  p.logo(30, FH - artH + 6, 27);
  if (offer) {
    const ow = Math.min(FW - 230, font.sans_semibold.widthOfTextAtSize(clean(offer), 9.5) + 26);
    p.rect(FW - ow - 18, FH - artH - 14, ow, 28, C.gold);
    p.t(offer, FW - 18 - ow / 2, FH - artH - 3, { f: font.sans_semibold, size: 9.5, color: C.white, align: 'center' });
  }
  // copy
  let y = FH - artH - 50;
  p.t(cp.eyebrow.toUpperCase(), 30, y, { f: font.sans_semibold, size: 7.2, color: C.gold, spacing: 1.1 });
  y -= 30;
  const hl = p.wrap(cp.headline, font.serif_semibold, 28, FW - 60);
  for (const l of hl) { p.t(l, 30, y, { f: font.serif_semibold, size: 28, color: C.dark }); y -= 29; }
  y -= 2;
  const textW = cp.photo ? FW - 60 - 88 : FW - 60;
  const yIntro = y;
  y = p.para(cp.intro, 30, y, textW, { size: 9.4, color: C.ink, lead: 13 });
  if (cp.photo) {
    const r = 37;
    const cx = FW - 30 - r; const cy = yIntro - r + 8;
    page.drawCircle({ x: ox + cx, y: oy + cy, size: r + 3, color: C.goldLight });
    p.clipCircle(cx, cy, r, () => p.cover(ctx.family, cx - r, cy - r, 2 * r, 2 * r, 0.5, 0.3));
  }
  p.t(`— ${cp.sign}`, 30, y - 2, { f: font.serif_italic, size: 11, color: C.green });
  // perks (2 x 2) and services sit at fixed spots above the contact band
  const bandH = 104;
  y = bandH + 92;
  const colW = (FW - 60) / 2;
  PERKS.forEach(([a, sub], i) => {
    const cx = 30 + (i % 2) * colW; const cy = y - Math.floor(i / 2) * 30;
    p.check(cx + 6, cy + 3.5, 6.2);
    p.t(a, cx + 17, cy, { f: font.sans_semibold, size: 8.6, color: C.dark });
    p.t(sub, cx + 17, cy - 11, { size: 7.6, color: C.muted });
  });
  y = bandH + 44;
  // services strip
  p.rect(30, y, FW - 60, 0.6, C.line);
  y -= 14;
  const svc = SERVICES.join('  ·  ');
  const lines = p.wrap(svc, font.sans, 7.8, FW - 60);
  for (const l of lines) { p.t(l, FW / 2, y, { size: 7.8, color: C.green, align: 'center' }); y -= 11; }
  // CTA band (bleeds)
  p.rect(-b, -b, FW + 2 * b, bandH + b, C.dark);
  p.t('FREE ESTIMATE · NO PRESSURE', 30, bandH - 26, { f: font.sans_semibold, size: 7, color: C.goldLight, spacing: 1.1 });
  p.t(`Text Paul ${phone}`, 30, bandH - 52, { f: font.serif_semibold, size: 21, color: C.cream });
  p.t(host(business.website), 30, bandH - 72, { f: font.sans, size: 9.5, color: C.cream });
  p.t('Franklin · Brentwood · Nashville', 30, bandH - 86, { size: 7.6, color: C.goldLight });
  const qs = 74;
  await qr(page, qrUrl(business, 'flyer', campaign), ox + FW - 30 - qs, oy + bandH - 14 - qs, qs);
  p.t('Scan for a free estimate', FW - 30 - qs / 2, 11, { size: 6.4, color: C.goldLight, align: 'center' });
}


export async function renderFlyer({ campaign = 'franklin', format = 'shop', offer = '', business }) {
  const ctx = await setup(`Curb Appeal Franklin flyer (${CAMPAIGNS[campaign].label})`, business);
  ctx.family = await ctx.image('familyWide');
  if (format === 'sheet') {
    const page = ctx.doc.addPage([11 * IN, 8.5 * IN]);
    await drawFlyer(ctx, page, 0, 0, 0, { campaign, offer, business });
    await drawFlyer(ctx, page, FW, 0, 0, { campaign, offer, business });
    page.drawLine({ start: { x: FW, y: 0 }, end: { x: FW, y: 10 }, thickness: 0.4, color: rgb(0.5, 0.5, 0.5) });
    page.drawLine({ start: { x: FW, y: 8.5 * IN - 10 }, end: { x: FW, y: 8.5 * IN }, thickness: 0.4, color: rgb(0.5, 0.5, 0.5) });
  } else {
    const page = addDesignPage(ctx.doc, FW, FH, BLEED);
    await drawFlyer(ctx, page, BLEED, BLEED, BLEED, { campaign, offer, business });
  }
  return ctx.doc.save();
}

// ---------------------------------------------------------------- door hanger
const DW = 4.25 * IN; const DH = 11 * IN;
const HOLE_R = 0.625 * IN; const HOLE_CY = DH - 1.125 * IN;

async function drawHangerFront(ctx, page, ox, oy, b, { campaign, offer, business }) {
  const { font, image } = ctx;
  const cp = CAMPAIGNS[campaign];
  const p = pen(page, font, ox, oy);
  const phone = clean(business.phone || '(615) 945-1614');
  p.rect(-b, -b, DW + 2 * b, DH + 2 * b, C.paper);
  // top: dark band around the hole, logo under it
  const topH = 204;
  p.rect(-b, DH - topH, DW + 2 * b, topH + b, C.dark);
  p.logo(DW / 2, DH - 172, 29, { color: C.cream, sub: C.goldLight, align: 'center' });
  // art
  const artH = 176;
  p.cover(await image(cp.art), -b, DH - topH - artH, DW + 2 * b, artH, 0.5, 0.7);
  let y = DH - topH - artH - 34;
  if (offer) {
    p.rect(22, DH - topH - artH - 13, DW - 44, 26, C.gold);
    p.t(offer, DW / 2, DH - topH - artH - 4, { f: font.sans_semibold, size: 9.5, color: C.white, align: 'center' });
    y -= 22;
  }
  p.t(cp.eyebrow.toUpperCase(), DW / 2, y, { f: font.sans_semibold, size: 6.6, color: C.gold, spacing: 1, align: 'center' });
  y -= 30;
  for (const l of p.wrap(cp.headline, font.serif_semibold, 28, DW - 44)) { p.t(l, DW / 2, y, { f: font.serif_semibold, size: 28, color: C.dark, align: 'center' }); y -= 29; }
  y -= 2;
  y = p.para(cp.intro, 26, y, DW - 52, { size: 9.2, lead: 13, align: 'center' });
  y -= 10;
  y -= 2;
  PERKS.forEach(([a]) => { p.check(40, y + 3.4, 5.6); p.t(a, 52, y, { f: font.sans_semibold, size: 8.8, color: C.dark }); y -= 18; });
  // CTA (bleeds)
  const bandH = 150;
  p.rect(-b, -b, DW + 2 * b, bandH + b, C.dark);
  p.t('YOUR FREE ESTIMATE', DW / 2, bandH - 24, { f: font.sans_semibold, size: 6.8, color: C.goldLight, spacing: 1.1, align: 'center' });
  p.t(`Text Paul ${phone}`, DW / 2, bandH - 49, { f: font.serif_semibold, size: 19, color: C.cream, align: 'center' });
  const qs = 66;
  await qr(page, qrUrl(business, 'door-hanger', campaign), ox + 28, oy + 18, qs);
  p.t('Scan to request', 28 + qs + 12, 62, { f: font.sans_semibold, size: 8.4, color: C.cream });
  p.t('your free estimate', 28 + qs + 12, 50, { f: font.sans_semibold, size: 8.4, color: C.cream });
  p.t(host(business.website), 28 + qs + 12, 32, { size: 8, color: C.goldLight });
}

async function drawHangerBack(ctx, page, ox, oy, b, { campaign, business }) {
  const { font } = ctx;
  const cp = CAMPAIGNS[campaign];
  const p = pen(page, font, ox, oy);
  const phone = clean(business.phone || '(615) 945-1614');
  p.rect(-b, -b, DW + 2 * b, DH + 2 * b, C.cream);
  // keep the hole area clear; small script under it
  p.t('Curb Appeal', DW / 2, HOLE_CY - HOLE_R - 30, { f: font.script, size: 19, color: C.green, align: 'center' });
  let y = HOLE_CY - HOLE_R - 66;
  p.t('YOUR YARD, ALL YEAR', DW / 2, y, { f: font.sans_semibold, size: 6.8, color: C.gold, spacing: 1.1, align: 'center' });
  y -= 26;
  p.t('Every season, handled.', DW / 2, y, { f: font.serif_semibold, size: 21, color: C.dark, align: 'center' });
  y -= 22;
  for (const [name, months, what] of SEASONS) {
    p.rect(22, y - 40, DW - 44, 46, C.paper, { borderColor: C.line, borderWidth: 0.6 });
    p.t(name, 34, y - 12, { f: font.serif_semibold, size: 13, color: C.green });
    p.t(months.toUpperCase(), DW - 34, y - 11, { f: font.sans_semibold, size: 6.4, color: C.gold, align: 'right', spacing: 0.8 });
    p.para(what, 34, y - 27, DW - 68, { size: 8.2, lead: 10.5, color: C.ink });
    y -= 54;
  }
  y -= 8;
  p.t('Book one service or the whole year:', DW / 2, y, { f: font.sans_semibold, size: 8.2, color: C.dark, align: 'center' });
  y -= 14;
  for (const l of p.wrap(SERVICES.join(' · '), font.sans, 7.8, DW - 48)) { p.t(l, DW / 2, y, { size: 7.8, color: C.muted, align: 'center' }); y -= 11; }
  // note from Paul
  y -= 16;
  const boxH = 128;
  p.rect(-b, y - boxH, DW + 2 * b, boxH, C.dark);
  if (cp.photo) {
    const r = 30; const cx = 22 + r; const cy = y - boxH / 2;
    page.drawCircle({ x: ox + cx, y: oy + cy, size: r + 2.5, color: C.goldLight });
    p.clipCircle(cx, cy, r, () => p.cover(ctx.family, cx - r, cy - r, 2 * r, 2 * r, 0.32, 0.35));
  }
  const tx = cp.photo ? 96 : 26; const tw = DW - tx - 22;
  const note = campaign === 'franklin'
    ? 'Franklin is home for my wife Britney, our Bernese Mountain Dog and me. I treat every yard on our streets like my own.'
    : 'Ten years in lawn care taught me what matters most: reliability, clear communication and promises kept.';
  let ny = y - 26;
  ny = p.para(note, tx, ny, tw, { f: font.serif_italic, size: 10.4, lead: 13.4, color: C.cream });
  p.t(`— ${cp.sign}`, tx, ny - 4, { f: font.sans_semibold, size: 7.6, color: C.goldLight });
  // contact
  const cy0 = (y - boxH) / 2 + 6;
  const qs = 72;
  await qr(page, qrUrl(business, 'door-hanger', campaign), ox + 26, oy + cy0 - qs / 2, qs, { light: C.cream });
  const cx0 = 26 + qs + 14;
  p.t('FREE ESTIMATE', cx0, cy0 + 22, { f: font.sans_semibold, size: 6.6, color: C.gold, spacing: 1 });
  p.t('Text or call', cx0, cy0 + 6, { f: font.serif_semibold, size: 13, color: C.dark });
  p.t(phone, cx0, cy0 - 10, { f: font.serif_semibold, size: 15, color: C.dark });
  p.t(host(business.website), cx0, cy0 - 26, { size: 8.4, color: C.green });
  p.t('Lawn care & landscape maintenance · Franklin, Brentwood & Nashville', DW / 2, 18, { size: 6.2, color: C.muted, align: 'center' });
}

export async function renderDoorHanger({ campaign = 'franklin', offer = '', business, guides = false }) {
  const ctx = await setup(`Curb Appeal Franklin door hanger (${CAMPAIGNS[campaign].label})`, business);
  ctx.family = await ctx.image('familyTall');
  const front = addDesignPage(ctx.doc, DW, DH, BLEED);
  await drawHangerFront(ctx, front, BLEED, BLEED, BLEED, { campaign, offer, business });
  const back = addDesignPage(ctx.doc, DW, DH, BLEED);
  await drawHangerBack(ctx, back, BLEED, BLEED, BLEED, { campaign, business });
  if (guides) {
    // Preview only: where the print shop's die cuts the hole and slit.
    for (const pg of [front, back]) {
      pg.drawCircle({ x: BLEED + DW / 2, y: BLEED + HOLE_CY, size: HOLE_R, borderColor: rgb(0.9, 0.2, 0.2), borderWidth: 0.8, borderDashArray: [3, 2] });
      pg.drawLine({ start: { x: BLEED + DW / 2 + HOLE_R, y: BLEED + HOLE_CY }, end: { x: BLEED + DW, y: BLEED + HOLE_CY + 30 }, thickness: 0.8, color: rgb(0.9, 0.2, 0.2), dashArray: [3, 2] });
    }
  }
  return ctx.doc.save();
}

// ---------------------------------------------------------------- business cards
const CWD = 3.5 * IN; const CHT = 2 * IN;

function drawCardFront(ctx, page, ox, oy, b) {
  const p = pen(page, ctx.font, ox, oy);
  p.rect(-b, -b, CWD + 2 * b, CHT + 2 * b, C.dark);
  p.logo(CWD / 2, CHT / 2 - 2, 34, { color: C.cream, sub: C.goldLight, align: 'center' });
  p.rect(CWD / 2 - 14, 22, 28, 0.8, C.goldLight);
}

async function drawCardBack(ctx, page, ox, oy, b, { business }) {
  const { font } = ctx;
  const p = pen(page, font, ox, oy);
  p.rect(-b, -b, CWD + 2 * b, CHT + 2 * b, C.paper);
  p.rect(-b, -b, 9 + b, CHT + 2 * b, C.green);
  p.t(clean(business.owner || 'Paul Hayslip'), 24, CHT - 34, { f: font.serif_semibold, size: 16, color: C.dark });
  p.t('OWNER · CURB APPEAL FRANKLIN', 24, CHT - 47, { f: font.sans_semibold, size: 5.8, color: C.gold, spacing: 0.8 });
  const rows = [['Text / call', clean(business.phone || '(615) 945-1614')], ['Email', clean(business.email || '')], ['Web', host(business.website)]].filter((r) => r[1]);
  let y = CHT - 72;
  for (const [k, v] of rows) { p.t(k.toUpperCase(), 24, y, { f: font.sans_semibold, size: 5.4, color: C.muted, spacing: 0.6 }); p.t(v, 66, y, { size: 7.8, color: C.ink }); y -= 14; }
  p.t('Lawn care & landscape maintenance', 24, 16, { f: font.serif_italic, size: 8.4, color: C.green });
  const qs = 50;
  await qr(page, qrUrl(business, 'card', 'general'), ox + CWD - 12 - qs, oy + CHT - 14 - qs, qs, { light: C.paper });
  p.t('Free estimate', CWD - 12 - qs / 2, CHT - 14 - qs - 8, { size: 5.6, color: C.muted, align: 'center' });
}

export async function renderBusinessCards({ format = 'shop', business }) {
  const ctx = await setup('Curb Appeal Franklin business cards', business);
  if (format === 'sheet') {
    // 2 x 5 on Letter: 0.75 in side margins, 0.5 in top/bottom (Avery 8371 layout).
    const pos = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 2; c++) pos.push([0.75 * IN + c * CWD, 11 * IN - 0.5 * IN - (r + 1) * CHT, c]);
    const front = ctx.doc.addPage([8.5 * IN, 11 * IN]);
    for (const [x, y] of pos) { drawCardFront(ctx, front, x, y, 0); }
    cutMarks(front, 0.75 * IN, 0.5 * IN, 2 * CWD, 5 * CHT);
    const back = ctx.doc.addPage([8.5 * IN, 11 * IN]);
    // backs are mirrored left-right so they line up when printed double-sided
    for (const [x, y, c] of pos) await drawCardBack(ctx, back, c === 0 ? x + CWD : x - CWD, y, 0, { business });
    cutMarks(back, 0.75 * IN, 0.5 * IN, 2 * CWD, 5 * CHT);
  } else {
    const front = addDesignPage(ctx.doc, CWD, CHT, BLEED);
    drawCardFront(ctx, front, BLEED, BLEED, BLEED);
    const back = addDesignPage(ctx.doc, CWD, CHT, BLEED);
    await drawCardBack(ctx, back, BLEED, BLEED, BLEED, { business });
  }
  return ctx.doc.save();
}

export async function renderCollateral(item, opts) {
  if (opts.campaign && !CAMPAIGNS[opts.campaign]) throw Object.assign(new Error('Unknown campaign.'), { status: 400 });
  opts.offer = clean(opts.offer).slice(0, 48);
  if (item === 'flyer') return renderFlyer(opts);
  if (item === 'door-hanger') return renderDoorHanger(opts);
  if (item === 'business-card') return renderBusinessCards(opts);
  throw Object.assign(new Error('Unknown item.'), { status: 404 });
}
