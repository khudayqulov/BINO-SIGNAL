/* =============================================================================
   BINO SIGNAL — MOTION RUNTIME (bsa)
   -----------------------------------------------------------------------------
   Pure enhancement: no data, no network, no storage. It only adds classes that
   the stylesheet animates, and it removes them afterwards so the DOM stays
   clean. If it fails to load (or the user prefers reduced motion) the interface
   behaves exactly as before.
   ========================================================================== */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduceMotion.matches) return; // keep the UI completely still

  root.classList.add('bsa-js');

  /* ------------------------------------------------------------ helpers */
  const raf = window.requestAnimationFrame.bind(window);
  const isVisible = (el) => !el.classList.contains('hidden') &&
    el.getAttribute('aria-hidden') !== 'true' &&
    el.offsetParent !== null;

  /* ------------------------------------------- 1. page / view change entry */
  const VIEW_SELECTOR = '.page, #workspace > section, .staff-content > section, .bs41-view';

  function playEntry(el) {
    if (!el || el.dataset.bsaBusy === '1') return;
    el.dataset.bsaBusy = '1';
    el.classList.remove('bsa-enter');
    // restart the animation even on rapid switching
    void el.offsetWidth;
    el.classList.add('bsa-enter');
    el.addEventListener('animationend', () => {
      el.classList.remove('bsa-enter');
      delete el.dataset.bsaBusy;
    }, { once: true });
  }

  // Only a hidden -> visible transition should animate. Watching the class
  // attribute alone is not enough: adding our own `.bsa-enter` class also
  // mutates it, which used to restart the animation forever.
  const lastVisible = new WeakMap();

  const viewObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (!(el instanceof HTMLElement)) continue;
      if (!el.matches(VIEW_SELECTOR)) continue;
      const now = isVisible(el);
      const before = lastVisible.get(el) ?? false;
      lastVisible.set(el, now);
      if (now && !before) playEntry(el);
    }
  });

  function watchViews() {
    document.querySelectorAll(VIEW_SELECTOR).forEach((el) => {
      lastVisible.set(el, isVisible(el));
      viewObserver.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    });
  }

  /* -------------------------------------------------- 2. staggered reveal */
  const REVEAL_CONTAINERS = [
    '.stats', '.steps', '.issue-grid', '.bs76-citizen-cards', '.panel-list',
    '.bs41-feed', '.wp53-metrics', '.bs92-tasks', '.staff-board', '.employees-grid',
    '.v39-notification-list', '.my-issues', '.brigade-list'
  ].join(',');

  const revealObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('bsa-in');
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

  function markChildren(container) {
    const children = Array.from(container.children);
    let index = 0;
    for (const child of children) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.classList.contains('bsa-reveal')) { index++; continue; }
      if (child.offsetParent === null) continue;
      child.classList.add('bsa-reveal');
      child.style.setProperty('--bsa-i', String(Math.min(index, 8)));
      revealObserver.observe(child);
      index++;
    }
  }

  function revealAll() {
    document.querySelectorAll(REVEAL_CONTAINERS).forEach((container) => {
      markChildren(container);
      // content injected later (search results, new tasks) also gets the effect
      if (container.dataset.bsaWatch === '1') return;
      container.dataset.bsaWatch = '1';
      const observer = new MutationObserver(() => markChildren(container));
      observer.observe(container, { childList: true });
    });
  }

  /* ------------------------------------------------------ 3. number count-up */
  const NUMBER_TARGETS = '.stat strong, .v86-kpi strong, .dispatch-stat strong, .wp53-metrics article strong';
  const animatedValues = new WeakMap();

  function animateNumber(el) {
    const raw = (el.textContent || '').trim();
    if (!/^\d{1,9}$/.test(raw)) return;
    const target = Number(raw);
    const from = animatedValues.get(el);
    if (from === target) return;
    animatedValues.set(el, target);

    const start = typeof from === 'number' ? from : 0;
    if (start === target) return;

    const duration = 550;
    const started = performance.now();
    el.classList.add('bsa-count');

    const step = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      // easeOutCubic: fast start, soft landing
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(start + (target - start) * eased));
      if (progress < 1) raf(step);
      else el.textContent = String(target);
    };
    raf(step);
  }

  const numberObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (el instanceof HTMLElement && el.matches(NUMBER_TARGETS)) animateNumber(el);
    }
  });

  function watchNumbers() {
    document.querySelectorAll(NUMBER_TARGETS).forEach((el) => {
      numberObserver.observe(el, { childList: true, characterData: true, subtree: true });
      const initial = (el.textContent || '').trim();
      if (/^\d{1,9}$/.test(initial)) animatedValues.set(el, Number(initial));
    });
  }

  /* --------------------------------------------------------------- 4. toast */
  function watchToast() {
    const toast = document.getElementById('toast');
    if (!toast) return;
    const sync = () => {
      const visible = toast.style.display !== 'none' && toast.textContent.trim() !== '';
      toast.classList.toggle('bsa-show', visible);
    };
    new MutationObserver(sync).observe(toast, {
      attributes: true, attributeFilter: ['style', 'class'], childList: true, characterData: true, subtree: true,
    });
    sync();
  }

  /* ------------------------------------------------- 5. comfort: scroll to top */
  function smoothScrollTop() {
    if (window.scrollY < 240) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element
      ? event.target.closest('.navbtn, .sidebar-tab, [data-page], [data-bs76-page]')
      : null;
    if (!target) return;
    // let the SPA swap the view first, then glide to the top
    window.setTimeout(smoothScrollTop, 80);
  }, true);

  /* --------------------------------------- 6. keyboard: skip to main content */
  function addSkipLink() {
    const main = document.getElementById('main') || document.getElementById('workspace');
    if (!main || document.querySelector('.bsa-skip')) return;
    const link = document.createElement('a');
    link.className = 'bsa-skip';
    link.href = '#' + main.id;
    link.textContent = 'Asosiy mazmunga o‘tish';
    link.style.cssText = [
      'position:fixed', 'left:12px', 'top:-60px', 'z-index:9999',
      'padding:10px 16px', 'border-radius:10px', 'background:#111820', 'color:#fff',
      'font:600 13px/1.2 system-ui,sans-serif', 'text-decoration:none',
      'transition:top .18s ease', 'box-shadow:0 8px 24px rgba(0,0,0,.45)',
    ].join(';');
    link.addEventListener('focus', () => { link.style.top = '12px'; });
    link.addEventListener('blur', () => { link.style.top = '-60px'; });
    document.body.insertBefore(link, document.body.firstChild);
  }

  /* ------------------------------------------- 7. keyboard: "/" focuses search */
  function addSearchShortcut() {
    const SEARCH = '.staff-find-row input, input[type="search"], input[name="q"]';
    document.addEventListener('keydown', (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const active = document.activeElement;
      if (active && /^(input|textarea|select)$/i.test(active.tagName)) return;
      if (active && active.isContentEditable) return;
      const field = Array.from(document.querySelectorAll(SEARCH))
        .find((el) => el.offsetParent !== null && !el.disabled && !el.readOnly);
      if (!field) return;
      event.preventDefault();
      field.focus();
      field.select?.();
    });
  }

  /* --------------------------------------------------------------- boot-up */
  function start() {
    watchViews();
    revealAll();
    watchNumbers();
    watchToast();
    addSkipLink();
    addSearchShortcut();

    // SPA re-renders: re-scan containers and numbers a moment later
    let timer = 0;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        revealAll();
        watchNumbers();
      }, 350);
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
