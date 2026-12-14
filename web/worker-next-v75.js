/* BINO SIGNAL v75 — Next Task. Only the logged-in worker's own authorized tasks. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const root = $('wp75-next');
    if (!root) return;
    const select = $('wp53-task-select');
    const finder = $('wp74-search');
    let recommended = null;
    const closed = new Set(['RESOLVED','REJECTED','PENDING_REVIEW']);
    const rank = {CRITICAL:4,HIGH:3,NORMAL:2,MEDIUM:2,LOW:1};
    const isWorker = () => document.body.classList.contains('wp53-worker-mode') && !$('wp53').hidden;
    const isRu = () => document.documentElement.lang.toLowerCase().startsWith('ru');
    const t = (uz, ru) => isRu() ? ru : uz;
    const safeDate = value => {
        if (typeof value !== 'string' || !value) return null;
        const time = Date.parse(value);
        return Number.isFinite(time) ? time : null;
    };
    const safePlan = value => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
        const time=Date.parse(value+'T12:00:00Z');
        return Number.isFinite(time) ? time : null;
    };
    const issueLabel = issue => {
        try { return window.BinoIssueLocation?.label(issue) || issue.address || ''; }
        catch { return issue.address || ''; }
    };
    const timeLabel = raw => {
        const ms=safeDate(raw);
        if(ms===null) return t('Muddat belgilanmagan','Срок не указан');
        try { return new Intl.DateTimeFormat(isRu()?'ru-RU':'uz-UZ',{
            day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',
            timeZone:'Asia/Tashkent'
        }).format(ms); }
        catch { return new Date(ms).toLocaleString(); }
    };
    function nextTask(tasks) {
        const candidates = (Array.isArray(tasks) ? tasks : []).filter(task =>
            task && Number.isInteger(Number(task.issue_id)) && Number(task.issue_id)>0 &&
            !closed.has(task.status)
        );
        // Priority comes from the actual admin SLA policy / existing vote logic.
        // Among equal priority, overdue and nearest deadlines precede planned dates.
        candidates.sort((a,b) => {
            const ar=rank[a.priority]||0, br=rank[b.priority]||0;
            if(ar!==br) return br-ar;
            const ad=safeDate(a.due_at)??Infinity, bd=safeDate(b.due_at)??Infinity;
            if(ad!==bd) return ad-bd;
            const ap=safePlan(a.planned_on)??Infinity,bp=safePlan(b.planned_on)??Infinity;
            if(ap!==bp) return ap-bp;
            const astage=a.stage==='ON_SITE'?0:a.stage==='ON_ROUTE'?1:2;
            const bstage=b.stage==='ON_SITE'?0:b.stage==='ON_ROUTE'?1:2;
            if(astage!==bstage) return astage-bstage;
            return Number(a.issue_id)-Number(b.issue_id);
        });
        return candidates[0] || null;
    }
    const chip = text => {
        const tag=document.createElement('span');tag.className='wp75-chip';tag.textContent=text;return tag;
    };
    function reset() {
        recommended=null;
        root.hidden=true;
        $('wp75-start').disabled=true;
        $('wp75-address').disabled=true;
        $('wp75-chips').replaceChildren();
        $('wp75-hint').textContent='';
    }
    function render(tasks, failure=false) {
        if (!isWorker()) {reset();return;}
        root.hidden=false;
        const title=$('wp75-next-heading');
        const badge=$('wp75-badge');
        const place=$('wp75-location');
        const chips=$('wp75-chips');
        chips.replaceChildren();
        $('wp75-eyebrow').textContent=t('MENING NAVBATDAGI VAZIFAM','МОЯ СЛЕДУЮЩАЯ ЗАДАЧА');
        $('wp75-start').textContent=t('Ishni boshlash ↗','Начать работу ↗');
        $('wp75-address').textContent=t('⌖ Xaritada ko‘rish','⌖ На карте');
        $('wp75-other').textContent=t('Barcha vazifalar ↓','Все задачи ↓');
        recommended=failure?null:nextTask(tasks);
        if (!recommended) {
            badge.textContent='';badge.hidden=true;
            title.textContent=failure?t('Vazifalarni yuklab bo‘lmadi','Задачи не загрузились'):
                t('Hozir bajariladigan vazifa yo‘q','Сейчас нет активных задач');
            place.textContent=failure?t('Yangilash tugmasini bosib qayta urinib ko‘ring.','Попробуйте обновить.'):
                t('Yangi vazifa biriktirilganda shu yerda paydo bo‘ladi.','Новая задача появится здесь.');
            $('wp75-start').disabled=true;$('wp75-address').disabled=true;
            $('wp75-hint').textContent='';return;
        }
        const priority=String(recommended.priority||'').toUpperCase();
        const priorities={CRITICAL:['Kritik','Критично'],HIGH:['Yuqori','Высокий'],
            NORMAL:['Oddiy','Обычный'],MEDIUM:['O‘rtacha','Средний'],LOW:['Past','Низкий']};
        badge.hidden=false;
        badge.textContent=priorities[priority]?t(...priorities[priority]):t('Vazifa','Задача');
        badge.dataset.priority=priority;
        title.textContent=String(recommended.title||t('Nomsiz vazifa','Без названия'));
        place.textContent='⌖ '+(issueLabel(recommended)||t('Manzil belgilanmagan','Адрес не указан'));
        const due = safeDate(recommended.due_at);
        const overdue = due !== null && due <= Date.now();
        const soon = due !== null && !overdue && due - Date.now() <= 7200000;
        const warning = overdue ? t('Muddati o‘tgan','Просрочено') : t('2 soatdan kam qoldi','Осталось до 2 часов');
        const deadline = chip((overdue || soon ? '⚠ '+warning+' · ' : '◷ ')+timeLabel(recommended.due_at));
        if (overdue) deadline.classList.add('deadline-alert');
        chips.append(deadline);
        if(recommended.planned_on) chips.append(chip(t('Reja: ','План: ')+recommended.planned_on.split('-').reverse().join('.')));
        const stages={ASSIGNED:['Biriktirilgan','Назначено'],ON_ROUTE:['Yo‘lda','В пути'],ON_SITE:['Manzilda','На месте']};
        if(stages[recommended.stage]) chips.append(chip(t(...stages[recommended.stage])));
        const lat=Number(recommended.latitude),lon=Number(recommended.longitude);
        const coords=recommended.latitude != null && recommended.longitude != null &&
            Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180;
        $('wp75-start').disabled=false;
        $('wp75-address').disabled=!coords;
        $('wp75-hint').textContent=t('Tavsiya: ustuvorlik, muddat va reja bo‘yicha. Bosqichni o‘zingiz tasdiqlaysiz.',
            'Рекомендация по приоритету, сроку и плану. Этап работы подтверждается вручную.');
    }
    $('wp75-start').addEventListener('click', () => {
        if(!isWorker() || !recommended || !Array.from(select.options).some(o=>o.value===String(recommended.issue_id)))return;
        $('worker-tabs').querySelector('[data-worker-tab="current"]')?.click();
        select.value=String(recommended.issue_id);
        select.dispatchEvent(new Event('change',{bubbles:true}));
        $('wp74-selected').textContent=t('Vazifa tanlandi. Bosqichni belgilang va «Saqlash»ni bosing.',
            'Задача выбрана. Укажите этап и нажмите «Сохранить».');
        const dest=$('wp53-task-data');dest.scrollIntoView({behavior:'smooth',block:'center'});
        $('wp53-stage').focus({preventScroll:true});
    });
    $('wp75-address').addEventListener('click', () => {
        if(!isWorker() || !recommended || $('wp75-address').disabled)return;
        const lat=Number(recommended.latitude),lon=Number(recommended.longitude);
        if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
        const url='https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+
            '&mlon='+encodeURIComponent(lon)+'#map=17/'+encodeURIComponent(lat)+'/'+encodeURIComponent(lon);
        window.open(url,'_blank','noopener,noreferrer');
    });
    $('wp75-other').addEventListener('click', () => {
        if(!isWorker())return;
        finder.scrollIntoView({behavior:'smooth',block:'center'});
        finder.focus({preventScroll:true});
    });
    document.addEventListener('bino:worker-summary',e => {
        if(e.detail?.role==='worker') render(e.detail.tasks);
        else reset();
    });
    document.addEventListener('bino:worker-summary-error',()=>render([],true));
    document.addEventListener('bino:worker-summary-clear',reset);
    new MutationObserver(() => {
        if (!isWorker()) reset();
    }).observe(document.body,{attributes:true,attributeFilter:['class']});
    new MutationObserver(() => {
        if(isWorker() && !root.hidden && recommended) {
            // Re-localize displayed content when the existing language switch changes.
            const current = recommended;
            render([current]);
        }
    }).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();
