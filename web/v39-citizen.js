/* BINO SIGNAL v36+37: private in-site inbox, 15s polling, cabinet history + filters. */
'use strict';
(() => {
    const byId=id=>document.getElementById(id);
    const hub=byId('citizen-v39-hub');
    if(!hub)return;
    const list=byId('citizen-v39-notifications');
    const activity=byId('citizen-v39-activity');
    const badge=byId('citizen-v39-unread');
    const mine=byId('my-issues');
    let signedIn=false, lastVersion='', hadFirstLoad=false, lastUnread=null;
    let refreshController;
    let sessionVersion=0;
    const tr=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    const status={NEW:'Yangi',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Biriktirildi',IN_PROGRESS:'Jarayonda',PENDING_REVIEW:'Tekshiruvda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
    const ru={NEW:'Новое',REVIEWING:'На рассмотрении',FORWARDED:'Назначено',IN_PROGRESS:'В работе',PENDING_REVIEW:'На проверке',RESOLVED:'Решено',REJECTED:'Отклонено'};
    function el(tag,className='',value='') {
        const node=document.createElement(tag);if(className)node.className=className;
        if(value)node.textContent=value;return node;
    }
    function when(d){if(!d)return '';const parsed=new Date(d);return Number.isNaN(parsed.getTime())?'':parsed.toLocaleString(document.documentElement.lang==='ru'?'ru-RU':'uz-UZ');}
    async function api(path, options={}){
        const res=await fetch('/api/citizen/'+path,{credentials:'same-origin',cache:'no-store',...options});
        if(!res.ok)throw Object.assign(new Error('HTTP '+res.status),{status:res.status});
        return res.json();
    }
    function clear(){
        sessionVersion++;
        signedIn=false;lastVersion='';hadFirstLoad=false;lastUnread=null;
        hub.classList.add('hidden');list.replaceChildren();activity.replaceChildren();
        badge.classList.add('hidden');badge.textContent='0';
        const navBadge=byId('citizen-v39-nav-badge');navBadge.classList.add('hidden');navBadge.textContent='0';
    }
    function applyFilters(){
        const search=byId('citizen-v39-search').value.trim().toLocaleLowerCase();
        const selected=byId('citizen-v39-status').value;
        let total=0,visible=0;
        mine.querySelectorAll('details.my-report').forEach(card=>{
            total++;
            const current=card.querySelector('[data-status]')?.dataset.status||'';
            const text=card.querySelector('summary')?.textContent.toLocaleLowerCase()||'';
            const match=(selected==='all'||(selected==='active'?!['RESOLVED','REJECTED'].includes(current):selected===current))&&(!search||text.includes(search));
            card.classList.toggle('hidden',!match);visible+=Number(match);
        });
        byId('citizen-v39-filter-count').textContent=total?tr(`${visible} / ${total} ta`,`${visible} из ${total}`):'';
    }
    function renderMessages(payload){
        const current=JSON.stringify(payload)+'|'+document.documentElement.lang;
        if(lastVersion===current)return;
        lastVersion=current;
        badge.textContent=String(payload.unread||0);
        badge.classList.toggle('hidden',!payload.unread);
        const navBadge=byId('citizen-v39-nav-badge');
        navBadge.textContent=String(payload.unread||0);navBadge.classList.toggle('hidden',!payload.unread);
        if(lastUnread!==null && payload.unread>lastUnread && !document.hidden && typeof toast==='function')
            toast(tr('🔔 Yangi bildirishnoma! Kabinetim bo‘limida ko‘ring.','🔔 Новое уведомление! Загляните в кабинет.'));
        lastUnread=payload.unread||0;
        const fragment=document.createDocumentFragment();
        if(!payload.items?.length)fragment.append(el('div','v39-empty',tr('📭 Hozircha bildirishnoma yo‘q.','📭 Пока нет уведомлений.')));
        for(const note of (payload.items||[])){
            const row=el('article','v39-notice'+(note.read?'':' is-unread'));
            const marker=el('span','v39-notice-icon',({created:'📝',assigned:'👷',progress:'📣',review:'🔎',status:'🔔'})[note.kind]||'🔔');
            const inner=el('div','v39-notice-copy');
            inner.append(el('strong','',note.text),el('small','',when(note.created_at)));
            const actions=el('div','v39-notice-actions');
            if(note.issue_id){
                const see=el('button','btn btn-light',tr('Murojaat ↗','Обращение ↗'));
                see.type='button';see.addEventListener('click',()=>{
                    const card=mine.querySelector(`details.my-report[data-issue-id="${Number(note.issue_id)}"]`);
                    if(card){byId('citizen-v39-search').value='';byId('citizen-v39-status').value='all';applyFilters();card.open=true;card.scrollIntoView({behavior:'smooth',block:'center'});}
                });actions.append(see);
            }
            if(!note.read){
                const read=el('button','btn btn-light','✓');read.type='button';
                read.setAttribute('aria-label',tr('O‘qildi deb belgilash','Отметить прочитанным'));
                read.addEventListener('click',async()=>{read.disabled=true;try{await api(`notifications/${Number(note.id)}/read`,{method:'POST'});await fetchInbox();}catch{read.disabled=false;}});
                actions.append(read);
            }
            row.append(marker,inner,actions);fragment.append(row);
        }
        list.replaceChildren(fragment);
    }
    async function fetchInbox(signal){
        if(!signedIn)return;
        const version=sessionVersion;
        const result=await api('notifications',{signal});
        if(version===sessionVersion && !signal?.aborted)renderMessages(result);
    }
    async function fetchActivity(signal){
        const items=await api('activity',{signal});
        if(signal.aborted)return;
        const fragment=document.createDocumentFragment();
        if(!items.length)fragment.append(el('li','v39-empty',tr('Hali yangilik yo‘q','Пока нет событий')));
        for(const row of items){
            const item=el('li','v39-activity-item');
            const state=(document.documentElement.lang==='ru'?ru:status)[row.status]||row.status;
            item.append(el('strong','',`${row.code} · ${state}`),el('small','',when(row.created_at)));
            item.append(el('p','',row.message||row.title));fragment.append(item);
        }
        activity.replaceChildren(fragment);
        hadFirstLoad=true;
    }
    async function refresh(force=false){
        if(refreshController||document.hidden)return;
        const controller=new AbortController();
        const {signal}=controller;
        refreshController=controller;
        try{
            const phoneStatus=await api('phone/status',{signal});
            if(signal.aborted)return;
            if(!phoneStatus.verified || !phoneStatus.cabinet){
                clear();
                return;
            }
            signedIn=true;
            await fetchInbox(signal);
            if(signal.aborted)return;
            hub.classList.remove('hidden');
            if(!byId('page-track').classList.contains('hidden') && (!hadFirstLoad||force)){
                await fetchActivity(signal);
            }
        }catch(error){
            if(!signal.aborted && (error.status===401 || error.status===403))clear();
        }finally{
            if(refreshController===controller)refreshController=undefined;
            applyFilters();
        }
    }
    byId('citizen-v39-read-all').addEventListener('click',async e=>{
        const button=e.currentTarget;
        button.disabled=true;
        try{await api('notifications/read-all',{method:'POST'});await fetchInbox();}catch{}
        finally{button.disabled=false;}
    });
    byId('citizen-v39-search').addEventListener('input',applyFilters);
    byId('citizen-v39-status').addEventListener('change',applyFilters);
    new MutationObserver(applyFilters).observe(mine,{childList:true});
    window.addEventListener('bino:citizen-changed',()=>{
        refreshController?.abort();
        refreshController=undefined;
        clear();
        refresh(true);
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});
    window.addEventListener('bino:citizen-page-changed',()=>{
        if(signedIn && !byId('page-track').classList.contains('hidden'))refresh(true);
    });
    setInterval(()=>{if(signedIn)refresh();},15000);
    refresh(true);
})();
