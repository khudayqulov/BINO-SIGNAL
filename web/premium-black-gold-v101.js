/* BINO SIGNAL v101: decorative glints only. The old app and button handlers remain unchanged. */
(() => {
  'use strict';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const targets = '#page-home > .hero, .wp53-hero, .bs41-hero, .staff-intro, .banner, .auth-copy';
  const decorate = (element) => {
    if (element.querySelector(':scope > .pg101-motes')) return;
    const layer = document.createElement('span');
    layer.className = 'pg101-motes';
    layer.setAttribute('aria-hidden', 'true');
    for (let index=0; index<9; index++) {
      const mote = document.createElement('i');
      mote.style.setProperty('--x', `${16 + (index * 29) % 77}%`);
      mote.style.setProperty('--y', `${12 + (index * 19) % 69}%`);
      mote.style.setProperty('--delay', `-${(index * 0.71).toFixed(2)}s`);
      layer.appendChild(mote);
    }
    element.appendChild(layer);
  };
  function init() {
    document.querySelectorAll(targets).forEach(decorate);
    // Admin command center can be rendered after authentication.
    const workspace = document.querySelector('#workspace, .staff-content');
    if (!workspace || !('MutationObserver' in window)) return;
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(targets)) decorate(node);
          node.querySelectorAll(targets).forEach(decorate);
        }
      }
    });
    observer.observe(workspace, {subtree:true,childList:true});
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', init,{once:true});
  else init();
})();
