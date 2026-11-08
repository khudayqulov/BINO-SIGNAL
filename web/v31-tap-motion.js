/* BINO SIGNAL v31 – decorative one-off click feedback. No dependencies, no network calls. */
(() => {
    'use strict';
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    let active = 0;
    document.addEventListener('pointerdown', event => {
        if (event.button !== 0 || (reduced && reduced.matches) || active >= 8) return;
        // The ring is visual only; never change native click, focus, typing or submission.
        const ring = document.createElement('span');
        ring.className = 'bs31-tap-wave';
        ring.setAttribute('aria-hidden', 'true');
        ring.style.left = `${event.clientX}px`;
        ring.style.top = `${event.clientY}px`;
        document.body.appendChild(ring);
        active++;
        let removed = false;
        const clean = () => {if (removed) return;removed = true;ring.remove();active--;};
        ring.addEventListener('animationend', clean, {once:true});
        setTimeout(clean, 900); // animation disabled or navigation interrupted
    }, {passive:true});
})();
