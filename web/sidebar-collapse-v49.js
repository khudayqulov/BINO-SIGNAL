/* BINO SIGNAL v49: collapse menu items without changing their existing event handlers. */
(() => {
    'use strict';
    const button = document.getElementById('sidebar-section-toggle');
    const menu = document.getElementById('worker-tabs');
    if (!button || !menu) return;

    const setOpen = (open) => {
        menu.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
    };
    // Hide the whole menu on every fresh page load, as requested.
    setOpen(false);
    button.addEventListener('click', () => setOpen(menu.hidden));

    // On narrow screens, close again after selecting an item to save screen space.
    menu.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element) || !target.closest('button.sidebar-tab')) return;
        if (window.matchMedia('(max-width: 730px)').matches) setOpen(false);
    });
})();
