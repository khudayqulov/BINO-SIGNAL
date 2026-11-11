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
    card(root,'Backend',d.backend); card(root,'PostgreSQL',d.database);card(root,'Backup',d.backup.status + (d.backup.age_hours==null?'':' · '+d.backup.age_hours+' soat'));
    card(root,'Disk',d.disk_used_pct==null?'Noma’lum':d.disk_used_pct+'%');card(root,'Error tracking',d.error_tracking);card(root,'CloudWatch','AWS Console');
    for(const [n,s] of Object.entries(d.services)) card(root,n,s);
  }
  async function photos() {
    const d=await api('/api/staff/admin/internal/photos');const root=$('#photo-list');root.replaceChildren();
    if(!d.items.length){card(root,'Navbat','Tekshirilmagan suratlar yo‘q');return;}
    for(const item of d.items){
      const el=document.createElement('div');el.className='card';
      const title=document.createElement('h3');title.textContent=item.code+' · #'+item.issue_id;el.append(title);
      const img=document.createElement('img');img.style.cssText='max-width:100%;max-height:230px;object-fit:contain;display:block';img.alt='Yopiq surat';el.append(img);
      try { const r=await fetch('/api/staff/issues/'+item.issue_id+'/photo',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'});if(r.ok){const blob=await r.blob();const url=URL.createObjectURL(blob);img.src=url;img.addEventListener('load',()=>URL.revokeObjectURL(url),{once:true});}else{img.alt='Suratni ochib bo‘lmadi: '+r.status;} }catch{img.alt='Suratni olishda xatolik';}
      const select=document.createElement('select');for(const [v,s] of [['','Sabab (ixtiyoriy)'],['personal_data','Shaxsiy ma’lumot'],['inappropriate','Nomaqbul kontent'],['unrelated','Mavzuga aloqasiz'],['unclear','Tushunarsiz rasm'],['other','Boshqa']]){const o=document.createElement('option');o.value=v;o.textContent=s;select.append(o);}el.append(select);
      for(const [decision,label] of [['APPROVED','Tasdiqlash'],['REJECTED','Rad etish']]){
        const b=document.createElement('button');b.textContent=label;b.addEventListener('click',async()=>{if(!confirm(item.code+' · '+label+'?'))return;b.disabled=true;try{await api('/api/staff/admin/internal/photos/'+item.issue_id+'/decision',{method:'POST',body:JSON.stringify({decision,reason_code:select.value})});await photos();await audit(true);notice('Moderatsiya saqlandi');}catch(e){notice(e.message);b.disabled=false;}});el.append(b);
      }
      root.append(el);
    }
  }
  let lastId=null;
  async function audit(reset=false){
    if(reset){lastId=null;$('#audit-body').replaceChildren();}
    const id=$('#issue').value.trim();
    const qs=new URLSearchParams({limit:'50'});
    if(lastId)qs.set('before_id',lastId);
    if(id)qs.set('issue_id',id);
    const d=await api('/api/staff/admin/internal/audit?'+qs);
    for(const item of d.items){const tr=document.createElement('tr');cell(tr,item.at);cell(tr,item.actor+' (#'+item.actor_id+')');cell(tr,item.action);cell(tr,item.target_type+' #'+item.target_id);cell(tr,JSON.stringify(item.details));$('#audit-body').append(tr);}
    if(d.items.length)lastId=d.items.at(-1).id;else notice('Audit tarixida boshqa yozuv yo‘q');
  }
  async function load(){try{notice('Yangilanmoqda…');const me=await api('/api/staff/me');if(me.role!=='admin'){notice('Bu bo‘lim faqat administrator uchun');return;}await Promise.all([health(),photos(),audit(true)]);notice('Ma’lumotlar yangilandi. Maxfiy token sahifada ko‘rsatilmaydi.');}catch(e){notice('Kirish/so‘rov xatosi: '+e.message);}}
  $('#refresh').addEventListener('click',load);
  $('#audit-filter').addEventListener('click',()=>audit(true).catch(e=>notice(e.message)));
  $('#audit-next').addEventListener('click',()=>audit().catch(e=>notice(e.message)));
  load();
})();
