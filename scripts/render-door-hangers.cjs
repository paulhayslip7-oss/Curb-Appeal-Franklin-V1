// Renders the 3.5 x 8.5 in door hangers in brand/door-hangers/ into the files
// the admin Marketing page offers (public/admin/marketing/):
//   <name>.pdf          print-shop file: 0.125 in bleed, no hole or slit
//   <name>-guides.pdf   trim size, with the hole and slit drawn where they will be cut
//   <name>-1.jpg / -2.jpg  front and back previews (120 dpi)
//   <name>-vistaprint-front.png / -back.png  one file per side for Vistaprint's
//                       upload: 300 dpi, 3.75 x 8.75 in (1/8 in bleed), no hole
// Needs Playwright with Chromium and network access to Google Fonts.
// Run after editing a hanger:  node scripts/render-door-hangers.cjs
const path = require('node:path');
const { chromium } = require('playwright');

const SRC = path.join(__dirname, '..', 'brand', 'door-hangers');
const OUT = path.join(__dirname, '..', 'public', 'admin', 'marketing');
const HANGERS = [
  ['franklin-neighbor-quote', 'door-hanger-neighbor-quote'],
];

(async () => {
  const browser = await chromium.launch();
  for (const [file, name] of HANGERS) {
    const page = await browser.newPage({ viewport: { width: 800, height: 900 }, deviceScaleFactor: 1.25 });
    await page.goto(`file://${path.join(SRC, `${file}.html`)}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const sheets = await page.$$('.sheet');
    for (const [i, s] of sheets.entries()) await s.screenshot({ path: path.join(OUT, `${name}-${i + 1}.jpg`), type: 'jpeg', quality: 85 });
    await page.pdf({ path: path.join(OUT, `${name}-guides.pdf`), width: '3.5in', height: '8.5in', printBackground: true });
    await page.evaluate(() => document.documentElement.classList.add('print'));
    // hanger.css sets @page to the trim size; the print file's page is trim plus bleed.
    await page.addStyleTag({ content: '@page { size: 3.75in 8.75in; margin: 0; }' });
    await page.pdf({ path: path.join(OUT, `${name}.pdf`), width: '3.75in', height: '8.75in', printBackground: true });
    // Vistaprint: one image per side, 1/8 in bleed (Vistaprint shows 3.74 x 8.74 in), 300 dpi.
    const vp = await browser.newPage({ viewport: { width: 800, height: 900 }, deviceScaleFactor: 300 / 96 });
    await vp.goto(`file://${path.join(SRC, `${file}.html`)}`, { waitUntil: 'networkidle' });
    await vp.evaluate(() => { document.documentElement.classList.add('print', 'vistaprint'); return document.fonts.ready; });
    const sides = await vp.$$('.sheet');
    for (const [i, s] of sides.entries()) await s.screenshot({ path: path.join(OUT, `${name}-vistaprint-${i ? 'back' : 'front'}.png`) });
    await vp.close();
    await page.close();
    console.log(name, sheets.length, 'pages');
  }
  await browser.close();
})();
