/* Optional background Web Push subscription. Never asks permission automatically. */
(()=>{'use strict';const button=document.getElementById('smart64-push');if(!button)return;
function fromBase64Url(base64){const pad='='.repeat((4-base64.length%4)%4);const raw=atob((base64+pad).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
async function call(path,body){const token=sessionStorage.getItem('bino_staff');if(!token)throw Error('Avval xodim kabinetiga kiring');
 const r=await fetch('/api/staff/smart/push/'+path,{method:body?'POST':'GET',cache:'no-store',headers:{'X-Bino-Staff-Token':token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.detail||`HTTP ${r.status}`);}return r.json();}
button.addEventListener('click',async()=>{
 try{
 if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window))throw Error('Bu brauzer Web Pushni qo‘llamaydi');
 if(!window.isSecureContext)throw Error('Push uchun HTTPS yoki localhost kerak');
 const cfg=await call('config');if(!cfg.available)throw Error('Push server hali sozlanmagan: VAPID kalitlarini kiriting');
 const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('Bildirishnoma ruxsati berilmadi');
 const sw=await navigator.serviceWorker.ready;
 let sub=await sw.pushManager.getSubscription();
 if(!sub)sub=await sw.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromBase64Url(cfg.public_key)});
 const json=sub.toJSON();await call('subscribe',{endpoint:json.endpoint,p256dh:json.keys.p256dh,auth:json.keys.auth});
 alert('✅ Push xabarlari shu qurilmada yoqildi');
 }catch(e){alert(e.message||'Push sozlanmadi');}
});
})();
