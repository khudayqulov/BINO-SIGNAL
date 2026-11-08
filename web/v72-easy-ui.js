/* v72: usability improvements only. Existing auth, actions and data remain unchanged. */
(()=>{
  'use strict';
  const el=id=>document.getElementById(id);
  const loc=i=>window.BinoIssueLocation?.label(i)||i?.address||'Manzil ko‘rsatilmagan';
  window.binoPlaceLabel=loc;
  if(document.body.classList.contains('staff-page')){
    const nav=el('worker-tabs');const toggle=el('sidebar-section-toggle');
    if(!nav||!toggle)return;
    // Menu filters work on actual items; never remove existing click event handlers.
    const holder=document.createElement('div');holder.className='bs72-nav-finder';
    const input=document.createElement('input');input.type='search';input.id='bs72-menu-search';
    input.placeholder='🔎 Bo‘lim nomini qidiring';input.setAttribute('aria-label','Menyudan bo‘lim qidirish');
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
    const empty=document.createElement('p');empty.id='bs72-menu-empty';empty.className='bs72-empty';empty.textContent='Mos bo‘lim topilmadi';empty.hidden=true;nav.append(empty);
    input.addEventListener('input',filter);
    // Quick actions reflect current role and route to original elements (no duplicate flows).
    const quick=document.createElement('nav');quick.className='bs72-quick';quick.setAttribute('aria-label','Tezkor harakatlar');
    const label=document.createElement('strong');label.textContent='Tezkor o‘tish';quick.append(label);
    const items=[['admin-command-tab','🏠 Boshqaruv','admin'],['admin-map-tab','🗺️ Shahar xaritasi','admin'],['admin-employees-tab','👥 Xodimlar','admin'],['dispatch-tab','📋 Taqsimlash','admin'],['smart-city-tab','🧠 Aqlli boshqaruv','admin'],['', '📋 Vazifalar','worker'],['', '🕒 Tarix','worker']];
    const buttons=[];
    items.forEach(([id,name,role],idx)=>{
      const b=document.createElement('button');b.type='button';b.textContent=name;
      b.dataset.role=role;b.className='bs72-quick-btn';
      b.addEventListener('click',()=>{
        if(role==='worker')document.querySelectorAll('[data-worker-tab]')[idx===5?0:1]?.click();
        else el(id)?.click();
      });quick.append(b);buttons.push(b);
    });
    const content=document.querySelector('.staff-content');if(content)content.prepend(quick);
    function update(){
      const admin=typeof S !== 'undefined' && S.staff?.role==='admin';
      quick.hidden=!(typeof S !== 'undefined' && S.staff);
      buttons.forEach(b=>{b.hidden=b.dataset.role!==(admin?'admin':'worker');});
      if(!input.value)filter();
    }
    // Login is async, so watch the authenticated workspace rather than assuming a role.
    const target=el('workspace')||el('login-view');
    const obs=new MutationObserver(update);if(target)obs.observe(target,{attributes:true,attributeFilter:['class']});
    update();
  }else{
    // Citizen menu: keep the original page routing while clarifying each destination.
    const nav=document.querySelector('.topnav');if(!nav)return;
    const names={'home':'🏠 Bosh sahifa','issues':'📋 Murojaatlar','new':'＋ Muammo yuborish','track':'👤 Kabinetim','employees':'👷 Xodimlar'};
    nav.querySelectorAll('button[data-page]').forEach(b=>{
      const name=names[b.dataset.page];if(!name)return;
      // Keep notification badge and its update target intact.
      if(b.dataset.page==='track'){const badge=b.querySelector('#citizen-v39-nav-badge');b.replaceChildren(document.createTextNode(name+' '));if(badge)b.append(badge);}
      else b.textContent=name;
      b.setAttribute('aria-label',name);
    });
  }
})();
