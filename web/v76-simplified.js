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
        const groups = [
            {titleUz:'📋 Kundalik ishlar',titleRu:'📋 Ежедневные задачи',open:true,items:['admin-command-tab','admin-control-tab','admin-map-tab','dispatch-tab','dispatch-shortages-tab']},
            {titleUz:'👥 Xodimlar va fuqarolar',titleRu:'👥 Сотрудники и граждане',open:false,items:['admin-employees-tab','admin-citizens-tab','staff-add-tab','admin-brigades-tab','directory-approval-tab']},
            {titleUz:'📊 Natijalar va hisobot',titleRu:'📊 Результаты и отчёты',open:false,items:['admin-analytics-tab','admin-archive-tab','admin-reports-tab']},
            {titleUz:'⚙️ Boshqa boshqaruv',titleRu:'⚙️ Дополнительно',open:false,items:['smart-city-tab','admin-notice-tab','admin-settings-tab']},
        ];
        const created = [];
        groups.forEach((conf, index) => {
            const details = document.createElement('details');
            details.className='bs76-admin-group admin-only hidden';
            details.dataset.bs76Group=String(index);
            details.open=conf.open;
            const summary = document.createElement('summary');
            summary.setAttribute('data-uz',conf.titleUz);
            summary.setAttribute('data-ru',conf.titleRu);
            summary.textContent=conf.titleUz;
            const content=document.createElement('div');content.className='bs76-group-content';
            details.append(summary,content);
            if(index===0){const all=document.createElement('button');all.type='button';all.className='sidebar-tab bs76-admin-proxy';all.dataset.bs76Nav='tasks';all.textContent='📋 Murojaatlar';all.setAttribute('data-uz','📋 Murojaatlar');all.setAttribute('data-ru','📋 Обращения');content.append(all);}
            for (const id of conf.items) {
                const button = $(id);
                if (button) content.appendChild(button); // Move existing element, preserving its listeners.
            }
            nav.prepend(details);
            created.push(details);
        });
        // prepend reverses order, restore the intended grouping order.
        for(const element of created)nav.appendChild(element);
        // Reinsert first to keep grouped admin actions at top of sidebar.
        for(const element of [...created].reverse())nav.prepend(element);

        const search = $('bs72-menu-search');
        const syncSearch=()=>{
            const q=(search?.value||'').trim().toLocaleLowerCase();
            for (const group of created){
                const btns=Array.from(group.querySelectorAll('.sidebar-tab'));
                const matches=btns.filter(b=>b.textContent.toLocaleLowerCase().includes(q));
                group.classList.toggle('bs76-search-empty',Boolean(q)&&!matches.length);
                if(q && matches.length)group.open=true;
            }
        };
        search?.addEventListener('input',syncSearch);
        const jump = dest => {
            if (!admin()) return;
            if(dest==='tasks') {
                const route = document.querySelector('[data-bs41-go="tasks"]');
                if(route) route.click();
                else {window.binoDirectoryMode?.('tasks'); nav.querySelector('[data-worker-tab="current"]')?.click();}
            } else if(dest==='operations') {
                // First open the workspace, then scroll to Ijro nazorati.
                $('admin-command-tab')?.click();
                window.setTimeout(() => {
                    const ops = $('bs57-operations');
                    if (!ops || ops.closest('.hidden, [hidden]')) return;

                    const header = document.querySelector('.staff-topbar');
                    const gap = (header ? header.getBoundingClientRect().height : 80) + 16;
                    const top = ops.getBoundingClientRect().top + window.scrollY - gap;

                    window.scrollTo({
                        top: Math.max(0, top),
                        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                            ? 'auto' : 'smooth'
                    });
                }, 160);
            } else $(dest)?.click();
        };
        nav.addEventListener('click',event=>{const item=event.target.closest('[data-bs76-nav]');if(item)jump(item.dataset.bs76Nav);});
        $('bs76-admin-intro')?.addEventListener('click',event=>{
            const item=event.target.closest('[data-bs76-nav]');
            if(item)jump(item.dataset.bs76Nav);
        });
        const roleSync=()=>{
            const active=admin();
            for(const group of created)group.classList.toggle('hidden',!active);
            document.body.classList.toggle('bs76-admin-active',active);
            if(active){
                if(nav.hidden){nav.hidden=false;sidebarToggle.setAttribute('aria-expanded','true');}
                const finder=document.querySelector('.bs72-nav-finder');
                if(finder) finder.hidden=false;
                syncSearch();
            }
        };
        const observer=new MutationObserver(roleSync);
        observer.observe($('workspace'),{attributes:true,attributeFilter:['class']});
        observer.observe(document.body,{attributes:true,attributeFilter:['class']});
        observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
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
