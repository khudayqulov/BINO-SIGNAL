/* BINO SIGNAL v90 - presentation layer only; no mock data and no authentication changes. */
(()=>{
  'use strict';
  if(document.body?.classList.contains('bs90-public')){
    const home=document.getElementById('page-home');
    if(!home) return;
    const bar=document.createElement('nav');
    bar.className='bs90-citizen-shortcuts';bar.setAttribute('aria-label','Tezkor xizmatlar');
    const choices=[['▤','Murojaatlarim','track'],['⌖','Xaritada ko‘rish','issues'],['▥','Statistika','stats'],['ⓘ','Qo‘llanma','guide']];
    for(const [ico,label,route] of choices){
      const b=document.createElement('button');b.className='bs90-shortcut';b.type='button';
      const mark=document.createElement('b');mark.setAttribute('aria-hidden','true');mark.textContent=ico;
      const text=document.createElement('span');text.textContent=label;b.append(mark,text);
      b.addEventListener('click',()=>{
        if(route==='guide'||route==='stats'){
          const list=route==='guide'?home.querySelector('.steps'):document.getElementById('public-stats');
          list?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
        }else{
          const trigger=document.querySelector(`.topnav [data-page="${route}"]`);
          trigger?.click();
        }
      });bar.appendChild(b);
    }
    const recent=document.createElement('section');recent.className='bs90-recent';recent.setAttribute('aria-label','So‘nggi murojaatlar');
    const header=document.createElement('div');header.className='bs90-recent-head';
    const title=document.createElement('h2');title.textContent='So‘nggi murojaatlar';
    const all=document.createElement('button');all.className='bs90-recent-more';all.type='button';all.textContent='Barchasi →';
    all.addEventListener('click',()=>document.querySelector('.topnav [data-page="issues"]')?.click());
    header.append(title,all);recent.append(header);
    const list=document.createElement('div');list.className='bs90-recent-cards';list.textContent='Murojaatlar yuklanmoqda…';recent.append(list);
    home.append(bar,recent);
    const statuses={NEW:'Yangi',PENDING_REVIEW:'Ko‘rib chiqilmoqda',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Yo‘naltirilgan',IN_PROGRESS:'Jarayonda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
    let busy=false;
    async function update(){
      if(busy)return;busy=true;
      try{
        const response=await fetch('/api/issues',{credentials:'same-origin',headers:{'Accept':'application/json'}});
        if(!response.ok)throw new Error('Murojaatlarni yuklab bo‘lmadi');
        const json=await response.json();
        const issues=Array.isArray(json)?json:Array.isArray(json.items)?json.items:[];
        list.replaceChildren();
        if(!issues.length){const e=document.createElement('p');e.textContent='Hozircha murojaatlar yo‘q.';list.append(e);return;}
        for(const i of issues.slice(0,3)){
          const card=document.createElement('article');card.className='bs90-recent-card';
          const state=document.createElement('span');state.className='bs90-state';state.dataset.status=String(i.status||'');state.textContent=statuses[i.status]||'Ko‘rilmoqda';
          const heading=document.createElement('h3');heading.textContent=String(i.title||'Murojaat').slice(0,160);
          const address=document.createElement('p');address.textContent='⌖ '+String(i.address||'Manzil belgilanmagan').slice(0,150);
          card.append(state,heading,address);list.append(card);
        }
      }catch(e){list.replaceChildren();const p=document.createElement('p');p.textContent='Ma’lumotlarni olishda muammo. Sahifani yangilang.';list.append(p);}
      finally{busy=false;}
    }
    update();
    // Refresh only while visible; no extra personal information is exposed.
    let tick;
    function visibility(){if(document.visibilityState==='visible'){update();if(!tick)tick=setInterval(update,60000);}else{clearInterval(tick);tick=null;}}
    document.addEventListener('visibilitychange',visibility);visibility();
  }
})();
