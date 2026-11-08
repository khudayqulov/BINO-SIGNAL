/* =============================================================================
   BINO SIGNAL — LAYOUT RUNTIME (bsl)
   -----------------------------------------------------------------------------
   • scroll progress bar and back-to-top button
   • "compact" state for the sticky top bar
   • fold/unfold for the staff sidebar (remembered in localStorage)
   • ripple effect on buttons
   No data, no network. Everything degrades to the plain page if it fails.
   ========================================================================== */
(() => {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STAFF = document.body.classList.contains('staff-page');
  const STORE_KEY = 'bino_sidebar_collapsed';

  /* ---------------------------------------------------------- scroll widgets */
  function mountScrollWidgets() {
    const progress = document.createElement('div');
    progress.className = 'bsl-progress';
    progress.setAttribute('aria-hidden', 'true');
    document.body.appendChild(progress);

    const toTop = document.createElement('button');
    toTop.type = 'button';
    toTop.className = 'bsl-top';
    toTop.setAttribute('aria-label', 'Boshiga qaytish');
    toTop.textContent = '↑';
    document.body.appendChild(toTop);

    let scheduled = false;
    const update = () => {
      scheduled = false;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      progress.style.transform = `scaleX(${ratio.toFixed(4)})`;
      progress.classList.toggle('bsl-active', ratio > 0.002);

      const y = window.scrollY;
      document.body.classList.toggle('bsa-scrolled', y > 24);
      toTop.classList.toggle('bsl-show', y > 620);
    };

    window.addEventListener('scroll', () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(update);
    }, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();

    toTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ------------------------------------------------------------- fold button */
  function mountFoldButton() {
    if (!STAFF) return;                     // public site is a top bar now
    const bar = document.querySelector('.staff-topbar');
    const sidebar = document.querySelector('.staff-sidebar');
    if (!bar || !sidebar) return;

    if (localStorage.getItem(STORE_KEY) === '1') {
      document.body.classList.add('bsa-side-collapsed');
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bsl-fold';
    button.title = 'Yon panelni yig‘ish / ochish';
    button.setAttribute('aria-label', 'Yon panelni yig‘ish yoki ochish');
    button.innerHTML = '<span aria-hidden="true">☰</span>';

    const sync = () => {
      const folded = document.body.classList.contains('bsa-side-collapsed');
      button.setAttribute('aria-expanded', String(!folded));
    };

    button.addEventListener('click', () => {
      const folded = document.body.classList.toggle('bsa-side-collapsed');
      try { localStorage.setItem(STORE_KEY, folded ? '1' : '0'); } catch { /* private mode */ }
      sync();
    });

    bar.insertBefore(button, bar.firstChild);
    sync();
  }

  /* ------------------------------------------------------------------- ripple */
  const RIPPLE_SELECTOR = '.btn, .navbtn, .sidebar-tab, .bs41-button, .wp53-btn, .bsl-top, .bsl-fold';

  function mountRipple() {
    if (reduceMotion) return;
    document.addEventListener('pointerdown', (event) => {
      const target = event.target instanceof Element ? event.target.closest(RIPPLE_SELECTOR) : null;
      if (!target || target.disabled) return;
      const rect = target.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 18) return;

      target.classList.add('bsl-rippling');
      const dot = document.createElement('span');
      dot.className = 'bsl-ripple';
      dot.style.left = `${event.clientX - rect.left}px`;
      dot.style.top = `${event.clientY - rect.top}px`;
      target.appendChild(dot);
      dot.addEventListener('animationend', () => {
        dot.remove();
        if (!target.querySelector('.bsl-ripple')) target.classList.remove('bsl-rippling');
      }, { once: true });
    }, { passive: true });
  }

  /* --------------------------------------------------------------- boot-up */
  function start() {
    mountScrollWidgets();
    mountFoldButton();
    mountRipple();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
