// Polaroid stacks in the page heroes: click or tap a photo at the back (or
// focus it and press Enter) to bring it to the front. Without this script
// the stack simply stays as drawn.

import { $$ } from './common.js';

for (const stack of $$('[data-polaroids]')) {
  const cards = $$('.polaroid', stack);
  const label = (c) => c.querySelector('figcaption')?.textContent.trim() || 'photo';
  const refresh = () => {
    for (const c of cards) {
      const back = c.dataset.slot !== '0';
      c.tabIndex = back ? 0 : -1;
      if (back) {
        c.setAttribute('role', 'button');
        c.setAttribute('aria-label', `Bring the ${label(c)} picture to the front`);
      } else {
        c.removeAttribute('role');
        c.removeAttribute('aria-label');
      }
    }
  };
  const bringForward = (card) => {
    if (card.dataset.slot === '0') return;
    const front = cards.find((c) => c.dataset.slot === '0');
    front.dataset.slot = card.dataset.slot;
    card.dataset.slot = '0';
    refresh();
  };
  stack.addEventListener('click', (e) => {
    const card = e.target.closest('.polaroid');
    if (card) bringForward(card);
  });
  stack.addEventListener('keydown', (e) => {
    const card = e.target.closest('.polaroid');
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); bringForward(card); card.focus(); }
  });
  refresh();
}
