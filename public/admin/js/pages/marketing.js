// Marketing: print-ready flyers, door hangers and business cards, generated on
// demand from the business settings (phone, email, website).

import { esc, icon } from '../ui.js';

const CAMPAIGNS = [
  ['franklin', 'Franklin neighbors', 'Speaks as a fellow Franklin resident, with your family photo and Main Street artwork.'],
  ['brentwood', 'Brentwood', 'Lawn care from just down the road, with the Brentwood artwork and your photo.'],
  ['general', 'General', 'For anywhere: Franklin, Brentwood and Nashville, without the neighbor angle.'],
];

const ITEMS = [
  { id: 'flyer', title: 'Half-page flyer', size: '5.5 × 8.5 in', campaign: true, sheet: 'Home print: 2 per letter sheet (landscape), cut down the middle.',
    shop: '5.5 × 8.5 in, 100 lb gloss or matte text, full color one side.' },
  { id: 'door-hanger', title: 'Door hanger: missed them', size: '4.25 × 11 in · 2-sided', campaign: true, guides: true,
    shop: '4.25 × 11 in, 14 pt cardstock, full color both sides, standard 1.25 in hole and slit die-cut.' },
  { id: 'door-hanger-home', title: 'Quote card: hand it over', size: '4 × 9 in rack card · 2-sided', campaign: true,
    shop: '4 × 9 in rack card, 14–16 pt matte or uncoated cardstock (writable), full color both sides.' },
  { id: 'business-card', title: 'Business cards', size: '3.5 × 2 in · 2-sided', campaign: false, sheet: 'Home print: 10 per sheet on Avery 8371-style perforated card stock, double-sided.',
    shop: '3.5 × 2 in, 16 pt matte cardstock, full color both sides.' },
  // Fixed designs: ready-made files in /admin/marketing/, built by scripts/render-door-hangers.cjs.
  { id: 'door-hanger-neighbor-quote', title: 'Door hanger: Franklin neighbor quote', size: '3.5 × 8.5 in · 2-sided', file: true, guides: true, vistaprint: true,
    note: 'Front: instant quote with a monthly blank for basic lawn servicing (weekly, March through November, weather permitting), or a monthly blank for Proactive Year-Round Care with its services listed. Back: your family photo and Franklin story, and how to reach you.',
    shop: '3.5 × 8.5 in, 14 pt matte or uncoated cardstock (writable), full color both sides, standard 1.25 in hole and slit die-cut.' },
  // Apparel art for Custom Ink: vector PDFs at print size, built by scripts/render-apparel.cjs.
  { id: 'apparel-quarter-zip-chest', title: 'Apparel: quarter zip (left chest)', size: '4 in wide · embroidery', file: true, pages: [1], btn: 'Vector PDF', png: true,
    ink: 'Upload the PNG (600 dpi, transparent; the PDF is the same art as vector if they ask for it) to the quarter zip, left chest, embroidery. The traditional logo with Franklin · Brentwood · Nashville; that line is small (letters about 0.11 in), so ask Custom Ink to check it stitches cleanly. One thread colour: logo green (#1C4229; ask for the closest match, about PMS 3435 C). Best on white, stone, light grey or other light colours.' },
  { id: 'apparel-hat-front', title: 'Apparel: hat (front)', size: '4 in wide · embroidery', file: true, pages: [1], btn: 'Vector PDF', png: true,
    ink: 'Upload the PNG to the hat front, embroidery. One thread colour: logo green (#1C4229). Fits a structured or unstructured cap front (about 4 × 1.6 in).' },
  { id: 'apparel-sweatshirt-front', title: 'Apparel: sweatshirt front (left chest)', size: '3.75 in wide · screen print', file: true, pages: [1], btn: 'Vector PDF', png: true,
    ink: 'Upload the PNG to the sweatshirt front, left chest. The traditional logo with Franklin · Brentwood · Nashville. One ink: logo green (#1C4229).' },
  { id: 'apparel-sweatshirt-back', title: 'Apparel: sweatshirt back', size: '11 in wide · screen print', file: true, pages: [1], btn: 'Vector PDF', png: true,
    ink: 'Upload the PNG to the sweatshirt back, full back (about 11 × 13 in), centred about 4 in below the collar. Four inks: logo green, black, rust and cream (the Bernese). Made for a light-coloured sweatshirt.' },
];

// White-logo copies of the apparel art, for dark garments (built alongside the green ones).
ITEMS.push(...ITEMS.filter((it) => it.id.startsWith('apparel-')).map((it) => ({
  ...it, id: `${it.id}-white`, title: `${it.title} · white logo`,
  ink: it.id === 'apparel-sweatshirt-back'
    ? 'The same back with the logo, Franklin · Brentwood · Nashville line, services and contact line in white, for a dark sweatshirt. The Bernese keeps its black, rust and cream (four inks: white, black, rust, cream). Upload the PNG to the full back.'
    : 'The same art with the logo in white, for dark colours (navy, charcoal, black, forest green). One colour: white. Upload the PNG.',
})));

const state = { campaign: 'franklin', offer: '' };
try { Object.assign(state, JSON.parse(localStorage.getItem('ca_marketing') || '{}')); } catch { /* fresh */ }

const src = (item, extra = {}) => {
  if (item.file) return `/admin/marketing/${item.id}${extra.guides ? '-guides' : ''}.pdf`;
  const q = new URLSearchParams({ ...(item.campaign ? { campaign: state.campaign } : {}), ...(item.campaign && state.offer ? { offer: state.offer } : {}), ...extra });
  return `/api/crm/marketing/${item.id}?${q}`;
};

export function render(el) {
  el.innerHTML = `<div class="ph"><div><h1>Marketing</h1><div class="sub">Print-ready collateral with your current phone, email and website from Settings. Every QR code opens the free-estimate form, tagged with the piece it came from.</div></div></div>
    <div class="panel"><div class="bd row" style="gap:16px;align-items:flex-end">
      <label class="f" style="min-width:220px"><span>Campaign</span><select class="in" name="campaign">${CAMPAIGNS.map(([k, l]) => `<option value="${k}"${state.campaign === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="f grow" style="min-width:240px;flex:1"><span>Offer line (optional)</span><input class="in" name="offer" maxlength="48" placeholder="e.g. Free first mow with an annual plan" value="${esc(state.offer)}"></label>
      <div class="small muted" id="cdesc" style="flex-basis:100%"></div>
    </div></div>
    <div class="mk-grid">${ITEMS.map((it) => `
      <div class="panel mk-card" data-item="${it.id}">
        <div class="hd"><h2>${esc(it.title)}</h2><span class="small muted">${esc(it.size)}</span></div>
        <div class="mk-prev mk-${it.id}"></div>
        <div class="bd stack small">
          <div class="row">
            ${it.png ? `<a class="btn primary sm" href="/admin/marketing/${it.id}.png" download="${esc(it.title.replace('Apparel: ', 'Curb Appeal '))}.png">Custom Ink PNG</a>` : ''}
            <a class="btn ${it.png ? '' : 'primary '}sm" data-dl="shop">${icon('pdf')}${esc(it.btn || 'Print shop PDF')}</a>
            ${it.sheet ? '<a class="btn sm" data-dl="sheet">Home print sheet</a>' : ''}
            <a class="btn ghost sm" data-open target="_blank" rel="noopener">${icon('eye')}Open</a>
          </div>
          ${it.vistaprint ? `<div class="row">
            <a class="btn sm" href="/admin/marketing/${it.id}-vistaprint-front.png" download="Curb Appeal door hanger - Vistaprint FRONT.png">Vistaprint front</a>
            <a class="btn sm" href="/admin/marketing/${it.id}-vistaprint-back.png" download="Curb Appeal door hanger - Vistaprint BACK.png">Vistaprint back</a>
          </div>
          <div class="muted"><strong>Vistaprint:</strong> choose Door Hangers, 3.5 × 8.5 in, then upload your own design: the front file for the front, the back file for the back. Each is 300 dpi at 3.75 × 8.75 in with 1/8 in bleed (Vistaprint shows it as 3.74 × 8.74), laid out for Vistaprint's keyhole die-cut, which has the slit on the left of the front.</div>` : ''}
          ${it.shop ? `<div class="muted"><strong>Print shop:</strong> ${esc(it.shop)} Includes 0.125 in bleed.</div>` : ''}
          ${it.ink ? `<div class="muted"><strong>Custom Ink:</strong> ${esc(it.ink)}</div>` : ''}
          ${it.sheet ? `<div class="muted">${esc(it.sheet)}</div>` : ''}
          ${it.guides ? '<div class="muted"><strong>Open</strong> shows the hole and slit as the printer will cut them. They are not in the print file.</div>' : ''}
          ${it.note ? `<div class="muted">${esc(it.note)}</div>` : ''}
          ${it.campaign ? '' : `<div class="muted">The same for every campaign${it.file ? ' and offer line' : ''}.</div>`}
        </div>
      </div>`).join('')}
    </div>
    <div class="panel" style="margin-top:14px"><div class="hd"><h2>Printing tips</h2></div><div class="bd small stack">
      <div>Upload the <strong>print shop PDF</strong> to any printer (Vistaprint, Staples, a local shop). It is built at final size with 0.125 in bleed, so backgrounds run to the edge after trimming.</div>
      <div>Door hangers need a die-cut hole: choose the printer's standard door hanger product so the hole and slit match.</div>
      <div>Only put an offer on a piece if you will honor it. It prints in a gold badge on the flyer and door hanger.</div>
      <div>Door hangers must be hung on the door handle, not put in or on mailboxes (federal law reserves mailboxes for USPS mail).</div>
    </div></div>`;

  const refresh = () => {
    $$('.mk-card', el).forEach((card) => {
      const it = ITEMS.find((x) => x.id === card.dataset.item);
      const base = it.campaign ? `${it.id}-${state.campaign}` : it.id;
      if (it.file) card.querySelector('.mk-prev').classList.add('mk-pair');
      const pages = it.pages || (it.id === 'flyer' ? [1] : [1, 2]);
      const prev = card.querySelector('.mk-prev');
      const html = pages.map((n) => `<img src="/admin/marketing/${base}-${n}.jpg" alt="${esc(it.title)} ${pages.length > 1 ? (n === 1 ? 'front' : 'back') : ''} preview" loading="lazy">`).join('')
        + (it.campaign && state.offer ? '<div class="mk-note">Open to see your offer line</div>' : '');
      if (prev.innerHTML !== html) prev.innerHTML = html;
      card.querySelector('[data-open]').href = src(it, it.guides ? { guides: '1' } : {});
      card.querySelectorAll('[data-dl]').forEach((a) => { a.href = src(it, { format: a.dataset.dl, download: '1' }); a.setAttribute('download', ''); });
    });
    el.querySelector('#cdesc').textContent = CAMPAIGNS.find(([k]) => k === state.campaign)[2];
    try { localStorage.setItem('ca_marketing', JSON.stringify(state)); } catch { /* private mode */ }
  };
  let t;
  el.querySelector('[name=campaign]').addEventListener('change', (e) => { state.campaign = e.target.value; refresh(); });
  el.querySelector('[name=offer]').addEventListener('input', (e) => { state.offer = e.target.value.trim(); clearTimeout(t); t = setTimeout(refresh, 600); });
  refresh();
}

const $$ = (s, r) => [...r.querySelectorAll(s)];
