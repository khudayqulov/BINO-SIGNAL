/* BINO SIGNAL v92 A — visual enhancement; task rows only from already-authorized select options. */
(()=>{
  'use strict';
  const body=document.body;
  if(!body.classList.contains('bs92-gold-city'))return;
  function initializeWorker(){
  if(!body.classList.contains('wp53-worker-mode'))return false;
  const $=id=>document.getElementById(id);
  const root=$('wp53'),select=$('wp53-task-select'),metrics=root?.querySelector('.wp53-metrics'),consoleBox=$('wp74-console');
  if(!root||!select||!metrics||!consoleBox)return false;
  // v91: task finder precedes stats. Option A: hero > stats > readable task list > full work tools.
  root.insertBefore(metrics,consoleBox);
  // Visible worker shortcuts from mockup A. Every shortcut forwards to a REAL existing control.
  const quickNav=[];
  const nav=$('worker-tabs');
  if(nav){
    const existing=nav.querySelector('.wp73-sidebar-more');
    const routes=[
      {icon:'⌂',uz:'Bosh sahifa',ru:'Главная',target:null},
      {icon:'✉',uz:'Xabarlar',ru:'Сообщения',target:'wp74-go-chat'},
      {icon:'▧',uz:'Hisobotlar',ru:'Отчёты',target:'wp74-go-report'},
      {icon:'♙',uz:'Profil',ru:'Профиль',target:'wp74-profile-link'}
    ];
    for(const route of routes){
      const b=document.createElement('button');b.type='button';b.className='sidebar-tab bs92-nav-extra';
      const glyph=document.createElement('span');glyph.className='sidebar-ico';glyph.textContent=route.icon;glyph.setAttribute('aria-hidden','true');
      const label=document.createElement('span');label.textContent=route.uz;
      b.append(glyph,label);
      b.addEventListener('click',()=>{
        if(route.target){const real=$(route.target);if(real)real.click();else console.warn('BINO SIGNAL v92: shortcut target missing:',route.target);}
        else root.querySelector('.wp53-hero')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});
      });
      if(existing)nav.insertBefore(b,existing);else nav.append(b);
      quickNav.push({label,route});
    }
  }
  const dashboard=document.createElement('section');dashboard.className='bs92-dashboard';dashboard.setAttribute('aria-label','Vazifalar va xizmat hududi');
  const tasks=document.createElement('div');tasks.className='bs92-tasks';
  const head=document.createElement('div');head.className='bs92-panel-title';
  const heading=document.createElement('h3');heading.textContent='Mening vazifalarim';
  const all=document.createElement('button');all.type='button';all.className='bs92-open-all';all.textContent='Barchasini ko‘rish →';
  head.append(heading,all);
  const list=document.createElement('div');list.className='bs92-task-list';list.setAttribute('aria-live','polite');
  tasks.append(head,list);
  const area=document.createElement('div');area.className='bs92-area';
  const areaHead=document.createElement('div');areaHead.className='bs92-panel-title';
  const areaH=document.createElement('h3');areaH.textContent='Xizmat hududim';areaHead.append(areaH);
  const visual=document.createElement('div');visual.className='bs92-city-visual';
  const mark=document.createElement('span');mark.className='bs92-city-marker';mark.textContent='⌖';mark.setAttribute('aria-hidden','true');
  const city=document.createElement('strong');city.textContent='Zarafshon shahri';
  const cityText=document.createElement('small');cityText.textContent='Navoiy viloyati';
  visual.append(mark,city,cityText);
  const mapButton=document.createElement('button');mapButton.type='button';mapButton.className='bs92-area-btn';mapButton.textContent='Tanlangan vazifa xaritasi ↗';
  mapButton.addEventListener('click',()=>{const original=$('wp53-map');if(original&&!original.disabled)original.click();});
  const credit=document.createElement('small');credit.className='bs92-credit';
  credit.append('Shahar surati: Upirimqulov · ');
  const link=document.createElement('a');link.href='https://commons.wikimedia.org/wiki/File:%D0%97%D0%B0%D1%80%D0%B0%D1%84%D1%88%D0%B0%D0%BD_25_%D0%BC%D0%B0%D1%8F_2020_%D0%B3%D0%BE%D0%B4%D0%B0_(%D0%A3%D0%B7%D0%B1%D0%B5%D0%BA%D0%B8%D1%81%D1%82%D0%B0%D0%BD,_%D0%9D%D0%B0%D0%B2%D0%BE%D0%B8).jpg';
  link.target='_blank';link.rel='noopener noreferrer';link.textContent='CC BY-SA 4.0';credit.append(link);
  area.append(areaHead,visual,mapButton,credit);dashboard.append(tasks,area);
  root.insertBefore(dashboard,consoleBox);
  const ru=()=>{try{return localStorage.getItem('bino_lang')==='ru'||localStorage.getItem('bino_language')==='ru';}catch{return false;}};
  function tr(){const r=ru();quickNav.forEach(({label,route})=>label.textContent=r?route.ru:route.uz);heading.textContent=r?'Мои задачи':'Mening vazifalarim';all.textContent=r?'Все задачи →':'Barchasini ko‘rish →';areaH.textContent=r?'Моя зона обслуживания':'Xizmat hududim';city.textContent=r?'Зарафшан':'Zarafshon shahri';cityText.textContent=r?'Навоийская область':'Navoiy viloyati';mapButton.textContent=r?'Карта выбранной задачи ↗':'Tanlangan vazifa xaritasi ↗';}
  function openTools(){
    consoleBox.hidden=false;
    if(consoleBox.classList.contains('hidden'))consoleBox.classList.remove('hidden');
    consoleBox.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});
  }
  all.addEventListener('click',openTools);
  function icon(label){const s=label.toLowerCase();if(/suv|вод|quvur|truba/.test(s))return '💧';if(/chiroq|yoritg|свет|elektr/.test(s))return '✦';if(/yo.l|дорог|asfalt|ko.cha/.test(s))return '▱';if(/chiqindi|мусор/.test(s))return '▤';return '▣';}
  function paint(){
    tr();list.replaceChildren();
    const options=[...select.options].filter(x=>x.value&&x.textContent.trim()).slice(0,5);
    mapButton.disabled=!select.value||select.disabled;
    if(select.disabled){const e=document.createElement('p');e.className='bs92-no-task';e.textContent=ru()?'Не удалось загрузить задачи. Проверьте соединение и обновите страницу.':'Vazifalarni yuklab bo‘lmadi. Aloqani tekshiring va yangilang.';list.append(e);return;}
    if(!options.length){const e=document.createElement('p');e.className='bs92-no-task';e.textContent=ru()?'Новых задач пока нет. Назначенные задачи появятся здесь.':'Hozircha biriktirilgan vazifa yo‘q. Yangi vazifalar shu yerda ko‘rinadi.';list.append(e);return;}
    options.forEach(opt=>{
      const row=document.createElement('button');row.type='button';row.className='bs92-task-row';row.setAttribute('aria-current',select.value===opt.value?'true':'false');
      const ico=document.createElement('span');ico.className='bs92-task-icon';ico.textContent=icon(opt.textContent);ico.setAttribute('aria-hidden','true');
      const copy=document.createElement('span');copy.className='bs92-task-copy';
      const title=document.createElement('strong');title.textContent=opt.textContent;
      const sub=document.createElement('small');sub.textContent=ru()?'Открыть задачу':'Vazifani ochish';copy.append(title,sub);
      const arrow=document.createElement('span');arrow.className='bs92-task-chevron';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');
      row.append(ico,copy,arrow);
      row.addEventListener('click',()=>{
        select.value=opt.value;select.dispatchEvent(new Event('change',{bubbles:true}));paint();
        // original worker-pro summary/editor retains all permissions and state validations
        const editor=root.querySelector('.wp53-primary');if(editor){editor.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});}
      });list.append(row);
    });
  }
  let queued=false;
  function refresh(){if(queued)return;queued=true;queueMicrotask(()=>{queued=false;paint()});}
  const observer=new MutationObserver(refresh);
  observer.observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
  select.addEventListener('change',refresh);
  const language=$('workspace');if(language)language.addEventListener('click',e=>{if(e.target.closest('.staff-lang-trigger'))setTimeout(paint,150)});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)paint()});
  paint();
  return true;
  }
  if(!initializeWorker()){
    const gate=new MutationObserver(()=>{if(initializeWorker())gate.disconnect()});
    gate.observe(body,{attributes:true,attributeFilter:['class']});
  }
})();
