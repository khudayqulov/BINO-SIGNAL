/* BINO SIGNAL v105 · Navigation repair. No new routes, roles, API endpoints or credentials.
 * Preserve the original handlers, supplementing only shortcuts that had no visible result.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const languageIsRu = () => document.documentElement.lang.toLowerCase().startsWith('ru');
  const words = (uz, ru) => languageIsRu() ? ru : uz;
  const worker = () => document.body.classList.contains('wp53-worker-mode') &&
    !$('workspace')?.classList.contains('hidden');
  const admin = () => typeof S !== 'undefined' && S.staff?.role === 'admin' &&
    !$('workspace')?.classList.contains('hidden');
  const notice = (uz, ru) => {
    const msg = words(uz, ru);
    if (window.BinoShared?.toast) window.BinoShared.toast(msg);
    else { const p=$('wp74-feedback'); if (p) p.textContent=msg; }
  };
  const scroll = node => {
    if (!node || node.closest('.hidden,[hidden]')) return;
    node.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  };
  function initStaff() {
    const nav=$('worker-tabs');
    if (!nav) return;
    const mainTask=nav.querySelector('[data-worker-tab="current"]');
    const history=nav.querySelector('[data-worker-tab="history"]');
    const details=$('wp73-legacy-wrap');
    const main=$('wp53');

    // bs92 adds these AFTER login. The previous shortcuts silently clicked disabled
    // buttons, so "Xabarlar" and "Hisobotlar" appeared broken without a selected task.
    // Capture only these four shortcuts; do not intercept admin/native navigation.
    nav.addEventListener('click', event => {
      if (!worker() || !(event.target instanceof Element)) return;
      const link=event.target.closest('.bs92-nav-extra');
      if (!link || !nav.contains(link)) return;
      const list=[...nav.querySelectorAll('.bs92-nav-extra')];
      const index=list.indexOf(link);
      if (index<0 || index>3) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (index===0) { // Home: return to the REAL current-task screen.
        mainTask?.click();
        setTimeout(()=>scroll(main),40);
      } else if (index===1) { // Messages: modal works even with no chosen task.
        const trigger=$('wp70-open-chat');
        if (trigger) {
          trigger.click();
          if (!$('wp70-chat-dialog')?.open) notice('Xabarlar oynasini ochib bo‘lmadi.','Не удалось открыть сообщения.');
        } else notice('Xabarlar bo‘limi topilmadi.','Раздел сообщений не найден.');
      } else if (index===2) { // Reports: task-related, guide instead of a dead click.
        const select=$('wp53-task-select');
        const action=$('wp74-go-report');
        if (select?.value && action && !action.disabled) {
          action.click();
        } else {
          if (details) { details.hidden=false; details.open=true; }
          const box=$('wp74-console'); if (box) box.hidden=false;
          scroll(select || details || main);
          notice('Hisobot uchun avval vazifani tanlang.',
                 'Чтобы отправить отчёт, сначала выберите задачу.');
        }
      } else if (index===3) { // Profile: open authorized directory.
        const profile=$('my-directory-tab');
        if (profile && !profile.classList.contains('hidden')) profile.click();
        else $('staff-profile-open')?.click();
        setTimeout(()=>scroll($('directory-workspace')),30);
      }
    }, true);

    // Original task/history filtering must run first; then reveal where the data is.
    nav.addEventListener('click', event => {
      if (!worker() || !(event.target instanceof Element)) return;
      const tab=event.target.closest('[data-worker-tab]');
      if (!tab) return;
      if (details) { details.hidden=false; details.open=true; }
      setTimeout(() => {
        const goal= tab.dataset.workerTab==='history' ? $('staff-issues') || details
                         : $('wp53') || details;
        scroll(goal);
      },45);
    });

    // Existing admin actions already have dedicated controllers; fallback only
    // when their target remains hidden after the normal click has completed.
    const adminRoutes={
      'admin-command-tab':['command','admin-command-workspace'],
      'admin-map-tab':['map','admin-map-workspace'],
      'admin-control-tab':['control','admin-control-workspace'],
      'admin-settings-tab':['settings','admin-settings-workspace'],
      'admin-employees-tab':['employees','admin-employees-workspace'],
      'admin-archive-tab':['archive','admin-employees-workspace'],
      'admin-analytics-tab':['analytics','admin-analytics-workspace'],
      'dispatch-tab':['dispatch','dispatch-workspace'],
      'directory-approval-tab':['review','directory-review-workspace'],
      'staff-add-tab':['create','admin-onboard-workspace'],
    };
    nav.addEventListener('click', event => {
      if (!admin() || !(event.target instanceof Element)) return;
      const link=event.target.closest('button.sidebar-tab');
      const route=link && adminRoutes[link.id];
      if (!route) return;
      setTimeout(() => {
        if (!admin()) return;
        const pane=$(route[1]);
        if (pane?.classList.contains('hidden') &&
            typeof window.binoDirectoryMode === 'function') {
          window.binoDirectoryMode(route[0]);
        }
        if (pane && !pane.classList.contains('hidden')) scroll(pane);
      }, 30);
    });
  }
  function initCitizen() {
    const nav=document.querySelector('.topnav');
    if (!nav) return;
    // If an older navigation script fails to switch a page, retry the EXISTING
    // public page() router. Never fake successful submissions or saved data.
    nav.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const button=event.target.closest('[data-page]');
      const name=button?.dataset.page;
      if (!name || ['login','panel'].includes(name)) return;
      setTimeout(() => {
        const target=$('page-'+name);
        if (target?.classList.contains('hidden') && typeof window.page === 'function') {
          window.page(name);
        }
      }, 40);
    });
  }
  if (document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',()=>{initStaff();initCitizen();},{once:true});
  else {initStaff();initCitizen();}
})();
