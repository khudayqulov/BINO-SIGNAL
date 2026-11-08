(()=>{'use strict';
const $=id=>document.getElementById(id);
// Offline notes are not encrypted. Do not show a previous worker's locally
// saved records to someone who simply navigates to this public static page.
const activeWorkerId=Number(sessionStorage.getItem('bino_offline_staff_id'))||0;
const hasSession=Boolean(sessionStorage.getItem('bino_staff'))&&Number.isSafeInteger(activeWorkerId)&&activeWorkerId>0;
let db;
const req=(store,mode,fn)=>new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);let result;try{result=fn(tx.objectStore(store));}catch(e){reject(e);return;}tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);});
function getAll(store){return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function openDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open('bino-offline-v62',1);
 request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('tasks'))request.result.createObjectStore('tasks',{keyPath:'key'});if(!request.result.objectStoreNames.contains('notes'))request.result.createObjectStore('notes',{keyPath:'id'});};
 request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
});}
function notice(msg){$('feedback').textContent=msg;}
function connection(){ $('connection').textContent=navigator.onLine?'● Internet bor (server alohida tekshiriladi)':'○ Internet yo‘q';}
async function render(){
 const tasks=(await getAll('tasks')).filter(x=>x.staff_id===activeWorkerId),notes=(await getAll('notes')).filter(x=>x.staff_id===activeWorkerId);
 $('task').replaceChildren(new Option('— Vazifa tanlang —',''));
 tasks.forEach(x=>$('task').append(new Option(x.code,x.key)));
 $('items').replaceChildren();$('queue').textContent=notes.length+' ta qayd';
 notes.sort((a,b)=>a.date.localeCompare(b.date));
 for(const note of notes){const box=document.createElement('article');box.className='item';
 const label=document.createElement('strong');label.textContent=note.code+' · '+new Date(note.date).toLocaleString('uz-UZ');
 const body=document.createElement('p');body.textContent=note.message;
 const small=document.createElement('small');small.textContent='Serverga yuborilmagan';
 const del=document.createElement('button');del.type='button';del.textContent='O‘chirish';del.addEventListener('click',async()=>{
  await req('notes','readwrite',s=>s.delete(note.id));await render();
 });box.append(label,body,small,del);$('items').append(box);}
 if(!notes.length){$('items').textContent='Oflayn qaydlar yo‘q.';}
}
async function save(){const key=$('task').value,body=$('message').value.trim();
 if(!key||body.length<10){notice('Vazifani tanlang va kamida 10 belgi yozing.');return;}
 const tasks=await getAll('tasks'),task=tasks.find(x=>x.key===key&&x.staff_id===activeWorkerId);if(!task)return;
 const id=crypto.randomUUID();await req('notes','readwrite',s=>s.put({id,staff_id:task.staff_id,issue_id:task.id,code:task.code,message:body,date:new Date().toISOString()}));
 $('message').value='';notice('Qayd brauzer xotirasiga saqlandi');await render();}
async function sync(){const token=sessionStorage.getItem('bino_staff');if(!hasSession||!token){notice('Avval Worker kabinetiga kirib, so‘ng shu sahifani oching.');return;}
 const headers={'X-Bino-Staff-Token':token,'Content-Type':'application/json'};
 try{const who=await fetch('/api/staff/me',{headers,cache:'no-store'});if(!who.ok)throw Error('Sessiya tugagan — Worker kabinetiga qayta kiring');
 const me=await who.json();if(me.role!=='worker'||me.id!==activeWorkerId)throw Error('Boshqa xodim sessiyasi. Worker kabinetiga qayta kiring');
 let sent=0,notes=await getAll('notes');
 for(const note of notes){if(note.staff_id!==me.id)continue;
  const r=await fetch('/api/staff/smart/offline/notes',{method:'POST',headers,body:JSON.stringify({client_id:note.id,issue_id:note.issue_id,message:note.message})});
  if(r.ok){await req('notes','readwrite',store=>store.delete(note.id));sent++;}
  else{const d=await r.json().catch(()=>({}));notice((d.detail?.message||d.detail||`HTTP ${r.status}`)+' · '+note.code);await render();return;}
 }
 notice(sent?sent+' ta qayd serverga yuborildi':'Yuborish uchun mos qayd yo‘q');await render();
 }catch(e){notice(e.message||'Server bilan aloqa yo‘q');}
}
(async()=>{try{
 if(!hasSession){$('save').disabled=true;$('sync').disabled=true;$('task').disabled=true;$('message').disabled=true;notice('Oflayn qaydlarni ochish uchun avval Worker kabinetiga kiring.');return;}
 db=await openDB();$('save').addEventListener('click',save);$('sync').addEventListener('click',sync);
  window.addEventListener('online',connection);window.addEventListener('offline',connection);connection();await render();
 }catch(e){notice('Brauzer xotirasini ochib bo‘lmadi: '+e.message);}})();
})();
