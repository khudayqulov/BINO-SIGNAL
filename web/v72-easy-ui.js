/* v72: usability improvements only. Existing auth, actions and data remain unchanged. */
(()=>{
  'use strict';
  if(!document.body.classList.contains('staff-page'))return;
  const el=id=>document.getElementById(id);
  const ru=()=>document.documentElement.lang==='ru';
  const tr=(uz,r)=>ru()?r:uz;
  const loc=i=>window.BinoIssueLocation?.label(i)||i?.address||tr('Manzil ko‘rsatilmagan','Адрес не указан');
  window.binoPlaceLabel=loc;
  const nav=el('worker-tabs');const toggle=el('sidebar-section-toggle');
  if(!nav||!toggle)return;
  const holder=document.createElement('div');holder.className='bs72-nav-finder';
  const input=document.createElement('input');input.type='search';input.id='bs72-menu-search';
  holder.append(input);nav.before(holder);
  function showSearch(){holder.hidden=nav.hidden;}
  toggle.addEventListener('click',()=>setTimeout(showSearch,0));showSearch();
  nav.addEventListener('click',()=>{setTimeout(showSearch,0);});
  const visibleButtons=()=>Array.from(nav.querySelectorAll('button.sidebar-tab, a.sidebar-tab'))
    .filter(b=>!b.hidden&&!b.classList.contains('hidden'));
  function filter(){
    const term=input.value.trim().toLocaleLowerCase();
    for(const b of nav.querySelectorAll('.sidebar-tab')){
      const ok=!term||b.textContent.toLocaleLowerCase().includes(term);
      b.classList.toggle('bs72-filter-hidden',!ok);
    }
    el('bs72-menu-empty').hidden=visibleButtons().some(b=>!b.classList.contains('bs72-filter-hidden'));
  }
  const empty=document.createElement('p');empty.id='bs72-menu-empty';empty.className='bs72-empty';empty.hidden=true;nav.append(empty);
  input.addEventListener('input',filter);

  const quick=document.createElement('nav');quick.className='bs72-quick';
  const label=document.createElement('strong');quick.append(label);
  const items=[
    ['admin-command-tab','🏠 Boshqaruv','🏠 Управление','admin'],
    ['admin-map-tab','🗺️ Shahar xaritasi','🗺️ Карта города','admin'],
    ['admin-employees-tab','👥 Xodimlar','👥 Сотрудники','admin'],
    ['dispatch-tab','📋 Taqsimlash','📋 Распределение','admin'],
    ['smart-city-tab','🧠 Aqlli boshqaruv','🧠 Умное управление','admin'],
    ['','📋 Vazifalar','📋 Задачи','worker'],
    ['','🕒 Tarix','🕒 История','worker']
  ];
  const buttons=[];
  items.forEach(([id,uz,r,role],idx)=>{
    const b=document.createElement('button');b.type='button';b.textContent=uz;
    b.dataset.role=role;b.dataset.uz=uz;b.dataset.ru=r;b.className='bs72-quick-btn';
    b.addEventListener('click',()=>{
      if(role==='worker')document.querySelectorAll('[data-worker-tab]')[idx===5?0:1]?.click();
      else el(id)?.click();
    });quick.append(b);buttons.push(b);
  });
  const content=document.querySelector('.staff-content');if(content)content.prepend(quick);
  function translate(){
    input.placeholder=tr('🔎 Bo‘lim nomini qidiring','🔎 Поиск раздела');
    input.setAttribute('aria-label',tr('Menyudan bo‘lim qidirish','Поиск раздела в меню'));
    empty.textContent=tr('Mos bo‘lim topilmadi','Раздел не найден');
    quick.setAttribute('aria-label',tr('Tezkor harakatlar','Быстрые действия'));
    label.textContent=tr('Tezkor o‘tish','Быстрый переход');
    buttons.forEach(b=>{b.textContent=ru()?b.dataset.ru:b.dataset.uz;});
  }
  function update(){
    const admin=typeof S!=='undefined'&&S.staff?.role==='admin';
    quick.hidden=!(typeof S!=='undefined'&&S.staff);
    buttons.forEach(b=>{b.hidden=b.dataset.role!==(admin?'admin':'worker');});
    if(!input.value)filter();
  }
  const target=el('workspace')||el('login-view');
  const obs=new MutationObserver(update);if(target)obs.observe(target,{attributes:true,attributeFilter:['class']});
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  translate();update();
})();
