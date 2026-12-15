/* BINO SIGNAL Gold — website / Android PWA */
'use strict';
const API = '/api';
const $ = window.BinoShared.select;
const $$ = window.BinoShared.selectAll;
const S = { page:'home', categories:[], issues:[], map:null, mapIssue:null, marker:null, markers:[] };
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
    if(sessionStorage.getItem('bino_staff')){window.location.replace('/xodim');return;}
    reportDraft.restore();
    draftPhoto.restore();
    if(!syncCitizenPage())return;
    try{
        const meta=await req('/meta'); S.categories=meta.categories;
        S.publicSuggestions = meta.public_suggestions === true;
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
async function support(id){try{const issue=await req(`/issues/${id}/support`,{method:'POST'});toast(`Tasdiq qabul qilindi! Jami: ${issue.votes} ta`);await loadIssues();return true;}catch(e){toast(e.message);return false;}}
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

        for (const control of box.querySelectorAll('[data-recheck],.owner-feedback-form')) {
            recoveryKeys.set(control, key);
        }
        await loadTrackedPhoto(i, code, key, box, epoch);

    } catch (error) {
        if (epoch === trackedPhotoEpoch) {
            box.textContent = error.message;
        }
    }
}

$$('[data-page]').filter(button=>!button.closest('.topnav')).forEach(button=>button.addEventListener('click',()=>page(button.dataset.page)));
$('.topnav').addEventListener('click',e=>{const btn=e.target.closest('[data-page]');if(btn)page(btn.dataset.page);});
window.addEventListener('hashchange',syncCitizenPage);
window.addEventListener('popstate',syncCitizenPage);
// Reuse the same controls and listeners outside the desktop sidebar on phones.
const citizenNav = $('.topnav');
const accountTools = $('.top .account');
function placeNavigation() {
    if (compactCitizenLayout.matches) document.body.append(citizenNav);
    else accountTools.before(citizenNav);
}
placeNavigation();
compactCitizenLayout.addEventListener('change', placeNavigation);
function syncLocationPicker(){
    locationPicker.open=!compactCitizenLayout.matches;
}
syncLocationPicker();
compactCitizenLayout.addEventListener('change',syncLocationPicker);
locationPicker.addEventListener('toggle',initLocationMap);
$('#login-nav').addEventListener('click',()=>window.location.assign('/xodim'));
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
$('.report-jumps').addEventListener('click', event => {
    const field = document.getElementById(event.target.closest('button')?.dataset.focus);
    field?.focus({preventScroll:true});
    field?.scrollIntoView({block:'center'});
});
$('#report-form').addEventListener('submit',createReport);
$('#track-form').addEventListener('submit',trackIssue);
$('#filter-category').addEventListener('change',()=>loadIssues());
$('#filter-status').addEventListener('change',()=>loadIssues());
$('#filter-priority').addEventListener('change',()=>loadIssues());
$('#issues-map-toggle').addEventListener('click',()=>{$('#issues-map').classList.toggle('hidden');$('#issues-map-toggle').setAttribute('aria-pressed',String(!$('#issues-map').classList.contains('hidden')));if(!$('#issues-map').classList.contains('hidden'))renderIssuesMap();});
$('#issues-list-toggle').addEventListener('click',()=>{$('#issues-list').classList.toggle('hidden');$('#issues-list-toggle').setAttribute('aria-pressed',String(!$('#issues-list').classList.contains('hidden')));});
$('#reload-issues').addEventListener('click',()=>loadIssues());
$$('.map-retry').forEach(b=>b.addEventListener('click',()=>retryMap(b.dataset.target)));
document.addEventListener('DOMContentLoaded',boot,{once:true});
