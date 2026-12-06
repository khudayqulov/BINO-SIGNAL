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
        link.style.cssText='position:fixed;right:16px;bottom:16px;z-index:10020;background:#1a1c23;color:#eed090;border:1px solid #927238;padding:12px 16px;border-radius:12px;font:600 14px system-ui;text-decoration:none;box-shadow:0 6px 26px #0009';
        document.body.append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  check();
  setInterval(check, 1500);
})();
