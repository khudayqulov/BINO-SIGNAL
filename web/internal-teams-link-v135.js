'use strict';
(() => {
  // One-tab navigation: staff auth token stays in sessionStorage, never in URL.
  let lastToken=null, link=null;
  function sync(){
    const token=sessionStorage.getItem('bino_staff');
    if(token===lastToken)return;
    lastToken=token;
    if(link){link.remove();link=null;}
    if(!token)return;
    fetch('/api/staff/me',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(user=>{
        if(sessionStorage.getItem('bino_staff')!==token || !user || !['admin','worker'].includes(user.role))return;
        const nav=document.getElementById('wp73-sidebar-more')||document.getElementById('worker-tabs');
        if(!nav)return;
        link=document.createElement('a');link.href='/staff/teams';link.className='sidebar-tab';
        link.textContent='👷 Jamoalar · v135';
        nav.append(link);
      }).catch(()=>{});
  }
  sync();setInterval(sync,2000);
})();
