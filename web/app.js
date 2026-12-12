/* BINO SIGNAL Gold — website / Android PWA */
'use strict';
const API = '/api';
const $ = window.BinoShared.select;
const $$ = window.BinoShared.selectAll;
const S = { workerTab:'current', page:'home', categories:[], issues:[], staffIssues:[], staff:null, token:sessionStorage.getItem('bino_staff')||'', members:[], selectedIssue:null, map:null, mapIssue:null, marker:null, markers:[] };
const initialCoords = [41.5716,64.2053];
const citizenPages = new Set(['home', 'new', 'issues', 'track', 'employees']);
const locationPicker = $('#report-map-picker');
const compactCitizenLayout = window.matchMedia('(max-width: 760px)');
let accuracyCircle = null, buildingPins = null, localBuildingsRequest = null;
const ZARAFSHON_PILOT=[[41.535,64.145],[41.625,64.270]];
let mapIssueMarkers=new Map(), issuesMapFirstFit=true;
function zarafshanPilotBounds(lat,lng){return Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=ZARAFSHON_PILOT[0][0]&&lat<=ZARAFSHON_PILOT[1][0]&&lng>=ZARAFSHON_PILOT[0][1]&&lng<=ZARAFSHON_PILOT[1][1];}
function issuePinColor(status){return status==='RESOLVED'?'#8fc2d3':status==='REJECTED'?'#d86c78':['IN_PROGRESS','REVIEWING','FORWARDED','PENDING_REVIEW'].includes(status)?'#ec9583':'#7d9fcb';}
function scrollToIssueCard(id){const item=document.querySelector(`[data-report-id="${Number(id)}"]`);if(item){item.classList.add('map-highlight');item.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>item.classList.remove('map-highlight'),3500);}}
function focusIssueOnMap(id){const marker=mapIssueMarkers.get(Number(id));if(!marker||!S.mapIssue)return;$('#issues-map')?.scrollIntoView({behavior:'smooth',block:'center'});S.mapIssue.setView(marker.getLatLng(),16);marker.openPopup();}

const statusUz = { NEW:'Yangi', REVIEWING:'Ko‘rib chiqilmoqda', FORWARDED:'Yo‘naltirildi', IN_PROGRESS:'Jarayonda', PENDING_REVIEW:'Tekshiruv kutilmoqda', RESOLVED:'Hal qilindi', REJECTED:'Rad etildi' };
const priorityUz = { LOW:'Past', MEDIUM:'O‘rtacha', HIGH:'Yuqori' };
function esc(value) { return window.BinoShared.escapeHtml(value); }
function el(tag, html) { return window.BinoShared.element(tag, html); }
function toast(msg) { return window.BinoShared.toast(msg); }
function priorityBadge(p) {return `<span class="badge ${String(p).toLowerCase()}">${p==='HIGH'?'🔴':p==='MEDIUM'?'🟡':'🟢'} ${priorityUz[p]||p}</span>`;}
function catName(id){ return S.categories.find(x=>x.id===id)?.name || id; }
function timeOf(iso){return iso?new Date(iso).toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric'}):'—';}

async function req(path,opts={}){
    const headers={...(opts.headers||{})};
    if(S.token && opts.staff) headers['X-Bino-Staff-Token']=S.token;
    if(!(opts.body instanceof FormData) && opts.body && !headers['Content-Type']) headers['Content-Type']='application/json';
    const r=await fetch(API+path,{...opts,headers,credentials:'same-origin'});
    const ct=r.headers.get('content-type')||'';
    const data=ct.includes('json')?await r.json():await r.text();
    if(!r.ok) throw Error(typeof data.detail==='string'?data.detail:typeof data.detail==='object'?JSON.stringify(data.detail):`Xatolik: ${r.status}`);
    return data;
}
function requestedCitizenPage(){
    return location.hash.slice(1).split('?')[0];
}
function page(name, updateLocation=true){
    if(name==='login'||name==='panel'){window.location.assign('/xodim');return;}
    if(!citizenPages.has(name))return;
    if(updateLocation && requestedCitizenPage()!==name)history.pushState(null,'','#'+name);
    S.page=name;
    if(name !== 'track'){
        clearTrackedPhoto();
        document.getElementById('track-result')?.replaceChildren();
    }
    $$('.page').forEach(x=>x.classList.toggle('hidden',x.id!=='page-'+name));
    $$('.topnav .navbtn').forEach(button=>{
        const active=button.dataset.page===name;
        button.classList.toggle('selected',active);
        if(active)button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
    });
    window.scrollTo({top:0,behavior:'instant'});
    if(name!=='new')stopGpsTracking();
    if(name==='issues') loadIssues();
    if(name==='new'){
        applyExternalMapSelection();
        initLocationMap();
    }
    else if(typeof stopCamera==='function') stopCamera();
    if(name==='track' && typeof loadMyIssues==='function') loadMyIssues();
    if(name==='employees' && window.binoLoadEmployees) window.binoLoadEmployees();
    window.dispatchEvent(new Event('bino:citizen-page-changed'));
}
function syncCitizenPage(){
    const name=requestedCitizenPage();
    if(name==='login'||name==='panel'){window.location.replace('/xodim');return false;}
    const destination=citizenPages.has(name)?name:'home';
    if(S.page!==destination)page(destination,false);
    return true;
}
async function boot(){
    // Staff works on a completely separate URL with no citizen menus.
    if(S.token){window.location.replace('/xodim');return;}
    reportDraft.restore();
    if(!syncCitizenPage())return;
    try{
        const meta=await req('/meta'); S.categories=meta.categories;
        // Use the configured login bot, not an outdated hardcoded username.
        if(/^[a-zA-Z0-9_]{5,32}$/.test(meta.login_bot_username||'')){
            document.querySelectorAll('[data-bino-login-bot]').forEach(a=>{
                a.href='https://t.me/'+meta.login_bot_username;
            });
        }
        ['#report-category','#filter-category'].forEach(sel=>{
            const node=$(sel); meta.categories.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.name;node.append(o);});
        });
        reportDraft.restoreCategory();
        if(S.page==='issues')renderIssues();
        else await loadIssues(false);
        if(S.token){try{S.staff=await req('/staff/me',{staff:true});showStaff();}catch{sessionStorage.removeItem('bino_staff');S.token='';}}
    }catch(e){toast('Server ulanmagan: '+e.message);}
}
async function loadIssues(render=true){
    try{
        const cat=$('#filter-category').value,status=$('#filter-status').value;
        const q=new URLSearchParams(); if(cat)q.set('category',cat);if(status)q.set('status',status);
        S.issues=await req('/issues?'+q);
        const priority=$('#filter-priority')?.value||''; if(priority)S.issues=S.issues.filter(i=>i.priority===priority);
        const a=S.issues;const active=a.filter(i=>i.status==='IN_PROGRESS'||i.status==='REVIEWING'||i.status==='FORWARDED'||i.status==='PENDING_REVIEW').length;
        const done=a.filter(i=>i.status==='RESOLVED').length;
        const high=a.filter(i=>i.priority==='HIGH').length;
        const nums=[a.length,active,done,high];
        $$('#public-stats .stat strong').forEach((x,i)=>x.textContent=nums[i]);
        if(render){renderIssues();renderIssuesMap();}
    }catch(e){toast(e.message);}
}
function renderIssues(){
    const box=$('#issues-list');box.innerHTML='';
    if(!S.issues.length){box.innerHTML='<div class="empty">Hozircha murojaatlar yo‘q. Birinchi bo‘lib murojaat yuborishingiz mumkin.</div>';return;}
    S.issues.forEach(i=>{
        const card=el('article',`<div class="issue-card" title="${esc(i.code)}" data-report-id="${Number(i.id)}" data-status="${esc(i.status)}"><div class="row between"><span class="issue-meta issue-location-v71" title="${esc(i.code)}">${esc(window.BinoIssueLocation.label(i))}</span>${priorityBadge(i.priority)}</div><h3>${esc(i.title)}</h3><div class="issue-meta">${esc(catName(i.category))}</div>${i.photo_url?`<img src="${esc(i.photo_url)}" alt="Muammo fotosurati" loading="lazy">`:''}<p>${esc(i.description)}</p><div class="issue-meta">📍 ${esc(i.address||'Xaritadagi nuqta')}</div>${i.lat!=null&&i.lng!=null&&zarafshanPilotBounds(Number(i.lat),Number(i.lng))?'<button class="btn btn-light issue-map-focus" type="button">📍 Xaritadagi joyi</button>':''}<div class="issue-foot"><div class="row between"><span class="badge" data-status="${esc(i.status)}">${esc(statusUz[i.status]||i.status)}</span><span class="issue-meta">👥 <b>${i.votes}</b> tasdiq</span></div><button type="button" class="btn btn-light btn-wide support-btn" ${['RESOLVED','REJECTED'].includes(i.status)?'disabled':''}>＋ Menda ham shu muammo bor</button></div></div>`).firstElementChild;
        card.querySelector('.support-btn').addEventListener('click',()=>support(i.id));
        card.querySelector('.issue-map-focus')?.addEventListener('click',()=>focusIssueOnMap(i.id));
        box.append(card);
    });
}
async function support(id){try{const issue=await req(`/issues/${id}/support`,{method:'POST'});toast(`Tasdiq qabul qilindi! Jami: ${issue.votes} ta`);await loadIssues();}catch(e){toast(e.message);}}
/* Leaflet is loaded from a CDN. If the first CDN is unavailable, retry with a second.
   Both map tabs initialize only when visible; resizing is observed after display changes. */
let leafletPromise=null;
function mapStatus(which,message){
    const node=document.getElementById('map-feedback-'+which);
    if(node)node.textContent=message;
}
function mapFallback(node,which){
    if(!node)return;
    const external='https://www.openstreetmap.org/#map=14/41.5716/64.2053';
    node.innerHTML=`<div class="map-fallback"><strong>🗺️ Xarita vaqtincha ochilmadi</strong><p>Internetni tekshiring. Manzilni qo‘lda yozib yuborish ham mumkin.</p><a href="${external}" target="_blank" rel="noopener noreferrer">Xaritani tashqarida ochish ↗</a></div>`;
    mapStatus(which,'Xarita ochilmadi. Internetni tekshiring yoki manzilni qo‘lda yozing.');
}
function loadLeafletFrom(base){
    return new Promise(resolve=>{
        const script=document.createElement('script');
        script.src=base+'leaflet.js';
        script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
        script.crossOrigin='anonymous';
        script.async=true;
        const timer=setTimeout(()=>finish(),11000);
        function finish(){
            clearTimeout(timer);
            script.onload=null;
            script.onerror=null;
            if(!window.L)script.remove();
            else {
                const link=document.createElement('link');
                link.rel='stylesheet';
                link.href=base+'leaflet.css';
                link.integrity='sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
                link.crossOrigin='anonymous';
                $('#citizen-styles').before(link);
            }
            resolve(Boolean(window.L));
        }
        script.onload=finish;
        script.onerror=finish;
        document.head.append(script);
    });
}
function ensureLeaflet(){
    if(window.L)return Promise.resolve(true);
    if(!leafletPromise){
        leafletPromise=loadLeafletFrom('https://unpkg.com/leaflet@1.9.4/dist/')
            .then(ok=>ok||loadLeafletFrom('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/'));
    }
    return leafletPromise;
}
const tileStyles=[
    {url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',credit:'© OpenStreetMap contributors'},
    {url:'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',credit:'© OpenStreetMap contributors · © CARTO'}
];
function createMap(node,center=initialCoords,zoom=14,which='location'){
    if(!window.L){mapFallback(node,which);return null;}
    try{
        node.textContent='';
        const m=L.map(node,{scrollWheelZoom:false,zoomControl:true,preferCanvas:false,maxBounds:L.latLngBounds(ZARAFSHON_PILOT)}).setView(center,zoom);
        let provider=0,errors=0,received=false;
        function attachTiles(index){
            if(m._binoTile)m.removeLayer(m._binoTile);
            provider=index;errors=0;received=false;
            const tiles=L.tileLayer(tileStyles[index].url,{maxZoom:19,attribution:tileStyles[index].credit,keepBuffer:3});
            m._binoTile=tiles;
            tiles.on('tileload',()=>{if(!received){received=true;mapStatus(which,index?'Xarita yuklandi.':'');}});
            tiles.on('tileerror',()=>{
                if(m._binoTile !== tiles) return; // late errors from the old provider
                errors++;
                if(errors>=3){
                    if(provider===0){mapStatus(which,'Boshqa xarita serveri sinab ko‘rilmoqda…');attachTiles(1);}
                    else mapStatus(which,'Xarita ochilmadi. Internetni tekshiring yoki manzilni qo‘lda yozing.');
                }
            });
            tiles.addTo(m);
            // Some networks hang on requests instead of raising tileerror.
            const current=tiles;
            setTimeout(()=>{
                if(m._binoTile===current&&!received){
                    if(provider===0){mapStatus(which,'Boshqa xarita serveri sinab ko‘rilmoqda…');attachTiles(1);}
                    else mapStatus(which,'Xarita ochilmadi. Internetni tekshiring yoki manzilni qo‘lda yozing.');
                }
            },9500);
        }
        attachTiles(0);
        const resize=()=>{if(node.offsetWidth>0&&node.offsetHeight>0)m.invalidateSize({pan:false});};
        if(window.ResizeObserver){const observer=new ResizeObserver(resize);observer.observe(node);m._binoResizeObserver=observer;}
        requestAnimationFrame(()=>requestAnimationFrame(resize));
        setTimeout(resize,280);
        return m;
    }catch(e){console.warn('Leaflet map error',e);mapFallback(node,which);return null;}
}
function initLocationMap(){
    if(S.page!=='new'||!locationPicker.open)return;
    if(!window.L){
        mapStatus('location','Xarita yuklanmoqda…');
        ensureLeaflet().then(ok=>{
            if(S.page!=='new'||!locationPicker.open)return;
            if(ok)initLocationMap();
            else mapFallback($('#location-map'),'location');
        });
        return;
    }
    if(!S.map){
        S.map=createMap($('#location-map'),initialCoords,14,'location');
        if(S.map){
            if($('#lat').value&&$('#lng').value){
                renderLocationMarker(Number($('#lat').value),Number($('#lng').value));
            }
            S.map.on('click',e=>{stopGpsTracking();selectMapPoint(e.latlng.lat,e.latlng.lng);});
            loadVerifiedBuildings();
            S.map.on('moveend',()=>scheduleBuildingsOverlay());
            scheduleBuildingsOverlay();
        }
    }else {requestAnimationFrame(()=>setTimeout(()=>S.map.invalidateSize({pan:false}),150));loadVerifiedBuildings();}
}

async function loadVerifiedBuildings(){
    if(!S.map||!window.L)return;
    if(localBuildingsRequest)return;
    localBuildingsRequest=true;
    try{
        const buildings=await req('/buildings');
        if(buildingPins){S.map.removeLayer(buildingPins);buildingPins=null;}
        buildingPins=L.layerGroup().addTo(S.map);
        for(const b of buildings){
            const lat=Number(b.lat),lng=Number(b.lng);
            if(b.lat==null||b.lng==null||!zarafshanPilotBounds(lat,lng))continue;
            const m=L.circleMarker([lat,lng],{radius:7,color:'#edb8ad',fillColor:'#916168',fillOpacity:.9,weight:2});
            m.addTo(buildingPins).bindTooltip(esc([b.street,b.name].filter(Boolean).join(', ')));
            m.on('click',e=>{
                L.DomEvent.stopPropagation(e);
                $('#building-id').value=b.id;
                setMarker(lat,lng);
                selectedPointSequence++;
                addressInput.value=[b.street,b.name].filter(Boolean).join(', ');
                reportDraft.save();
                mapStatus('location',ruAddress()?'✅ Здание выбрано':'✅ Bino bazadan tanlandi');
            });
        }
    }catch(_){ /* Manzilni qo‘lda yozish va xaritaga bosish davom etadi. */ }
    finally{localBuildingsRequest=false;}
}

function setMarker(lat,lng){
    lat=Number(lat);lng=Number(lng);
    if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){toast('Noto‘g‘ri xarita koordinatasi');return;}
    $('#lat').value=lat.toFixed(6);$('#lng').value=lng.toFixed(6);
    if(S.map)renderLocationMarker(lat,lng);
    $('#location-hint').textContent=ruAddress()?'✅ Точка выбрана.':'✅ Nuqta tanlandi.';
}
function renderLocationMarker(lat,lng){
    const loc=[lat,lng];
    if(S.marker)S.marker.setLatLng(loc);
    else {
        S.marker=L.marker(loc,{draggable:true,autoPan:true,icon:L.divIcon({className:'bino-map-marker',html:'<span aria-hidden="true">📍</span>',iconSize:[38,44],iconAnchor:[19,40]})})
            .addTo(S.map).bindTooltip(ruAddress()?'Перетащите маркер':'Belgini sudrab joyini o‘zgartiring');
        S.marker.on('dragend',()=>{
            stopGpsTracking();
            const pos=S.marker.getLatLng();
            if(!zarafshanPilotBounds(pos.lat,pos.lng)){
                S.marker.setLatLng([Number($('#lat').value),Number($('#lng').value)]);
                mapStatus('location',ruAddress()?'Только Зарафшан':'Faqat Zarafshon hududi');
                return;
            }
            selectMapPoint(pos.lat,pos.lng);
        });
    }
    S.map.setView(loc,Math.max(S.map.getZoom(),16));
}
function applyExternalMapSelection(){
    let saved;
    try { saved=JSON.parse(sessionStorage.getItem('binosignal:locationselected:v43')||'null'); }
    catch(_){return;}
    if(!saved||!Number.isFinite(saved.lat)||!Number.isFinite(saved.lon)||
       !Number.isFinite(saved.selectedAt)||Date.now()<saved.selectedAt||
       Date.now()-saved.selectedAt>600000||
       !zarafshanPilotBounds(saved.lat,saved.lon))return;
    try{sessionStorage.removeItem('binosignal:locationselected:v43');}catch(_){}
    stopGpsTracking();
    const title=typeof saved.address==='string' ? saved.address.trim().slice(0,260):'';
    selectMapPoint(saved.lat,saved.lon,title);
    $('#gps-accuracy').textContent=Number.isFinite(saved.gpsAccuracyM)&&saved.gpsAccuracyM>0 ?
      'GPS taxminiy aniqligi: '+Math.round(saved.gpsAccuracyM)+' m' : 'Manzil xaritadan tanlandi';
}
let selectedPointSequence=0, footprintLayer=null, footprintTimer=null, footprintAbort=null;
let gpsWatchId=null,gpsWatchTimeout=null;
function stopGpsTracking(){
    if(gpsWatchId!==null&&navigator.geolocation)navigator.geolocation.clearWatch(gpsWatchId);
    if(gpsWatchTimeout!==null)clearTimeout(gpsWatchTimeout);
    gpsWatchId=null;gpsWatchTimeout=null;
    const button=$('#geo-button');if(button){button.disabled=false;button.textContent=ruAddress()?'📍 Моё местоположение':'📍 Joylashuvimni aniqlash';}
}

async function selectMapPoint(lat,lng,label=''){
    if(!zarafshanPilotBounds(lat,lng)){
        mapStatus('location',ruAddress()?'Выберите адрес в пределах Зарафшана.':'Faqat Zarafshon pilot hududidan joy tanlang.');return;
    }
    setMarker(lat,lng);
    $('#building-id').value='';
    const seq=++selectedPointSequence;
    if(label)addressInput.value=label;
    reportDraft.save();
    if(label)return;
    $('#location-hint').textContent=ruAddress()?'🔎 Определяем адрес выбранного здания…':'🔎 Tanlangan bino manzili aniqlanmoqda…';
    try{
        const r=await fetch(API+'/map/reverse?'+new URLSearchParams({lat,lng}));
        if(!r.ok)throw Error('Reverse '+r.status);
        const result=await r.json();
        if(seq!==selectedPointSequence)return;
        if(result.label){addressInput.value=result.label;}
        else {addressInput.value=`${lat.toFixed(6)}, ${lng.toFixed(6)} (Zarafshon)`;}
    }catch(_){
        if(seq===selectedPointSequence)addressInput.value=`${lat.toFixed(6)}, ${lng.toFixed(6)} (Zarafshon)`;
    }
    if(seq===selectedPointSequence){
        reportDraft.save();
        $('#location-hint').textContent=ruAddress()?'✅ Адрес добавлен. Вы можете уточнить его вручную.':'✅ Manzil avtomatik to‘ldirildi. Zarur bo‘lsa qo‘lda aniqlashtiring.';
    }
}
function scheduleBuildingsOverlay(){
    clearTimeout(footprintTimer);
    footprintTimer=setTimeout(loadBuildingFootprints,650);
}
async function loadBuildingFootprints(){
    if(!S.map||S.page!=='new'||!window.L)return;
    if(footprintAbort)footprintAbort.abort();
    if(footprintLayer){S.map.removeLayer(footprintLayer);footprintLayer=null;}
    if(S.map.getZoom()<17){mapStatus('location',ruAddress()?'🔎 Приблизьте карту до уровня 17, чтобы выбрать здание.':'🏢 Binoni tanlash uchun xaritani 17-darajagacha yaqinlashtiring.');return;}
    const bounds=S.map.getBounds();
    const south=bounds.getSouth(),north=bounds.getNorth(),west=bounds.getWest(),east=bounds.getEast();
    if(!zarafshanPilotBounds(south,west)||!zarafshanPilotBounds(north,east)||north-south>.014||east-west>.018){
        mapStatus('location',ruAddress()?'Приблизьте карту внутри Зарафшана.':'Zarafshon ichida xaritani yanada yaqinlashtiring.');return;
    }
    footprintAbort=new AbortController();
    try{
        const r=await fetch(API+'/map/buildings?'+new URLSearchParams({south,west,north,east}),{signal:footprintAbort.signal});
        if(!r.ok)throw Error('Buildings '+r.status);
        const data=await r.json();
        if(!data.available){mapStatus('location',ruAddress()?'Контуры зданий недоступны. Нажмите точку на карте.':'Bino konturlari vaqtincha mavjud emas. Xaritadagi nuqtani bosing.');return;}
        if(!data.features.length){mapStatus('location',ruAddress()?'Здания не найдены. Нажмите на карте.':'Bino ma’lumotlari topilmadi. Xaritadan joyni bosing.');return;}
        footprintLayer=L.geoJSON({type:'FeatureCollection',features:data.features},{
            style:{color:'#de9386',weight:2,fillColor:'#b87069',fillOpacity:.25},
            onEachFeature:(feature,layer)=>{
                layer.bindTooltip(esc(feature.properties.label||'🏢 Bino'));
                layer.on('click',e=>{L.DomEvent.stopPropagation(e);const center=layer.getBounds().getCenter();selectMapPoint(center.lat,center.lng,feature.properties.label||'');});
            }
        }).addTo(S.map);
        mapStatus('location',ruAddress()?'🏢 Нажмите на выделенное здание.':'🏢 Ajratib ko‘rsatilgan bino ustiga bosing.');
    }catch(e){if(e.name!=='AbortError')mapStatus('location',ruAddress()?'Здания недоступны. Можно выбрать точку на карте.':'Bino konturlari yuklanmadi. Xaritadan nuqta tanlash mumkin.');}
}
function zarafshanNearby(lat,lng){
    // Prevent test submissions with far-away coordinates from moving the PILOT map to another city.
    const rad=Math.PI/180;
    const a=Math.sin((lat-initialCoords[0])*rad/2)**2+Math.cos(initialCoords[0]*rad)*Math.cos(lat*rad)*Math.sin((lng-initialCoords[1])*rad/2)**2;
    return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a))<35;
}
function renderIssuesMap(){
    if(!window.L){
        mapStatus('issues','Xarita yuklanmoqda…');
        ensureLeaflet().then(ok=>{
            if(ok&&S.page==='issues')renderIssuesMap();
            else if(!ok)mapFallback($('#issues-map'),'issues');
        });
        return;
    }
    if(!S.mapIssue)S.mapIssue=createMap($('#issues-map'),initialCoords,13,'issues');
    if(!S.mapIssue)return;
    S.mapIssue.setMaxBounds(L.latLngBounds(ZARAFSHON_PILOT).pad(.15));
    S.markers.forEach(m=>m.remove());S.markers=[];mapIssueMarkers.clear();
    const near=[];
    S.issues.forEach(i=>{
        const lat=Number(i.lat),lng=Number(i.lng);
        if(i.lat==null||i.lng==null||!zarafshanPilotBounds(lat,lng))return;
        const m=L.circleMarker([lat,lng],{radius:9,fillOpacity:.88,weight:i.priority==='HIGH'?4:2,
            color:i.priority==='HIGH'?'#f7cd75':'#fff',fillColor:issuePinColor(i.status)}).addTo(S.mapIssue);
        const pop=document.createElement('div');const title=document.createElement('strong');title.textContent=i.title;
        const summary=document.createElement('p');summary.textContent=window.BinoIssueLocation.label(i)+' · '+i.votes+' tasdiq';
        const open=document.createElement('button');open.type='button';open.className='btn btn-light';open.textContent='📋 Murojaatni ko‘rish';
        open.addEventListener('click',()=>scrollToIssueCard(i.id));pop.append(title,summary,open);
        m.bindPopup(pop);m.on('click',()=>scrollToIssueCard(i.id));
        mapIssueMarkers.set(Number(i.id),m);S.markers.push(m);near.push(m);
    });
    const count=$('#map-visible-count');if(count)count.textContent=near.length+' ta nuqta';
    if(issuesMapFirstFit){
        issuesMapFirstFit=false;
        if(near.length===1)S.mapIssue.setView(near[0].getLatLng(),15);
        else if(near.length>1)S.mapIssue.fitBounds(L.latLngBounds(near.map(m=>m.getLatLng())).pad(.18),{maxZoom:15});
        else S.mapIssue.setView(initialCoords,13);
    }
    requestAnimationFrame(()=>setTimeout(()=>S.mapIssue.invalidateSize({pan:false}),180));
}
function retryMap(which){
    const map=which==='location'?S.map:S.mapIssue;
    if(map){
        map.invalidateSize({pan:false});
        if(map._binoTile){map._binoTile.redraw();mapStatus(which,'Xarita qayta yuklanmoqda…');}
        return;
    }
    leafletPromise=null;
    if(which==='location')initLocationMap();else renderIssuesMap();
}
/* v7: Free-form local address entry. No suggestion list, autocomplete fetch or
   forced official street naming: Zarafshon residents write addresses as they know them.
   Map building selection and permitted GPS still populate the same input. */
const addressInput=$('#report-address');
// A delayed map reverse-geocode must never overwrite text the resident just typed.
addressInput.addEventListener('input',()=>{selectedPointSequence++;});
addressInput.addEventListener('input',stopGpsTracking);
function ruAddress(){return document.documentElement.lang==='ru';}

async function createReport(event){
    event.preventDefault();const form=event.currentTarget;const data=new FormData(form),btn=$('#submit-report');
    if(btn.disabled)return;
    if(photoProcessing){
        $('#form-status').textContent=ruAddress()?'Дождитесь подготовки фото.':'Rasm tayyorlanishini kuting.';
        return;
    }
    // Geolocation or building selection allows address to remain empty.
    if(!String(data.get('address')||'').trim()&&!data.get('building_id')&&!data.get('lat')){
        $('#form-status').textContent=ruAddress()?'Укажите адрес или выберите точку на карте.':'Manzilni kiriting yoki xaritada nuqtani tanlang.';
        addressInput.focus();
        return;
    }
    for(const k of ['lat','lng','building_id']){if(!data.get(k))data.delete(k);}
    const submittedDraft=reportDraft.snapshot();
    const submittedPhoto=capturedPhoto;
    data.delete('photo');
    if(submittedPhoto)data.set('photo',submittedPhoto,submittedPhoto.name);
    btn.disabled=true;$('#form-status').textContent='Yuborilmoqda…';
    try{
        const result=await req('/issues',{method:'POST',body:data});
        $('#form-status').textContent='';$('#success-card').classList.remove('hidden');
        $('#success-card').innerHTML=`<h2>✅ Murojaatingiz qabul qilindi!</h2><p>Endi ishning borishini <b>«Mening murojaatlarim»</b> bo‘limida avtomatik kuzatasiz. Raqam kiritish kerak emas.</p><button type="button" class="btn btn-gold" id="show-track">Mening murojaatlarim →</button><details class="recovery-details"><summary>🔑 Boshqa qurilmada kuzatish uchun zaxira kalit</summary><p>Raqam: <strong>${esc(result.issue.code)}</strong></p><p>Maxfiy kuzatuv kaliti: <code>${esc(result.tracking_secret)}</code></p><p>⚠️ Kalitni o‘zingizda saqlang. Uni qayta ko‘rsatib bo‘lmaydi.</p></details>`;
        $('#show-track').addEventListener('click',()=>page('track'));
        if(submittedPhoto===capturedPhoto && !photoProcessing && reportDraft.clearIfUnchanged(submittedDraft)){
            form.reset();
            clearPhoto();
            clearReportLocation();
        }
        await loadIssues(false);
        $('#success-card').scrollIntoView({behavior:'smooth',block:'center'});
    }catch(e){$('#form-status').textContent=e.message;}finally{btn.disabled=false;}
}

// BINO_TRACK_PHOTO_FRONTEND_V3347

let trackedPhotoUrl = null;
let trackedPhotoController = null;
let trackedPhotoEpoch = 0;

function clearTrackedPhoto() {
    trackedPhotoEpoch++;

    if (trackedPhotoController) {
        trackedPhotoController.abort();
        trackedPhotoController = null;
    }

    if (trackedPhotoUrl) {
        URL.revokeObjectURL(trackedPhotoUrl);
        trackedPhotoUrl = null;
    }
}

async function loadTrackedPhoto(issue, code, key, box, epoch) {
    if (!issue.photo_url) return;

    const id = Number(issue.id);

    if (!Number.isSafeInteger(id) || id <= 0) return;

    const article = box.querySelector('.owner-recovered');

    if (!article) return;

    const figure = document.createElement('figure');
    figure.className = 'worker-figure owner-tracked-photo';

    const img = document.createElement('img');
    img.alt = 'Murojaat rasmi';
    img.hidden = true;

    const caption = document.createElement('figcaption');
    caption.textContent = 'Surat yuklanmoqda…';

    figure.append(img, caption);
    article.append(figure);

    const controller = new AbortController();
    trackedPhotoController = controller;

    try {
        const response = await fetch('/api/track/photo', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({code, key}),
            credentials: 'same-origin',
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error('Photo unavailable');
        }

        const blob = await response.blob();

        if (
            blob.type !== 'image/jpeg' ||
            blob.size <= 0 ||
            blob.size > 8 * 1024 * 1024
        ) {
            throw new Error('Invalid image');
        }

        if (
            epoch !== trackedPhotoEpoch ||
            !figure.isConnected
        ) {
            return;
        }

        trackedPhotoUrl = URL.createObjectURL(blob);

        img.src = trackedPhotoUrl;
        img.hidden = false;

        caption.textContent = 'Murojaatga biriktirilgan surat';

    } catch (error) {
        if (
            !controller.signal.aborted &&
            epoch === trackedPhotoEpoch &&
            figure.isConnected
        ) {
            caption.textContent = 'Suratni ochib bo‘lmadi';
        }

    } finally {
        if (trackedPhotoController === controller) {
            trackedPhotoController = null;
        }
    }
}

window.addEventListener('pagehide', clearTrackedPhoto);

async function trackIssue(e) {
    e.preventDefault();

    const fd = new FormData(e.currentTarget);
    const box = $('#track-result');

    clearTrackedPhoto();
    box.replaceChildren();

    const epoch = trackedPhotoEpoch;

    const code = String(fd.get('code') || '');
    const key = String(fd.get('key') || '');

    try {
        const i = await req('/track', {
            method: 'POST',
            body: JSON.stringify({code, key})
        });

        if (epoch !== trackedPhotoEpoch) return;

        box.innerHTML =
            `<article class="my-report owner-recovered">` +
            renderOwnerReport(i, key) +
            `</article>`;

        await loadTrackedPhoto(i, code, key, box, epoch);

    } catch (error) {
        if (epoch === trackedPhotoEpoch) {
            box.textContent = error.message;
        }
    }
}

function showStaff(){
    if(!S.staff)return;
    $('#role-pill').textContent=S.staff.role==='admin'?'🛡️ Administrator':'🛠️ Ijrochi';
    $('#login-nav').classList.add('hidden');$('#logout-nav').classList.remove('hidden');
    $$('.admin-only').forEach(x=>x.classList.toggle('hidden',S.staff.role!=='admin'));
    $('#panel-kicker').textContent=S.staff.role==='admin'?'ADMINISTRATOR':'ISH BAJARUVCHI';
    $('#panel-title').textContent=S.staff.role==='admin'?'Administrator paneli':'Mening vazifalarim';
    $('#panel-subtitle').textContent=S.staff.role==='admin'?'Murojaatlarni ko‘rib chiqing, vazifa biriktiring, hisobotni tasdiqlang.':'Sizga biriktirilgan ishlarni bajaring va hisobot yuboring.';
    $('#worker-welcome').classList.toggle('hidden',S.staff.role!=='worker');
    $('#worker-tabs').classList.toggle('hidden',S.staff.role!=='worker');
    if(!$('#panel-nav')){const bt=document.createElement('button');bt.id='panel-nav';bt.type='button';bt.className='navbtn';bt.dataset.page='panel';bt.textContent='⚙ Boshqaruv';$('.topnav').append(bt);}
}
async function login(e){e.preventDefault();const form=e.currentTarget,fd=new FormData(form);const box=$('#login-message');box.textContent='Tekshirilmoqda…';
    try{const r=await req('/staff/login',{method:'POST',body:JSON.stringify({username:fd.get('username'),password:fd.get('password')})});
        S.token=r.token;sessionStorage.setItem('bino_staff',S.token);S.staff=await req('/staff/me',{staff:true});box.textContent='';form.reset();window.location.assign('/xodim');
    }catch(err){box.textContent=err.message;}
}
function logout(){if(workerProofUrl){URL.revokeObjectURL(workerProofUrl);workerProofUrl=null;} $('#worker-welcome').classList.add('hidden'); S.selectedIssue=null;S.staffIssues=[];S.workerTab='current'; S.staff=null;S.token='';sessionStorage.removeItem('bino_staff');$('#login-nav').classList.remove('hidden');$('#logout-nav').classList.add('hidden');$('#role-pill').textContent='👤 Fuqaro';$('#panel-nav')?.remove();page('home');}
async function loadPanel(){
    if(!S.staff)return;
    try{const [items,stats]=await Promise.all([req('/staff/issues',{staff:true}),req('/staff/stats',{staff:true})]);
        S.staffIssues=items;
        updateWorkerTabUI();
        const n=[stats.total,stats.new,stats.in_progress,stats.done];$$('#staff-stats .stat strong').forEach((node,i)=>node.textContent=n[i]);
        if(S.staff.role==='admin')S.members=await req('/staff/members',{staff:true});
        renderStaffList();
        if(S.selectedIssue && filteredStaffIssues().some(x=>x.id===S.selectedIssue))selectStaffIssue(S.selectedIssue);
        else if(filteredStaffIssues().length){
            selectStaffIssue(filteredStaffIssues()[0].id);
        } else $('#staff-detail').innerHTML='<div class="placeholder">Hozircha vazifa mavjud emas.</div>';
    }catch(e){toast(e.message); if(e.message.includes('Sessiya'))logout();}
}
// v9 Worker work-history view. Only tasks assigned to the signed-in worker
// are returned by /api/staff/issues, so these counts are not public.
function updateWorkerTabUI(){
    if(S.staff?.role!=='worker')return;
    const closed=S.staffIssues.filter(i=>['RESOLVED','REJECTED'].includes(i.status));
    $('#worker-history-count').textContent=String(closed.length);
    $$('#worker-tabs .worker-tab').forEach(b=>{
        const active=b.dataset.workerTab===S.workerTab;
        b.classList.toggle('is-active',active);
        b.setAttribute('aria-pressed',String(active));
    });
}
function changeWorkerTab(tab){
    if(S.staff?.role!=='worker'||!['current','history'].includes(tab))return;
    S.workerTab=tab;
    // Keep the explicit search text while resetting incompatible status filter.
    $('#staff-status-filter').value='all';
    updateWorkerTabUI();
    updateStaffFilters();
}
// v8 Employee workspace. Permission checks always happen again on the server.
let workerProofUrl=null;
function workerSort(a,b){
    const p={HIGH:0,MEDIUM:1,LOW:2};
    const group=x=>['RESOLVED','REJECTED'].includes(x.status)?3:x.status==='PENDING_REVIEW'?2:x.status==='IN_PROGRESS'?0:1;
    return group(a)-group(b) || (p[a.priority]??3)-(p[b.priority]??3) || new Date(a.created_at)-new Date(b.created_at);
}
function filteredStaffIssues(){
    const q=($('#staff-search')?.value||'').trim().toLocaleLowerCase();
    const st=$('#staff-status-filter')?.value||'all', pr=$('#staff-priority-filter')?.value||'all';
    return [...S.staffIssues].filter(i=>{
        if(S.staff?.role==='worker'){
            const closed=['RESOLVED','REJECTED'].includes(i.status);
            if(S.workerTab==='history'?!closed:closed)return false;
        }
        const match=!q||[i.code,i.title,i.address,catName(i.category)].some(v=>String(v||'').toLocaleLowerCase().includes(q));
        const state=st==='all'||(st==='active'&&['NEW','REVIEWING','FORWARDED'].includes(i.status))||
            (st==='closed'&&['RESOLVED','REJECTED'].includes(i.status))||i.status===st;
        return match&&state&&(pr==='all'||i.priority===pr);
    }).sort(S.staff?.role==='worker'?workerSort:(a,b)=>new Date(b.created_at)-new Date(a.created_at));
}
function updateStaffFilters(){
    renderStaffList();
    const visible=filteredStaffIssues();
    if(!visible.some(i=>i.id===S.selectedIssue)){
        if(visible.length)selectStaffIssue(visible[0].id);
        else {S.selectedIssue=null;$('#staff-detail').innerHTML='<div class="placeholder">Filtr bo‘yicha vazifa topilmadi.</div>';}
    }
}
function renderStaffList(){
    const box=$('#staff-issues');box.innerHTML='';
    const filtered=filteredStaffIssues();
    const totalInTab=S.staff?.role==='worker'?S.staffIssues.filter(i=>S.workerTab==='history'?['RESOLVED','REJECTED'].includes(i.status):!['RESOLVED','REJECTED'].includes(i.status)).length:S.staffIssues.length;
    $('#staff-filter-count').textContent=`${filtered.length} ta / ${totalInTab} ta vazifa`;
    if(!filtered.length){box.innerHTML='<div class="empty">🔎 '+(S.workerTab==='history'?'Yakunlangan ishlar topilmadi.':'Mos vazifa topilmadi. Filtrlarni o‘zgartiring.')+'</div>';return;}
    filtered.forEach(i=>{
        const bt=el('div',`<button type="button" data-issue-id="${i.id}" data-status="${esc(i.status)}" class="task worker-task ${S.selectedIssue===i.id?'selected':''}" aria-pressed="${S.selectedIssue===i.id}"><div class="row between"><small title="${esc(i.code)}">${esc(window.BinoIssueLocation.label(i))}</small>${priorityBadge(i.priority)}</div><strong>${esc(i.title)}</strong><small class="staff-address">📍 ${esc(i.address||'Xaritadagi nuqta')}</small><div class="row between"><span class="badge" data-status="${esc(i.status)}">${esc(statusUz[i.status]||i.status)}</span><small>👥 ${i.votes} · ${esc(timeOf(i.created_at))}</small></div></button>`).firstElementChild;
        bt.addEventListener('click',()=>{selectStaffIssue(i.id);if(window.matchMedia('(max-width:870px)').matches){$('#staff-detail').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});}});box.append(bt);
    });
}
function selectStaffIssue(id){
    const i=S.staffIssues.find(x=>x.id===id);if(!i){S.selectedIssue=null;return;}
    if(workerProofUrl){URL.revokeObjectURL(workerProofUrl);workerProofUrl=null;}
    S.selectedIssue=id;
    $$('#staff-issues .task').forEach(n=>{
        const isSelected=Number(n.dataset.issueId)===id;
        n.classList.toggle('selected',isSelected);n.setAttribute('aria-pressed',String(isSelected));
    });
    const isAdmin=S.staff.role==='admin';const canEdit=!['RESOLVED','REJECTED'].includes(i.status);
    const staffList=isAdmin?`<label>Ijrochi biriktirish<select name="assigned_to"><option value="">O‘zgartirilmasin</option>${S.members.filter(x=>x.role==='worker').map(x=>`<option value="${x.id}" ${i.assigned_to===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>`:'';
    const safeCoords=i.lat!==null&&i.lat!==undefined&&i.lng!==null&&i.lng!==undefined&&Number.isFinite(Number(i.lat))&&Number.isFinite(Number(i.lng));
    const mapHref=safeCoords?`https://www.openstreetmap.org/?mlat=${encodeURIComponent(i.lat)}&mlon=${encodeURIComponent(i.lng)}#map=17/${encodeURIComponent(i.lat)}/${encodeURIComponent(i.lng)}`:null;
    const phone=String(i.phone||'');const dial=/^\+?[0-9 ()\-]{9,30}$/.test(phone)?phone.replace(/[^+0-9]/g,''):null;
    const history=(i.history||[]).slice().reverse().map(h=>`<li><strong>${esc(statusUz[h.status]||h.status)}</strong><small>${esc(timeOf(h.created_at))}</small>${h.message?`<p class="user-content">${esc(h.message)}</p>`:''}</li>`).join('');
    const proofs=(i.proofs||[]).map(p=>`<div class="proof-entry"><button type="button" class="btn btn-light proof-open" data-proof-id="${Number(p.id)}">📷 ${esc(timeOf(p.created_at))} — Suratni ko‘rish</button></div>`).join('');
    const actions=isAdmin?`<form id="update-form">${staffList}<label>Holat<select name="status"><option value="">O‘zgartirilmasin</option>${['NEW','REVIEWING','FORWARDED','IN_PROGRESS','PENDING_REVIEW','RESOLVED','REJECTED'].map(x=>`<option value="${x}">${esc(statusUz[x])}</option>`).join('')}</select></label><label>Izoh / bajarilgan ish hisoboti<textarea name="note" rows="3" maxlength="1000" placeholder="Nima ish bajarildi?"></textarea></label><button type="submit" class="btn btn-gold btn-wide">Saqlash →</button><p id="update-status" class="message" role="status"></p></form>`:
        (['NEW','REVIEWING','FORWARDED'].includes(i.status)?`<div class="work-action"><h3>Vazifani boshlash</h3><p>Barcha ma’lumotlarni ko‘rib chiqing va ishni boshlang.</p><button type="button" class="btn btn-gold btn-wide" id="worker-start">▶ Ishni boshlash</button><p id="worker-action-status" class="message" role="status"></p></div>`:
        i.status==='IN_PROGRESS'?`<form id="worker-finish-form" class="work-action" enctype="multipart/form-data"><h3>📋 Bajarilgan ish hisoboti</h3><label>Nima ish bajarildi? <span class="required">*</span><textarea name="note" minlength="10" maxlength="1000" required rows="4" placeholder="Masalan: nosoz kabel almashtirildi va ta’minot tiklandi…"></textarea></label><label>📸 Bajarilgan ish fotosurati <small>(ixtiyoriy, 6 MB gacha)</small><input name="photo" type="file" accept="image/*" capture="environment" id="worker-photo"></label><p class="helper">Telefoningizda «Suratga olish» imkoniyati paydo bo‘ladi. Foto administrator tekshiruvi uchun maxfiy saqlanadi.</p><div id="worker-photo-preview" class="worker-photo-preview hidden"></div><button type="submit" class="btn btn-gold btn-wide" id="worker-submit-report">✓ Tekshiruvga yuborish</button><p id="worker-action-status" class="message" role="status"></p></form>`:
        `<div class="detail-note">${i.status==='PENDING_REVIEW'?'⏳ Hisobotingiz administrator tekshiruvida.':'✅ Bu vazifa yakunlangan yoki yopilgan.'}</div>`);
    $('#staff-detail').innerHTML=`<div class="row between"><span class="issue-meta issue-location-v71" title="${esc(i.code)}">${esc(window.BinoIssueLocation.label(i))}</span>${priorityBadge(i.priority)}</div><h2 class="detail-title">${esc(i.title)}</h2><div class="worker-meta-row"><span class="badge" data-status="${esc(i.status)}">${esc(statusUz[i.status]||i.status)}</span><span>👥 ${i.votes} ta tasdiq</span><span>🕒 ${esc(timeOf(i.created_at))}</span></div><div class="worker-address"><b>📍 ${esc(i.address||'Koordinatalar orqali')}</b>${mapHref?`<a class="btn btn-light" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">🧭 Xaritada ko‘rish ↗</a>`:''}</div><div class="worker-detail-body"><div><h3>Muammo tavsifi</h3><p class="user-content">${esc(i.description)}</p></div><div class="worker-side-data"><div><small>Muammo turi</small><strong>${esc(catName(i.category))}</strong></div><div><small>Fuqaro bilan bog‘lanish</small><strong>${dial?`<a href="tel:${esc(dial)}">☎ ${esc(phone)}</a>`:esc(phone||'—')}</strong></div></div></div>${i.photo_url?`<figure class="worker-figure"><img data-bino-private-photo="${Number(i.id)}" alt="Murojaat rasmi" loading="lazy"><figcaption>Fuqaro biriktirgan foto</figcaption></figure>`:''}${i.resolution_note?`<div class="detail-note user-content"><b>So‘nggi hisobot:</b><br>${esc(i.resolution_note)}</div>`:''}<div class="worker-section">${actions}</div>${proofs?`<div class="worker-section"><h3>📷 Ish bo‘yicha fotosuratlar</h3>${proofs}<div id="proof-view" aria-live="polite"></div></div>`:''}<div class="worker-section"><h3>🕒 Jarayon tarixi</h3><ol class="timeline">${history||'<li>Hozircha tarix yo‘q.</li>'}</ol></div>`;
    if($('#update-form'))$('#update-form').addEventListener('submit',e=>updateStaffIssue(e,i.id));
    if($('#worker-start'))$('#worker-start').addEventListener('click',()=>workerStart(i.id));
    if($('#worker-finish-form')){
        $('#worker-finish-form').addEventListener('submit',e=>workerFinish(e,i.id));
        $('#worker-photo').addEventListener('change',e=>{
            const file=e.target.files?.[0];const box=$('#worker-photo-preview');
            if(!file){box.classList.add('hidden');return;}
            box.classList.remove('hidden');box.textContent=`📎 ${file.name} (${(file.size/1024/1024).toFixed(2)} MB)`;
        });
    }
    $$('.proof-open').forEach(b=>b.addEventListener('click',()=>openProof(Number(b.dataset.proofId),i.id)));
    // Select card even if sorted or filtered (index would be incorrect).
    $$('#staff-issues .task').forEach(n=>{const selected=n.dataset.issueId===String(id);n.classList.toggle('selected',selected);n.setAttribute('aria-pressed',String(selected));});
}
async function workerStart(id){
    const btn=$('#worker-start'),box=$('#worker-action-status');btn.disabled=true;box.textContent='Saqlanmoqda…';
    try{await req('/staff/issues/'+id,{method:'PATCH',staff:true,body:JSON.stringify({status:'IN_PROGRESS'})});toast('Ish boshlandi');await loadPanel();}
    catch(err){btn.disabled=false;box.textContent=err.message;}
}
async function workerFinish(e,id){
    e.preventDefault();const form=e.currentTarget,box=$('#worker-action-status'),btn=$('#worker-submit-report');
    const fd=new FormData(form);const note=String(fd.get('note')||'').trim();
    const photo=fd.get('photo');
    if(note.length<10){box.textContent='Bajarilgan ish haqida kamida 10 belgi yozing.';return;}
    if(photo instanceof File&&photo.size>6*1024*1024){box.textContent='Rasm hajmi 6 MB dan oshmasin.';return;}
    if(photo instanceof File && photo.size===0)fd.delete('photo');
    btn.disabled=true;box.textContent='Hisobot yuborilmoqda…';
    try{await req('/staff/issues/'+id+'/finish',{method:'POST',staff:true,body:fd});toast('Hisobot administrator tekshiruviga yuborildi');await loadPanel();}
    catch(err){btn.disabled=false;box.textContent=err.message;}
}
async function openProof(proofId,issueId){
    const box=$('#proof-view');if(!box)return;
    box.textContent='Rasm yuklanmoqda…';
    try{
        const r=await fetch(API+'/staff/proofs/'+proofId,{headers:{'X-Bino-Staff-Token':S.token}});
        if(!r.ok)throw Error('Rasmni ochib bo‘lmadi ('+r.status+')');
        const blob=await r.blob();if(blob.type!=='image/jpeg')throw Error('Fayl rasm emas');
        if(S.selectedIssue!==issueId)return;
        if(workerProofUrl)URL.revokeObjectURL(workerProofUrl);
        workerProofUrl=URL.createObjectURL(blob);
        box.innerHTML=`<img class="worker-proof-img" alt="Xodimning bajarilgan ish fotosurati">`;
        box.querySelector('img').src=workerProofUrl;
    }catch(e){box.textContent=e.message;}
}
async function updateStaffIssue(e,id){e.preventDefault();const fd=new FormData(e.currentTarget),status=fd.get('status'),assigned=fd.get('assigned_to'),note=fd.get('note');
    if(!status&&!assigned&&!note){toast('O‘zgarish tanlanmagan');return;}
    const data={note};if(status)data.status=status;if(assigned)data.assigned_to=Number(assigned);
    try{await req('/staff/issues/'+id,{method:'PATCH',staff:true,body:JSON.stringify(data)});toast('O‘zgarish saqlandi');await loadPanel();}catch(err){$('#update-status').textContent=err.message;}
}
async function addBuilding(e){e.preventDefault();const form=e.currentTarget,data=Object.fromEntries(new FormData(form));for(const k of ['lat','lng']){if(data[k]==='')data[k]=null;else data[k]=Number(data[k]);}
    try{const r=await req('/staff/buildings',{method:'POST',staff:true,body:JSON.stringify(data)});$('#building-status').textContent=`✅ ${r.name} qo‘shildi`;form.reset();toast('Bino bazaga qo‘shildi');}catch(err){$('#building-status').textContent=err.message;}
}
async function exportCsv(){try{
    const response=await fetch(API+'/staff/export.csv',{headers:{'X-Bino-Staff-Token':S.token}});
    if(!response.ok)throw Error('Hisobot olinmadi');const blob=await response.blob();const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download='bino_reports.csv';a.click();URL.revokeObjectURL(url);
}catch(err){toast(err.message);}}

$$('[data-page]').filter(button=>!button.closest('.topnav')).forEach(button=>button.addEventListener('click',()=>page(button.dataset.page)));
$('.topnav').addEventListener('click',e=>{const btn=e.target.closest('[data-page]');if(btn)page(btn.dataset.page);});
window.addEventListener('hashchange',syncCitizenPage);
window.addEventListener('popstate',syncCitizenPage);
function syncLocationPicker(){
    locationPicker.open=!compactCitizenLayout.matches;
}
syncLocationPicker();
compactCitizenLayout.addEventListener('change',syncLocationPicker);
locationPicker.addEventListener('toggle',initLocationMap);
$('#login-nav').addEventListener('click',()=>window.location.assign('/xodim'));
$('#logout-nav').addEventListener('click',logout);
$('#geo-button').addEventListener('click',()=>{
    const btn=$('#geo-button'),msg=$('#gps-accuracy');
    if(!window.isSecureContext){msg.textContent=ruAddress()?'🔒 Для GPS нужен HTTPS или localhost.':'🔒 GPS uchun HTTPS yoki localhost kerak.';return;}
    if(!navigator.geolocation){msg.textContent=ruAddress()?'GPS недоступен.':'GPS mavjud emas.';return;}
    stopGpsTracking();
    btn.disabled=true;btn.textContent=ruAddress()?'⌖ Определяем…':'⌖ Aniqlanmoqda…';
    let best=Infinity,gotFix=false,requestSequence=selectedPointSequence;
    const success=p=>{
        const lat=p.coords.latitude,lng=p.coords.longitude,accuracy=p.coords.accuracy;
        if(!Number.isFinite(lat)||!Number.isFinite(lng)||!Number.isFinite(accuracy)||accuracy<=0)return;
        // Never silently override a user's subsequent manual address selection.
        if(requestSequence!==selectedPointSequence){stopGpsTracking();return;}
        if(!zarafshanPilotBounds(lat,lng)){
            msg.textContent=ruAddress()?'📍 Вы вне пилотной зоны. Укажите адрес вручную.':'📍 Siz Zarafshon pilot hududidan tashqaridasiz. Xaritadan yoki qo‘lda tanlang.';
            return;
        }
        if(accuracy>=best-2)return;
        best=accuracy;gotFix=true;
        if(accuracyCircle&&S.map){S.map.removeLayer(accuracyCircle);accuracyCircle=null;}
        if(S.map&&window.L)accuracyCircle=L.circle([lat,lng],{radius:accuracy,color:'#9ad3df',weight:1,fillColor:'#9ad3df',fillOpacity:.12,interactive:false}).addTo(S.map);
        selectMapPoint(lat,lng);
        requestSequence=selectedPointSequence;
        msg.textContent=(ruAddress()?'GPS точность: ≈ ':'GPS aniqligi: taxminan ')+Math.round(accuracy)+' m. '+(accuracy>80?(ruAddress()?'Выберите точный дом на карте.':'Aniq binoni xaritadan tanlang.'):'');
        if(accuracy<=20)stopGpsTracking();
    };
    const failure=err=>{
        const reasons={1:ruAddress()?'Доступ к GPS запрещён.':'GPS ruxsati berilmadi.',2:ruAddress()?'Местоположение недоступно.':'Joylashuv aniqlanmadi.',3:ruAddress()?'Время ожидания GPS истекло.':'GPS vaqti tugadi.'};
        if(!gotFix)msg.textContent=(reasons[err.code]||'GPS xatosi')+' '+(ruAddress()?'Выберите точку на карте.':'Xaritadan nuqta tanlang.');
        stopGpsTracking();
    };
    try{
        if(typeof navigator.geolocation.watchPosition==='function') {
            gpsWatchId=navigator.geolocation.watchPosition(success,failure,{enableHighAccuracy:true,timeout:15000,maximumAge:0});
        } else {
            // Limited browsers can still supply a one-time reading.
            navigator.geolocation.getCurrentPosition(p=>{success(p);stopGpsTracking();},failure,
                {enableHighAccuracy:true,timeout:15000,maximumAge:0});
        }
        gpsWatchTimeout=setTimeout(()=>{if(!gotFix)msg.textContent=ruAddress()?'GPS не ответил. Выберите адрес вручную.':'GPS javob bermadi. Manzilni qo‘lda yoki xaritadan tanlang.';stopGpsTracking();},35000);
    }catch(err){failure({code:2});}
});
function clearReportLocation(){
    stopGpsTracking();
    selectedPointSequence++;
    if(S.marker){S.marker.remove();S.marker=null;}
    if(accuracyCircle){accuracyCircle.remove();accuracyCircle=null;}
    for(const id of ['lat','lng','building-id'])$('#'+id).value='';
    $('#gps-accuracy').textContent='';
    $('#location-hint').textContent='';
}
$('#map-clear').addEventListener('click',()=>{
    clearReportLocation();
    reportDraft.save();
    $('#gps-accuracy').textContent=ruAddress()?'Точка удалена.':'Xaritadagi belgi tozalandi.';
    $('#location-hint').textContent=ruAddress()?'Укажите новый адрес вручную или на карте.':'Manzilni qo‘lda yozing yoki xaritadan qayta tanlang.';
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopGpsTracking();});
window.addEventListener('pagehide',stopGpsTracking);
$('#report-form').addEventListener('submit',createReport);
$('#track-form').addEventListener('submit',trackIssue);
$('#filter-category').addEventListener('change',()=>loadIssues());
$('#filter-status').addEventListener('change',()=>loadIssues());
$('#filter-priority').addEventListener('change',()=>loadIssues());
$('#issues-map-toggle').addEventListener('click',()=>{$('#issues-map').classList.toggle('hidden');$('#issues-map-toggle').setAttribute('aria-pressed',String(!$('#issues-map').classList.contains('hidden')));if(!$('#issues-map').classList.contains('hidden'))renderIssuesMap();});
$('#issues-list-toggle').addEventListener('click',()=>{$('#issues-list').classList.toggle('hidden');$('#issues-list-toggle').setAttribute('aria-pressed',String(!$('#issues-list').classList.contains('hidden')));});
$('#reload-issues').addEventListener('click',()=>loadIssues());
$$('.map-retry').forEach(b=>b.addEventListener('click',()=>retryMap(b.dataset.target)));
$('#login-form').addEventListener('submit',login);
$('#refresh-panel').addEventListener('click',loadPanel);
$$('#worker-tabs [data-worker-tab]').forEach(b=>b.addEventListener('click',()=>changeWorkerTab(b.dataset.workerTab)));
['staff-search','staff-status-filter','staff-priority-filter'].forEach(id=>{const node=$('#'+id);node.addEventListener(id==='staff-search'?'input':'change',updateStaffFilters);});
$('#add-building-btn').addEventListener('click',()=>$('#add-building-modal').classList.remove('hidden'));
$('#cancel-building').addEventListener('click',()=>$('#add-building-modal').classList.add('hidden'));
$('#building-form').addEventListener('submit',addBuilding);
$('#export-btn').addEventListener('click',exportCsv);
document.addEventListener('DOMContentLoaded',boot,{once:true});
