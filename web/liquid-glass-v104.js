/* v104 visual-only script. No credentials, API calls, mutation of app logic. */
(() => {
  'use strict';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  function init() {
    if (!document.body.classList.contains('lg104') || motion.matches) return;
    const revealTargets = document.querySelectorAll(
      '#page-home .stat, #page-home .bs76-citizen-card, .staff-intro, .wp53-metrics article, .bs41-metric'
    );
    // Short, one-off decorative entry; no content is hidden while JS is unavailable.
    revealTargets.forEach((element, index) => {
      if (index > 17 || element.classList.contains('lg104-enter')) return;
      element.classList.add('lg104-enter');
      element.style.animationDelay = `${Math.min(index % 5, 4) * 65}ms`;
      element.addEventListener('animationend', () => {
        element.classList.remove('lg104-enter');
        element.style.removeProperty('animation-delay');
      }, {once: true});
    });
    if (!finePointer.matches) return;
    // One throttled pointer highlight, limited to already-visible glass cards.
    let pending = 0;
    let active = null;
    document.addEventListener('pointermove', (event) => {
      const target = event.target instanceof Element ? event.target.closest(
        '.stat, .bs76-citizen-card, .staff-board, .wp53-pane, .v86-card, .dispatch-card, .bs41-card'
      ) : null;
      if (active && active !== target) {
        active.style.removeProperty('--lg104-x');
        active.style.removeProperty('--lg104-y');
      }
      active = target;
      if (!target || pending) return;
      const x = event.clientX, y = event.clientY;
      pending = requestAnimationFrame(() => {
        pending = 0;
        if (!target.isConnected) return;
        const rect = target.getBoundingClientRect();
        target.style.setProperty('--lg104-x', `${Math.max(0, Math.min(100, (x-rect.left)/rect.width*100)).toFixed(0)}%`);
        target.style.setProperty('--lg104-y', `${Math.max(0, Math.min(100, (y-rect.top)/rect.height*100)).toFixed(0)}%`);
      });
    }, {passive: true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
