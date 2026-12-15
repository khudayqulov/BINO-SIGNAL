'use strict';
(() => {
  let old = null;
  let link = null;
  const label=()=>document.documentElement.lang==='ru'?'⚙ Внутренний мониторинг':'⚙ Ichki monitoring';
  function check() {
    const token = sessionStorage.getItem('bino_staff');
    if (token === old) return;
    old = token;
    if (link) { link.remove(); link=null; }
    if (!token) return;
    fetch('/api/staff/me', {headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(user=>{
        if(sessionStorage.getItem('bino_staff') !== token || !user || user.role!=='admin')return;
        link=document.createElement('a');link.href='/staff/ops';link.textContent=label();
        link.className='sidebar-tab';
        document.getElementById('admin-tools').append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  check();
  setInterval(check, 1500);
})();
