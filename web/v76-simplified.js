/* v76: presentation/navigation improvements, retaining existing routing, API and role checks. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const ru = () => (document.documentElement.lang || 'uz').toLowerCase().startsWith('ru');
    const translate = () => {
        const key = ru() ? 'ru' : 'uz';
        document.querySelectorAll('[data-uz][data-ru]').forEach(el => {
            const text = el.getAttribute(`data-${key}`);
            if (text != null && el.textContent !== text) el.textContent = text;
        });
    };
    const admin = () => typeof S !== 'undefined' && S.staff?.role === 'admin' && !$('workspace')?.classList.contains('hidden');

    if (document.body.classList.contains('staff-page')) {
        const nav = $('worker-tabs');
        const sidebarToggle = $('sidebar-section-toggle');
        if (!nav || !sidebarToggle) return;
        const search = $('bs72-menu-search');
        const more = $('admin-more');
        const syncSearch = () => {
            const searching = Boolean(search?.value.trim());
            const matches = more.querySelector('.sidebar-tab:not(.bs72-filter-hidden):not(.hidden):not([hidden])');
            more.classList.toggle('bs76-search-empty', searching && !matches);
            if (searching && matches) more.open = true;
        };
        search?.addEventListener('input', syncSearch);
        const roleSync = () => {
            const active = admin();
            document.body.classList.toggle('bs76-admin-active', active);
            if (!active) {
                more.open = false;
                return;
            }
            nav.hidden = false;
            sidebarToggle.setAttribute('aria-expanded', 'true');
            document.querySelector('.bs72-nav-finder').hidden = false;
            syncSearch();
        };
        new MutationObserver(roleSync).observe($('workspace'), {attributes:true, attributeFilter:['class']});
        // Sidebar labels are translated by the original app: keep our group labels in sync.
        const langObserver=new MutationObserver(translate);
        langObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
        translate();roleSync();
    } else {
        const go = page => {
            const origin=document.querySelector(`.topnav [data-page="${page}"]`);
            if(origin) {origin.click();}
        };
        document.querySelectorAll('[data-bs76-page]').forEach(button=>{
            button.addEventListener('click',()=>{
                go(button.dataset.bs76Page);
                // Native page navigation is triggered by the existing app.js handler.
                if(window.matchMedia('(max-width:760px)').matches)window.scrollTo({top:0,behavior:'auto'});
            });
        });
        const syncActive=()=>{
            const selected=document.querySelector('.topnav [data-page].selected')?.dataset.page;
            for(const button of document.querySelectorAll('.bs76-mobile-citizen [data-bs76-page]')){
                if(selected===button.dataset.bs76Page)button.setAttribute('aria-current','page');
                else button.removeAttribute('aria-current');
            }
        };
        document.querySelector('.topnav')?.addEventListener('click',()=>setTimeout(syncActive,0));
        const langObserver=new MutationObserver(translate);
        langObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
        translate();syncActive();
    }
})();
