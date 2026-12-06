/* v41 — Lazy map for administrators and staff; only currently authorized tasks.
   Reuses staff.js's S.staffIssues; never fetches private data anonymously. */
'use strict';
(() => {
    const box=document.getElementById('staff-v41-map-wrap');
    const host=document.getElementById('staff-v41-map');
    const counter=document.getElementById('staff-v41-counter');
    if(!box||!host)return;
    const center=[41.5716,64.2053];
    const pilot=[[41.535,64.145],[41.625,64.270]];
    const tr=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    let staffMap=null, pins=new Map(), firstFit=true, loading=null;
    function pilotContains(lat,lng){return Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=pilot[0][0]&&lat<=pilot[1][0]&&lng>=pilot[0][1]&&lng<=pilot[1][1];}
    function statusColor(state){return state==='RESOLVED'?'#8fc2d3':state==='REJECTED'?'#d86c78':['IN_PROGRESS','REVIEWING','PENDING_REVIEW','FORWARDED'].includes(state)?'#ec9583':'#7d9fcb';}
    function ensureLeaflet(){
        if(window.L)return Promise.resolve(true);
        if(loading)return loading;
        loading=new Promise(resolve=>{
            const script=document.createElement('script');
            script.src='https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
            script.async=true;
            const done=()=>{clearTimeout(timer);resolve(!!window.L)};
            const timer=setTimeout(done,9000);
            script.onload=done;script.onerror=done;
            document.head.append(script);
        });
        return loading;
    }
    async function draw(){
        if(!box.open||!S.staff||document.getElementById('workspace').classList.contains('hidden'))return;
        if(!window.L){
            host.textContent=tr('Xarita kutubxonasi yuklanmoqda…','Загрузка библиотеки карты…');
            const ok=await ensureLeaflet();
            if(!ok){host.textContent=tr('Xarita ochilmadi. Internetni tekshiring va bo‘limni qayta oching.','Карта не открылась. Проверьте интернет и откройте раздел снова.');loading=null;return;}
        }
        if(!box.open)return;
        if(!staffMap){
            host.textContent='';
            staffMap=L.map(host,{scrollWheelZoom:false,minZoom:12,maxBounds:L.latLngBounds(pilot).pad(.14)}).setView(center,13);
            L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
                maxZoom:19,attribution:'© OpenStreetMap contributors'
            }).addTo(staffMap);
        }
        pins.forEach(marker=>marker.remove());pins.clear();
        const valid=[];
        for(const issue of S.staffIssues){
            if(issue.lat==null||issue.lng==null)continue;
            const lat=Number(issue.lat),lng=Number(issue.lng);
            if(!pilotContains(lat,lng))continue;
            const marker=L.circleMarker([lat,lng],{radius:issue.id===S.selectedIssue?11:8,
                fillColor:statusColor(issue.status),fillOpacity:.92,color:issue.priority==='HIGH'?'#ffd0c2':'#1a2432',weight:3}).addTo(staffMap);
            const content=document.createElement('div');content.className='bino-v41-popup';
            const name=document.createElement('strong');name.textContent=issue.title;
            const address=document.createElement('p');address.textContent=window.BinoIssueLocation.label(issue);
            const action=document.createElement('button');action.className='btn btn-gold';action.type='button';action.textContent=tr('📋 Vazifani ochish','📋 Открыть задачу');
            action.addEventListener('click',()=>{
                selectStaffIssue(issue.id);
                document.getElementById('staff-detail')?.scrollIntoView({behavior:'smooth',block:'start'});
            });
            content.append(name,address,action);marker.bindPopup(content);
            marker.on('click',()=>selectStaffIssue(issue.id));
            pins.set(issue.id,marker);valid.push(marker);
        }
        counter.textContent=tr(valid.length+' ta nuqta / '+S.staffIssues.length+' ta vazifa', valid.length+' точек из '+S.staffIssues.length+' задач');
        if(firstFit){
            firstFit=false;
            if(valid.length>1)staffMap.fitBounds(L.latLngBounds(valid.map(x=>x.getLatLng())).pad(.15),{maxZoom:15});
            else if(valid.length===1)staffMap.setView(valid[0].getLatLng(),15);
        }
        requestAnimationFrame(()=>staffMap.invalidateSize({pan:false}));
    }
    box.addEventListener('toggle', () => {
        if (!box.open) return;
        draw();
        [150, 450, 900].forEach(delay => {
            setTimeout(() => {
                if (box.open && staffMap) {
                    staffMap.invalidateSize({pan:false});
                }
            }, delay);
        });
    });
    new MutationObserver(()=>{if(box.open)draw();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    window.binoStaffMapRefresh=()=>{if(box.open)draw();};
    window.binoStaffMapSelect=id=>{
        if(!box.open||!staffMap)return;
        pins.forEach((marker,key)=>marker.setRadius(Number(id)===Number(key)?11:8));
    };
})();
