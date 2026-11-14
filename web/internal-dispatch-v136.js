'use strict';
(() => {
  const token = sessionStorage.getItem('bino_staff');
  const $ = id => document.getElementById(id);
  const el = (parent,tag,text,cls) => {
    const node=document.createElement(tag);
    if(text!==undefined) node.textContent=String(text);
    if(cls) node.className=cls;
    parent.append(node);
    return node;
  };
  function notice(text){$('notice').textContent=text;}
  async function api(path, opts={}){
    if(!token) throw Error('Sessiya topilmadi. Xodim portalida qayta kiring va shu tabda oching.');
    const r=await fetch(path,{...opts,cache:'no-store',credentials:'same-origin',headers:{
      'X-Bino-Staff-Token':token, ...(opts.headers||{})
    }});
    if(!r.ok){let detail;try{detail=(await r.json()).detail}catch{}
      if(r.status===401)throw Error('Sessiya muddati tugagan. Xodim portaliga qayta kiring.');
      if(r.status===403)throw Error('Sizga ushbu bo‘lim uchun ruxsat berilmagan.');
      throw Error((typeof detail==='string'?detail:'Server so‘rovini bajarmadi')+' (HTTP '+r.status+')');}
    return r.json();
  }
  let eventCursor=null,inboxCursor=null,role=null;
  function metric(name,value){const div=el($('summary'),'div',undefined,'metric');el(div,'span',name);el(div,'strong',value);}
  function date(iso){if(!iso)return '—';const d=new Date(iso);return Number.isNaN(d.getTime())?'—':d.toLocaleString('uz-UZ');}
  function renderEvents(items,append){if(!append)$('events').replaceChildren();
    for(const a of items){const row=el($('events'),'tr');for(const value of [date(a.at),a.actor_id,a.action,a.target_type+' #'+a.target_id,JSON.stringify(a.changes)])el(row,'td',value);}
    if(!items.length&&!append){const tr=el($('events'),'tr');const td=el(tr,'td','Hozircha tegishli audit yozuvlari yo‘q.');td.colSpan=5;}
  }
  function renderAdmin(d){role='admin';$('worker-view').hidden=true;$('admin-view').hidden=false;$('summary').replaceChildren();
    const s=d.summary;
    for(const [name,val] of [
      ['Biriktirilmagan faol',s.unassigned_open],['24 soatdan ortiq',s.unassigned_over_24h],
      ['Telegram navbatida',s.staff_telegram_pending],['3+ urinish',s.staff_telegram_3plus_attempts],
      ['Saytdagi o‘qilmagan',s.staff_inbox_unread]])metric(name,val);
    $('delivery-info').textContent='Eng eski yetkazilmagan xabar: '+date(s.oldest_telegram_pending_at);
    renderEvents(d.events,false);eventCursor=d.events.length===35?d.events.at(-1).id:null;
    $('older-events').disabled=!eventCursor;
  }
  function renderInbox(items,append){if(!append)$('inbox').replaceChildren();
    for(const a of items){const card=el($('inbox'),'article',undefined,'item');
      el(card,'h3',a.code+' · '+a.title);
      el(card,'p','Holat: '+a.status+' · '+date(a.created_at),'muted');
      el(card,'p',a.telegram_delivered?'Telegramga yetkazilgan':'Telegram yetkazilishi kutilmoqda',a.telegram_delivered?'delivered':'pending');
      if(a.read){el(card,'p','Saytda o‘qilgan','delivered');continue;}
      const btn=el(card,'button','O‘qildi deb belgilash','btn');
      btn.addEventListener('click',async()=>{btn.disabled=true;try{
        await api('/api/staff/internal/v136/inbox/'+a.id+'/ack',{method:'POST'});
        await load();notice('Xabar o‘qildi deb belgilandi.');
      }catch(err){btn.disabled=false;notice(err.message);}});
    }
    if(!items.length&&!append)el($('inbox'),'p','Hozircha faol vazifalarga oid xabarlar yo‘q.','empty');
  }
  async function load(){try{
    notice('Ma’lumot yuklanmoqda…');
    const me=await api('/api/staff/me');
    if(me.role==='admin'){
      const d=await api('/api/staff/internal/v136/overview');renderAdmin(d);
    }else if(me.role==='worker'){
      role='worker';$('admin-view').hidden=true;$('worker-view').hidden=false;
      const d=await api('/api/staff/internal/v136/inbox');renderInbox(d.items,false);
      inboxCursor=d.next_before_id;$('older-inbox').disabled=!inboxCursor;
    }else throw Error('Xodim roli mos emas.');
    $('app').hidden=false;notice('Ma’lumotlar yangilandi.');
  }catch(err){$('app').hidden=true;notice(err.message);}}
  $('refresh').addEventListener('click',load);
  $('older-events').addEventListener('click',async()=>{
    if(!eventCursor||role!=='admin')return;const btn=$('older-events');btn.disabled=true;
    try{const d=await api('/api/staff/internal/v136/events?before_id='+eventCursor);
      renderEvents(d.items,true);eventCursor=d.next_before_id;
      notice('Audit tarixi yuklandi.');
    }catch(err){notice(err.message);}finally{btn.disabled=!eventCursor;}
  });
  $('older-inbox').addEventListener('click',async()=>{
    if(!inboxCursor||role!=='worker')return;const btn=$('older-inbox');btn.disabled=true;
    try{const d=await api('/api/staff/internal/v136/inbox?before_id='+inboxCursor);
      renderInbox(d.items,true);inboxCursor=d.next_before_id;
      notice('Xabarlar yuklandi.');
    }catch(err){notice(err.message);}finally{btn.disabled=!inboxCursor;}
  });
  load();
})();
