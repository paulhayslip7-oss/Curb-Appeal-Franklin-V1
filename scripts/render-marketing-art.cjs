// Renders the website hero illustrations to JPEGs for src/crm/marketing-art.js.
// Run against a local server (npm start on port 3313): node scripts/render-marketing-art.cjs
const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ deviceScaleFactor: 1 });
for (const [page, prefix] of [['/', 'res'], ['/commercial.html', 'com']]) {
  await p.goto('http://localhost:3313' + page);
  const svgs = await p.$$eval('.polaroid', (fs) => fs.map((f) => ({ cap: f.querySelector('figcaption')?.textContent.trim(), svg: f.querySelector('.snap svg')?.outerHTML })));
  for (const [i, s] of svgs.entries()) {
    if (!s.svg) { console.log('no svg', prefix, i, s.cap); continue; }
    const q = await b.newPage({ viewport: { width: 1500, height: 1250 } });
    await q.goto('http://localhost:3313/thanks.html');
    await q.evaluate((svg) => { document.body.innerHTML = `<div id=a style="width:1500px;height:1250px">${svg}</div>`; const e = document.querySelector('#a svg'); e.setAttribute('width', '1500'); e.setAttribute('height', '1250'); e.style.display = 'block'; }, s.svg);
    await q.evaluate(() => document.fonts.ready); await q.waitForTimeout(300);
    const name = `${prefix}-${s.cap.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}`;
    await q.locator('#a svg').screenshot({ path: `${name}.jpg`, type: 'jpeg', quality: 86 }); console.log(name, s.cap); await q.close();
  }
}
await b.close(); })();
