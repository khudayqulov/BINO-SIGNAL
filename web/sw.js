/* BINO SIGNAL v29: do NOT cache API, auth, uploads, or citizen personal data. */
const CACHE='bino-public-static-v66';
const ASSETS=['/static/icons/icon-192.png','/static/icons/icon-512.png','/static/offline.html','/static/manifest.webmanifest','/static/worker-offline-v62.html','/static/worker-offline-v62.js','/static/offline-worker-v62.css','/static/dist/citizen-bundle.32c4fc9791.css','/static/dist/citizen-bundle.05dfcadb49.js','/static/dist/staff-bundle.977111d7d0.css','/static/dist/staff-bundle.ead1f8b857.js'];
self.addEventListener('install', event=>{
    event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
    event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(n=>n!==CACHE&&n.startsWith('bino-public-static-')).map(n=>caches.delete(n)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
    const req=event.request;
    if(req.method!=='GET')return;
    const url=new URL(req.url);
    if(url.origin!==location.origin)return;
    // Never cache reports, user pages, or any auth/API requests.
    if(req.mode==='navigate'){
        event.respondWith(fetch(req).catch(()=> url.pathname==='/static/worker-offline-v62.html' ? caches.match(req).then(x=>x||caches.match('/static/offline.html')) : caches.match('/static/offline.html')));
        return;
    }
    if(!url.pathname.startsWith('/static/'))return;
    event.respondWith(fetch(req).then(response=>{
        if(response.ok && response.type==='basic'){
            const copy=response.clone();event.waitUntil(caches.open(CACHE).then(c=>c.put(req,copy)));
        }
        return response;
    }).catch(()=>caches.match(req)));
});

// Notification payload contains only issue code / generic task notice, never private contact data.
self.addEventListener('push', event=>{
 let msg={title:'BINO SIGNAL',body:'Yangi bildirishnoma',url:'/xodim'};
 try{const data=event.data?.json();if(data&&typeof data==='object')msg={...msg,...data};}catch{}
 // Staff and optional citizen advertising notifications have separate destinations.
 // Never trust an arbitrary URL supplied by a push payload.
 const safeUrl=(msg.kind==='ads' && msg.url==='/reklamalar')?'/reklamalar':'/xodim';
 event.waitUntil(self.registration.showNotification(String(msg.title).slice(0,80),{
  body:String(msg.body).slice(0,220),icon:'/static/icons/icon-192.png',
  tag:msg.kind==='ads'?'bino-ads-announcement':undefined,
  data:{url:safeUrl}}));
});
self.addEventListener('notificationclick', event=>{
 event.notification.close();
 const url=event.notification.data?.url==='/reklamalar'?'/reklamalar':'/xodim';
 event.waitUntil(self.clients.openWindow(url));
});
