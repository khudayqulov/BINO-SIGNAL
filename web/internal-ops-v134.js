'use strict';
(() => {
  const token = sessionStorage.getItem('bino_staff');
  const $ = s => document.querySelector(s);
  const notice = s => { $('#notice').textContent = s; };
  async function api(path, opts={}) {
    const r = await fetch(path, { ...opts, cache:'no-store', headers:{ 'X-Bino-Staff-Token':token||'', ...(opts.body?{'Content-Type':'application/json'}:{}), ...(opts.headers||{}) } });
    if (!r.ok) throw Error('HTTP '+r.status+' ('+path.split('?')[0]+')');
    return r.json();
  }
  function cell(tr, text) { const td=document.createElement('td'); td.textContent=String(text ?? ''); tr.append(td); }
  function card(root, name, value) { const el=document.createElement('div'); el.className='card'; const h=document.createElement('strong');h.textContent=name;const p=document.createElement('p');p.className='status';p.textContent=String(value);el.append(h,p);root.append(el); }
  async function health() {
    const d=await api('/api/staff/admin/internal/health'); const root=$('#health');root.replaceChildren();
    card(root,'Backend',d.backend); card(root,'PostgreSQL',d.database);
    const labels = {ok:'Yangi',stale:'36 soatdan eski',unknown:'Tekshirib bo‘lmadi'};
    for(const [key,title] of [['postgres','Baza zaxirasi'],['media','Media zaxirasi']]){
      const archive = d.backup.archives?.[key] || {status:'unknown'};
      card(root,title,labels[archive.status]+(archive.age_hours == null ? '' : ' · '+archive.age_hours+' soat'));
      root.lastElementChild.querySelector('.status').classList.add(archive.status==='ok'?'ok':'warn');
    }
    card(root,'Disk',d.disk_used_pct==null?'Noma’lum':d.disk_used_pct+'%');card(root,'Error tracking',d.error_tracking);card(root,'CloudWatch','AWS Console');
    for(const [n,s] of Object.entries(d.services)) card(root,n,s);
  }
  let lastId=null;
  async function audit(reset=false){
    if(reset){lastId=null;$('#audit-body').replaceChildren();}
    const id=$('#issue').value.trim();
    const qs=new URLSearchParams({limit:'50'});
    if(lastId)qs.set('before_id',lastId);
    if($('#actor').value)qs.set('actor_id',$('#actor').value);
    if(id)qs.set('issue_id',id);
    const d=await api('/api/staff/admin/internal/audit?'+qs);
    const actions = {ADMIN_LOGIN:'Admin kirdi',ADMIN_LOGOUT:'Admin chiqdi',ISSUE_CHANGE:'Murojaat o‘zgardi',
      STAFF_CHANGE:'Xodim ma’lumoti o‘zgardi',SESSIONS_REVOKED:'Boshqa sessiyalar yopildi',
      WORKER_CREATED:'Xodim qo‘shildi', PASSWORD_RESET:'Vaqtinchalik parol berildi',
      DISPATCH_WORKER_ASSIGNED:'Ijrochi tayinlandi',TELEGRAM_UNLINK:'Telegram uzildi'};
    const date = new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Tashkent',dateStyle:'short',timeStyle:'medium'});
    for(const item of d.items){
      const tr=document.createElement('tr');
      cell(tr,date.format(new Date(item.at)));
      cell(tr,item.actor+' (#'+item.actor_id+')');
      cell(tr,actions[item.action] || item.action);
      cell(tr,item.target_type+' #'+item.target_id);
      cell(tr,Object.entries(item.details).map(([key,value]) =>
        value && typeof value==='object' && 'before' in value ? key+' '+(value.before??'—')+' → '+(value.after??'—') :
        key+' '+JSON.stringify(value)).join(' · ') || '—');
      $('#audit-body').append(tr);
    }
    if(d.items.length)lastId=d.items.at(-1).id;else notice('Audit tarixida boshqa yozuv yo‘q');
  }
  async function load(){try{notice('Yangilanmoqda…');const me=await api('/api/staff/me');if(me.role!=='admin'){notice('Bu bo‘lim faqat administrator uchun');return;}await Promise.all([health(),audit(true)]);notice('Ma’lumotlar yangilandi. Maxfiy token sahifada ko‘rsatilmaydi.');}catch(e){notice('Kirish/so‘rov xatosi: '+e.message);}}
  $('#refresh').addEventListener('click',load);
  $('#audit-filter').addEventListener('click',()=>audit(true).catch(e=>notice(e.message)));
  $('#audit-next').addEventListener('click',()=>audit().catch(e=>notice(e.message)));
  load();
})();
