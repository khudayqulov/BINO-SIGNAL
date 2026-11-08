/* v73: worker-only compact navigation. All existing task, history, report, chat, and upload handlers remain intact. */
(() => {
    'use strict';
    const byId = id => document.getElementById(id);
    const workspace = byId('workspace');
    const sidebar = byId('worker-tabs');
    const sectionButton = byId('sidebar-section-toggle');
    const legacy = byId('wp73-legacy-wrap');
    const plan = byId('wp73-week-toggle');
    const jump = byId('wp53-jump');
    const staffIssues = byId('staff-issues');
    const board = legacy.querySelector('.staff-board');
    const workerPanel = byId('wp53');
    if (!workspace || !sidebar || !legacy || !jump || !plan || !board || !workerPanel) return;

    const isWorker = () => document.body.classList.contains('wp53-worker-mode');
    let wasWorker = false;
    function isRu() { return document.documentElement.lang === 'ru'; }
    function updateTexts() {
        const ru = isRu();
        const summary = byId('wp73-legacy-trigger');
        const weekSummary = plan.querySelector('summary');
        const title = summary?.querySelector('strong');
        const subtitle = summary?.querySelector('small');
        const weekTitle = weekSummary?.querySelector('strong');
        const weekSub = weekSummary?.querySelector('small');
        if (title) title.textContent = ru ? 'Детали задачи и итоговый отчёт' : 'Vazifa tafsilotlari va yakuniy hisobot';
        if (subtitle) subtitle.textContent = ru ? 'Список, отчёт и отправка на проверку' : 'Ro‘yxat, izoh va admin tasdig‘iga yuborish';
        if (weekTitle) weekTitle.textContent = ru ? 'План на неделю' : 'Haftalik reja';
        if (weekSub) weekSub.textContent = ru ? 'Работы на ближайшие 7 дней' : 'Kelgusi 7 kun uchun ishlar ro‘yxati';
        const moreLabel = byId('wp73-sidebar-more-label');
        if (moreLabel) moreLabel.textContent = ru ? 'Дополнительно' : 'Qo‘shimcha';
        const navLabel = byId('sidebar-section-toggle')?.querySelector('[data-t="navigation"]');
        if (isWorker() && navLabel) navLabel.textContent = ru ? 'РАЗДЕЛЫ' : 'BO‘LIMLAR';
        if (isWorker() && jump.firstChild) { jump.firstChild.textContent = ru ? 'Итоговый отчёт ' : 'Yakuniy hisobot '; }
    }
    function syncBoardVisibility() {
        const onTasksScreen = !board.classList.contains('hidden');
        // The old staff-directory router hides the board for profile/admin views.
        // Hide our disclosure along with it, never leave an empty summary behind.
        legacy.hidden = !onTasksScreen;
        workerPanel.classList.toggle('wp73-view-hidden', isWorker() && !onTasksScreen);
    }
    function applyRole() {
        const worker = isWorker() && !workspace.classList.contains('hidden');
        if (worker && !wasWorker) {
            // One task at a time, optional views stay closed until requested.
            legacy.open = false;
            plan.open = false;
        } else if (!worker) {
            // Admin retains the full, always-visible management board.
            legacy.open = true;
        }
        wasWorker = worker;
        if (worker) {
            // Do not rely on CSS overriding the HTML hidden state.
            sidebar.hidden = false;
            sectionButton?.setAttribute('aria-expanded', 'true');
        }
        updateTexts();
        syncBoardVisibility();
    }
    // The v53 jump uses #staff-issues.scrollIntoView. Reveal the element first.
    jump.addEventListener('click', () => {
        if (!isWorker()) return;
        legacy.open = true;
        requestAnimationFrame(() => {
            (staffIssues || legacy).scrollIntoView({block:'start',behavior:'smooth'});
        });
    });
    // History and task navigation open the same proven legacy panel; no duplicate API calls.
    sidebar.addEventListener('click', ev => {
        if (!isWorker()) return;
        const target = ev.target;
        if (!(target instanceof Element)) return;
        if (target.closest('[data-worker-tab]')) {
            legacy.open = true;
            requestAnimationFrame(() => legacy.scrollIntoView({block:'start',behavior:'smooth'}));
            // Old v49 script closes the sidebar on mobile. Keep worker's 2 main items visible.
            setTimeout(() => {
                if (!isWorker()) return;
                sidebar.hidden = false;
                sectionButton?.setAttribute('aria-expanded', 'true');
            }, 0);
        }
    });
    // Refresh role after login/logout, without reading tokens or storing extra data.
    const observer = new MutationObserver(() => applyRole());
    observer.observe(document.body, {attributes:true,attributeFilter:['class']});
    observer.observe(workspace, {attributes:true,attributeFilter:['class']});
    observer.observe(document.documentElement, {attributes:true,attributeFilter:['lang']});
    observer.observe(board, {attributes:true,attributeFilter:['class']});
    applyRole();
})();
