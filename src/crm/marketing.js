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
import * as BRAND from './brand-art.js';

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
  'door-hanger': { label: 'Door hanger (missed them)', size: '4.25 × 11 in, 2-sided', formats: ['shop'] },
  'door-hanger-home': { label: 'Quote card (hand it over)', size: '4 × 9 in rack card, 2-sided', formats: ['shop'] },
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
  const brand = async (k) => (img[k] ??= await doc.embedPng(Buffer.from(BRAND[k], 'base64')));
  doc.setTitle(title);
  doc.setAuthor(clean(business.owner || 'Curb Appeal Franklin'));
  doc.setCreator('Curb Appeal Franklin marketing');
  return { doc, font, image, brand };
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
// A quote you leave on the door. Paul walks the yard, writes a price beside
// each service (Option A, booked one at a time) and a monthly price for the
// year-round plan (Option B), and hangs it. Blanks are left for the pen; pass
// `quote` to print the numbers instead (used for the filled-in preview).
const DW = 4.25 * IN; const DH = 11 * IN;
// The hand-it-over quote card is a 4 x 9 in rack card (what most shops stock).
const CW = 4 * IN; const CH = 9 * IN;
const HOLE_R = 0.625 * IN; const HOLE_CY = DH - 1.125 * IN;

const QUOTE_LINES = [
  ['Mowing, edging & blowing', 'weekly, Mar–Nov', 'visit'],
  ['Bed weeding & shrub trimming', 'monthly, or as needed', 'month'],
  ['Mulch, installed', 'twice a year, spring & fall', 'application'],
  ['Leaf cleanup', 'Oct–Dec', 'month'],
  ['Aeration & overseeding', 'every fall', 'year'],
];
const PLAN_POINTS = [
  'Everything in Option A, all year',
  'Materials included: mulch and seed',
  'Eyes on your property every week, all year',
  'Hard surfaces blown off and porch wiped down',
  'Storm cleanup',
  'Exterior faucets winterized',
  'A photo report and a text from Paul after every visit',
];

async function drawHangerFront(ctx, page, ox, oy, b, { business, quote, home }) {
  const { font } = ctx;
  const DW = home ? CW : 4.25 * IN; const DH = home ? CH : 11 * IN;
  const k = home ? 0.82 : 1; // vertical rhythm: the card is shorter
  const p = pen(page, font, ox, oy);
  const phone = clean(business.phone || '(615) 945-1614');
  const ink = rgb(0.12, 0.2, 0.52); // pen blue, for the filled-in preview
  const hand = (s, x, y, size = 12, align = 'left') => p.t(s, x, y, { f: font.serif_italic, size, color: ink, align });
  const blank = (x, y, w, color = C.ink) => page.drawLine({ start: { x: ox + x, y: oy + y - 2 }, end: { x: ox + x + w, y: oy + y - 2 }, thickness: 0.5, color });

  p.rect(-b, -b, DW + 2 * b, DH + 2 * b, C.paper);
  // top band with the logo. On the door hanger the logo sits below the
  // die-cut hole (hole bottom is 1.75 in from the top); the hand-it-over card
  // has no hole, so its band is short.
  const topH = home ? 88 : 210;
  p.rect(-b, DH - topH, DW + 2 * b, topH + b, C.dark);
  const lw = home ? 140 : 172; const logo = await ctx.brand('logoReversed');
  const lh = lw * logo.height / logo.width;
  page.drawImage(logo, { x: ox + (DW - lw) / 2, y: oy + (home ? DH - topH / 2 - lh / 2 : HOLE_CY - HOLE_R - 10 - lh), width: lw, height: lh });

  // heading and who/where
  let y = DH - topH - 32 * k;
  p.t(home ? 'Great to meet you.' : 'Sorry we missed you.', 22, y, { f: font.serif_semibold, size: home ? 19 : 21, color: C.dark });
  y -= 14;
  p.t(home ? 'Here is the quote we talked about. Take your time.' : 'Here is a quote for your yard. No need to be home.', 22, y, { size: 8.4, color: C.muted });
  y -= 24 * k;
  p.t('For', 22, y, { size: 8, color: C.muted }); blank(42, y, DW - 64);
  if (quote?.address) hand(quote.address, 46, y + 1, 11);
  y -= 20 * k;
  p.t('Date', 22, y, { size: 8, color: C.muted }); blank(46, y, 90);
  if (quote?.date) hand(quote.date, 50, y + 1, 11);
  p.t('Quoted by Paul Hayslip', DW - 22, y, { size: 8, color: C.muted, align: 'right' });

  // Option A
  y -= 30 * k;
  p.t('Option A', 22, y, { f: font.serif_semibold, size: 15, color: C.dark });
  p.t('One at a time · materials not incl.', DW - 22, y + 1, { size: 7.6, color: C.muted, align: 'right' });
  y -= 8;
  p.rect(22, y, DW - 44, 0.8, C.dark);
  const priceX = DW - 22 - 98;
  QUOTE_LINES.forEach(([name, when, per], i) => {
    y -= 22;
    p.t(name, 22, y + 3, { f: font.sans_semibold, size: 8.2, color: C.ink });
    p.t(when, 22, y - 7, { size: 6.8, color: C.muted });
    p.t('$', priceX, y, { size: 8.6, color: C.ink }); blank(priceX + 7, y, 42);
    p.t(`/ ${per}`, DW - 22, y, { size: 7, color: C.muted, align: 'right' });
    if (quote?.lines?.[i] != null) hand(String(quote.lines[i]), priceX + 28, y + 1, 12.5, 'center');
    if (i < QUOTE_LINES.length - 1) p.rect(22, y - 12, DW - 44, 0.4, C.line);
  });
  y -= 26;
  p.rect(22, y + 12, DW - 44, 0.8, C.dark);
  p.t('Booked separately, about', 22, y - 2, { f: font.sans_semibold, size: 8.4, color: C.dark });
  p.t('$', priceX, y - 2, { size: 8.6, color: C.ink }); blank(priceX + 7, y - 2, 42);
  p.t('/ year', DW - 22, y - 2, { size: 7, color: C.muted, align: 'right' });
  if (quote?.aYear) hand(quote.aYear, priceX + 28, y - 1, 12.5, 'center');

  // Option B: the one we want them to pick
  const bandH = home ? 56 : 64;
  const boxTop = y - 36 * k; const boxBot = bandH + 12;
  p.rect(14, boxBot, DW - 28, boxTop - boxBot, C.green);
  let by = boxTop - 26 * k;
  p.t('Option B', 28, by, { f: font.serif_semibold, size: 18, color: C.cream });
  p.t('YEAR-ROUND CARE', DW - 28, by + 2, { f: font.sans_semibold, size: 6.4, color: C.goldLight, spacing: 1, align: 'right' });
  by -= 20 * k;
  for (const pt of PLAN_POINTS) {
    const lines = p.wrap(pt, font.sans, 8.2, DW - 76);
    page.drawCircle({ x: ox + 32, y: oy + by + 2.7, size: 1.6, color: C.goldLight });
    for (const l of lines) { p.t(l, 40, by, { size: 8.2, color: C.cream }); by -= 11; }
    by -= home ? 2.5 : 3.5;
  }
  // price sits on the bottom of the box
  const py = boxBot + (home ? 32 : 36);
  p.rect(28, py + 30, DW - 56, 0.5, C.mid);
  p.t('$', 28, py, { f: font.serif_semibold, size: 20, color: C.cream });
  blank(44, py, 92, C.cream);
  if (quote?.monthly) p.t(quote.monthly, 90, py + 1, { f: font.serif_italic, size: 24, color: rgb(1, 1, 1), align: 'center' });
  p.t('/ month', 142, py, { size: 9.4, color: C.cream });
  p.t('12 months, equal payments', 28, py - 20, { size: 7.4, color: C.goldLight });
  const sv = DW - 28 - 108;
  p.t('Save $', sv, py - 20, { f: font.sans_semibold, size: 7.6, color: C.cream });
  const svx = sv + font.sans_semibold.widthOfTextAtSize('Save $', 7.6) + 2;
  blank(svx, py - 20, 40, C.cream);
  p.t('a year', DW - 28, py - 20, { f: font.sans_semibold, size: 7.6, color: C.cream, align: 'right' });
  if (quote?.save) p.t(quote.save, svx + 20, py - 19, { f: font.serif_italic, size: 12, color: rgb(1, 1, 1), align: 'center' });

  // the dog pops up over the top of the Option B box
  const dog = await ctx.brand('berner');
  const dgh = 38; const dgw = dgh * dog.width / dog.height;
  page.drawImage(dog, { x: ox + DW - 34 - dgw, y: oy + boxTop - dgh * 0.3, width: dgw, height: dgh });

  // accept
  p.t('To say yes, text "B" or "A" to', DW / 2, home ? 38 : 44, { size: 8, color: C.muted, align: 'center' });
  p.t(`Paul ${phone}`, DW / 2, home ? 19 : 24, { f: font.serif_semibold, size: home ? 16 : 17, color: C.dark, align: 'center' });
}

async function drawHangerBack(ctx, page, ox, oy, b, { campaign, business, home = false }) {
  const { font } = ctx;
  const DW = home ? CW : 4.25 * IN; const DH = home ? CH : 11 * IN;
  const cp = CAMPAIGNS[campaign];
  const p = pen(page, font, ox, oy);
  const phone = clean(business.phone || '(615) 945-1614');
  p.rect(-b, -b, DW + 2 * b, DH + 2 * b, C.cream);
  // door hanger: keep the hole clear, logo under it. Card: logo at the top.
  const lw = home ? 128 : 150; const logo = await ctx.brand('logoFull');
  const lh = lw * logo.height / logo.width;
  const logoY = home ? DH - 26 - lh : HOLE_CY - HOLE_R - 22 - lh;
  page.drawImage(logo, { x: ox + (DW - lw) / 2, y: oy + logoY, width: lw, height: lh });
  let y = logoY - (home ? 30 : 34);
  p.t('Why most neighbors pick B', 22, y, { f: font.serif_semibold, size: 17, color: C.dark });
  y -= 16;
  y = p.para('Option A gets the jobs done. Option B means someone is looking after the outside of your home every week, all year, for less than the jobs cost on their own.', 22, y, DW - 44, { size: 8.4, lead: 12, color: C.ink });
  y = p.para('Easter brunch, Fourth of July, Thanksgiving, family in town on short notice: the yard is already guest-ready, so you never have to think about it.', 22, y - 6, DW - 44, { size: 8.4, lead: 12, color: C.ink });
  y -= 20;
  const year = [
    ['Spring', 'Cleanup, fresh mulch, first mow and crisp edges.'],
    ['Summer', 'Weekly mowing, clean beds, shrubs kept in shape.'],
    ['Fall', 'Aeration and seed, fresh mulch, leaves cleared on schedule.'],
    ['Winter', 'Faucets winterized, storm cleanup, hard surfaces kept clean, eyes on the house.'],
  ];
  for (const [season, what] of year) {
    p.rect(22, y + 11, DW - 44, 0.4, C.line);
    p.t(season, 22, y - 3, { f: font.serif_semibold, size: 11, color: C.green });
    p.para(what, 80, y - 2, DW - 102, { size: 8.2, lead: 10, color: C.ink });
    y -= home ? 26 : 30;
  }
  p.rect(22, y + 11, DW - 44, 0.4, C.line);
  y -= 22;
  p.t('How it works', 22, y, { f: font.serif_semibold, size: 13, color: C.dark });
  y -= 18;
  const steps = ['Text Paul "A" or "B".', 'We lock in your price and your day of the week.', 'Your first visit and first bill both arrive March 1, right as the grass wakes up. Nothing is due before then.'];
  steps.forEach((s, i) => {
    p.t(`${i + 1}`, 26, y, { f: font.serif_semibold, size: 11, color: C.gold });
    y = p.para(s, 40, y, DW - 62, { size: 8.8, lead: 11, color: C.ink }) - 9;
  });
  // note from Paul
  y -= 14;
  const boxH = 92;
  p.rect(-b, y - boxH, DW + 2 * b, boxH, C.dark);
  if (cp.photo) {
    const r = 28; const cx = 22 + r; const cy = y - boxH / 2;
    page.drawCircle({ x: ox + cx, y: oy + cy, size: r + 2.5, color: C.goldLight });
    p.clipCircle(cx, cy, r, () => p.cover(ctx.family, cx - r, cy - r, 2 * r, 2 * r, 0.32, 0.35));
  }
  const tx = cp.photo ? 92 : 26; const tw = DW - tx - 22;
  const note = campaign === 'franklin'
    ? 'Franklin is home for my wife Britney, our Bernese Mountain Dog and me. I treat every yard on our streets like my own.'
    : 'Ten years in lawn care taught me what matters most: reliability, clear communication and promises kept.';
  let ny = y - 30;
  ny = p.para(note, tx, ny, tw, { f: font.serif_italic, size: 10.6, lead: 14, color: C.cream });
  p.t(`— ${cp.sign}`, tx, ny - 4, { f: font.sans_semibold, size: 7.6, color: C.goldLight });
  // contact
  const cy0 = (y - boxH) / 2 + 6;
  const qs = 66;
  await qr(page, qrUrl(business, 'door-hanger', campaign), ox + 24, oy + cy0 - qs / 2, qs, { light: C.cream });
  const cx0 = 24 + qs + 14;
  p.t('Questions first?', cx0, cy0 + 14, { f: font.serif_semibold, size: 12, color: C.dark });
  p.t(phone, cx0, cy0 - 3, { f: font.serif_semibold, size: 15, color: C.dark });
  p.t(host(business.website), cx0, cy0 - 18, { size: 8.2, color: C.green });
}

export async function renderDoorHanger({ campaign = 'franklin', business, guides = false, quote = null, home = false }) {
  const ctx = await setup(`Curb Appeal Franklin ${home ? 'quote card' : 'door hanger'} (${CAMPAIGNS[campaign].label})`, business);
  ctx.family = await ctx.image('familyTall');
  const [W, H] = home ? [CW, CH] : [DW, DH];
  const front = addDesignPage(ctx.doc, W, H, BLEED);
  await drawHangerFront(ctx, front, BLEED, BLEED, BLEED, { business, quote, home });
  const back = addDesignPage(ctx.doc, W, H, BLEED);
  await drawHangerBack(ctx, back, BLEED, BLEED, BLEED, { campaign, business, home });
  if (guides && !home) {
    // Preview only: the hole and slit the print shop die-cuts, shown as cut out.
    const gap = rgb(0.84, 0.84, 0.82);
    for (const pg of [front, back]) {
      const cx = BLEED + DW / 2; const cy = BLEED + HOLE_CY;
      pg.drawCircle({ x: cx, y: cy, size: HOLE_R, color: gap, borderColor: rgb(0.55, 0.55, 0.52), borderWidth: 0.6 });
      // slit from the hole up and out to the right edge
      const sx = cx + HOLE_R * Math.cos(Math.PI / 4); const sy = cy + HOLE_R * Math.sin(Math.PI / 4);
      pg.drawLine({ start: { x: sx, y: sy }, end: { x: BLEED + DW + BLEED, y: sy + (BLEED + DW - sx) }, thickness: 1.6, color: gap });
    }
  }
  return ctx.doc.save();
}

// ---------------------------------------------------------------- business cards
// Front: the logo, nothing else. Back: who, how to reach him, what he does.
// `style` picks one of the layouts below (4 is the default).
const CWD = 3.5 * IN; const CHT = 2 * IN;
const CARD_SERVICES = ['Lawn care', 'Mulch & shrubs', 'Aeration & seeding', 'Leaf removal'];
const CARD_SLOGAN = 'Reliable and dependable lawn care';
export const CARD_STYLES = {
  1: 'Cream front, two-column back',
  2: 'Green front, centered back',
  3: 'Cream front, green back',
  4: 'Cream front, services along the bottom',
};

async function drawCardFront(ctx, page, ox, oy, b, style = 4) {
  const p = pen(page, ctx.font, ox, oy);
  const dark = style === 2;
  p.rect(-b, -b, CWD + 2 * b, CHT + 2 * b, dark ? C.dark : C.cream);
  const logo = await ctx.brand(dark ? 'logoReversed' : 'logoFull');
  const w = 172; const h = w * logo.height / logo.width;
  page.drawImage(logo, { x: ox + (CWD - w) / 2, y: oy + (CHT - h) / 2 + 2, width: w, height: h });
}

async function drawCardBack(ctx, page, ox, oy, b, { business, style = 4 }) {
  const { font } = ctx;
  const p = pen(page, font, ox, oy);
  const name = clean(business.owner || 'Paul Hayslip');
  const phone = clean(business.phone || '(615) 945-1614');
  const email = clean(business.email || '');
  const web = host(business.website);

  if (style === 2) {
    // centered and stacked, one line of services
    p.rect(-b, -b, CWD + 2 * b, CHT + 2 * b, C.paper);
    p.t(name, CWD / 2, CHT - 40, { f: font.serif_semibold, size: 16, color: C.dark, align: 'center' });
    p.t('Owner', CWD / 2, CHT - 53, { size: 7.4, color: C.gold, align: 'center' });
    p.t(phone, CWD / 2, 70, { f: font.sans_semibold, size: 9.4, color: C.ink, align: 'center' });
    p.t([email, web].filter(Boolean).join('   ·   '), CWD / 2, 57, { size: 7, color: C.ink, align: 'center' });
    p.rect(CWD / 2 - 90, 40, 180, 0.5, C.line);
    p.t('Mowing · Beds & shrubs · Mulch · Leaves · Aeration', CWD / 2, 24, { size: 6.8, color: C.green, align: 'center' });
    return;
  }
  if (style === 3) {
    // dark back, services left, contact right
    p.rect(-b, -b, CWD + 2 * b, CHT + 2 * b, C.dark);
    p.t(name, 20, CHT - 34, { f: font.serif_semibold, size: 15, color: C.cream });
    p.t('Owner', 20, CHT - 47, { size: 7.4, color: C.goldLight });
    let y = 50;
    [[phone, font.sans_semibold, 9], [email, font.sans, 7.2], [web, font.sans, 7.2]].filter((r) => r[0]).forEach(([v, f, size]) => { p.t(v, 20, y, { f, size, color: C.cream }); y -= 13; });
    let sy = CHT - 34;
    for (const s of CARD_SERVICES) { p.t(s, CWD - 20, sy, { size: 7.4, color: C.cream, align: 'right' }); sy -= 12.5; }
    p.t('Year-round, one price.', CWD - 20, 24, { f: font.serif_italic, size: 8, color: C.goldLight, align: 'right' });
    return;
  }
  if (style === 4) {
    // contact on top, services in a band along the bottom
    p.rect(-b, -b, CWD + 2 * b, CHT + 2 * b, C.paper);
    p.t(name, 20, CHT - 34, { f: font.serif_semibold, size: 15, color: C.dark });
    p.t('Owner', 20, CHT - 47, { size: 7.4, color: C.gold });
    let y = CHT - 32;
    [[phone, font.sans_semibold, 9], [email, font.sans, 7.2], [web, font.sans, 7.2]].filter((r) => r[0]).forEach(([v, f, size]) => { p.t(v, CWD - 20, y, { f, size, color: C.ink, align: 'right' }); y -= 13; });
    p.t(CARD_SLOGAN, 20, 60, { f: font.sans_semibold, size: 8.2, color: C.green });
    // services: a 2 x 2 grid in a green band
    const bandH = 46;
    p.rect(-b, -b, CWD + 2 * b, bandH + b, C.green);
    // the dog pops up from behind the band, paws over its edge
    const dog = await ctx.brand('berner');
    const dh = 36; const dw = dh * dog.width / dog.height;
    page.drawImage(dog, { x: ox + CWD - 20 - dw, y: oy + bandH - dh * (20 / 180), width: dw, height: dh });
    const colX = [20, CWD / 2 + 8];
    CARD_SERVICES.forEach((sv, i) => {
      const x = colX[i % 2]; const y = i < 2 ? 27 : 12;
      page.drawCircle({ x: ox + x + 2, y: oy + y + 2.7, size: 1.7, color: C.goldLight });
      p.t(sv, x + 9, y, { f: font.sans_semibold, size: 8, color: C.cream });
    });
    return;
  }
  // style 1: two columns
  p.rect(-b, -b, CWD + 2 * b, CHT + 2 * b, C.paper);
  const L = 20; const top = CHT - 34;
  p.t(name, L, top, { f: font.serif_semibold, size: 15, color: C.dark });
  p.t('Owner', L, top - 13, { size: 7.4, color: C.gold });
  let y = 50;
  [phone, email, web].filter(Boolean).forEach((v, i) => { p.t(v, L, y, { f: i === 0 ? font.sans_semibold : font.sans, size: i === 0 ? 9 : 7.4, color: C.ink }); y -= 13; });
  const vx = 160;
  page.drawLine({ start: { x: ox + vx, y: oy + 22 }, end: { x: ox + vx, y: oy + CHT - 22 }, thickness: 0.5, color: C.line });
  let sy = top;
  for (const s of CARD_SERVICES) { p.t(s, vx + 13, sy, { size: 7.4, color: C.ink }); sy -= 12.5; }
  p.t('Year-round care,', vx + 13, 37, { f: font.serif_italic, size: 8, color: C.green });
  p.t('one monthly price.', vx + 13, 27, { f: font.serif_italic, size: 8, color: C.green });
}

export async function renderBusinessCards({ format = 'shop', business, style = 4 }) {
  style = CARD_STYLES[Number(style)] ? Number(style) : 4;
  const ctx = await setup('Curb Appeal Franklin business cards', business);
  if (format === 'sheet') {
    // 2 x 5 on Letter: 0.75 in side margins, 0.5 in top/bottom (Avery 8371 layout).
    const pos = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 2; c++) pos.push([0.75 * IN + c * CWD, 11 * IN - 0.5 * IN - (r + 1) * CHT, c]);
    const front = ctx.doc.addPage([8.5 * IN, 11 * IN]);
    for (const [x, y] of pos) await drawCardFront(ctx, front, x, y, 0, style);
    cutMarks(front, 0.75 * IN, 0.5 * IN, 2 * CWD, 5 * CHT);
    const back = ctx.doc.addPage([8.5 * IN, 11 * IN]);
    // backs are mirrored left-right so they line up when printed double-sided
    for (const [x, y, c] of pos) await drawCardBack(ctx, back, c === 0 ? x + CWD : x - CWD, y, 0, { business, style });
    cutMarks(back, 0.75 * IN, 0.5 * IN, 2 * CWD, 5 * CHT);
  } else {
    const front = addDesignPage(ctx.doc, CWD, CHT, BLEED);
    await drawCardFront(ctx, front, BLEED, BLEED, BLEED, style);
    const back = addDesignPage(ctx.doc, CWD, CHT, BLEED);
    await drawCardBack(ctx, back, BLEED, BLEED, BLEED, { business, style });
  }
  return ctx.doc.save();
}

export async function renderCollateral(item, opts) {
  if (opts.campaign && !CAMPAIGNS[opts.campaign]) throw Object.assign(new Error('Unknown campaign.'), { status: 400 });
  opts.offer = clean(opts.offer).slice(0, 48);
  if (item === 'flyer') return renderFlyer(opts);
  if (item === 'door-hanger') return renderDoorHanger(opts);
  if (item === 'door-hanger-home') return renderDoorHanger({ ...opts, home: true });
  if (item === 'business-card') return renderBusinessCards(opts);
  throw Object.assign(new Error('Unknown item.'), { status: 404 });
}
