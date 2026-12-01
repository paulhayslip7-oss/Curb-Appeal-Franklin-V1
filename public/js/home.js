// The home page: reviews. The estimate form lives in quote.js and the
// header in nav.js.

import { $, api, esc } from './common.js';
import './quote.js';

// The page is complete HTML. Reviews are an optional extra from live
// settings; any failure leaves the page as it is.
(async () => {
  try {
    const { reviews } = await api('GET', '/api/config');
    if (reviews?.length) {
      $('#review-grid').innerHTML = reviews.map((r) => `<figure class="review"><div class="stars" role="img" aria-label="${r.stars} out of 5 stars">${'★'.repeat(r.stars)}</div><blockquote>${esc(r.text)}</blockquote><figcaption><strong>${esc(r.name)}</strong>${r.source ? ` · ${esc(r.source)}` : ''}</figcaption></figure>`).join('');
      $('#reviews').hidden = false;
    }
  } catch {
    // Keep what the page already shows.
  }
})();
