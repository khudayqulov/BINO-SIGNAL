/* =============================================================================
   BINO SIGNAL — "OLTIN SHAHAR" runtime
   -----------------------------------------------------------------------------
   Adds the engraved plate to the hero: a third arch ring, three stars and the
   gold caption line. Purely decorative, aria-hidden, removed on reduced motion.
   ========================================================================== */
(() => {
  'use strict';

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  function mountHeroPlate() {
    const hero = document.querySelector('.hero-right');
    if (!hero || hero.querySelector('.bsg-ring3')) return;

    const ring = document.createElement('i');
    ring.className = 'bsg-ring3';
    ring.setAttribute('aria-hidden', 'true');

    const stars = document.createElement('span');
    stars.className = 'bsg-stars';
    stars.setAttribute('aria-hidden', 'true');
    stars.textContent = '✦ ✦ ✦';

    const caption = document.createElement('span');
    caption.className = 'bsg-cap';
    caption.setAttribute('aria-hidden', 'true');
    caption.textContent = 'Oltin shahar · raqamli nazorat';

    hero.append(ring, stars, caption);
  }

  function start() {
    mountHeroPlate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
