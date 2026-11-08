/* BINO SIGNAL v74 · Quick worker UI. Navigation layer only: reuses v53/v70 API handlers.
 * Admin screens, stored accounts, and database schemas are untouched.
 */
(() => {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const consoleBox = $('wp74-console');
    const select = $('wp53-task-select');
    const workerRoot = $('wp53');
    const legacy = $('wp73-legacy-wrap');
    const planner = $('wp73-week-toggle');
    const tabs = $('worker-tabs');
    const finder = $('wp74-search');
    const results = $('wp74-results');
    if (!consoleBox || !select || !workerRoot || !legacy || !planner || !tabs || !finder || !results) return;

    const worker = () => document.body.classList.contains('wp53-worker-mode') && !workerRoot.hidden;
    const ru = () => document.documentElement.lang.toLowerCase().startsWith('ru');
    const t = (uz, russian) => ru() ? russian : uz;
    const taskOptions = () => Array.from(select.options).filter((o) => o.value);
    const hasTask = () => Boolean(select.value) && !select.disabled && taskOptions().some(o => o.value === select.value);
    let initializedWorker = false;
    let lastCount = -1;

    const message = (uz, russian) => { $('wp74-feedback').textContent = t(uz, russian); };
    const go = (node) => {
        if (!node) return;
        node.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth', block:'start'});
    };
    function clearResults() { results.replaceChildren(); results.hidden = true; }
    function syncSelection() {
        const count = taskOptions().length;
        $('wp74-task-count').textContent = select.disabled
            ? t('Vazifalar yuklanmadi', 'Не удалось загрузить')
            : (count === 0 ? t('Hozircha vazifa yo‘q', 'Пока нет задач') : t(`${count} ta vazifa`, `${count} задач`));
        const available = hasTask();
        $('wp74-selected').textContent = available
            ? (t('Tanlandi: ', 'Выбрано: ') + select.selectedOptions[0].textContent)
            : (select.disabled ? t('Yuklash xatosi. «Yangilash»ni bosing.', 'Ошибка загрузки. Нажмите «Обновить».')
               : t('Vazifa hali tanlanmadi. Qidiruv yoki ro‘yxatdan tanlang.', 'Задача не выбрана. Выберите из поиска или списка.'));
        for(const id of ['wp74-go-photo','wp74-go-chat','wp74-go-report']) $(id).disabled = !available;
        // Search suggestions are intentionally generated from rendered task options:
        // no new API, token handling, or extra data copies.
        if (lastCount !== count && !finder.value.trim()) clearResults();
        lastCount = count;
    }
    function renderMatches() {
        const query = finder.value.trim().toLocaleLowerCase();
        clearResults();
        if (!query) return;
        const matches = taskOptions().filter(o => o.textContent.toLocaleLowerCase().includes(query)).slice(0,7);
        if (!matches.length) {
            const msg = document.createElement('p');
            msg.className = 'wp74-no-match';
            msg.textContent = t('Mos vazifa topilmadi. Manzil yoki muammo nomini boshqacha yozing.', 'Задачи не найдены. Уточните адрес или название проблемы.');
            results.append(msg);
        }
        for (const o of matches) {
            const btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'wp74-result';
            btn.textContent = o.textContent;
            btn.addEventListener('click', () => {
                select.value = o.value;
                select.dispatchEvent(new Event('change', {bubbles:true}));
                finder.value = '';
                clearResults();
                syncSelection();
                go($('wp53-task-data'));
                message('Vazifa tanlandi. Endi ish bosqichini belgilang.', 'Задача выбрана. Укажите этап работы.');
            });
            results.append(btn);
        }
        results.hidden = false;
    }
    function openTaskEditor() {
        const current = tabs.querySelector('[data-worker-tab="current"]');
        // The directory router can hide the worker controls. Restore the task screen.
        if (current) current.click();
        return current;
    }
    function openReport() {
        if (!hasTask()) { message('Avval vazifani tanlang.', 'Сначала выберите задачу.'); return; }
        openTaskEditor();
        legacy.open = true;
        requestAnimationFrame(() => {
            const issueId = Number(select.value);
            const taskCard = Array.from(document.querySelectorAll('#staff-issues .task'))
                .find(node => Number(node.dataset.issueId) === issueId);
            if (taskCard) taskCard.click(); // Reuse the existing, permission-checked final report form.
            go(taskCard ? $('staff-detail') : legacy);
            if (taskCard) $('staff-detail')?.setAttribute('tabindex', '-1');
            if (taskCard) $('staff-detail')?.focus({preventScroll:true});
        });
        message('Hisobot oynasida bajarilgan ishni yozing va tekshiruvga yuboring.', 'Опишите выполненную работу и отправьте на проверку.');
    }
    function openPhoto() {
        if (!hasTask()) return;
        $('wp70-photo-details').open = true;
        go($('wp70-photo-details'));
    }
    function openChat() {
        if (!hasTask()) return;
        $('wp70-open-chat').click();
    }
    function openTask() {
        openTaskEditor();
        go($('wp53-task-select'));
        select.focus({preventScroll:true});
    }
    function openPlan() {planner.open = true;go(planner);}
    function setTranslations() {
        const rows = [
            ['wp74-step-label','1-QADAM / VAZIFANI TOPISH','ШАГ 1 / НАЙТИ ЗАДАЧУ'],
            ['wp74-title','Qaysi vazifani bajarasiz?','Какую задачу вы выполняете?'],
            ['wp74-help-line','Manzil yoki muammo nomini yozing. Kerakli vazifani bir bosishda oching.','Введите адрес или проблему, чтобы быстро открыть нужную задачу.'],
            ['wp74-search-label','Vazifani qidirish','Поиск задачи'],
            ['wp74-date-title','Ish sanasini rejalash','Запланировать дату'],
            ['wp74-map-title','Manzil va yo‘nalish','Адрес и маршрут'],
            ['wp74-profile-link-label','Mening profilim','Мой профиль'],
            ['wp74-go-plan','▦ Haftalik reja','▦ План недели'],
            ['wp74-refresh','↻ Yangilash','↻ Обновить'],
        ];
        for (const [id, uz, russian] of rows) if($(id)) $(id).textContent = t(uz,russian);
        const shortcuts = [
            ['wp74-go-task','Vazifani bajarish','Bosqichni belgilang','Выполнить задачу','Указать этап'],
            ['wp74-go-photo','Foto-hisobot','Oldin va keyin','Фотоотчёт','До и после'],
            ['wp74-go-chat','Admin bilan aloqa','Xabar / yordam','Связь с админом','Сообщение / помощь'],
            ['wp74-go-report','Yakuniy hisobot','Tasdiqqa yuborish','Итоговый отчёт','На проверку'],
        ];
        for (const [id, titleUz, subUz, titleRu, subRu] of shortcuts) {
            $(id).querySelector('strong').textContent = t(titleUz,titleRu);
            $(id).querySelector('small').textContent = t(subUz,subRu);
        }
        finder.placeholder = t('Masalan: 4-mikrorayon, 12-uy yoki suv', 'Например: 4-й микрорайон, дом 12 или вода');
        $('wp74-steps').textContent = ''; // regenerated as simple text, no duplicate translated nodes
        const steps = ru() ? ['① Выберите задачу','② Выполните работу','③ Отправьте отчёт'] : ['① Vazifani tanlang','② Ishni bajaring','③ Hisobot yuboring'];
        steps.forEach((value,index) => {
            if(index){const arrow=document.createElement('span'); arrow.textContent='→';arrow.setAttribute('aria-hidden','true');$('wp74-steps').append(arrow);}
            const node=document.createElement('span');node.textContent=value;$('wp74-steps').append(node);
        });
        const current = tabs.querySelector('[data-worker-tab="current"] [data-t="current_tasks"]');
        const history = tabs.querySelector('[data-worker-tab="history"] [data-t="work_history"]');
        if (worker() && current) current.textContent=t('Vazifalarim','Мои задачи');
        if (worker() && history) history.textContent=t('Ish tarixi','История работ');
        const more = $('wp73-sidebar-more-label');
        if (worker() && more) more.textContent=t('Yana','Ещё');
        const subtitle = workerRoot.querySelector('.wp53-hero p');
        if (worker() && subtitle) subtitle.textContent=t('Vazifani toping va ishni bir oynadan boshqaring.','Находите и выполняйте задачи в одном месте.');
        syncSelection();
    }
    function applyRole() {
        const active = worker();
        consoleBox.hidden = !active;
        if (!active) {
            // Admin keeps access to the original planning and map fields.
            $('wp74-date-option').open = true;
            $('wp74-map-option').open = true;
            initializedWorker = false;
            finder.value = '';
            clearResults();
            return;
        }
        if (!initializedWorker) {
            initializedWorker = true;
            finder.value = '';
            clearResults();
            $('wp74-date-option').open = false;
            $('wp74-map-option').open = false;
            $('wp73-sidebar-more').open = false;
        }
        setTranslations();
    }
    finder.addEventListener('input', renderMatches);
    finder.addEventListener('keydown', e => {
        if (e.key === 'Escape') {finder.value='';clearResults();}
        if (e.key === 'Enter' && !results.hidden) {e.preventDefault(); results.querySelector('button')?.click();}
    });
    $('wp74-search-clear').addEventListener('click', () => {finder.value='';clearResults();finder.focus();});
    select.addEventListener('change', () => {syncSelection();clearResults();});
    $('wp74-go-task').addEventListener('click', openTask);
    $('wp74-go-photo').addEventListener('click',openPhoto);
    $('wp74-go-chat').addEventListener('click',openChat);
    $('wp74-go-report').addEventListener('click',openReport);
    $('wp74-profile-link').addEventListener('click',()=>{$('my-directory-tab').click();$('wp73-sidebar-more').open=false;});
    $('wp74-go-plan').addEventListener('click',openPlan);
    $('wp74-refresh').addEventListener('click',()=>{$('wp53-reload').click(); message('Vazifalar yangilanmoqda…','Обновление задач…');});
    // Existing summary renderer populates <option> asynchronously.
    const selectObserver = new MutationObserver(() => {
        if(worker()) { syncSelection(); if(finder.value.trim()) renderMatches(); }
    });
    selectObserver.observe(select,{childList:true});
    const roleObserver = new MutationObserver(applyRole);
    roleObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
    roleObserver.observe(workerRoot,{attributes:true,attributeFilter:['hidden']});
    roleObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    applyRole();
})();
