'use strict';
(() => {
  const token = sessionStorage.getItem('bino_staff');
  const $ = id => document.getElementById(id);
  const notice = message => { $('notice').textContent = message; };
  const make = (tag, text, cls) => { const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n; };
  const add = (parent, tag, text, cls) => {const n=make(tag,text,cls);parent.append(n);return n;};
  async function request(path, options={}) {
    if(!token) throw Error('Xodim paneliga qayta kiring (sessiya yo‘q)');
    const headers={'X-Bino-Staff-Token':token, ...(options.body?{'Content-Type':'application/json'}:{}), ...(options.headers||{})};
    const r=await fetch(path,{...options,headers,cache:'no-store',credentials:'same-origin'});
    if(!r.ok){ if(r.status===401)throw Error('Sessiya eskirgan. Xodim panelidan qayta kiring.');
      if(r.status===403)throw Error('Bu bo‘lim uchun huquq yo‘q.');
      let detail;try{detail=(await r.json()).detail}catch{}
      throw Error((typeof detail==='string'?detail:'So‘rov xatosi')+' ('+r.status+')'); }
    return r.json();
  }
  function metric(name,value){const n=add($('summary'),'div',undefined,'metric');add(n,'span',name);add(n,'strong',value);}
  function empty(root,message){add(root,'p',message,'empty');}
  function renderAdmin(d){
    $('summary').replaceChildren();
    for(const [name,value] of [['Ijrochilar',d.summary.workers],['Ishga tayyor',d.summary.available],['Band / to‘lgan',d.summary.over_capacity],['Brigadalar',d.summary.brigades],['Brigada ogohlantirishi',d.summary.brigades_with_warnings],['So‘rovlar',d.summary.pending_requests]])metric(name,value);
    const req=$('requests');req.replaceChildren();
    if(!d.requests.length)empty(req,'Tasdiqlanmagan so‘rovlar yo‘q.');
    for(const r of d.requests){
      const item=add(req,'div',undefined,'item');add(item,'h3',r.worker_name+' · #'+r.staff_id);
      add(item,'p',r.desired_available?'Ishga tayyor bo‘lish':'Ishga tayyor emaslik');
      add(item,'p','Sabab kodi: '+r.reason_code+' · '+new Date(r.created_at).toLocaleString('uz-UZ'));
      const actions=add(item,'div',undefined,'actions');
      for(const [decision,text] of [['APPROVED','Tasdiqlash'],['REJECTED','Rad etish']]){
        const btn=add(actions,'button',text,'btn'+(decision==='REJECTED'?' secondary':''));
        btn.addEventListener('click',async()=>{if(!confirm(r.worker_name+': '+text+'?'))return;btn.disabled=true;
          try{await request('/api/staff/internal/v135/availability/'+r.id+'/decision',{method:'POST',body:JSON.stringify({decision})});await load();notice('Qaror saqlandi.');}
          catch(e){notice(e.message);btn.disabled=false;}});
      }
    }
    const teams=$('brigades');teams.replaceChildren();
    if(!d.brigades.length)empty(teams,'Brigadalar hali yaratilmagan.');
    for(const b of d.brigades){const item=add(teams,'div',undefined,'item');add(item,'h3',b.name+' · #'+b.id);
      add(item,'p',(b.active?'Faol':'Nofaol')+' · Rahbar: '+b.leader_name);
      add(item,'p','A’zolar: '+b.members.length+' · '+b.members.map(x=>x.name).join(', '));
      add(item,'p',b.warnings.length?'Tekshirish kerak: '+b.warnings.join(', '):'Tarkib tekshiruvi: OK',b.warnings.length?'warn':'okay');
    }
    const rows=$('workers');rows.replaceChildren();
    if(!d.workers.length){const tr=add(rows,'tr');const td=add(tr,'td','Ijrochilar ro‘yxati bo‘sh.');td.colSpan=6;}
    for(const w of d.workers){const tr=add(rows,'tr');
      for(const x of [w.name,w.zone||'—',w.open_tasks,w.capacity,w.available?'Ha':'Yo‘q',w.open_tasks>=w.capacity?'Sig‘im to‘lgan':'OK'])add(tr,'td',x);
    }
    $('admin-view').hidden=false;$('worker-view').hidden=true;
  }
  function renderWorker(d){
    const me=d.me;$('summary').replaceChildren();metric('Faol vazifalar',me.open_tasks);metric('Sig‘im',me.capacity);metric('Ishga tayyor',me.available?'Ha':'Yo‘q');metric('Brigadalar',d.brigades.length);
    const status=$('my-status');status.replaceChildren();
    const item=add(status,'div',undefined,'item');add(item,'h3',me.name);add(item,'p','Xizmat hududi: '+(me.zone||'Belgilanmagan'));
    add(item,'p','Yo‘nalishlar: '+(me.categories.join(', ')||'Belgilanmagan'));
    if(d.pending_request){add(status,'p','Admin tasdig‘ini kutmoqda: '+(d.pending_request.desired_available?'Tayyor':'Tayyor emas'),'warn');$('availability-form').hidden=true;}
    else {$('availability-form').hidden=false;$('desired').value=String(!me.available);}
    const teams=$('my-brigades');teams.replaceChildren();
    if(!d.brigades.length)empty(teams,'Siz hozir brigadaga biriktirilmagansiz.');
    for(const b of d.brigades){const n=add(teams,'div',undefined,'item');add(n,'h3',b.name);
      add(n,'p',(b.active?'Faol':'Nofaol')+(b.is_leader?' · Rahbar':' · A’zo'));}
    $('admin-view').hidden=true;$('worker-view').hidden=false;
  }
  async function load(){
    try{notice('Ma’lumotlar yangilanmoqda…');const d=await request('/api/staff/internal/v135/overview');
      if(d.role==='admin')renderAdmin(d);else if(d.role==='worker')renderWorker(d);else throw Error('Noma’lum rol');
      $('app').hidden=false;notice('Ma’lumotlar yangilandi.');
    }catch(e){$('app').hidden=true;notice(e.message);}
  }
  $('availability-form').addEventListener('submit',async e=>{
    e.preventDefault();const btn=e.currentTarget.querySelector('button');btn.disabled=true;
    try{await request('/api/staff/internal/v135/availability',{method:'POST',body:JSON.stringify({desired_available:$('desired').value==='true',reason_code:$('reason').value})});await load();notice('So‘rov adminga yuborildi.');}
    catch(err){notice(err.message);}finally{btn.disabled=false;}
  });
  $('refresh').addEventListener('click',load);
  load();
})();
