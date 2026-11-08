/* Workers cache only task codes. Never store phone, private address or auth token. */
(()=>{'use strict';
const link=document.getElementById('worker-offline-link');if(!link)return;
function openDB(){return new Promise((resolve,reject)=>{
  const r=indexedDB.open('bino-offline-v62',1);
  r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('tasks'))db.createObjectStore('tasks',{keyPath:'key'});if(!db.objectStoreNames.contains('notes'))db.createObjectStore('notes',{keyPath:'id'});};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});}
async function cacheTasks(staff){
  const token=sessionStorage.getItem('bino_staff');if(!token||staff?.role!=='worker')return;
  try{const r=await fetch('/api/staff/smart/offline/tasks',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'});
   if(!r.ok)return;const data=await r.json();const db=await openDB();
   const transaction=db.transaction('tasks','readwrite');const store=transaction.objectStore('tasks');
   for(const task of data.tasks||[])store.put({key:data.staff_id+':'+task.id,staff_id:data.staff_id,id:task.id,code:task.code});
   db.close();
  }catch{/* No network should never block normal work. */}
}
window.binoSmartOfflineBoot=staff=>{link.hidden=staff?.role!=='worker';if(staff?.role==='worker'){sessionStorage.setItem('bino_offline_staff_id',String(staff.id));cacheTasks(staff);}else{sessionStorage.removeItem('bino_offline_staff_id');}};
})();
