'use strict';
(() => {
  let last=null, link=null;
  const label=()=>document.documentElement.lang==='ru'?'🖼 Модерация · v137':'🖼 Moderatsiya · v137';
  function sync(){
    const token=sessionStorage.getItem('bino_staff');
    if(token===last)return;
    last=token;
    if(link){link.remove();link=null;}
    if(!token)return;
    fetch('/api/staff/me',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(me=>{
        if(sessionStorage.getItem('bino_staff')!==token||!me||me.role!=='admin')return;
        const nav=document.getElementById('wp73-sidebar-more')||document.getElementById('worker-tabs');
        if(!nav)return;
        link=document.createElement('a');link.href='/staff/moderation-center';
        link.className='sidebar-tab';link.textContent=label();nav.append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  sync();setInterval(sync,2000);
})();
