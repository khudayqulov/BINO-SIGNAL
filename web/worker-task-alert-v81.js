/* BINO SIGNAL v81 — worker-only unread assignment menu.
 * Persisted server-side; no duplicate worker tasks in localStorage.
 */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const root = $('v81-task-alert');
    const button = $('v81-task-toggle');
    const list = $('v81-task-list');
    if (!root || !button || !list) return;
    const isWorker = () => document.body.classList.contains('wp53-worker-mode') &&
        !$('workspace').classList.contains('hidden');
    const isRu = () => document.documentElement.lang.toLowerCase().startsWith('ru');
    const t = (uz,ru) => isRu() ? ru : uz;
    let items = [], count = 0, busy = false, session = '', active = false;
    const token = () => sessionStorage.getItem('bino_staff') || '';
    const reset = () => {
        session = '';
        active = false;
        items = [];
        count = 0;
        root.hidden = true;
        root.classList.add('hidden');
        root.classList.remove('v81-has-new');
        list.hidden = true;
        button.setAttribute('aria-expanded','false');
        list.replaceChildren();
        $('v81-nav-count').hidden = true;
        $('v81-task-count').textContent = '0';
    };
    async function request(url, options={}) {
        const current = token();
        if (!current) throw Error('Sessiya topilmadi');
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
            const resp = await fetch(url, {
                method: options.method || 'GET', cache:'no-store', signal: controller.signal,
                headers:{'X-Bino-Staff-Token':current}
            });
            if (!resp.ok) throw Error(resp.status === 401 || resp.status === 403
                ? t('Sessiya yoki ruxsatni tekshiring','Проверьте доступ')
                : t('Vazifalar serverdan olinmadi','Не удалось загрузить задания') + ` (HTTP ${resp.status})`);
            return await resp.json();
        } finally { clearTimeout(timeout); }
    }
    const line = (text, cls='v81-task-empty') => {
        const p = document.createElement('p');
        p.className = cls;
        p.textContent = text;
        return p;
    };
    function render() {
        if (!isWorker()) { reset(); return; }
        root.hidden=false;
        root.classList.remove('hidden');
        root.classList.toggle('v81-has-new', count > 0);
        $('v81-task-heading').textContent=t('Yangi vazifalar','Новые задания');
        $('v81-task-subtitle').textContent=count
            ? t('Sizga yangi ish biriktirildi','Вам назначено новое задание')
            : t('Yangi vazifa yo‘q','Новых заданий нет');
        $('v81-task-count').textContent=count > 99 ? '99+' : String(count);
        const navBadge = $('v81-nav-count');
        navBadge.hidden = count === 0;
        navBadge.textContent = count > 99 ? '99+' : String(count);
        list.replaceChildren();
        if(!count) {list.append(line(t('Hozir yangi vazifa yo‘q.','Новых заданий пока нет.'))); return;}
        for (const item of items) {
            const box=document.createElement('article'); box.className='v81-task-entry';
            const title=document.createElement('strong');title.textContent=String(item.title || t('Yangi ish','Новое задание'));
            const address=document.createElement('small');address.textContent='⌖ '+String(item.address || t('Manzil belgilanmagan','Адрес не указан'));
            const open=document.createElement('button');open.type='button';open.className='v81-task-open';
            open.textContent=t('Vazifani ko‘rish ↗','Открыть задание ↗');
            open.addEventListener('click',()=>openTask(item,open));
            box.append(title,address,open);list.append(box);
        }
        if (count>items.length) list.append(line(t(`Yana ${count-items.length} ta vazifa.`, `Ещё ${count-items.length} заданий.`)));
    }
    async function refresh() {
        if (!isWorker() || busy || document.hidden) return;
        const requestedToken=token();
        if (!requestedToken) {reset();return;}
        busy=true;
        try {
            const data=await request('/api/staff/new-tasks');
            // Worker may have logged out or switched accounts while request was pending.
            if (requestedToken !== token() || !isWorker()) return;
            session=requestedToken;
            count=Math.max(0,Number(data.count)||0);
            items=Array.isArray(data.items) ? data.items : [];
            render();
        } catch (error) {
            if (isWorker() && requestedToken === token()) {
                root.hidden=false;root.classList.remove('hidden');
                list.replaceChildren(line(t('Vazifalarni tekshirib bo‘lmadi. Qayta urinib ko‘ring.','Не удалось проверить задания. Повторите.'),'v81-task-error'));
                $('v81-task-subtitle').textContent=t('Server bilan aloqa yo‘q','Нет связи с сервером');
            }
        } finally {busy=false;}
    }
    async function ensureTaskLoaded(issueId) {
        const selector=$('wp53-task-select');
        const has=()=>Array.from(selector?.options||[]).some(o=>o.value===String(issueId));
        if (has()) return true;
        // Attach the listener before requesting a refresh (avoid missing instant responses).
        return await new Promise(resolve=>{
            let timer;
            const finish=()=>{clearTimeout(timer);document.removeEventListener('bino:worker-summary',listener);resolve(has());};
            const listener=e=>{if(e.detail?.role==='worker')finish();};
            document.addEventListener('bino:worker-summary',listener);
            timer=setTimeout(finish,9000);
            try {
                if(typeof window.wp53Sync === 'function') window.wp53Sync();
                else finish();
            } catch { finish(); }
        });
    }
    async function openTask(item,openButton) {
        if (!isWorker())return;
        const userToken=token();
        openButton.disabled=true;
        try {
            // Open the worker's task view first. Never acknowledge tasks silently.
            $('worker-tabs').querySelector('[data-worker-tab="current"]')?.click();
            const loaded=await ensureTaskLoaded(item.issue_id);
            if(!loaded || !isWorker() || token()!==userToken) throw Error(t('Vazifa yuklanmadi; yangilang.','Задание не загрузилось.'));
            const picker=$('wp53-task-select');
            picker.value=String(item.issue_id);
            picker.dispatchEvent(new Event('change',{bubbles:true}));
            $('wp53-task-data').scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
            await request('/api/staff/new-tasks/'+encodeURIComponent(item.notification_id)+'/read',{method:'POST'});
            if(isWorker() && userToken===token()){
                list.hidden=true;button.setAttribute('aria-expanded','false');
                await refresh();
            }
        } catch(err) {
            if(!isWorker() || userToken!==token())return;
            list.hidden=false;
            const message=line(err.message||t('Xatolik yuz berdi','Произошла ошибка'),'v81-task-error');
            list.prepend(message);
        } finally {openButton.disabled=false;}
    }
    button.addEventListener('click',()=>{
        if(!isWorker())return;
        list.hidden=!list.hidden;
        button.setAttribute('aria-expanded',String(!list.hidden));
        if(!list.hidden) refresh();
    });
    // Poll only while the worker is logged in, without push permission or new dependencies.
    const syncRole = () => {
        if (!isWorker()) {reset();return;}
        if(!active || session!==token()) {active=true;session=token();refresh();}
    };
    new MutationObserver(syncRole).observe(document.body,{attributes:true,attributeFilter:['class']});
    new MutationObserver(syncRole).observe($('workspace'),{attributes:true,attributeFilter:['class']});
    new MutationObserver(()=>{if(isWorker())render();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    window.addEventListener('focus',refresh);
    setInterval(refresh,30000);
    syncRole();
})();
