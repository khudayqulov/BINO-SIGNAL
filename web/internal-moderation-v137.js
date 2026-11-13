'use strict';
(() => {
  const $ = selector => document.querySelector(selector);
  const token = sessionStorage.getItem('bino_staff');
  let photoCursor=null,errorCursor=null;
  const notice = msg => { $('#notice').textContent=msg; };
  const elem = (tag,text,cls) => {
    const e=document.createElement(tag);
    if(text!==undefined)e.textContent=String(text);
    if(cls)e.className=cls;
    return e;
  };
  async function api(path, options={}) {
    const r=await fetch(path,{...options,cache:'no-store',headers:{
      'X-Bino-Staff-Token':token||'',
      ...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    if(!r.ok)throw Error('HTTP '+r.status+' · '+path.split('?')[0]);
    return r.json();
  }
  async function summary(){
    const data=await api('/api/staff/internal/v137/overview');
    const root=$('#summary');root.replaceChildren();
    for(const [name,value] of [
      ['Ko‘rilmagan suratlar',data.photo.pending],['Tasdiqlangan',data.photo.approved],
      ['Rad etilgan',data.photo.rejected],['Xatolar · 24 soat',data.errors.last_24h],
      ['Tekshirilmagan xatolar',data.errors.unacknowledged]
    ]){
      const card=elem('article',undefined,'panel');
      card.append(elem('h3',name),elem('strong',value));root.append(card);
    }
  }
  async function photoPreview(item, host, button){
    button.disabled=true;
    try {
      const resp=await fetch('/api/staff/issues/'+item.issue_id+'/photo',{
        cache:'no-store',headers:{'X-Bino-Staff-Token':token||''}});
      if(!resp.ok)throw Error('Surat mavjud emas · HTTP '+resp.status);
      const blob=await resp.blob();
      if(!blob.type.startsWith('image/'))throw Error('Noto‘g‘ri rasm turi');
      const image=elem('img');image.className='preview';image.alt='Yopiq murojaat surati';
      const url=URL.createObjectURL(blob);
      image.addEventListener('load',()=>URL.revokeObjectURL(url),{once:true});
      image.addEventListener('error',()=>URL.revokeObjectURL(url),{once:true});
      image.src=url;host.append(image);button.remove();
    }catch(err){notice(err.message);button.disabled=false;}
  }
  function photoCard(item){
    const box=elem('article',undefined,'photo-card');
    box.append(elem('h3',item.code+' · #'+item.issue_id));
    box.append(elem('div','Holat: '+item.decision,'status'));
    if(item.reviewed_at)box.append(elem('small','Ko‘rilgan: '+item.reviewed_at));
    if(item.reason_code)box.append(elem('small','Sabab: '+item.reason_code));
    const show=elem('button','Suratni ko‘rish','btn ghost');show.type='button';
    show.addEventListener('click',()=>photoPreview(item,box,show));box.append(show);
    if(item.decision==='PENDING'){
      const reasons=elem('select');reasons.setAttribute('aria-label','Rad etish sababi');
      for(const [value,title] of [['','Sababni tanlang'],['personal_data','Shaxsiy ma’lumot'],
        ['inappropriate','Nomaqbul kontent'],['unrelated','Mavzuga aloqasiz'],
        ['unclear','Tushunarsiz rasm'],['other','Boshqa']]){
        const o=elem('option',title);o.value=value;reasons.append(o);
      }
      box.append(reasons);
      const actions=elem('div',undefined,'actions');
      for(const [decision,title] of [['APPROVED','Tasdiqlash'],['REJECTED','Rad etish']]){
        const b=elem('button',title,'btn');b.type='button';
        b.addEventListener('click',async()=>{
          if(decision==='REJECTED'&&!reasons.value){notice('Rad etish sababini tanlang');return;}
          if(!confirm(item.code+' · '+title+'?'))return;
          b.disabled=true;
          try {
            await api('/api/staff/internal/v137/photos/'+item.issue_id+'/decision',{
              method:'POST',body:JSON.stringify({decision,reason_code:reasons.value,revision:item.revision})});
            notice('Qaror yozildi. Tasdiqlash avtomatik nashr emas.');
            await Promise.all([summary(),photos(true)]);
          }catch(err){notice(err.message);b.disabled=false;}
        });actions.append(b);
      }box.append(actions);
    }
    return box;
  }
  async function photos(reset=false){
    if(reset){photoCursor=null;$('#photos').replaceChildren();}
    const qs=new URLSearchParams({status:$('#photo-status').value,limit:'40'});
    if(photoCursor)qs.set('before_id',photoCursor);
    const data=await api('/api/staff/internal/v137/photos?'+qs);
    const root=$('#photos');
    if(reset&&!data.items.length)root.append(elem('p','Bu holatda suratlar topilmadi.'));
    for(const item of data.items)root.append(photoCard(item));
    photoCursor=data.next_before_id;
    $('#photos-next').hidden=!photoCursor;
  }
  async function errors(reset=false){
    if(reset){errorCursor=null;$('#errors').replaceChildren();}
    const qs=new URLSearchParams({limit:'50',only_open:$('#only-open').checked?'true':'false'});
    if(errorCursor)qs.set('before_id',errorCursor);
    const data=await api('/api/staff/internal/v137/errors?'+qs);
    const root=$('#errors');
    if(reset&&!data.items.length){const tr=elem('tr');const td=elem('td','Xatolar qayd etilmagan');td.colSpan=6;tr.append(td);root.append(tr);}
    for(const item of data.items){
      const tr=elem('tr');
      for(const value of [item.occurred_at,item.kind+' / '+item.exception_type,
        item.status_code,item.method,item.acknowledged?'Ko‘rildi':'Yangi'])tr.append(elem('td',value));
      const td=elem('td');
      if(!item.acknowledged){const b=elem('button','Ko‘rib chiqildi','btn ghost');
        b.addEventListener('click',async()=>{b.disabled=true;try{
          await api('/api/staff/internal/v137/errors/'+item.id+'/ack',{method:'POST'});
          await Promise.all([summary(),errors(true)]);notice('Xato tekshirilgan deb belgilandi');
        }catch(e){notice(e.message);b.disabled=false;}});td.append(b);
      }tr.append(td);root.append(tr);
    }
    errorCursor=data.next_before_id;$('#errors-next').hidden=!errorCursor;
  }
  async function refresh(){
    try{
      notice('Tekshirilmoqda…');
      if(!token){notice('Admin sessiyasi topilmadi. Xodimlar portaliga shu tabda qayta kiring.');return;}
      const me=await api('/api/staff/me');
      if(me.role!=='admin'){notice('Bu panel faqat Admin uchun.');return;}
      $('#app').hidden=false;
      await Promise.all([summary(),photos(true),errors(true)]);
      notice('Ma’lumotlar yangilandi. Maxfiy token sahifada ko‘rsatilmaydi.');
    }catch(e){notice('So‘rov xatosi: '+e.message);}
  }
  $('#refresh').addEventListener('click',refresh);
  $('#photo-filter').addEventListener('click',()=>photos(true).catch(e=>notice(e.message)));
  $('#photos-next').addEventListener('click',()=>photos().catch(e=>notice(e.message)));
  $('#only-open').addEventListener('change',()=>errors(true).catch(e=>notice(e.message)));
  $('#errors-next').addEventListener('click',()=>errors().catch(e=>notice(e.message)));
  refresh();
})();
