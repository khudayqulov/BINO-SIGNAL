/* BINO SIGNAL v29: do NOT cache API, auth, uploads, or citizen personal data. */
const CACHE='bino-public-static-v91';
const ASSETS=['/static/icons/icon-192.png','/static/icons/icon-512.png','/static/offline.html','/static/manifest.webmanifest','/static/worker-offline-v62.html?v=63','/static/worker-offline-v62.js?v=63','/static/offline-worker-v62.css?v=62','/static/dist/citizen-bundle.3cb75f95f8.css','/static/dist/citizen-bundle.67e6b68d4e.js','/static/dist/staff-bundle.62929ba6f4.css','/static/dist/staff-bundle.193b5fcfd9.js'];
self.addEventListener('install', event=>{
    event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.filter(path=>!path.startsWith('/static/dist/')).map(path=>new Request(path,{cache:'reload'})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
    event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(n=>n!==CACHE&&n.startsWith('bino-public-static-')).map(n=>caches.delete(n)))).then(()=>self.clients.claim()));
});
const OFFLINE_NOTES = ASSETS.find(path => path.startsWith('/static/worker-offline-v62.html'));
self.addEventListener('fetch', event => {
    const req = event.request;
    const url = new URL(req.url);
    if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
    if (req.mode === 'navigate') {
        event.respondWith(fetch(req).catch(async () => {
            const cache = await caches.open(CACHE);
            if (url.pathname === OFFLINE_NOTES.split('?')[0]) {
                const notes = await cache.match(OFFLINE_NOTES);
                if (notes) return notes;
            }
            return (await cache.match('/static/offline.html')) || Response.error();
        }));
        return;
    }
    // Exact URLs only. Never put arbitrary static requests or authenticated responses in Cache Storage.
    const key = url.pathname + url.search;
    if (!ASSETS.includes(key) || req.headers.has('Range') || req.headers.has('Authorization') ||
        req.headers.has('X-Bino-Staff-Token')) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE).catch(() => null);
        const saved = await cache?.match(key);
        if (saved) return saved;
        const response = await fetch(req);
        if (cache && response.status === 200 && response.type === 'basic' && !response.redirected &&
            !/no-store|private/i.test(response.headers.get('Cache-Control') || '')) {
            await cache.put(key, response.clone()).catch(() => {});
        }
        return response;
    })());
});

// Notification payload contains only issue code / generic task notice, never private contact data.
self.addEventListener('push', event=>{
 let msg={title:'BINO SIGNAL',body:'Yangi bildirishnoma',url:'/xodim'};
 try{const data=event.data?.json();if(data&&typeof data==='object')msg={...msg,...data};}catch{}
 // Never trust an arbitrary URL supplied by a push payload.
 const safeUrl='/xodim';
 event.waitUntil(self.registration.showNotification(String(msg.title).slice(0,80),{
  body:String(msg.body).slice(0,220),icon:'/static/icons/icon-192.png',
  data:{url:safeUrl}}));
});
self.addEventListener('notificationclick', event=>{
 event.notification.close();
 const url='/xodim';
 event.waitUntil(self.clients.openWindow(url));
});
