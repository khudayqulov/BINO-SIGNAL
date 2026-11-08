/* =============================================================================
   BINO SIGNAL — LIQUID GLASS runtime
   -----------------------------------------------------------------------------
   Progressive enhancement only. Without this file the stylesheet still renders a
   complete dark-emerald glass theme; this adds the living light:
     • the fixed aurora field behind every panel
     • a pointer-tracked specular highlight on the main glass surfaces
     • a light parallax on the aurora
     • a "lit" pass that marks interactive panels
   No dependencies, no network, no storage, no page markup rewrite.
   ========================================================================== */
(() => {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const root = document.documentElement;

  /* ------------------------------------------------- fluid glass inside hero */
  function mountFluid() {
    const hosts = document.querySelectorAll('.hero, .bs41-hero, .auth-form');
    hosts.forEach((host) => {
      if (host.querySelector(':scope > .lg-fluid')) return;
      const style = getComputedStyle(host);
      if (style.position === 'static') host.style.position = 'relative';
      const layer = document.createElement('div');
      layer.className = 'lg-fluid';
      layer.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 3; i++) layer.appendChild(document.createElement('i'));
      host.insertBefore(layer, host.firstChild);
    });
  }

  /* ---------------------------------------------------------- aurora field */
  function mountAurora() {
    if (document.querySelector('.lg-aurora')) return null;
    const layer = document.createElement('div');
    layer.className = 'lg-aurora';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 5; i++) layer.appendChild(document.createElement('span'));
    document.body.insertBefore(layer, document.body.firstChild);

    // Some shells paint an opaque wrapper; keep the field visible behind it.
    const shells = document.querySelectorAll('.site, .staff-page');
    shells.forEach((el) => {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'transparent' && !bg.startsWith('rgba(0, 0, 0, 0')) {
        el.style.backgroundColor = 'transparent';
        el.style.backgroundImage = 'none';
      }
    });
    return layer;
  }

  /* ------------------------------------------------- specular light on glass */
  const GLASS_SELECTOR = [
    '.stat', '.step', '.issue-card', '.form-card', '.my-report', '.tip',
    '.success-card', '.gold-note', '.panel-detail', '.task', '.login-card',
    '.v86-card', '.v86-kpi', '.bs41-card', '.bs41-hero', '.smart63-card',
    '.dispatch-card', '.dispatch-stat', '.wp53-hero', '.wp53-pane',
    '.bs76-action', '.hero', '.auth-form', '.worker-task', '.staff-topbar',
    '.staff-sidebar', '.top', '.quadrant', '.track-card'
  ].join(',');

  function collectGlass() {
    return Array.from(document.querySelectorAll(GLASS_SELECTOR)).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 120 && r.height > 70;
    });
  }

  function lightPass() {
    let glass = collectGlass();
    if (!glass.length) return;

    let frame = 0;
    let last = null;

    const paint = (target, x, y) => {
      const r = target.getBoundingClientRect();
      const px = ((x - r.left) / Math.max(r.width, 1)) * 100;
      const py = ((y - r.top) / Math.max(r.height, 1)) * 100;
      target.style.setProperty('--lg-mx', px.toFixed(1) + '%');
      target.style.setProperty('--lg-my', py.toFixed(1) + '%');
    };

    const onMove = (event) => {
      last = event;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!last) return;
        const { clientX: x, clientY: y } = last;
        for (const el of glass) {
          const r = el.getBoundingClientRect();
          const near = x > r.left - 260 && x < r.right + 260 && y > r.top - 260 && y < r.bottom + 260;
          const lit = el.classList.contains('lg-lit');
          if (near && !lit) el.classList.add('lg-lit');
          else if (!near && lit && r.width * r.height > 90000) el.classList.remove('lg-lit');
          if (near) paint(el, x, y);
        }
      });
    };

    const onLeave = () => glass.forEach((el) => el.classList.remove('lg-lit'));

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave, { passive: true });

    // Re-collect after the SPA swaps views.
    let timer = 0;
    const requery = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        glass = collectGlass();
      }, 700);
    };
    const observer = new MutationObserver(requery);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  /* ------------------------------------------------------- aurora parallax */
  function parallax(layer) {
    if (!layer || reduceMotion) return;
    let frame = 0;
    let tx = 0;
    let ty = 0;
    window.addEventListener(
      'pointermove',
      (event) => {
        tx = (event.clientX / window.innerWidth - 0.5) * 18;
        ty = (event.clientY / window.innerHeight - 0.5) * 18;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          layer.style.transform = `translate3d(${(-tx).toFixed(2)}px, ${(-ty).toFixed(2)}px, 0)`;
        });
      },
      { passive: true }
    );
  }

  /* ------------------------------------------------------------- boot-up */
  function start() {
    const layer = mountAurora();
    mountFluid();
    if (!reduceMotion) parallax(layer);
    if (finePointer && !reduceMotion) lightPass();
    root.classList.add('lg-ready');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
