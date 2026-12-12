// Builds the Custom Ink apparel art into public/admin/marketing/ (shown on the admin
// Marketing page):
//   apparel-<name>.pdf   vector art at actual print size, transparent background,
//                        all text converted to outlines, solid spot colours only
//   apparel-<name>.png   the same art as a transparent 600 dpi PNG
//   apparel-<name>-white.*  the same files with the logo in white, for dark garments
//   apparel-<name>-1.jpg preview on a light garment colour
// Also writes the SVG sources to brand/apparel/.
// Needs Playwright with Chromium. Run:  node scripts/render-apparel.cjs
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const fontkit = require('@pdf-lib/fontkit');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'public', 'admin', 'marketing');
const SRC = path.join(ROOT, 'brand', 'apparel');
const IN = 72; // SVG user units are points

/** Write a pHYs chunk so the PNG reports `dpi` (Chromium screenshots carry none). */
function setPngDpi(file, dpi) {
  const buf = fs.readFileSync(file);
  const ppm = Math.round(dpi / 0.0254);
  const data = Buffer.alloc(9); data.writeUInt32BE(ppm, 0); data.writeUInt32BE(ppm, 4); data[8] = 1;
  const type = Buffer.from('pHYs');
  const chunk = Buffer.alloc(21); chunk.writeUInt32BE(9, 0); type.copy(chunk, 4); data.copy(chunk, 8);
  chunk.writeUInt32BE(require('node:zlib').crc32(Buffer.concat([type, data])) >>> 0, 17);
  const ihdrEnd = 8 + 4 + 4 + 13 + 4; // signature, IHDR length, type, data, CRC
  fs.writeFileSync(file, Buffer.concat([buf.subarray(0, ihdrEnd), chunk, buf.subarray(ihdrEnd)]));
}

// Ink colours (solid, no tints). Green is the logo green.
const INK = { green: '#1c4229', black: '#1a1a1a', rust: '#b5652b', cream: '#f6f3ec' };

let FONTS;
async function loadFonts() {
  const F = await import(path.join(ROOT, 'src', 'crm', 'fonts.js'));
  const f = (b64) => fontkit.create(Buffer.from(b64, 'base64'));
  FONTS = { script: f(F.script), sans: f(F.sans_semibold), serif: f(F.serif_semibold) };
}

/** Text as outlined glyph paths. Returns { svg, width, cap, asc, desc } in points; baseline at y = 0. */
function text(font, str, size, { tracking = 0, fill = INK.green } = {}) {
  const f = FONTS[font];
  const s = size / f.unitsPerEm;
  const run = f.layout(str);
  let x = 0; const parts = [];
  run.glyphs.forEach((g, i) => {
    const d = g.path.toSVG();
    if (d) parts.push(`<path transform="translate(${(x + run.positions[i].xOffset * s).toFixed(2)} 0) scale(${s.toFixed(5)} ${(-s).toFixed(5)})" d="${d}"/>`);
    x += run.positions[i].xAdvance * s + (i < run.glyphs.length - 1 ? tracking * size : 0);
  });
  return { svg: `<g fill="${fill}">${parts.join('')}</g>`, width: x, cap: (f.capHeight || f.ascent * 0.7) * s, asc: f.ascent * s, desc: -f.descent * s, bbox: f.bbox, s };
}

/** Tight vertical extent of a string's outlines (points, y down, baseline 0). */
function inkBox(font, str, size) {
  const f = FONTS[font]; const s = size / f.unitsPerEm;
  let top = 0, bottom = 0;
  for (const g of f.layout(str).glyphs) { const b = g.bbox; if (!isFinite(b.maxY)) continue; top = Math.min(top, -b.maxY * s); bottom = Math.max(bottom, -b.minY * s); }
  return { top, bottom };
}

const place = (t, x, y) => `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})">${t.svg}</g>`;

/** "Curb Appeal" script with "— FRANKLIN, TN —" below, one colour, `width` inches wide. */
function lockup(widthIn, { tag = 'FRANKLIN, TN' } = {}) {
  const W = widthIn * IN;
  const probe = text('script', 'Curb Appeal', 100);
  const size = 100 * W / probe.width;
  const sc = text('script', 'Curb Appeal', size);
  const sb = inkBox('script', 'Curb Appeal', size);
  // Tagline: 64% of the logo width (caps about 0.2 in tall, big enough to stitch), a rule each side.
  const tp = text('sans', tag, 100, { tracking: 0.16 });
  const tsize = 100 * (W * 0.64) / tp.width;
  const tg = text('sans', tag, tsize, { tracking: 0.16 });
  const tb = inkBox('sans', tag, tsize);
  const gap = W * 0.045;
  const scriptBase = -sb.top;
  const tagBase = scriptBase + sb.bottom + gap + (-tb.top);
  const tx = (W - tg.width) / 2;
  const ruleY = tagBase - (-tb.top) / 2;
  const ruleW = tx - W * 0.09; const stroke = Math.max(2.2, tsize * 0.09);
  const rules = `<g stroke="${INK.green}" stroke-width="${stroke.toFixed(2)}" stroke-linecap="butt"><line x1="${(W * 0.03).toFixed(2)}" y1="${ruleY.toFixed(2)}" x2="${(W * 0.03 + ruleW).toFixed(2)}" y2="${ruleY.toFixed(2)}"/><line x1="${(W - W * 0.03 - ruleW).toFixed(2)}" y1="${ruleY.toFixed(2)}" x2="${(W - W * 0.03).toFixed(2)}" y2="${ruleY.toFixed(2)}"/></g>`;
  const H = tagBase + tb.bottom;
  return { svg: place(sc, 0, scriptBase) + place(tg, tx, tagBase) + rules, w: W, h: H, tagCapIn: (-tb.top) / IN };
}

/** The traditional logo: "Curb Appeal" script over FRANKLIN · BRENTWOOD · NASHVILLE, one colour, `width` inches wide. */
function traditional(widthIn) {
  const W = widthIn * IN; const tag = 'FRANKLIN · BRENTWOOD · NASHVILLE';
  const probe = text('script', 'Curb Appeal', 100); const size = 100 * W / probe.width;
  const sc = text('script', 'Curb Appeal', size); const sb = inkBox('script', 'Curb Appeal', size);
  // As in the logo files: tracked caps, about 92% of the script's width, centred under it.
  const tp = text('sans', tag, 100, { tracking: 0.18 }); const tsize = 100 * (W * 0.92) / tp.width;
  const tg = text('sans', tag, tsize, { tracking: 0.18 }); const tb = inkBox('sans', tag, tsize);
  const scriptBase = -sb.top; const tagBase = scriptBase + sb.bottom + W * 0.05 + (-tb.top);
  return { svg: place(sc, 0, scriptBase) + place(tg, (W - tg.width) / 2, tagBase), w: W, h: tagBase + tb.bottom, tagCapIn: (-tb.top) / IN };
}

/** The Bernese mascot (brand/berner.svg) as inks: fur and lines black, markings rust, white cream. */
function berner() {
  let s = fs.readFileSync(path.join(ROOT, 'brand', 'berner.svg'), 'utf8');
  s = s.replace(/<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '').replace('</svg>', '').replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/#1a1a1a|#0e2216|#3a2414/gi, INK.black).replace(/#b5652b|#e58c8c/gi, INK.rust).replace(/#f6f3ec|#fff\b|#ffffff/gi, INK.cream);
  return { svg: s, w: 220, h: 180 };
}

/** Small diamond ornament centred at x,y. */
const diamond = (x, y, r, fill = INK.green) => `<path fill="${fill}" d="M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z"/>`;

function sweatshirtBack() {
  const W = 11 * IN; const parts = [];
  // Script, 10.4 in wide.
  const sw = 10.4 * IN;
  const probe = text('script', 'Curb Appeal', 100); const size = 100 * sw / probe.width;
  const sc = text('script', 'Curb Appeal', size); const sb = inkBox('script', 'Curb Appeal', size);
  // Dog, 4.3 in wide, paws resting over the top of the script.
  const dog = berner(); const ds = (4.3 * IN) / dog.w; const dogH = dog.h * ds;
  const scriptTop = dogH - 0.62 * IN; // the paws overlap the letters by this much
  const scriptBase = scriptTop - sb.top;
  parts.push(place(sc, (W - sc.width) / 2, scriptBase));
  parts.push(`<g transform="translate(${((W - dog.w * ds) / 2).toFixed(2)} 0) scale(${ds.toFixed(4)})">${dog.svg}</g>`);
  let y = scriptBase + sb.bottom + 0.42 * IN;
  // FRANKLIN, TENNESSEE with rules.
  const tag = text('sans', 'FRANKLIN, TENNESSEE', 0.36 * IN, { tracking: 0.24 }); const tb = inkBox('sans', 'FRANKLIN, TENNESSEE', 0.36 * IN);
  y += -tb.top; const tx = (W - tag.width) / 2; parts.push(place(tag, tx, y));
  const ry = y - (-tb.top) / 2;
  parts.push(`<g stroke="${INK.green}" stroke-width="2.6"><line x1="${(0.55 * IN).toFixed(1)}" y1="${ry.toFixed(1)}" x2="${(tx - 0.3 * IN).toFixed(1)}" y2="${ry.toFixed(1)}"/><line x1="${(tx + tag.width + 0.3 * IN).toFixed(1)}" y1="${ry.toFixed(1)}" x2="${(W - 0.55 * IN).toFixed(1)}" y2="${ry.toFixed(1)}"/></g>`);
  y += tb.bottom + 0.75 * IN;
  // Services, stacked, in the serif caps.
  const services = ['LAWN MOWING', 'BED MAINTENANCE', 'HEDGE & SHRUB TRIMMING', 'MULCH', 'AERATION & OVERSEEDING', 'LEAF REMOVAL', 'SEASONAL CLEANUPS'];
  const ss = 0.54 * IN; const lead = 0.7 * IN;
  services.forEach((label, i) => {
    const t = text('serif', label, ss, { tracking: 0.12 }); const b = inkBox('serif', label, ss);
    if (i === 0) y += -b.top;
    parts.push(place(t, (W - t.width) / 2, y));
    if (i < services.length - 1) y += lead;
  });
  y += 0.55 * IN;
  parts.push(diamond(W / 2 - 0.35 * IN, y, 4.5), diamond(W / 2, y, 6), diamond(W / 2 + 0.35 * IN, y, 4.5));
  y += 0.62 * IN;
  const web = text('sans', 'CURBAPPEALFRANKLIN.COM  ·  (615) 945-1614', 0.25 * IN, { tracking: 0.16 }); const wb = inkBox('sans', 'CURBAPPEALFRANKLIN.COM', 0.25 * IN);
  y += -wb.top; parts.push(place(web, (W - web.width) / 2, y)); y += wb.bottom;
  return { svg: parts.join(''), w: W, h: y };
}

const svgDoc = (art, pad) => {
  const w = art.w + 2 * pad, h = art.h + 2 * pad;
  return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${(w / IN).toFixed(4)}in" height="${(h / IN).toFixed(4)}in" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}"><g transform="translate(${pad} ${pad})">${art.svg}</g></svg>` };
};

(async () => {
  await loadFonts();
  fs.mkdirSync(SRC, { recursive: true });
  const jobs = [
    ['quarter-zip-chest', traditional(4)],
    ['hat-front', lockup(4)],
    ['sweatshirt-front', traditional(3.75)],
    ['sweatshirt-back', sweatshirtBack()],
  ];
  const browser = await chromium.launch();
  // Each design twice: logo green (for light garments) and white (for dark garments).
  // Only the logo green changes; the Bernese keeps its own colours.
  const variants = [['', null, '#e9e4d8'], ['-white', '#ffffff', '#2e3330']];
  for (const [base, art0] of jobs) for (const [suffix, swap, garment] of variants) {
    const name = base + suffix;
    const art = swap ? { ...art0, svg: art0.svg.split(INK.green).join(swap) } : art0;
    const doc = svgDoc(art, 0.06 * IN);
    fs.writeFileSync(path.join(SRC, `${name}.svg`), doc.svg);
    const html = `<!doctype html><html><head><style>@page{size:${(doc.w / IN).toFixed(4)}in ${(doc.h / IN).toFixed(4)}in;margin:0}html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${doc.svg}</body></html>`;
    const page = await browser.newPage();
    await page.setContent(html);
    await page.pdf({ path: path.join(OUT, `apparel-${name}.pdf`), width: `${(doc.w / IN).toFixed(4)}in`, height: `${(doc.h / IN).toFixed(4)}in`, printBackground: false, omitBackground: true });
    // Transparent PNG at 600 dpi for uploaders that want an image (Custom Ink: 300 dpi or more, 20 MB max).
    const png = await browser.newPage({ viewport: { width: Math.ceil(doc.w / IN * 96), height: Math.ceil(doc.h / IN * 96) }, deviceScaleFactor: 600 / 96 });
    await png.setContent(`<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${doc.svg}</body></html>`);
    await (await png.$('svg')).screenshot({ path: path.join(OUT, `apparel-${name}.png`), omitBackground: true });
    setPngDpi(path.join(OUT, `apparel-${name}.png`), 600);
    await png.close();
    // Preview on a garment colour, 420 px tall at most.
    const scale = Math.min(380 / doc.w, 420 / doc.h, 2);
    await page.setViewportSize({ width: 460, height: 500 });
    await page.setContent(`<!doctype html><html><body style="margin:0;width:460px;height:500px;display:flex;align-items:center;justify-content:center;background:${garment}"><div style="width:${(doc.w * scale).toFixed(0)}px;height:${(doc.h * scale).toFixed(0)}px">${doc.svg.replace(/width="[^"]+in" height="[^"]+in"/, 'width="100%" height="100%"')}</div></body></html>`);
    await page.screenshot({ path: path.join(OUT, `apparel-${name}-1.jpg`), type: 'jpeg', quality: 88 });
    await page.close();
    console.log(name, `${(doc.w / IN).toFixed(2)} x ${(doc.h / IN).toFixed(2)} in`, art.tagCapIn ? `tagline caps ${art.tagCapIn.toFixed(2)} in` : '');
  }
  await browser.close();
})();
