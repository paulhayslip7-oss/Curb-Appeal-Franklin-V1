// The commercial page: the "Request a proposal" form, opened in place.
// The page itself is complete HTML; this script only adds the pop-up.

import { $, api, esc, leadSource } from './common.js';

const SERVICES = [
  'Year-Round Grounds Maintenance',
  'Lawn Mowing',
  'Hedge & Shrub Trimming',
  'Landscape Bed Maintenance',
  'Mulch Installation',
  'Aeration & Overseeding',
  'Leaf Removal',
  'Seasonal Cleanups',
];
const TYPES = ['Retail or storefront', 'Office', 'Medical or dental office', 'Restaurant', 'Church or school', 'HOA or common area', 'Other'];

function proposalModal() {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `
    <div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="cm-title">
      <button class="close" aria-label="Close">×</button>
      <h2 id="cm-title" style="font-size:2.1rem">Tell us about your property.</h2>
      <p class="muted">Paul will be in touch to set up a free site walk.</p>
      <form novalidate>
        <div class="field"><label for="cm-business">Business name</label><input id="cm-business" name="business" autocomplete="organization" required></div>
        <div class="row">
          <div class="field"><label for="cm-first">First name</label><input id="cm-first" name="firstName" autocomplete="given-name" required></div>
          <div class="field"><label for="cm-last">Last name</label><input id="cm-last" name="lastName" autocomplete="family-name" required></div>
        </div>
        <div class="row">
          <div class="field"><label for="cm-phone">Phone number</label><input id="cm-phone" name="phone" type="tel" autocomplete="tel" required></div>
          <div class="field"><label for="cm-email">Email</label><input id="cm-email" name="email" type="email" autocomplete="email" required></div>
        </div>
        <div class="field"><label for="cm-address">Property address</label><input id="cm-address" name="address" autocomplete="street-address" required></div>
        <div class="field"><label for="cm-type">Type of property</label>
          <select id="cm-type" name="propertyType"><option value="">Choose one</option>${TYPES.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
        </div>
        <fieldset class="pick">
          <legend>Services you're interested in</legend>
          ${SERVICES.map((s) => `<label><input type="checkbox" name="services" value="${esc(s)}"><span>${esc(s)}</span></label>`).join('')}
        </fieldset>
        <div class="field"><label for="cm-notes">Anything we should know? <span class="muted" style="font-weight:400">(optional)</span></label><textarea id="cm-notes" name="notes" rows="3" placeholder="Number of buildings, parking spaces, current provider, start date…"></textarea></div>
        <input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;min-height:0">
        <div class="error" role="alert"></div>
        <button class="btn block" type="submit">Send</button>
      </form>
    </div>`;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('.close') || e.target.closest('[data-done]')) close(); });
  back.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const f = Object.fromEntries(fd);
    if (f.website) return close(); // spam bots fill hidden fields
    const picked = fd.getAll('services');
    const btn = $('button[type=submit]', back);
    btn.disabled = true;
    $('.error', back).textContent = '';
    const problem =
      [['business', 'the business name'], ['firstName', 'your first name'], ['lastName', 'your last name'], ['phone', 'a phone number'], ['email', 'an email address'], ['address', 'the property address']]
        .filter(([k]) => !String(f[k] || '').trim()).map(([, label]) => `Please enter ${label}.`)[0]
      || (String(f.phone).replace(/\D/g, '').length < 7 && 'Please enter a full phone number.')
      || (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(f.email).trim()) && 'Please enter a valid email address.');
    if (problem) {
      $('.error', back).textContent = problem;
      btn.disabled = false;
      return;
    }
    try {
      // Two independent routes, so a lead is never lost to one of them failing:
      // the admin pipeline, and Netlify Forms (which emails the owner).
      const saved = api('POST', '/api/inquiries', {
        kind: 'commercial', business: f.business, propertyType: f.propertyType, notes: f.notes,
        firstName: f.firstName, lastName: f.lastName, phone: f.phone, email: f.email, address: f.address, services: picked, source: leadSource(),
      });
      const emailed = fetch('/', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          'form-name': 'commercial-inquiry', business: f.business, first_name: f.firstName, last_name: f.lastName, phone: f.phone, email: f.email,
          address: f.address, property_type: f.propertyType || 'Not given', services: picked.join(', ') || 'None selected', notes: f.notes || '',
        }),
      }).then((r) => { if (!r.ok) throw new Error('email route failed'); });
      const [a, b] = await Promise.allSettled([saved, emailed]);
      if (a.status === 'rejected' && a.reason?.status === 400) throw a.reason;
      if (a.status === 'rejected' && b.status === 'rejected') throw new Error('We couldn\'t send that just now. Please text (615) 945-1614.');
      $('.modal', back).innerHTML = `
        <button class="close" aria-label="Close">×</button>
        <h2 style="font-size:2.1rem">Thank you, ${esc(f.firstName)}.</h2>
        <p class="muted">Paul will reach out shortly to set up a site walk for ${esc(f.business)}. If it's urgent, <a href="sms:+16159451614">text (615) 945-1614</a>.</p>
        <button class="btn block" data-done>Done</button>`;
    } catch (err) {
      $('.error', back).textContent = err.message;
      btn.disabled = false;
    }
  });
  document.body.append(back);
  $('#cm-business', back).focus();
}

// The buttons are real links to /commercial-get-started.html, so they still
// work if this script never loads. When it does, open the form in place.
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-start]')) return;
  try {
    proposalModal();
    e.preventDefault();
  } catch (err) {
    console.error(err); // fall through to the plain page
  }
});
