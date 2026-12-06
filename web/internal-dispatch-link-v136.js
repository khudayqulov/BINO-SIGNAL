'use strict';
(() => {
  let lastToken=null,link=null;
  const label=()=>document.documentElement.lang==='ru'?'📬 Диспетчерская · v136':'📬 Dispatch · v136';
  function sync(){
    const token=sessionStorage.getItem('bino_staff');
    if(token===lastToken)return;
    lastToken=token;
    if(link){link.remove();link=null;}
    if(!token)return;
    fetch('/api/staff/me',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(user=>{
        if(sessionStorage.getItem('bino_staff')!==token||!user||!['admin','worker'].includes(user.role))return;
        const nav=document.getElementById('wp73-sidebar-more')||document.getElementById('worker-tabs');
        if(!nav)return;
        link=document.createElement('a');link.href='/staff/dispatch-center';
        link.className='sidebar-tab';link.textContent=label();nav.append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  sync();setInterval(sync,2000);
})();
