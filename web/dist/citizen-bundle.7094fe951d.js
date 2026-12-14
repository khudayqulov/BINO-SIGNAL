;
/* === issue-location-v71.js === */
/* BINO SIGNAL v71: presentation-only house / microdistrict label.
   Never replace issue.code in APIs, tracking, notifications or the database.
   No network geocoding, and no guessed house number from coordinates. */
(function (root) {
    'use strict';
    const part = '[0-9]{1,4}[A-Za-zА-Яа-яЁё]?';
    const flags = 'iu';
    const districtTerm = '(?:mikro\\s*rayon|mikrorayon|mikro\\s*tuman|mikrotuman|м[иі]крорайон|мкр\\.?|mkr\\.?|mavze|массив)';
    const houseTerm = '(?:uy|dom|дом|bino|д\\.|house)';
    const safe = value => typeof value === 'string' ? value.trim().slice(0, 260) : '';
    const ruNow = () => typeof document !== 'undefined' && document.documentElement.lang === 'ru';
    function label(issue, opts = {}) {
        const ru = opts.lang ? opts.lang === 'ru' : ruNow();
        const districtWord = ru ? 'микрорайон' : 'mikrorayon';
        const houseWord = ru ? 'дом' : 'uy';
        const source = safe(issue && issue.address);
        const building = issue && issue.building && typeof issue.building === 'object' ? issue.building : null;
        let district = null;
        let house = null;
        let districtStyle = '';
        let detailSource = source;

        // Prefer a linked building's official data if it exists.
        if (building) {
            detailSource = [safe(building.street), safe(building.name), safe(building.number)]
                .filter(Boolean).join(', ') || source;
        }
        const text = detailSource.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
        const dm = text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${part})\\s*[- ]*(${districtTerm})(?![\\p{L}\\p{N}])`, flags)) ||
                   text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${districtTerm})\\s*(?:№|N|no\\.?|number|#)?\\s*(${part})(?![\\p{L}\\p{N}])`, flags));
        if (dm) {
            district = /^\d/.test(dm[1]) ? dm[1] : dm[2];
            if (/mavze|массив/i.test(dm[0])) districtStyle = ru ? 'массив' : 'mavze';
        }
        // A clearly labeled house number is safe to show; preserve letter suffixes.
        const hm = text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${part})\\s*[- ]*(${houseTerm})(?![\\p{L}\\p{N}])`, flags)) ||
                   text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${houseTerm})\\s*(?:№|#)?\\s*(${part})(?![\\p{L}\\p{N}])`, flags));
        if (hm) house = /^\d/.test(hm[1]) ? hm[1] : hm[2];

        // With an explicit microdistrict, a comma-separated bare number is a house.
        if (!house && district) {
            const pieces = text.split(/[,;]/).map(s => s.trim());
            const numeric = pieces.find(x => new RegExp(`^${part}$`, flags).test(x) && x !== district);
            if (numeric) house = numeric;
        }
        // Local shorthand: "5-6" in an address field means 5th microdistrict / 6th house.
        // Only interpret when the entire input is exactly two integer components.
        if (!house && !district && /^\d{1,2}\s*-\s*\d{1,3}$/.test(text)) {
            [district, house] = text.split('-').map(x => x.trim());
        }
        if (building && !house && safe(building.number) && /^[\dA-Za-zА-Яа-яЁё/-]{1,12}$/.test(safe(building.number))) {
            house = safe(building.number);
        }
        const parts = [];
        if (district) parts.push(`${district}-${districtStyle || districtWord}`);
        if (house) parts.push(`${house}-${houseWord}`);
        if (parts.length) {
            if (district && !house && source && source !== text && source.length < 70) return parts[0] + ' · ' + source;
            if (!district && house && /zarafshon|зарафшан/i.test(text)) parts.push(ru ? 'Зарафшан' : 'Zarafshon');
            return parts.join(', ');
        }
        // Address is user-entered free text; never fabricate a location from a random code.
        if (source) return source;
        return ru ? 'Адрес не указан' : 'Manzil ko‘rsatilmagan';
    }
    root.BinoIssueLocation = Object.freeze({label});
})(typeof window !== 'undefined' ? window : globalThis);

;
/* === shared-ui.js === */
/* BINO SIGNAL common browser helpers – loaded once per page before app.js or staff.js. */
'use strict';
(function (global) {
    const escapeMap = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
    global.BinoShared = Object.freeze({
        select: selector => document.querySelector(selector),
        selectAll: selector => [...document.querySelectorAll(selector)],
        escapeHtml: value => String(value ?? '').replace(/[&<>"']/g, character => escapeMap[character]),
        element: (tag, html) => {
            const node = document.createElement(tag);
            node.innerHTML = html;
            return node;
        },
        toast: message => {
            const node = document.querySelector('#toast');
            if (!node) return;
            node.textContent = message;
            node.style.display = 'block';
            clearTimeout(global.binoToast);
            global.binoToast = setTimeout(() => { node.style.display = 'none'; }, 4000);
        }
    });
})(window);

;
/* === app.js === */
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

;
/* === enhancements.js === */
/* BINO SIGNAL v2: Personal progress feed, in-page camera, map actions. */
'use strict';
let capturedPhoto = null;
let cameraStream = null;
let photoObjectUrl = null;
let photoRevision = 0;
let photoProcessing = false;
const uploadPhotoLimit = 6 * 1024 * 1024;
const photoStatus = document.getElementById('photo-status');
const cameraVideo = document.getElementById('camera-video');

function stopCamera() {
    if(cameraStream) cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
    if(cameraVideo) {cameraVideo.pause();cameraVideo.srcObject = null;}
    document.getElementById('camera-shell').classList.add('hidden');
}
function clearPhoto() {
    photoRevision++;
    photoProcessing = false;
    photoStatus.textContent = '';
    capturedPhoto = null;
    document.getElementById('photo-file').value = '';
    document.getElementById('native-camera').value = '';
    if(photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
    photoObjectUrl = null;
    document.getElementById('preview-img').removeAttribute('src');
    document.getElementById('photo-preview').classList.add('hidden');
}
function showReportPhoto(file) {
    clearPhoto();
    capturedPhoto = file;
    photoObjectUrl = URL.createObjectURL(file);
    document.getElementById('preview-img').src = photoObjectUrl;
    document.getElementById('photo-info').textContent = `${file.name} · ${(file.size/1024/1024).toFixed(2)} MB`;
    document.getElementById('photo-preview').classList.remove('hidden');
    stopCamera();
}

function resizeReportPhoto(source, width, height) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1800 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d', {alpha: false});
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob?.type === 'image/jpeg' && blob.size <= uploadPhotoLimit) resolve(blob);
            else reject(new Error('JPEG conversion failed'));
        }, 'image/jpeg', 0.82);
    });
}

async function compressReportPhoto(file) {
    const image = new Image();
    const source = URL.createObjectURL(file);
    const canUploadOriginal = file.size <= uploadPhotoLimit && !/^image\/hei[cf]/i.test(file.type);
    try {
        image.src = source;
        await image.decode();
        const {naturalWidth: width, naturalHeight: height} = image;
        const jpeg = await resizeReportPhoto(image, width, height);
        if (canUploadOriginal && Math.max(width, height) <= 1800 && jpeg.size >= file.size) return file;
        return new File([jpeg], file.name.replace(/\.[^.]+$/, '') + '.jpg', {type: 'image/jpeg'});
    } catch (error) {
        if (canUploadOriginal && image.naturalWidth * image.naturalHeight <= 25_000_000) return file;
        throw error;
    } finally {
        URL.revokeObjectURL(source);
    }
}

async function prepareReportPhoto(makePhoto) {
    const revision = ++photoRevision;
    photoProcessing = true;
    photoStatus.textContent = ownerTr('Rasm tayyorlanmoqda…', 'Подготавливаем фото…');
    try {
        const photo = await makePhoto();
        if (revision === photoRevision) showReportPhoto(photo);
    } catch {
        if (revision === photoRevision) {
            photoStatus.textContent = ownerTr(
                'Rasmni tayyorlab bo‘lmadi. JPEG yoki PNG tanlang.',
                'Не удалось подготовить фото. Выберите JPEG или PNG.',
            );
        }
    } finally {
        if (revision === photoRevision) photoProcessing = false;
    }
}

function choosePhoto(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
        toast(ownerTr('Faqat rasm fayllari mumkin.', 'Допустимы только изображения.'));
        return;
    }
    if (file.size > 32 * 1024 * 1024) {
        toast(ownerTr('32 MB dan kichikroq rasm tanlang.', 'Выберите фото размером до 32 МБ.'));
        return;
    }
    prepareReportPhoto(() => compressReportPhoto(file));
}
async function openCamera() {
    if(window.matchMedia('(pointer: coarse)').matches){
        document.getElementById('native-camera').click();
        return;
    }
    if(!navigator.mediaDevices?.getUserMedia || !window.isSecureContext){
        toast('Brauzer kamerasi uchun HTTPS kerak. Telefon kamerasi ochiladi.');
        document.getElementById('native-camera').click();return;
    }
    try {
        stopCamera();
        const stream = await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}});
        if(S.page!=='new'){
            stream.getTracks().forEach(track=>track.stop());
            return;
        }
        cameraStream = stream;
        cameraVideo.srcObject = cameraStream;
        document.getElementById('camera-shell').classList.remove('hidden');
        await cameraVideo.play();
    } catch(err) {
        stopCamera();
        toast('Kamera ochilmadi. Fayldan yoki telefon kamerasidan foydalaning.');
        document.getElementById('native-camera').click();
    }
}
function capturePhoto() {
    if(!cameraStream || !cameraVideo.videoWidth){toast('Kamera tayyor emas');return;}
    prepareReportPhoto(async () => {
        const jpeg = await resizeReportPhoto(cameraVideo, cameraVideo.videoWidth, cameraVideo.videoHeight);
        return new File([jpeg], `bino-surat-${Date.now()}.jpg`, {type:'image/jpeg'});
    });
}
// v19: Owner-only live work updates and verified responsible staff info.
function ownerTr(uz,ru){return document.documentElement.lang==='ru'?ru:uz;}
const ownerUzbekMonths = [
    'yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun',
    'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr',
];

function ownerPlanDate(isoDate) {
    if (!isoDate) return '';
    const date = new Date(`${isoDate}T00:00:00Z`);
    if (!Number.isFinite(date.getTime())) return '';
    if (document.documentElement.lang === 'ru') {
        return date.toLocaleDateString('ru-RU', {dateStyle:'long', timeZone:'UTC'});
    }
    return `${date.getUTCFullYear()}-yil ${date.getUTCDate()}-${ownerUzbekMonths[date.getUTCMonth()]}`;
}

function ownerStatus(status){
    const ru={NEW:'Новое',REVIEWING:'На рассмотрении',FORWARDED:'Передано',IN_PROGRESS:'В работе',PENDING_REVIEW:'На проверке',RESOLVED:'Решено',REJECTED:'Отклонено'};
    return document.documentElement.lang==='ru'?(ru[status]||status):(statusUz[status]||status);
}
function renderOwnerReport(i, recoveryKey=''){
    const responsible=i.responsible;
    let assignee='';
    if(responsible){
        const isTeam=responsible.type==='brigade';
        const publicName=isTeam?responsible.leader:responsible.name;
        const profileId=isTeam?responsible.leader_profile_id:responsible.profile_id;
        const label=isTeam?ownerTr('Mas’ul brigada','Ответственная бригада'):ownerTr('Mas’ul xodim','Ответственный сотрудник');
        const main=isTeam?responsible.name:(publicName||ownerTr('Xodim biriktirilgan','Исполнитель назначен'));
        const detail=isTeam&&publicName?`${ownerTr('Rahbar','Руководитель')}: ${publicName}`:(!publicName?ownerTr('Ma’lumotlar tasdiqlangach ism ko‘rsatiladi.','Имя появится после подтверждения профиля.'):'');
        const sub=responsible.organization||responsible.position||'';
        assignee=`<div class="owner-assignee"><span class="owner-assignee-icon">👷</span><div class="owner-assignee-copy"><small>${label}</small><strong>${esc(main||ownerTr('Brigada biriktirilgan','Назначена бригада'))}</strong>${detail?`<span>${esc(detail)}</span>`:''}${sub?`<span>${esc(sub)}</span>`:''}${profileId?`<a href="#employees" class="owner-staff-link" data-owner-employee="${Number(profileId)}">${ownerTr('Xodimlar bo‘limi ↗','Сотрудники ↗')}</a>`:''}</div></div>`;
    } else {
        assignee=`<div class="owner-assignee waiting"><span class="owner-assignee-icon">⏳</span><div class="owner-assignee-copy"><small>${ownerTr('Mas’ul ijrochi','Ответственный исполнитель')}</small><strong>${ownerTr('Hozircha biriktirilmagan','Пока не назначен')}</strong></div></div>`;
    }
    const entries=(i.history||[]).slice().reverse();
    const timeline=entries.map(e=>{
        const progress=e.kind==='PROGRESS';
        const time=e.created_at?new Date(e.created_at).toLocaleString(document.documentElement.lang==='ru'?'ru-RU':'uz-UZ'):'—';
        const title=progress?ownerTr('📣 Ish jarayonidan yangilik','📣 Новости о ходе работ'):ownerStatus(e.status);
        return `<li class="${progress?'owner-progress-item':''}"><div class="owner-timeline-head"><strong>${esc(title)}</strong><time>${esc(time)}</time></div>${e.message?`<p class="user-content">${esc(e.message)}</p>`:''}</li>`;
    }).join('');
    const news=entries.find(x=>x.kind==='PROGRESS');
    const latest=news?`<div class="owner-last-update"><b>📣 ${ownerTr('So‘nggi yangilik','Последняя новость')}</b><p class="user-content">${esc(news.message)}</p></div>`:'';
    const plannedDate = ownerPlanDate(i.planned_on);
    const plan = plannedDate
        ? `<p class="issue-meta">📅 <strong>${ownerTr('Rejalashtirilgan ish sanasi','Плановая дата работ')}</strong> <time datetime="${esc(i.planned_on)}">${esc(plannedDate)}</time></p>`
        : '';
    const feedback=i.feedback;
    const rateBlock=i.status==='RESOLVED' ? (feedback ? `<div class="owner-feedback-done"><strong>⭐ ${Number(feedback.stars)}/5</strong> · ${ownerTr('Sizning bahoingiz','Ваша оценка')}<p class="user-content">${esc(feedback.comment||'—')}</p></div>` : `<form class="owner-feedback-form" data-feedback-issue="${Number(i.id)}" data-recovery="${esc(recoveryKey)}"><h4>⭐ ${ownerTr('Bajarilgan ishni baholang','Оцените выполненную работу')}</h4><div class="star-options" role="group" aria-label="1–5 yulduz">${[1,2,3,4,5].map(n=>`<label><input type="radio" name="stars" value="${n}" required><span>${n} ★</span></label>`).join('')}</div><label>${ownerTr('Izohingiz','Ваш комментарий')} <textarea name="comment" maxlength="700" rows="2" placeholder="${ownerTr('Ish sifati haqida fikringiz','Ваше мнение о качестве работ')}"></textarea></label><button class="btn btn-gold" type="submit">${ownerTr('Baholashni yuborish','Отправить оценку')}</button><p class="owner-feedback-message" aria-live="polite"></p></form>`) : '';

    // BINO_OWNER_PRIVATE_PHOTO_V3345
    // Recovered tracking reports use a different authorization flow.
    const ownerPhoto =
        !recoveryKey &&
        i.photo_url &&
        Number.isSafeInteger(Number(i.id)) &&
        Number(i.id) > 0
        ? `<figure class="worker-figure owner-report-photo">
             <img
                 src="/api/my/issues/${Number(i.id)}/photo"
                 alt="${ownerTr('Murojaat rasmi','Фото обращения')}"
                 loading="lazy">
             <figcaption>
                 ${ownerTr(
                     'Murojaatga biriktirilgan surat',
                     'Фото, приложенное к обращению'
                 )}
             </figcaption>
           </figure>`
        : '';

    return `<div class="owner-report-top"><div class="row between"><span class="issue-meta issue-location-v71" title="${esc(i.code)}">${esc(window.BinoIssueLocation.label(i))}</span>${priorityBadge(i.priority)}</div><h3 class="user-content">${esc(i.title)}</h3><div class="row between"><span class="badge" data-status="${esc(i.status)}">${esc(ownerStatus(i.status))}</span><span class="issue-meta">👥 ${Number(i.votes)||0}</span></div><p class="issue-meta">📍 <span class="user-content">${esc(i.address||ownerTr('Xaritadagi nuqta','Точка на карте'))}</span></p>${plan}</div>${ownerPhoto}${assignee}${latest}<section class="owner-work-history"><h4>🕘 ${ownerTr('Murojaatning bajarilish jarayoni','Ход выполнения обращения')}</h4><ol class="timeline">${timeline||'<li>—</li>'}</ol></section>${rateBlock}`;
}
async function loadMyIssues(){
    const box=document.getElementById('my-issues');
    if(!box || S.page!=='track')return;
    try {
        const items=await req('/my/issues');
        // Skip rebuilding while nothing changed: preserves open forms and their focus.
        const snapshot=JSON.stringify(items)+'|'+document.documentElement.lang;
        if(box._v29Snapshot===snapshot)return;
        box._v29Snapshot=snapshot;
        const expanded=new Set([...box.querySelectorAll('details.my-report[open]')].map(n=>n.dataset.issueId));
        box.replaceChildren();
        if(!items.length){box.innerHTML='<div class="empty">📭 '+ownerTr('Siz hali murojaat yubormagansiz.','Вы пока не отправляли обращений.')+' <br><br><button type="button" class="btn btn-gold" id="my-create">＋ '+ownerTr('Murojaat yuborish','Подать обращение')+'</button></div>';
            document.getElementById('my-create').addEventListener('click',()=>page('new'));return;}
        for(const i of items){
            const elem=document.createElement('details');elem.className='my-report my-report-disclosure';elem.dataset.issueId=String(i.id);
            elem.open=expanded.has(String(i.id));
            elem.innerHTML=`<summary class="my-report-compact" data-status="${esc(i.status)}"><span class="my-report-compact-icon">${i.status==='RESOLVED'?'✅':i.status==='IN_PROGRESS'?'🛠️':'📋'}</span><span class="my-report-compact-info"><strong>${esc(i.title)}</strong><small>${esc(i.address||ownerTr('Joylashuv belgilanmagan','Адрес не указан'))}</small></span><span class="my-report-compact-status" data-status="${esc(i.status)}">${esc(ownerStatus(i.status))}</span><span class="my-report-compact-arrow" aria-hidden="true">⌄</span></summary><div class="my-report-expanded">${renderOwnerReport(i)}</div>`;
            box.append(elem);
        }
        box.querySelectorAll('[data-owner-employee]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();page('employees');}));
    } catch(e){box.innerHTML=`<div class="empty">${esc(e.message)} <button type="button" id="my-retry" class="btn btn-light">${ownerTr('Qayta urinish','Повторить')}</button></div>`;
        document.getElementById('my-retry').addEventListener('click',loadMyIssues);}
}

// Secure owner review: only resolved issues, with Telegram identity or recovery key.
document.addEventListener('submit',async e=>{
    const form=e.target.closest('.owner-feedback-form');
    if(!form)return;
    e.preventDefault();
    const stars=Number(new FormData(form).get('stars'));
    const comment=String(new FormData(form).get('comment')||'').trim();
    const box=form.querySelector('.owner-feedback-message');
    if(!(stars>=1 && stars<=5)){box.textContent=ownerTr('1–5 yulduz tanlang','Выберите 1–5 звёзд');return;}
    const button=form.querySelector('button[type="submit"]');button.disabled=true;
    try{
        const r=await req('/issues/'+Number(form.dataset.feedbackIssue)+'/feedback',{method:'POST',body:JSON.stringify({stars,comment,tracking_secret:form.dataset.recovery||null})});
        box.textContent=ownerTr('✅ Bahongiz yuborildi!','✅ Оценка отправлена!');
        if(form.dataset.recovery){form.replaceWith(Object.assign(document.createElement('p'),{textContent:'✅ '+stars+'/5 ★'}));}
        else await loadMyIssues();
    }catch(err){box.textContent=err.message;} finally{button.disabled=false;}
});

// In-page webcam capture, plus a native camera fallback on phones.
document.getElementById('open-camera').addEventListener('click',openCamera);
document.getElementById('capture-photo').addEventListener('click',capturePhoto);
document.getElementById('close-camera').addEventListener('click',stopCamera);
document.getElementById('open-file').addEventListener('click',()=>document.getElementById('photo-file').click());
document.getElementById('photo-file').addEventListener('change',e=>choosePhoto(e.target.files?.[0]));
document.getElementById('native-camera').addEventListener('change',e=>choosePhoto(e.target.files?.[0]));
document.getElementById('remove-photo').addEventListener('click',clearPhoto);
document.getElementById('refresh-my').addEventListener('click',loadMyIssues);
document.querySelectorAll('.map-center').forEach(b=>b.addEventListener('click',()=>{
    const map=b.dataset.target==='location'?S.map:S.mapIssue;
    if(!map){toast('Xarita yuklanmagan');return;}
    map.setView(initialCoords,14);map.invalidateSize(true);
}));
// The feed refreshes automatically without requiring an ID or secret.
setInterval(()=>{
          if(!document.hidden && S.page==='track') loadMyIssues();
        },15000);
        document.addEventListener('visibilitychange',()=>{
          if(!document.hidden && S.page==='track') loadMyIssues();
        });

;
/* === report-draft.js === */
/* Keep one local report draft per browser, without contact or verification data. */
'use strict';

const reportDraft = (() => {
    const key = 'bino:report-draft:v1';
    const form = document.getElementById('report-form');
    const discard = document.getElementById('report-draft-discard');
    const status = document.getElementById('report-draft-status');
    const names = ['category', 'title', 'description', 'address', 'lat', 'lng', 'building_id'];
    const field = name => form.elements.namedItem(name);
    let pendingCategory = '';
    let savedValue = null;

    function values() {
        return Object.fromEntries(names.map(name => [
            name, field(name).value || (name === 'category' ? pendingCategory : ''),
        ]));
    }

    function snapshot() {
        return JSON.stringify(values());
    }

    function save() {
        const draft = values();
        const hasDraft = Object.values(draft).some(Boolean);
        try {
            if (hasDraft) {
                const value = JSON.stringify(draft);
                localStorage.setItem(key, value);
                savedValue = value;
            } else if (localStorage.getItem(key) === savedValue) {
                localStorage.removeItem(key);
                savedValue = null;
            }
            discard.classList.toggle('hidden', !hasDraft);
            status.textContent = '';
        } catch {
            status.textContent = ownerTr('Brauzer qoralamani saqlay olmadi.', 'Браузер не смог сохранить черновик.');
        }
    }

    function restore() {
        let draft;
        try {
            savedValue = localStorage.getItem(key);
            draft = JSON.parse(savedValue);
        } catch { return; }
        if (!draft || typeof draft !== 'object') return;

        for (const name of ['title', 'description', 'address']) {
            if (typeof draft[name] === 'string') field(name).value = draft[name].slice(0, field(name).maxLength);
        }
        if (typeof draft.category === 'string') pendingCategory = draft.category.slice(0, 80);
        if (draft.lat && draft.lng && zarafshanPilotBounds(Number(draft.lat), Number(draft.lng))) {
            field('lat').value = Number(draft.lat).toFixed(6);
            field('lng').value = Number(draft.lng).toFixed(6);
        }
        if (typeof draft.building_id === 'string' && /^[1-9]\d*$/.test(draft.building_id)) {
            field('building_id').value = draft.building_id;
        }
        if (Object.values(values()).some(Boolean)) {
            discard.classList.remove('hidden');
            status.textContent = ownerTr('Qoralama tiklandi.', 'Черновик восстановлен.');
        }
    }

    function restoreCategory() {
        if (!pendingCategory) return;
        const category = field('category');
        if ([...category.options].some(option => option.value === pendingCategory)) category.value = pendingCategory;
        pendingCategory = '';
    }

    function clearIfUnchanged(value) {
        if (snapshot() !== value) return false;
        try {
            if (localStorage.getItem(key) === savedValue) localStorage.removeItem(key);
            savedValue = null;
        } catch {
            // A storage error should never prevent a report from being submitted.
        }
        discard.classList.add('hidden');
        status.textContent = '';
        return true;
    }

    form.addEventListener('input', event => {
        if (!names.includes(event.target.name)) return;
        if (event.target.name === 'category') pendingCategory = '';
        save();
    });
    discard.addEventListener('click', () => {
        clearIfUnchanged(snapshot());
        pendingCategory = '';
        for (const name of ['category', 'title', 'description', 'address']) field(name).value = '';
        clearReportLocation();
        clearPhoto();
        field('category').focus();
        status.textContent = ownerTr('Qoralama o‘chirildi.', 'Черновик удалён.');
    });

    return {snapshot, save, restore, restoreCategory, clearIfUnchanged};
})();

;
/* === i18n.js === */
/* v2 interface translations. Public/user-submitted descriptions are never machine-translated. */
'use strict';
const RU = {
    'Bosh sahifa':'Главная',
    '🏠 Bosh sahifa':'🏠 Главная',
    '📋 Murojaatlar':'📋 Обращения',
    '＋ Muammo yuborish':'＋ Сообщить о проблеме',
    '👷 Xodimlar':'👷 Сотрудники',
    'Murojaatlar':'Обращения',
    '+ Muammo yuborish':'+ Сообщить о проблеме',
    'Mening kabinetim':'Мой кабинет',
    'Mening murojaatlarim':'Мои обращения',
    'Murojaatlarim':'Мои обращения',
    'Xaritada ko‘rish':'Смотреть на карте',
    'Xaritada ko`rish':'Смотреть на карте',
    'Xaritada ko‘rish ↗':'Смотреть на карте ↗',
    'Statistika':'Статистика',
    'Qo‘llanma':'Инструкция',
    'Qo`llanma':'Инструкция',
    'So‘nggi murojaatlar':'Последние обращения',
    'So`nggi murojaatlar':'Последние обращения',
    'Bizning shahar':'Наш город',
    'Shahar manzarasi · A dizayni asosida':'Вид города · На основе концепции А',
    'Shahar manzarasi':'Вид города',
    'Barchasi →':'Все →',
    'Hozircha murojaatlar yo‘q.':'Обращений пока нет.',
    'Hozircha murojaatlar yo`q.':'Обращений пока нет.',
    'BINO SIGNAL tizim sinovi':'Системный тест BINO SIGNAL',
    'Mavzu: Oltin':'Тема: Золото',
    'Mavzu: Yorug‘':'Тема: Светлая',
    'Mavzu: Tungi':'Тема: Тёмная',
    'Vazifalar xaritasi':'Карта задач',
    'Xarita ochilganda nuqtalar ko‘rinadi.':'Точки появятся при открытии карты.',
    '3 ta murojaat':'3 обращения',
    '0 ta xaritada':'0 на карте',
    '3 ta koordinatasiz':'3 без точных координат',
    'ENG KERAKLI 3 TA XIZMAT':'3 ГЛАВНЫЕ УСЛУГИ',
    'MUROJAAT → IJRO → NAZORAT':'ОБРАЩЕНИЕ → ИСПОЛНЕНИЕ → КОНТРОЛЬ',
    'Assalomu alaykum!':'Здравствуйте!',
    'Shaharni eshitamiz.':'Слышим город.',
    'Yechimni birga topamiz.':'Находим решения вместе.',
    'Muammo haqida xabar berish':'Сообщить о проблеме',
    'Muammolar ro‘yxati':'Список проблем',
    'Murojaatimni kuzatish':'Отследить обращение',
    'Nima bo‘ldi, qayerda? Bir necha qadamda yozing.':'Что случилось, где именно? Опишите в несколько шагов.',
    'Boshqalar yuborgan murojaatlarni ko‘rish.':'Просмотр обращений других жителей.',
    'Holatini, xabarlarni va natijani tekshirish.':'Проверка статуса, сообщений и результата.',
    'Sizga qanday yordam kerak?':'Какая помощь вам нужна?',
    'Xaritadan joy tanlash shart emas. Manzilni yozish kifoya.':'Выбирать место на карте необязательно. Достаточно указать адрес.',
    'Tegishli tugmani bosing — murakkab menyularni qidirish shart emas.':'Нажмите нужную кнопку — искать сложные меню не требуется.',
    'Murojaat yuborish oson:':'Отправить обращение просто:',
    '① Muammo turini tanlang':'① Выберите тип проблемы',
    '② Manzilni yozing':'② Укажите адрес',
    '③ Telefonni va kerakli ma’lumotni kiriting':'③ Введите телефон и нужные данные',
    '🏢 Binoni tanlash uchun xaritani yaqinlashtiring (17+), oltin rangdagi bino ustiga bosing. Yoki xaritaning istalgan nuqtasini tanlang — manzil avtomatik to‘ldiriladi. GPS uchun HTTPS va ruxsat kerak.':'🏢 Чтобы выбрать здание, приблизьте карту (17+) и нажмите на золотистое здание. Либо выберите любую точку — адрес заполнится автоматически. Для GPS требуется HTTPS и разрешение.',
    '0 ta nuqta':'0 точек',
    '✕ Belgini tozalash':'✕ Очистить метку',
    '· Yangilanmoqda…':'· Обновляется…',
    '⌖ Xarita markazi ↗':'⌖ Центр карты ↗',
    'Shunga o‘xshash murojaatlar':'Похожие обращения',
    'Hududingizdagi murojaatni toping. Agar sizda ham shu muammo bo‘lsa, «Menda ham» tugmasini bosing.':'Найдите обращение в вашем районе. Если у вас та же проблема, нажмите кнопку «У меня тоже».',
    'Botga faqat o‘z raqamingizni ulashing. Telefon raqamingiz hammaga ko‘rsatilmaydi.':'Привязывайте к боту только свой номер. Ваш номер не будет виден публично.',
    'Shahardagi muammolar':'Проблемы в городе',
    'Surat:':'Фото:',
    'Telefon tekshiruvi yuklanmoqda…':'Проверка телефона загружается…',
    'Yoki xaritadan bino ustiga bosing.':'Или нажмите на здание на карте.',
    'ZARAFSHON · RAQAMLI XIZMAT':'ЗАРАФШАН · ЦИФРОВАЯ СЛУЖБА',
    '01 · ZARAFSHON':'01 · ЗАРАФШАН',
    '📋 Ro‘yxat':'📋 Список',
    '🔴 Yuqori':'🔴 Высокий',
    '🟡 O‘rtacha':'🟡 Средний',
    '🟢 Past':'🟢 Низкий',
    '🕒 Mening ish tarixim':'🕒 Моя история обращений',
    '🗺️ Xarita':'🗺️ Карта',
    '🛠️ Joriy vazifalar':'🛠️ Текущие задачи',
    'BINO / SIGNAL':'BINO / SIGNAL',
    'BS / CITY OPERATIONS':'BS / CITY OPERATIONS',
    '✦ FUQARO · JONLI KUZATUV':'✦ ЖИТЕЛЬ · ОБНОВЛЕНИЯ',
    '🔔 Bildirishnomalar':'🔔 Уведомления',
    'Yangi xabarlar sayt ochiq bo‘lsa, taxminan 15 soniyada yangilanadi.':'Пока сайт открыт, сообщения обновляются примерно каждые 15 секунд.',
    '✓ Hammasini o‘qidim':'✓ Прочитать все',
    '🕒 Faoliyat tariximni ko‘rish':'🕒 История активности',
    'Murojaatlarim ichidan qidirish':'Поиск по моим обращениям',
    'Hammasi':'Все',
    '👤 Kabinetim':'👤 Мой кабинет',
    '✦ BINO SIGNAL · SHAXSIY KABINET':'✦ BINO SIGNAL · ЛИЧНЫЙ КАБИНЕТ',
    'Mening kabinetim':'Мой кабинет',
    'Telegram bot orqali kirib, murojaatlaringizni istalgan qurilmadan kuzating. Xabarlar va baholash shu yerda.':'Войдите через Telegram-бота, чтобы отслеживать обращения с любого устройства. Здесь же обновления и оценки.',
    'Telegram orqali kirish':'Вход через Telegram',
    'Botdagi «Raqamimni ulash» tugmasini bosing. Kirish kodi avtomatik yuboriladi.':'Нажмите в боте «Поделиться номером». Код для входа придёт автоматически.',
    'Telefon raqamingiz':'Ваш номер телефона',
    'Ism va familiya (birinchi kirishda)':'Имя и фамилия (при первом входе)',
    '🤖 Telegram botni ochish ↗':'🤖 Открыть Telegram-бота ↗',
    '🤖 Telegram orqali telefonni tasdiqlash':'🤖 Подтверждение номера через Telegram',
    '🤖 Botni ochish ↗':'🤖 Открыть бота ↗',
    '👤 Kabinetimga o‘tish':'👤 Перейти в личный кабинет',
    'Botdagi 5 belgili kirish kodi':'5-значный код из бота',
    '🔑 Telegram botdan olingan kod':'🔑 Код из Telegram-бота',
    '5 belgili kod':'5-значный код',
    '✅ Tasdiqlash':'✅ Подтвердить',
    'Botdan kod oling va shu yerga kiriting. Kod 10 daqiqa amal qiladi.':'Получите код в боте и введите сюда. Код действует 10 минут.',
    '✓ Kirish':'✓ Войти',
    'Bot orqali raqamingizni ulashing yoki «Kirish kodini olish» tugmasini bosing. Kod 10 daqiqa amal qiladi.':'Поделитесь номером через бота или нажмите «Получить код входа». Код действует 10 минут.',
    'TASDIQLANGAN FUQARO':'ПОДТВЕРЖДЁННЫЙ ЖИТЕЛЬ',
    'Jami':'Всего',
    'Baholash kerak':'Ожидает оценки',
    '✎ Profil ma’lumotlarini tahrirlash':'✎ Изменить профиль',
    'Ism va familiya':'Имя и фамилия',
    'MUROJAATLAR TARIXI':'ИСТОРИЯ ОБРАЩЕНИЙ',
    'Murojaatlar tarixi':'История обращений',
    '🔑 Eski murojaatimni ID va maxfiy kalit bilan topish':'🔑 Найти старое обращение по ID и секретному ключу',
    'Tasdiqlangan akkauntingizga eski murojaatni bog‘lang: ID va maxfiy kalitni kiriting.':'Привяжите старое обращение к подтверждённому аккаунту: введите ID и секретный ключ.',
    'Murojaat ID':'ID обращения',
    'Maxfiy kalit':'Секретный ключ',
    'Akkauntimga qo‘shish':'Привязать к моему аккаунту',
    'Masalan: Ali Valiyev':'Например: Али Валиев',
    'ZARAFSHON · OLTIN SHAHAR':'ЗАРАФШАН · ЗОЛОТОЙ ГОРОД',
    'Bosh sahifa':'Главная','Muammolar':'Проблемы',
    'Xodimlar':'Сотрудники','Shahrimiz xodimlari':'Сотрудники нашего города','Muammolarni hal qilishda ishlaydigan, ma’lumotlari tasdiqlangan mutaxassislar bilan tanishing.':'Познакомьтесь со специалистами, чьи данные проверены и подтверждены.','🔎':'🔎','Yuklanmoqda…':'Загрузка…','Ism, tashkilot yoki faoliyat bo‘yicha qidirish':'Поиск по имени, организации или специализации','🛡️ Faqat administrator tasdiqlagan profillar e’lon qilinadi. Xodim ruxsat bergan xizmat telefoni hammaga ko‘rinadi; shaxsiy raqamlar maxfiy.':'🛡️ Профили публикуются после одобрения администратора. Рабочий номер виден всем только с согласия сотрудника; личные номера скрыты.',
    'Murojaat yuborish':'Подать заявку','Mening murojaatlarim':'Мои обращения',
    '👤 Fuqaro':'👤 Житель','Xodim uchun ↗':'Для сотрудника ↗','Chiqish':'Выйти',
    '✦ ZARAFSHON SHAHRI UCHUN RAQAMLI PLATFORMA':'✦ ЦИФРОВАЯ ПЛАТФОРМА ДЛЯ ЗАРАФШАНА',
    'Oltin shahar.':'Золотой город.','Yaxshi kelajak.':'Лучшее будущее.',
    'Ko‘changiz yoki binongizda muammo bormi? Bir necha qadamda xabar bering. Jarayonni bir joyda kuzating.':'Проблема на вашей улице или в доме? Сообщите о ней за несколько шагов и следите за решением в одном месте.',
    '＋ Murojaat yuborish':'＋ Подать заявку','Muammolarni ko‘rish ↗':'Посмотреть проблемы ↗',
    '📍 Zarafshon shahri':'📍 Город Зарафшан',
    '🔒 Shaxsiy ma’lumotlar ommaga ko‘rinmaydi':'🔒 Личные данные не публикуются',
    '● Xabar bering. Natijani kuzating.':'● Сообщайте. Следите за результатом.',
    'PLATFORMADAGI MA’LUMOTLAR':'ДАННЫЕ ПЛАТФОРМЫ','Shahrimiz holati':'Состояние города',
    'Ma’lumotlar bazadagi haqiqiy murojaatlardan olinadi':'Данные получены из реальных обращений',
    'Jami murojaatlar':'Всего обращений','Jarayonda':'В работе','Hal qilingan':'Решено',
    'Yuqori ustuvorlik':'Высокий приоритет','QANDAY ISHLAYDI?':'КАК ЭТО РАБОТАЕТ?',
    '3 oddiy qadam':'3 простых шага',
    'Muammoni yuboring':'Сообщите о проблеме','Kategoriyani tanlang, tavsif va joylashuvni kiriting.':'Выберите категорию, опишите проблему и укажите место.',
    'Birga tasdiqlang':'Подтвердите вместе',
    'Bir xil muammo bo‘lsa «Menda ham» tugmasini bosing.':'Если у вас та же проблема, нажмите «У меня тоже».',
    'Holatni kuzating':'Следите за статусом',
    'Administrator va mas’ul ijrochi ishlash jarayonini yangilaydi.':'Администратор и исполнитель обновляют ход работ.',
    '🔴 10 ta tasdiq = yuqori ustuvorlik.':'🔴 10 подтверждений = высокий приоритет.',
    '5–9 ta tasdiq — o‘rtacha. Xavfli holatlarda favqulodda xizmatlarga ham alohida murojaat qiling.':'5–9 подтверждений — средний приоритет. При опасности отдельно обратитесь в экстренные службы.',
    'YANGI MUROJAAT':'НОВОЕ ОБРАЩЕНИЕ','Muammo haqida xabar bering':'Сообщите о проблеме',
    'Manzilni o‘zingiz bilgancha yozing, xohlasangiz xaritadan bino yoki GPS joylashuvini tanlang.':'Введите адрес своими словами либо выберите здание на карте или своё местоположение по GPS.',
    'Muammoni tasvirlang':'Опишите проблему','Muammo turi':'Категория','Tanlang…':'Выберите…',
    'Muammo sarlavhasi':'Заголовок проблемы','O‘z muammongizni kiriting':'Опишите вашу проблему',
    'Ko‘cha, mavze yoki bino raqamini yozing…':'Введите улицу, микрорайон или номер дома…',
    '✍️ Manzilni Zarafshon aholisi ishlatadigan nom bilan erkin yozing. Tayyor manzillar ro‘yxati chiqmaydi.':'✍️ Пишите адрес так, как его называют жители Зарафшана. Готового списка адресов не будет.',
    'Joylashuv':'Местоположение','📍 Joylashuvimni aniqlash':'📍 Определить моё местоположение',
    'Yoki quyidagi xaritadan bino ustiga bosing.':'Или нажмите на здание на карте ниже.',
    '(agar bino muammosi bo‘lsa)':'(если проблема в доме)',
    'Manzil / mo‘ljal':'Адрес / ориентир','Xarita yuklanmoqda…':'Карта загружается…',
    '🗺️ Zarafshon, Navoiy viloyati':'🗺️ Зарафшан, Навоийская область',
    '⌖ Zarafshon markazi':'⌖ Центр Зарафшана',
    'Xaritani bossangiz, joy belgilanadi. GPS uchun brauzer ruxsati kerak. Manzilni o‘zingiz ham yozishingiz mumkin.':'Нажмите на карту, чтобы поставить метку. Для GPS требуется разрешение браузера. Можно ввести адрес вручную.',
    'Qo‘shimcha ma’lumot':'Дополнительная информация','Telefon raqami':'Номер телефона',
    'Muammo rasmi':'Фотография проблемы','(ixtiyoriy, 6 MB gacha)':'(необязательно, до 6 МБ)',
    '📷 Sayt ichida rasmga olish':'📷 Сфотографировать на сайте',
    '📁 Fayl tanlash':'📁 Выбрать файл','📸 Suratga olish':'📸 Сделать снимок',
    'Bekor qilish':'Отмена','✕ Rasmni olib tashlash':'✕ Удалить фото',
    'Kamera uchun HTTPS yoki localhost va ruxsat talab qilinadi. Ishlamasa, telefon kamerasini yoki faylni tanlang.':'Для камеры нужен HTTPS или localhost и разрешение. Если не работает, используйте камеру телефона или файл.',
    '🔒 Telefon raqamingiz faqat vakolatli xodimlarga ko‘rinadi. Yuklangan rasm ochiq murojaatlar ro‘yxatida ko‘rinishi mumkin, unda shaxsiy ma’lumot bo‘lmasin.':'🔒 Ваш номер виден только уполномоченным сотрудникам. Фото может быть доступно публично — не включайте личные данные.',
    'Murojaat yuborish →':'Отправить обращение →',
    'Manzilni o‘zingiz bilgancha yozing':'Напишите адрес своими словами',
    'Masalan: «4-mavze, 15-dom orqasi» yoki «markaziy bozor yonidagi svetofor». Binoni xaritada tanlasangiz, manzil avtomatik kiritiladi; keyin uni aniqlashtirishingiz mumkin.':'Например: «4-й микрорайон, за домом 15» или «светофор возле центрального рынка». Если выбрать здание на карте, адрес заполнится автоматически, и его можно будет уточнить.',
    'SHAHAR XARITASI VA MUROJAATLAR':'КАРТА ГОРОДА И ОБРАЩЕНИЯ',
    'Birgalikda hal qilamiz':'Решаем вместе',
    'Hududingizdagi muammolarni ko‘ring. Sizda ham xuddi shu muammo bo‘lsa, bitta tasdiq qo‘shing.':'Посмотрите проблемы в вашем районе. Если проблема есть и у вас, подтвердите её.',
    'Kategoriya':'Категория','Barchasi':'Все','Holat':'Статус',
    'Yangi':'Новое','Ko‘rib chiqilmoqda':'Рассматривается','Yo‘naltirilgan':'Передано',
    'Yo‘naltirildi':'Передано','Tasdiq kutilmoqda':'Ожидает проверки',
    'Tekshiruv kutilmoqda':'Ожидает проверки','Hal qilindi':'Решено','Rad etildi':'Отклонено',
    '↻ Yangilash':'↻ Обновить','🗺️ Zarafshon muammolar xaritasi':'🗺️ Карта проблем Зарафшана',
    'Xaritada faqat joylashuvi ko‘rsatilgan murojaatlar paydo bo‘ladi.':'На карте показаны обращения с указанными координатами.',
    'MENING MUROJAATLARIM':'МОИ ОБРАЩЕНИЯ',
    'Murojaatlarim va bajarilish jarayoni':'Мои обращения и ход выполнения',
    'Shu qurilmada yoki Telegram akkauntingizda yuborgan murojaatlar avtomatik ko‘rinadi. Raqam kiritish shart emas.':'Ваши обращения с этого устройства или аккаунта Telegram появятся автоматически. Вводить номер не нужно.',
    '🔄 Holat avtomatik yangilanadi (har 15 soniyada).':'🔄 Статус обновляется автоматически (каждые 15 секунд).',
    'Murojaatlar yuklanmoqda…':'Обращения загружаются…',
    '🔑 Boshqa qurilmadan murojaatni topish (ID va kalit)':'🔑 Найти обращение с другого устройства (ID и ключ)',
    'Brauzer ma’lumotlari o‘chirilsa yoki boshqa qurilmadan kirsangiz, eski murojaatingizni maxfiy kalit orqali tekshirishingiz mumkin.':'Если вы очистили данные браузера или вошли с другого устройства, проверьте обращение с помощью секретного ключа.',
    'Murojaat raqami':'Номер обращения','Maxfiy kuzatuv kaliti':'Секретный ключ отслеживания',
    'Holatni tekshirish →':'Проверить статус →',
    'XODIMLAR UCHUN':'ДЛЯ СОТРУДНИКОВ','Xavfsiz kirish':'Безопасный вход',
    'Administrator va ijrochilar uchun alohida vakolatlar mavjud.':'Для администраторов и исполнителей предусмотрены разные права.',
    'Login':'Логин','Parol':'Пароль','Tizimga kirish →':'Войти →',
    'BOSHQARUV':'УПРАВЛЕНИЕ','Boshqaruv paneli':'Панель управления',
    'Murojaatlar va ishlarning holati.':'Обращения и ход работ.',
    'Jami vazifalar':'Всего задач','＋ Bino qo‘shish':'＋ Добавить здание','↓ CSV hisobot':'↓ Экспорт CSV',
    '← Ko‘rish uchun chapdan murojaatni tanlang.':'← Выберите обращение слева.',
    'Yangi bino qo‘shish':'Добавить новое здание','Bino nomi':'Название здания','Ko‘cha':'Улица',
    'Raqami':'Номер','Latitude':'Широта','Longitude':'Долгота',
    'Saqlash':'Сохранить','· Zarafshon':'· Зарафшан',
    'Oltin shahar — hammamizning mas’uliyatimiz':'Золотой город — наша общая ответственность',
    'MVP · Pilot loyiha':'MVP · Пилотный проект',
    'Masalan: 12-binoda elektr uzildi':'Например: в доме №12 отключилось электричество',
    'Nima bo‘ldi? Qachondan beri? Qaysi joyda?':'Что случилось? Как давно? Где именно?',
    'Masalan: 13-mikrorayon, 7-uy, do‘kon yonida':'Например: 13-й микрорайон, дом 7, рядом с магазином',
    'Masalan: 5-mavze, 12-bino oldida':'Например: 5-й микрорайон, у дома №12',
    'Masalan: 12-bino':'Например: дом №12',
    'Murojaat yuborganda olingan kalit':'Ключ, полученный при отправке обращения',
    '🏙️ Yo‘llar va asfalt':'🛣️ Дороги и асфальт',
    '🛣️ Yo‘llar va asfalt':'🛣️ Дороги и асфальт',
    '💡 Ko‘cha yoritilishi':'💡 Уличное освещение',
    '🗑️ Chiqindilar':'🗑️ Вывоз мусора',
    '💧 Ko‘cha suv quvurlari':'💧 Уличный водопровод',
    '🌳 Obodonlashtirish':'🌳 Благоустройство',
    '🚦 Yo‘l belgilari':'🚦 Дорожные знаки',
    '🚰 Sovuq suv':'🚰 Холодная вода',
    '♨️ Issiq suv':'♨️ Горячая вода',
    '⚡ Elektr energiyasi':'⚡ Электроснабжение',
    '🌐 Internet ishlamay qolishi':'🌐 Не работает интернет',
    '🔥 Isitish':'🔥 Отопление',
    '🛗 Lift':'🛗 Лифт',
    '🏚️ Bino holati':'🏚️ Состояние дома',
    '➕ Boshqa muammo':'➕ Другая проблема',
    'Past':'Низкий','O‘rtacha':'Средний','Yuqori':'Высокий',
    'Hozircha murojaatlar yo‘q. Birinchi bo‘lib murojaat yuborishingiz mumkin.':'Обращений пока нет. Вы можете сообщить первым.',
    '＋ Menda ham shu muammo bor':'＋ У меня тоже эта проблема',
    '📭 Siz hali murojaat yubormagansiz. Murojaat yuborganingizdan keyin bu yerda avtomatik paydo bo‘ladi.':'📭 Вы ещё не отправляли обращений. После отправки они появятся здесь автоматически.',
    'Bajarilish tarixi':'История выполнения',
    '✅ Murojaatingiz qabul qilindi!':'✅ Обращение принято!',
    'Mening murojaatlarim →':'Мои обращения →',
    'Endi ishning borishini':'Теперь следите за ходом работ',
    'bo‘limida avtomatik kuzatasiz. Raqam kiritish kerak emas.':'автоматически. Вводить номер не нужно.',
    '🔑 Boshqa qurilmada kuzatish uchun zaxira kalit':'🔑 Резервный ключ для другого устройства',
    'Raqam:':'Номер:',
    'Maxfiy kuzatuv kaliti:':'Секретный ключ:',
    '⚠️ Kalitni o‘zingizda saqlang. Uni qayta ko‘rsatib bo‘lmaydi.':'⚠️ Сохраните ключ. Повторно показать его невозможно.',
    'Yuborilmoqda…':'Отправка…',
    'Koordinatalar orqali':'По координатам',
    'Xaritadagi nuqta':'Точка на карте',
    'Izoh:':'Комментарий:',
    'tasdiq ·':'подтверждений ·',

    'Qayta urinish':'Повторить попытку','tasdiq':'подтверждений',
    '🛡️ Administrator':'🛡️ Администратор','🛠️ Ijrochi':'🛠️ Исполнитель',
    'ADMINISTRATOR':'АДМИНИСТРАТОР','ISH BAJARUVCHI':'ИСПОЛНИТЕЛЬ',
    'Administrator paneli':'Панель администратора','Mening vazifalarim':'Мои задачи',
    'Murojaatlarni ko‘rib chiqing, vazifa biriktiring, hisobotni tasdiqlang.':'Рассматривайте обращения, назначайте исполнителей и утверждайте отчёты.',
    'Sizga biriktirilgan ishlarni bajaring va hisobot yuboring.':'Выполняйте назначенные задачи и отправляйте отчёты.',
    '⚙ Boshqaruv':'⚙ Управление',
    'Hozircha vazifalar mavjud emas.':'Задач пока нет.',
    'Vazifalar kelganda shu yerda ko‘rinadi.':'Когда появятся задачи, они будут здесь.',
    'Ijrochi biriktirish':'Назначить исполнителя',
    'O‘zgartirilmasin':'Не изменять','Izoh / bajarilgan ish hisoboti':'Комментарий / отчёт о работе',
    'Saqlash →':'Сохранить →',
    'Murojaat rasmi':'Фото обращения',
    '📍 Xaritada ochish ↗':'📍 Открыть на карте ↗',
    'Bino topilmadi. Manzilni qo‘lda kiriting.':'Здание не найдено. Введите адрес вручную.',
    'Xarita yuklanmoqda…':'Карта загружается…',
    'Xarita ochilmadi. Internetni tekshiring yoki manzilni qo‘lda yozing.':'Карта не открылась. Проверьте интернет или введите адрес вручную.',
    'Xaritani qayta yuklash':'Перезагрузить карту',
    'Boshqa xarita serveri sinab ko‘rilmoqda…':'Пробуем другой картографический сервер…',
    'Xarita yuklandi.':'Карта загружена.',
    'Xaritani tashqarida ochish ↗':'Открыть карту отдельно ↗',
    'Bugungi vazifalaringiz':'Ваши задачи на сегодня',
    'Biriktirilgan murojaatni tanlang, ishni boshlang va natijani administratorga yuboring.':'Выберите заявку, начните работу и отправьте результат администратору.',
    'Holat bo‘yicha filtrlash':'Фильтр по статусу',
    'Barcha holatlar':'Все статусы','Bajariladiganlar':'К выполнению','Tekshiruvda':'На проверке','Yakunlanganlar':'Завершённые',
    'Ustuvorlik':'Приоритет','Vazifalar yuklanmoqda…':'Загрузка задач…',
    '🔎 Mos vazifa topilmadi. Filtrlarni o‘zgartiring.':'🔎 Задач не найдено. Измените фильтры.',
    'Filtr bo‘yicha vazifa topilmadi.':'По выбранному фильтру нет задач.',
    'Vazifa, manzil yoki murojaat raqamini qidiring…':'Найдите задачу, адрес или номер обращения…',
    'Vazifani boshlash':'Начать задачу',
    'Barcha ma’lumotlarni ko‘rib chiqing va ishni boshlang.':'Изучите обращение и начните работу.',
    '▶ Ishni boshlash':'▶ Начать работу',
    '📋 Bajarilgan ish hisoboti':'📋 Отчёт о выполненной работе',
    'Nima ish bajarildi?':'Что было сделано?',
    '📸 Bajarilgan ish fotosurati':'📸 Фото выполненной работы',
    '(ixtiyoriy, 6 MB gacha)':'(необязательно, до 6 МБ)',
    'Telefoningizda «Suratga olish» imkoniyati paydo bo‘ladi. Foto administrator tekshiruvi uchun maxfiy saqlanadi.':'На телефоне можно выбрать камеру. Фото доступно только уполномоченным сотрудникам.',
    '✓ Tekshiruvga yuborish':'✓ Отправить на проверку',
    '⏳ Hisobotingiz administrator tekshiruvida.':'⏳ Ваш отчёт ожидает проверки администратора.',
    '✅ Bu vazifa yakunlangan yoki yopilgan.':'✅ Задача завершена или закрыта.',
    'Muammo tavsifi':'Описание проблемы',
    'Muammo turi':'Тип проблемы',
    'Fuqaro bilan bog‘lanish':'Связаться с жителем',
    '📷 Ish bo‘yicha fotosuratlar':'📷 Фотоотчёты',
    '🕒 Jarayon tarixi':'🕒 История выполнения',
    '🧭 Xaritada ko‘rish ↗':'🧭 Открыть на карте ↗',
    'Fuqaro biriktirgan foto':'Фото жителя',
    'So‘nggi hisobot:':'Последний отчёт:',
    'Hozircha tarix yo‘q.':'Истории пока нет.',
    'Hozircha vazifa mavjud emas.':'Пока нет задач.',
    'Ish boshlandi':'Работа начата',
    'Mening vazifalarim':'Мои задачи',
    'Hozircha qo‘shimcha izoh yo‘q':'Пока нет комментариев',
};
let lang = 'uz';
const sourceOfText = new WeakMap();
const sourceOfPlaceholder = new WeakMap();
let translationPending=false;
function formatRU(raw){
    const trimmed=raw.trim();
    let translated=RU[trimmed];
    if(!translated){
        let m;
        if((m=trimmed.match(/^(\d+) ta \/ (\d+) ta vazifa$/)))translated=`${m[1]} из ${m[2]} задач`;
        else 
        if((m=trimmed.match(/^👥\s*(\d+)\s*ta tasdiq$/)))translated=`👥 ${m[1]} подтверждений`;
        else if((m=trimmed.match(/^(\d+)\s*ta tasdiq$/)))translated=`${m[1]} подтверждений`;
        else if(trimmed.startsWith('Holat: '))translated='Статус: '+(RU[trimmed.slice(7)]||trimmed.slice(7));
        else if(trimmed.startsWith('Oxirgi izoh: '))translated='Последний комментарий: '+trimmed.slice(14);
        else if(trimmed.startsWith('Tanlandi: '))translated='Выбрано: '+trimmed.slice(9);
    }
    return translated ? raw.replace(trimmed,translated) : raw;
}
function translateCurrentUI(){
    const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    let node;
    while((node=tw.nextNode())) {
        const par=node.parentElement;
        if(!par||par.closest('script,style,.user-content,.leaflet-container'))continue;
        const val=node.nodeValue;
        let data=sourceOfText.get(node);
        if(!data || (val!==data.last && val!==data.uz))data={uz:val,last:val};
        const next=lang==='ru'?formatRU(data.uz):data.uz;
        data.last=next;sourceOfText.set(node,data);
        if(val!==next)node.nodeValue=next;
    }
    for(const inp of document.querySelectorAll('input[placeholder], textarea[placeholder]')){
        let v=sourceOfPlaceholder.get(inp);
        if(!v || (inp.placeholder!==v.last && inp.placeholder!==v.uz))v={uz:inp.placeholder,last:inp.placeholder};
        const next=lang==='ru'?formatRU(v.uz):v.uz;
        v.last=next;sourceOfPlaceholder.set(inp,v);
        if(inp.placeholder!==next)inp.placeholder=next;
    }
}
function applyLang(newLang){
    lang=newLang==='ru'?'ru':'uz';
    try{localStorage.setItem('bino_lang',lang);localStorage.setItem('bino_language',lang);}catch{}
    document.documentElement.lang=lang;
    const current=document.getElementById('lang-current');
    if(current)current.textContent=lang==='ru'?'RU':'UZ';
    const flag=document.getElementById('lang-flag');if(flag)flag.textContent=lang==='ru'?'🇷🇺':'🇺🇿';
    const trigger=document.getElementById('lang-trigger');
    const switchTo=lang==='ru'?'uz':'ru';
    const hint=switchTo==='ru'?'Rus tiliga o‘tish / Переключить на русский':'O‘zbek tiliga o‘tish / Переключить на узбекский';
    trigger.setAttribute('aria-label',hint);
    trigger.title=hint;
    trigger.dataset.language=lang;
    translateCurrentUI();
}
// v31: Fixed Oltin shahar night palette. No day/night switch remains.
function applyTheme(){
    document.documentElement.dataset.theme='dark';
    const themeMeta=document.querySelector('meta[name="theme-color"]');
    const schemeMeta=document.querySelector('meta[name="color-scheme"]');
    if(themeMeta)themeMeta.content='#0d1816';
    if(schemeMeta)schemeMeta.content='dark';
    try{localStorage.removeItem('bino_theme');}catch{}
}
const langPicker=document.getElementById('lang-picker');
const langTrigger=document.getElementById('lang-trigger');
langTrigger.addEventListener('click',()=>{
    applyLang(lang==='uz'?'ru':'uz');
    langPicker.classList.remove('language-changed');
    void langPicker.offsetWidth;
    langPicker.classList.add('language-changed');
    window.setTimeout(()=>langPicker.classList.remove('language-changed'),460);
});
window.addEventListener('storage',event=>{
    if(event.key==='bino_lang' && (event.newValue==='uz'||event.newValue==='ru'))applyLang(event.newValue);
});
const storedLang=(()=>{try{return localStorage.getItem('bino_lang');}catch{return null;}})();
applyTheme();
applyLang(storedLang==='ru'?'ru':'uz');
const translator=new MutationObserver(()=>{
    if(translationPending)return;
    translationPending=true;
    requestAnimationFrame(()=>{translationPending=false;translateCurrentUI();});
});
translator.observe(document.body,{subtree:true,childList:true,characterData:true});

;
/* === employees.js === */
/* Public, admin-approved employee profiles only — no phone/login/private detail. */
'use strict';
(function(){
    const grid=document.getElementById('employees-grid');
    const search=document.getElementById('employees-search');
    const counter=document.getElementById('employees-counter');
    const safe=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const russian=()=>document.documentElement.lang==='ru';
    let members=[];
    function ratingCard(p){
        const count=Number(p.ratings_count)||0;
        const avg=p.average_stars==null?null:Number(p.average_stars);
        const title=russian()?'Оценки выполненных обращений':'Bajarilgan murojaatlar bahosi';
        const caption=russian()?`${count} оценок по обращениям`:`${count} ta murojaat bahosi`;
        const starLine=avg==null?'☆☆☆☆☆':`<span class="v25-stars-fill" style="width:${Math.min(100,Math.max(0,avg/5*100))}%">★★★★★</span><span class="v25-stars-back">★★★★★</span>`;
        const rows=[5,4,3,2,1].map(n=>{
            const c=Number((p.rating_breakdown||{})[String(n)])||0;
            const width=count?Math.round(c/count*100):0;
            return `<div class="v25-rating-row"><span>${n}★</span><span class="v25-rating-bar"><i style="width:${width}%"></i></span><span>${c}</span></div>`;
        }).join('');
        return `<div class="v25-rating-card" aria-label="${safe(title)}: ${avg==null?'—':avg.toFixed(2)+' / 5'}"><div class="v25-rating-head"><span><small>${safe(title)}</small><strong>${avg==null?'—':avg.toFixed(1)} <small>/5</small></strong></span><span class="v25-stars">${starLine}</span></div><small class="v25-rating-count">${safe(caption)}</small><div class="v25-rating-rows">${rows}</div><small class="v25-rating-footnote">${russian()?'Оценки относятся к заявкам, включая работу бригад.':'Baho xodimga shaxsan emas, u qatnashgan murojaatga berilgan.'}</small></div>`;
    }

    function render(){
        const q=search.value.trim().toLocaleLowerCase();
        const people=members.filter(p=>[p.name,p.position,p.organization,p.specialization,p.about,p.public_phone].some(s=>String(s||'').toLocaleLowerCase().includes(q)));
        counter.textContent=russian()?`${people.length} сотрудников`:`${people.length} nafar xodim`;
        if(!people.length){grid.innerHTML=`<div class="employees-empty">👷 ${members.length?(russian()?'По запросу ничего не найдено.':'Qidiruv bo‘yicha xodim topilmadi.'):(russian()?'Подтверждённые сотрудники скоро появятся здесь.':'Tasdiqlangan xodimlar shu yerda ko‘rinadi.')}</div>`;return;}
        grid.innerHTML=people.map(p=>`<details class="employee-card employee-disclosure"><summary class="employee-compact"><span class="employee-avatar">${p.photo_url?`<img loading="lazy" src="${safe(p.photo_url)}" alt="">`:'👷'}</span><span class="employee-compact-info"><strong>${safe(p.name)}</strong><small>${safe(p.direction_badge?.icon||'🛠️')} ${safe(p.specialization||p.position||'—')}</small></span><span class="employee-compact-score">${p.average_stars==null?'☆':`⭐ ${Number(p.average_stars).toFixed(1)}`}</span><span class="employee-compact-arrow" aria-hidden="true">⌄</span></summary><div class="employee-expanded"><div class="employee-verified">✓ ${russian()?'Профиль подтверждён':'Tasdiqlangan profil'}</div><p>${safe(p.position||'')}</p><div class="employee-org">🏢 ${safe(p.organization||'—')}</div><div class="employee-scorebar"><div><span>${russian()?'✅ Выполнено':'✅ Bajarilgan'}</span><strong>${Number(p.completed_tasks||0)}</strong></div><div><span>${russian()?'📋 Всего задач':'📋 Jami vazifa'}</span><strong>${Number(p.total_tasks||0)}</strong></div><div><span>⭐ ${russian()?'Оценка':'Baho'}</span><strong>${p.average_stars==null?'—':Number(p.average_stars).toFixed(2)+'/5'}</strong></div></div>${ratingCard(p)}${p.public_phone?`<a class="employee-phone" href="tel:${safe(String(p.public_phone).replace(/[^+0-9]/g,''))}"><span>☎</span><span><small>${russian()?'Рабочий телефон':'Ish telefoni'}</small><strong>${safe(p.public_phone)}</strong></span></a>`:''}${p.work_hours?`<p>🕒 ${safe(p.work_hours)}</p>`:''}${p.about?`<p class="user-content">${safe(p.about)}</p>`:''}</div></details>`).join('');
    }
    window.binoLoadEmployees=async function(){
        grid.innerHTML=`<div class="employees-empty">${russian()?'Загрузка…':'Yuklanmoqda…'}</div>`;
        try{const res=await fetch('/api/employees',{cache:'no-store'});if(!res.ok)throw Error('HTTP '+res.status);members=await res.json();render();}
        catch(_){grid.innerHTML=`<div class="employees-empty">${russian()?'Не удалось загрузить список сотрудников. Повторите позже.':'Xodimlar ro‘yxati yuklanmadi. Keyinroq urinib ko‘ring.'}</div>`;}
    };
    search.addEventListener('input',render);
    // Translation on each citizen quick-toggle without modifying i18n.js internals.
    const btn=document.getElementById('lang-trigger');btn?.addEventListener('click',()=>{if(!document.getElementById('page-employees').classList.contains('hidden'))render();});
})();

;
/* === v31-tap-motion.js === */
/* BINO SIGNAL v31 – decorative one-off click feedback. No dependencies, no network calls. */
(() => {
    'use strict';
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    let active = 0;
    document.addEventListener('pointerdown', event => {
        if (event.button !== 0 || (reduced && reduced.matches) || active >= 8) return;
        // The ring is visual only; never change native click, focus, typing or submission.
        const ring = document.createElement('span');
        ring.className = 'bs31-tap-wave';
        ring.setAttribute('aria-hidden', 'true');
        ring.style.left = `${event.clientX}px`;
        ring.style.top = `${event.clientY}px`;
        document.body.appendChild(ring);
        active++;
        let removed = false;
        const clean = () => {if (removed) return;removed = true;ring.remove();active--;};
        ring.addEventListener('animationend', clean, {once:true});
        setTimeout(clean, 900); // animation disabled or navigation interrupted
    }, {passive:true});
})();

;
/* === citizen-dashboard-v32.js === */
/* BINO SIGNAL v32: one Telegram-verified citizen account on both the report form and My Cabinet.
   The server authorizes every request using its HttpOnly cookie, never localStorage identity. */
'use strict';
(() => {
    const root=document.getElementById('citizen-account-v32');
    if(!root)return;
    const $=sel=>root.querySelector(sel);
    const t=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    const auth=$('#citizen-account-auth');
    const profile=$('#citizen-account-profile');
    const code=$('#citizen-v32-code');
    const name=$('#citizen-v32-name');
    const result=$('#citizen-v32-auth-message');
    let refreshController;
    async function call(endpoint, method='GET', data, signal){
        const opts={method,credentials:'same-origin',cache:'no-store',headers:{},signal};
        if(data!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(data);}
        const r=await fetch('/api/citizen/'+endpoint,opts);
        const out=await r.json().catch(()=>({}));
        if(!r.ok)throw Error(typeof out.detail==='string'?out.detail:t('So‘rov bajarilmadi','Ошибка запроса'));
        return out;
    }
    const message=(value)=>{result.textContent=value;};
    function display(data){
        auth.classList.add('hidden');profile.classList.remove('hidden');
        $('#citizen-v32-greeting').textContent=data.full_name ? t('Assalomu alaykum, ','Здравствуйте, ')+data.full_name+'!' : t('Assalomu alaykum!','Здравствуйте!');
        $('#citizen-v32-verified-phone').textContent='✓ '+data.phone;
        $('#citizen-v32-edit-name').value=data.full_name||'';
        const counts=[data.total,data.active,data.resolved,data.to_rate];
        root.querySelectorAll('#citizen-v32-stats strong').forEach((el,i)=>el.textContent=String(counts[i]??0));
        document.getElementById('citizen-v32-claim')?.classList.remove('hidden');
    }
    function showLogin(){
        auth.classList.remove('hidden');profile.classList.add('hidden');
        document.getElementById('citizen-v32-claim')?.classList.add('hidden');
    }
    async function refresh(){
        refreshController?.abort();
        const controller=new AbortController();
        const {signal}=controller;
        refreshController=controller;
        try{
            const status=await call('phone/status','GET',undefined,signal);
            if(signal.aborted)return;
            if(!status.verified || !status.cabinet){
                showLogin();
                message(t('Telegram botdan kirish kodini oling.','Получите код входа в Telegram-боте.'));
                return;
            }
            const dashboard=await call('dashboard','GET',undefined,signal);
            if(!signal.aborted)display(dashboard);
        }catch(e){
            if(signal.aborted)return;
            showLogin();
            if(e.message)message(t('Telegram botdan kirish kodini oling.','Получите код входа в Telegram-боте.'));
        }finally{
            if(refreshController===controller)refreshController=undefined;
        }
    }
    function change(){
        window.dispatchEvent(new Event('bino:citizen-changed'));
        if(typeof loadMyIssues==='function'){
            const box=document.getElementById('my-issues');if(box)delete box._v29Snapshot;
            loadMyIssues();
        }
    }
    $('#citizen-v32-verify').addEventListener('click',async()=>{
        const entered=code.value.trim().toUpperCase();
        if(!/^[A-Z0-9]{5}$/.test(entered)){
            message(t('Bot bergan 5 belgili kodni kiriting.','Введите 5-значный код из бота.'));
            return;
        }
        const btn=$('#citizen-v32-verify');btn.disabled=true;
        try{
            await call('phone/confirm','POST',{code:entered,full_name:name.value.trim()});
            code.value='';change();
        }catch(e){message(e.message);}finally{btn.disabled=false;}
    });
    $('#citizen-v32-logout').addEventListener('click',async()=>{
        const btn=$('#citizen-v32-logout');btn.disabled=true;
        try{await call('logout','POST',{});showLogin();code.value='';
            message(t('Akkauntdan chiqdingiz.','Вы вышли из аккаунта.'));change();}
        catch(e){message(e.message);}finally{btn.disabled=false;}
    });
    $('#citizen-v32-profile-form').addEventListener('submit',async(e)=>{
        e.preventDefault();const info=$('#citizen-v32-profile-message');
        const btn=e.target.querySelector('button');btn.disabled=true;
        try{await call('profile','PATCH',{full_name:$('#citizen-v32-edit-name').value.trim()});
            info.textContent=t('✅ Saqlandi','✅ Сохранено');await refresh();}
        catch(error){info.textContent=error.message;}finally{btn.disabled=false;}
    });
    document.getElementById('citizen-v32-claim-form')?.addEventListener('submit',async(e)=>{
        e.preventDefault();const out=document.getElementById('citizen-v32-claim-message');
        const form=e.target;const fd=new FormData(form);const btn=form.querySelector('button');btn.disabled=true;
        try{await call('claim','POST',{code:String(fd.get('code')||''),key:String(fd.get('key')||'')});
            out.textContent=t('✅ Eski murojaat akkauntingizga qo‘shildi','✅ Старое обращение привязано к аккаунту');
            form.reset();change();}
        catch(error){out.textContent=error.message;}finally{btn.disabled=false;}
    });
    // Refresh on navigation/tab focus and after Telegram verification on report form.
    window.addEventListener('bino:citizen-changed',refresh);
    window.addEventListener('pageshow',refresh);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    refresh();
})();

;
/* === v39-citizen.js === */
/* BINO SIGNAL v36+37: private in-site inbox, 15s polling, cabinet history + filters. */
'use strict';
(() => {
    const byId=id=>document.getElementById(id);
    const hub=byId('citizen-v39-hub');
    if(!hub)return;
    const list=byId('citizen-v39-notifications');
    const activity=byId('citizen-v39-activity');
    const badge=byId('citizen-v39-unread');
    const mine=byId('my-issues');
    let signedIn=false, lastVersion='', hadFirstLoad=false, lastUnread=null;
    let refreshController;
    let sessionVersion=0;
    const tr=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    const status={NEW:'Yangi',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Biriktirildi',IN_PROGRESS:'Jarayonda',PENDING_REVIEW:'Tekshiruvda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
    const ru={NEW:'Новое',REVIEWING:'На рассмотрении',FORWARDED:'Назначено',IN_PROGRESS:'В работе',PENDING_REVIEW:'На проверке',RESOLVED:'Решено',REJECTED:'Отклонено'};
    function el(tag,className='',value='') {
        const node=document.createElement(tag);if(className)node.className=className;
        if(value)node.textContent=value;return node;
    }
    function when(d){if(!d)return '';const parsed=new Date(d);return Number.isNaN(parsed.getTime())?'':parsed.toLocaleString(document.documentElement.lang==='ru'?'ru-RU':'uz-UZ');}
    async function api(path, options={}){
        const res=await fetch('/api/citizen/'+path,{credentials:'same-origin',cache:'no-store',...options});
        if(!res.ok)throw Object.assign(new Error('HTTP '+res.status),{status:res.status});
        return res.json();
    }
    function clear(){
        sessionVersion++;
        signedIn=false;lastVersion='';hadFirstLoad=false;lastUnread=null;
        hub.classList.add('hidden');list.replaceChildren();activity.replaceChildren();
        badge.classList.add('hidden');badge.textContent='0';
        const navBadge=byId('citizen-v39-nav-badge');navBadge.classList.add('hidden');navBadge.textContent='0';
    }
    function applyFilters(){
        const search=byId('citizen-v39-search').value.trim().toLocaleLowerCase();
        const selected=byId('citizen-v39-status').value;
        let total=0,visible=0;
        mine.querySelectorAll('details.my-report').forEach(card=>{
            total++;
            const current=card.querySelector('[data-status]')?.dataset.status||'';
            const text=card.querySelector('summary')?.textContent.toLocaleLowerCase()||'';
            const match=(selected==='all'||(selected==='active'?!['RESOLVED','REJECTED'].includes(current):selected===current))&&(!search||text.includes(search));
            card.classList.toggle('hidden',!match);visible+=Number(match);
        });
        byId('citizen-v39-filter-count').textContent=total?tr(`${visible} / ${total} ta`,`${visible} из ${total}`):'';
    }
    function renderMessages(payload){
        const current=JSON.stringify(payload)+'|'+document.documentElement.lang;
        if(lastVersion===current)return;
        lastVersion=current;
        badge.textContent=String(payload.unread||0);
        badge.classList.toggle('hidden',!payload.unread);
        const navBadge=byId('citizen-v39-nav-badge');
        navBadge.textContent=String(payload.unread||0);navBadge.classList.toggle('hidden',!payload.unread);
        if(lastUnread!==null && payload.unread>lastUnread && !document.hidden && typeof toast==='function')
            toast(tr('🔔 Yangi bildirishnoma! Kabinetim bo‘limida ko‘ring.','🔔 Новое уведомление! Загляните в кабинет.'));
        lastUnread=payload.unread||0;
        const fragment=document.createDocumentFragment();
        if(!payload.items?.length)fragment.append(el('div','v39-empty',tr('📭 Hozircha bildirishnoma yo‘q.','📭 Пока нет уведомлений.')));
        for(const note of (payload.items||[])){
            const row=el('article','v39-notice'+(note.read?'':' is-unread'));
            const marker=el('span','v39-notice-icon',({created:'📝',assigned:'👷',progress:'📣',review:'🔎',status:'🔔'})[note.kind]||'🔔');
            const inner=el('div','v39-notice-copy');
            inner.append(el('strong','',note.text),el('small','',when(note.created_at)));
            const actions=el('div','v39-notice-actions');
            if(note.issue_id){
                const see=el('button','btn btn-light',tr('Murojaat ↗','Обращение ↗'));
                see.type='button';see.addEventListener('click',()=>{
                    const card=mine.querySelector(`details.my-report[data-issue-id="${Number(note.issue_id)}"]`);
                    if(card){byId('citizen-v39-search').value='';byId('citizen-v39-status').value='all';applyFilters();card.open=true;card.scrollIntoView({behavior:'smooth',block:'center'});}
                });actions.append(see);
            }
            if(!note.read){
                const read=el('button','btn btn-light','✓');read.type='button';
                read.setAttribute('aria-label',tr('O‘qildi deb belgilash','Отметить прочитанным'));
                read.addEventListener('click',async()=>{read.disabled=true;try{await api(`notifications/${Number(note.id)}/read`,{method:'POST'});await fetchInbox();}catch{read.disabled=false;}});
                actions.append(read);
            }
            row.append(marker,inner,actions);fragment.append(row);
        }
        list.replaceChildren(fragment);
    }
    async function fetchInbox(signal){
        if(!signedIn)return;
        const version=sessionVersion;
        const result=await api('notifications',{signal});
        if(version===sessionVersion && !signal?.aborted)renderMessages(result);
    }
    async function fetchActivity(signal){
        const items=await api('activity',{signal});
        if(signal.aborted)return;
        const fragment=document.createDocumentFragment();
        if(!items.length)fragment.append(el('li','v39-empty',tr('Hali yangilik yo‘q','Пока нет событий')));
        for(const row of items){
            const item=el('li','v39-activity-item');
            const state=(document.documentElement.lang==='ru'?ru:status)[row.status]||row.status;
            item.append(el('strong','',`${row.code} · ${state}`),el('small','',when(row.created_at)));
            item.append(el('p','',row.message||row.title));fragment.append(item);
        }
        activity.replaceChildren(fragment);
        hadFirstLoad=true;
    }
    async function refresh(force=false){
        if(refreshController||document.hidden)return;
        const controller=new AbortController();
        const {signal}=controller;
        refreshController=controller;
        try{
            const phoneStatus=await api('phone/status',{signal});
            if(signal.aborted)return;
            if(!phoneStatus.verified || !phoneStatus.cabinet){
                clear();
                return;
            }
            signedIn=true;
            await fetchInbox(signal);
            if(signal.aborted)return;
            hub.classList.remove('hidden');
            if(!byId('page-track').classList.contains('hidden') && (!hadFirstLoad||force)){
                await fetchActivity(signal);
            }
        }catch(error){
            if(!signal.aborted && (error.status===401 || error.status===403))clear();
        }finally{
            if(refreshController===controller)refreshController=undefined;
            applyFilters();
        }
    }
    byId('citizen-v39-read-all').addEventListener('click',async e=>{
        const button=e.currentTarget;
        button.disabled=true;
        try{await api('notifications/read-all',{method:'POST'});await fetchInbox();}catch{}
        finally{button.disabled=false;}
    });
    byId('citizen-v39-search').addEventListener('input',applyFilters);
    byId('citizen-v39-status').addEventListener('change',applyFilters);
    new MutationObserver(applyFilters).observe(mine,{childList:true});
    window.addEventListener('bino:citizen-changed',()=>{
        refreshController?.abort();
        refreshController=undefined;
        clear();
        refresh(true);
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});
    window.addEventListener('bino:citizen-page-changed',()=>{
        if(signedIn && !byId('page-track').classList.contains('hidden'))refresh(true);
    });
    setInterval(()=>{if(signedIn)refresh();},15000);
    refresh(true);
})();

;
/* === similar-v63.js === */
/* Duplicate suggestions never prevent legitimate separate reports. */
(() => {
'use strict';const form=document.getElementById('report-form'),host=document.getElementById('smart63-similar');
if(!form||!host)return;
let timer,previous='',seq=0;
const fields=['category','title','address','building_id','lat','lng'];
async function update(){
 const f=new FormData(form),id=++seq;
 const category=String(f.get('category')||''),title=String(f.get('title')||''),address=String(f.get('address')||'');
 if(!category||title.length<5||(!address&& !f.get('lat')&&!f.get('building_id'))){host.hidden=true;return;}
 const params=new URLSearchParams({category,title,address});
 for(const key of ['building_id','lat','lng'])if(f.get(key))params.set(key,String(f.get(key)));
 const raw=params.toString();if(raw===previous)return;previous=raw;
 try{
  const r=await fetch('/api/similar-issues?'+params.toString(),{cache:'no-store'});
  if(!r.ok)throw Error('So‘rov bajarilmadi');const data=await r.json();if(id!==seq)return;
  const box=document.getElementById('smart63-similar-list');box.replaceChildren();
  for(const issue of data.similar||[]){
   const a=document.createElement('a');a.href='#issues';a.textContent=`${window.BinoIssueLocation.label(issue)} · ${issue.title} · ${issue.votes} ta tasdiq`;a.title=issue.code;
   a.addEventListener('click',e=>{e.preventDefault();document.querySelector('[data-page="issues"]')?.click();});box.append(a);
  }
  host.hidden=!box.childElementCount;
 }catch{host.hidden=true;}
}
function schedule(){clearTimeout(timer);timer=setTimeout(update,650);}
form.addEventListener('input',e=>{if(e.target.matches('[name="category"],[name="title"],[name="address"]'))schedule();});
form.addEventListener('change',schedule);
})();

;
/* === v72-easy-ui.js === */
/* v72: usability improvements only. Existing auth, actions and data remain unchanged. */
(()=>{
  'use strict';
  if(!document.body.classList.contains('staff-page'))return;
  const el=id=>document.getElementById(id);
  const ru=()=>document.documentElement.lang==='ru';
  const tr=(uz,r)=>ru()?r:uz;
  const loc=i=>window.BinoIssueLocation?.label(i)||i?.address||tr('Manzil ko‘rsatilmagan','Адрес не указан');
  window.binoPlaceLabel=loc;
  const nav=el('worker-tabs');const toggle=el('sidebar-section-toggle');
  if(!nav||!toggle)return;
  const holder=document.createElement('div');holder.className='bs72-nav-finder';
  const input=document.createElement('input');input.type='search';input.id='bs72-menu-search';
  holder.append(input);nav.before(holder);
  function showSearch(){holder.hidden=nav.hidden;}
  toggle.addEventListener('click',()=>setTimeout(showSearch,0));showSearch();
  nav.addEventListener('click',()=>{setTimeout(showSearch,0);});
  const visibleButtons=()=>Array.from(nav.querySelectorAll('button.sidebar-tab, a.sidebar-tab'))
    .filter(b=>!b.hidden&&!b.classList.contains('hidden'));
  function filter(){
    const term=input.value.trim().toLocaleLowerCase();
    for(const b of nav.querySelectorAll('.sidebar-tab')){
      const ok=!term||b.textContent.toLocaleLowerCase().includes(term);
      b.classList.toggle('bs72-filter-hidden',!ok);
    }
    el('bs72-menu-empty').hidden=visibleButtons().some(b=>!b.classList.contains('bs72-filter-hidden'));
  }
  const empty=document.createElement('p');empty.id='bs72-menu-empty';empty.className='bs72-empty';empty.hidden=true;nav.append(empty);
  input.addEventListener('input',filter);

  const quick=document.createElement('nav');quick.className='bs72-quick';
  const label=document.createElement('strong');quick.append(label);
  const items=[
    ['admin-command-tab','🏠 Boshqaruv','🏠 Управление','admin'],
    ['admin-map-tab','🗺️ Shahar xaritasi','🗺️ Карта города','admin'],
    ['admin-employees-tab','👥 Xodimlar','👥 Сотрудники','admin'],
    ['dispatch-tab','📋 Taqsimlash','📋 Распределение','admin'],
    ['smart-city-tab','🧠 Aqlli boshqaruv','🧠 Умное управление','admin'],
    ['','📋 Vazifalar','📋 Задачи','worker'],
    ['','🕒 Tarix','🕒 История','worker']
  ];
  const buttons=[];
  items.forEach(([id,uz,r,role],idx)=>{
    const b=document.createElement('button');b.type='button';b.textContent=uz;
    b.dataset.role=role;b.dataset.uz=uz;b.dataset.ru=r;b.className='bs72-quick-btn';
    b.addEventListener('click',()=>{
      if(role==='worker')document.querySelectorAll('[data-worker-tab]')[idx===5?0:1]?.click();
      else el(id)?.click();
    });quick.append(b);buttons.push(b);
  });
  const content=document.querySelector('.staff-content');if(content)content.prepend(quick);
  function translate(){
    input.placeholder=tr('🔎 Bo‘lim nomini qidiring','🔎 Поиск раздела');
    input.setAttribute('aria-label',tr('Menyudan bo‘lim qidirish','Поиск раздела в меню'));
    empty.textContent=tr('Mos bo‘lim topilmadi','Раздел не найден');
    quick.setAttribute('aria-label',tr('Tezkor harakatlar','Быстрые действия'));
    label.textContent=tr('Tezkor o‘tish','Быстрый переход');
    buttons.forEach(b=>{b.textContent=ru()?b.dataset.ru:b.dataset.uz;});
  }
  function update(){
    const admin=typeof S!=='undefined'&&S.staff?.role==='admin';
    quick.hidden=!(typeof S!=='undefined'&&S.staff);
    buttons.forEach(b=>{b.hidden=b.dataset.role!==(admin?'admin':'worker');});
    if(!input.value)filter();
  }
  const target=el('workspace')||el('login-view');
  const obs=new MutationObserver(update);if(target)obs.observe(target,{attributes:true,attributeFilter:['class']});
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  translate();update();
})();

;
/* === v76-simplified.js === */
/* v76: presentation/navigation improvements, retaining existing routing, API and role checks. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const ru = () => (document.documentElement.lang || 'uz').toLowerCase().startsWith('ru');
    const translate = () => {
        const key = ru() ? 'ru' : 'uz';
        document.querySelectorAll('[data-uz][data-ru]').forEach(el => {
            const text = el.getAttribute(`data-${key}`);
            if (text != null && el.textContent !== text) el.textContent = text;
        });
    };
    const admin = () => typeof S !== 'undefined' && S.staff?.role === 'admin' && !$('workspace')?.classList.contains('hidden');

    if (document.body.classList.contains('staff-page')) {
        const nav = $('worker-tabs');
        const sidebarToggle = $('sidebar-section-toggle');
        if (!nav || !sidebarToggle) return;
        const groups = [
            {titleUz:'📋 Kundalik ishlar',titleRu:'📋 Ежедневные задачи',open:true,items:['admin-command-tab','admin-control-tab','admin-map-tab','dispatch-tab','dispatch-shortages-tab']},
            {titleUz:'👥 Xodimlar va fuqarolar',titleRu:'👥 Сотрудники и граждане',open:false,items:['admin-employees-tab','admin-citizens-tab','staff-add-tab','admin-brigades-tab','directory-approval-tab']},
            {titleUz:'📊 Natijalar va hisobot',titleRu:'📊 Результаты и отчёты',open:false,items:['admin-analytics-tab','admin-archive-tab','admin-reports-tab']},
            {titleUz:'⚙️ Boshqa boshqaruv',titleRu:'⚙️ Дополнительно',open:false,items:['smart-city-tab','admin-notice-tab','admin-settings-tab']},
        ];
        const created = [];
        groups.forEach((conf, index) => {
            const details = document.createElement('details');
            details.className='bs76-admin-group admin-only hidden';
            details.dataset.bs76Group=String(index);
            details.open=conf.open;
            const summary = document.createElement('summary');
            summary.setAttribute('data-uz',conf.titleUz);
            summary.setAttribute('data-ru',conf.titleRu);
            summary.textContent=conf.titleUz;
            const content=document.createElement('div');content.className='bs76-group-content';
            details.append(summary,content);
            if(index===0){const all=document.createElement('button');all.type='button';all.className='sidebar-tab bs76-admin-proxy';all.dataset.bs76Nav='tasks';all.textContent='📋 Murojaatlar';all.setAttribute('data-uz','📋 Murojaatlar');all.setAttribute('data-ru','📋 Обращения');content.append(all);}
            for (const id of conf.items) {
                const button = $(id);
                if (button) content.appendChild(button); // Move existing element, preserving its listeners.
            }
            nav.prepend(details);
            created.push(details);
        });
        // prepend reverses order, restore the intended grouping order.
        for(const element of created)nav.appendChild(element);
        // Reinsert first to keep grouped admin actions at top of sidebar.
        for(const element of [...created].reverse())nav.prepend(element);

        const search = $('bs72-menu-search');
        const syncSearch=()=>{
            const q=(search?.value||'').trim().toLocaleLowerCase();
            for (const group of created){
                const btns=Array.from(group.querySelectorAll('.sidebar-tab'));
                const matches=btns.filter(b=>b.textContent.toLocaleLowerCase().includes(q));
                group.classList.toggle('bs76-search-empty',Boolean(q)&&!matches.length);
                if(q && matches.length)group.open=true;
            }
        };
        search?.addEventListener('input',syncSearch);
        const jump = dest => {
            if (!admin()) return;
            if(dest==='tasks') {
                const route = document.querySelector('[data-bs41-go="tasks"]');
                if(route) route.click();
                else {window.binoDirectoryMode?.('tasks'); nav.querySelector('[data-worker-tab="current"]')?.click();}
            } else if(dest==='operations') {
                // First open the workspace, then scroll to Ijro nazorati.
                $('admin-command-tab')?.click();
                window.setTimeout(() => {
                    const ops = $('bs57-operations');
                    if (!ops || ops.closest('.hidden, [hidden]')) return;

                    const header = document.querySelector('.staff-topbar');
                    const gap = (header ? header.getBoundingClientRect().height : 80) + 16;
                    const top = ops.getBoundingClientRect().top + window.scrollY - gap;

                    window.scrollTo({
                        top: Math.max(0, top),
                        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                            ? 'auto' : 'smooth'
                    });
                }, 160);
            } else $(dest)?.click();
        };
        nav.addEventListener('click',event=>{const item=event.target.closest('[data-bs76-nav]');if(item)jump(item.dataset.bs76Nav);});
        $('bs76-admin-intro')?.addEventListener('click',event=>{
            const item=event.target.closest('[data-bs76-nav]');
            if(item)jump(item.dataset.bs76Nav);
        });
        const roleSync=()=>{
            const active=admin();
            for(const group of created)group.classList.toggle('hidden',!active);
            document.body.classList.toggle('bs76-admin-active',active);
            if(active){
                if(nav.hidden){nav.hidden=false;sidebarToggle.setAttribute('aria-expanded','true');}
                const finder=document.querySelector('.bs72-nav-finder');
                if(finder) finder.hidden=false;
                syncSearch();
            }
        };
        const observer=new MutationObserver(roleSync);
        observer.observe($('workspace'),{attributes:true,attributeFilter:['class']});
        observer.observe(document.body,{attributes:true,attributeFilter:['class']});
        observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
        // Sidebar labels are translated by the original app: keep our group labels in sync.
        const langObserver=new MutationObserver(translate);
        langObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
        translate();roleSync();
    } else {
        const go = page => {
            const origin=document.querySelector(`.topnav [data-page="${page}"]`);
            if(origin) {origin.click();}
        };
        document.querySelectorAll('[data-bs76-page]').forEach(button=>{
            button.addEventListener('click',()=>{
                go(button.dataset.bs76Page);
                // Native page navigation is triggered by the existing app.js handler.
                if(window.matchMedia('(max-width:760px)').matches)window.scrollTo({top:0,behavior:'auto'});
            });
        });
        const syncActive=()=>{
            const selected=document.querySelector('.topnav [data-page].selected')?.dataset.page;
            for(const button of document.querySelectorAll('.bs76-mobile-citizen [data-bs76-page]')){
                if(selected===button.dataset.bs76Page)button.setAttribute('aria-current','page');
                else button.removeAttribute('aria-current');
            }
        };
        document.querySelector('.topnav')?.addEventListener('click',()=>setTimeout(syncActive,0));
        const langObserver=new MutationObserver(translate);
        langObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
        translate();syncActive();
    }
})();

;
/* === bs90-concept.js === */
/* BINO SIGNAL v90 - presentation layer only; no mock data and no authentication changes. */
(()=>{
  'use strict';
  if(document.body?.classList.contains('bs90-public')){
    const home=document.getElementById('page-home');
    if(!home) return;
    const bar=document.createElement('nav');
    bar.className='bs90-citizen-shortcuts';bar.setAttribute('aria-label','Tezkor xizmatlar');
    const choices=[['▤','Murojaatlarim','track'],['⌖','Xaritada ko‘rish','issues'],['▥','Statistika','stats'],['ⓘ','Qo‘llanma','guide']];
    for(const [ico,label,route] of choices){
      const b=document.createElement('button');b.className='bs90-shortcut';b.type='button';
      const mark=document.createElement('b');mark.setAttribute('aria-hidden','true');mark.textContent=ico;
      const text=document.createElement('span');text.textContent=label;b.append(mark,text);
      b.addEventListener('click',()=>{
        if(route==='guide'||route==='stats'){
          const list=route==='guide'?home.querySelector('.steps'):document.getElementById('public-stats');
          list?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
        }else{
          const trigger=document.querySelector(`.topnav [data-page="${route}"]`);
          trigger?.click();
        }
      });bar.appendChild(b);
    }
    const recent=document.createElement('section');recent.className='bs90-recent';recent.setAttribute('aria-label','So‘nggi murojaatlar');
    const header=document.createElement('div');header.className='bs90-recent-head';
    const title=document.createElement('h2');title.textContent='So‘nggi murojaatlar';
    const all=document.createElement('button');all.className='bs90-recent-more';all.type='button';all.textContent='Barchasi →';
    all.addEventListener('click',()=>document.querySelector('.topnav [data-page="issues"]')?.click());
    header.append(title,all);recent.append(header);
    const list=document.createElement('div');list.className='bs90-recent-cards';list.textContent='Murojaatlar yuklanmoqda…';recent.append(list);
    home.append(bar,recent);
    const statuses={NEW:'Yangi',PENDING_REVIEW:'Ko‘rib chiqilmoqda',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Yo‘naltirilgan',IN_PROGRESS:'Jarayonda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
    let busy=false;
    async function update(){
      if(busy)return;busy=true;
      try{
        const response=await fetch('/api/issues',{credentials:'same-origin',headers:{'Accept':'application/json'}});
        if(!response.ok)throw new Error('Murojaatlarni yuklab bo‘lmadi');
        const json=await response.json();
        const issues=Array.isArray(json)?json:Array.isArray(json.items)?json.items:[];
        list.replaceChildren();
        if(!issues.length){const e=document.createElement('p');e.textContent='Hozircha murojaatlar yo‘q.';list.append(e);return;}
        for(const i of issues.slice(0,3)){
          const card=document.createElement('article');card.className='bs90-recent-card';
          const state=document.createElement('span');state.className='bs90-state';state.dataset.status=String(i.status||'');state.textContent=statuses[i.status]||'Ko‘rilmoqda';
          const heading=document.createElement('h3');heading.textContent=String(i.title||'Murojaat').slice(0,160);
          const address=document.createElement('p');address.textContent='⌖ '+String(i.address||'Manzil belgilanmagan').slice(0,150);
          card.append(state,heading,address);list.append(card);
        }
      }catch(e){list.replaceChildren();const p=document.createElement('p');p.textContent='Ma’lumotlarni olishda muammo. Sahifani yangilang.';list.append(p);}
      finally{busy=false;}
    }
    update();
    // Refresh only while visible; no extra personal information is exposed.
    let tick;
    function visibility(){if(document.visibilityState==='visible'){update();if(!tick)tick=setInterval(update,60000);}else{clearInterval(tick);tick=null;}}
    document.addEventListener('visibilitychange',visibility);visibility();
  }
})();

;
/* === bs93-unified-gold.js === */
/* BINO SIGNAL v93: rearrange only visual blocks; existing navigation, API and form logic remain. */
(()=>{'use strict';
 const home=document.getElementById('page-home');
 if(!document.body.classList.contains('bs93-gold-public')||!home)return;
 if(home.querySelector('.bs93-home-main-grid'))return;
 const stats=document.getElementById('public-stats');
 const headings=[...home.children].filter(x=>x.classList.contains('section-heading'));
 if(headings[0])headings[0].classList.add('bs93-stat-title');
 const recent=home.querySelector('.bs90-recent');
 const grid=document.createElement('section');grid.className='bs93-home-main-grid';grid.setAttribute('aria-label','Murojaatlar va shahar hududi');
 if(recent)grid.appendChild(recent);
 const area=document.createElement('aside');area.className='bs93-city-panel';
 const name=document.createElement('h2');
 const img=document.createElement('div');img.className='bs93-city-image';img.setAttribute('role','img');img.setAttribute('aria-label','Zarafshon tungi shahar manzarasi');
 const city=document.createElement('b');
 const region=document.createElement('small');img.append(city,region);
 const map=document.createElement('a');map.className='bs93-city-map';map.href='/map.html?return=%2F%23new';
 const note=document.createElement('p');note.className='bs93-city-note';
 area.append(name,img,map,note);grid.append(area);
 home.insertBefore(grid,stats?.nextSibling||null);
 const captions={
  uz:['Bizning shahar','Zarafshon shahri','Navoiy viloyati','⌖ Shahar xaritasini ochish ↗','Shahar manzarasi · A dizayni asosida'],
  ru:['Наш город','Зарафшан','Навоийская область','⌖ Открыть карту города ↗','Вид города · На основе концепции А']
 };
 function translate(){
  const parts=captions[document.documentElement.lang==='ru'?'ru':'uz'];
  name.textContent=parts[0];city.textContent=parts[1];region.textContent=parts[2];map.textContent=parts[3];note.textContent=parts[4];
 }
 new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 translate();
})();

;
/* === navigation-fix-v105.js === */
/* BINO SIGNAL v105 · Navigation repair. No new routes, roles, API endpoints or credentials.
 * Preserve the original handlers, supplementing only shortcuts that had no visible result.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const languageIsRu = () => document.documentElement.lang.toLowerCase().startsWith('ru');
  const words = (uz, ru) => languageIsRu() ? ru : uz;
  const worker = () => document.body.classList.contains('wp53-worker-mode') &&
    !$('workspace')?.classList.contains('hidden');
  const admin = () => typeof S !== 'undefined' && S.staff?.role === 'admin' &&
    !$('workspace')?.classList.contains('hidden');
  const notice = (uz, ru) => {
    const msg = words(uz, ru);
    if (window.BinoShared?.toast) window.BinoShared.toast(msg);
    else { const p=$('wp74-feedback'); if (p) p.textContent=msg; }
  };
  const scroll = node => {
    if (!node || node.closest('.hidden,[hidden]')) return;
    node.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  };
  function initStaff() {
    const nav=$('worker-tabs');
    if (!nav) return;
    const mainTask=nav.querySelector('[data-worker-tab="current"]');
    const history=nav.querySelector('[data-worker-tab="history"]');
    const details=$('wp73-legacy-wrap');
    const main=$('wp53');

    // bs92 adds these AFTER login. The previous shortcuts silently clicked disabled
    // buttons, so "Xabarlar" and "Hisobotlar" appeared broken without a selected task.
    // Capture only these four shortcuts; do not intercept admin/native navigation.
    nav.addEventListener('click', event => {
      if (!worker() || !(event.target instanceof Element)) return;
      const link=event.target.closest('.bs92-nav-extra');
      if (!link || !nav.contains(link)) return;
      const list=[...nav.querySelectorAll('.bs92-nav-extra')];
      const index=list.indexOf(link);
      if (index<0 || index>3) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (index===0) { // Home: return to the REAL current-task screen.
        mainTask?.click();
        setTimeout(()=>scroll(main),40);
      } else if (index===1) { // Messages: modal works even with no chosen task.
        const trigger=$('wp70-open-chat');
        if (trigger) {
          trigger.click();
          if (!$('wp70-chat-dialog')?.open) notice('Xabarlar oynasini ochib bo‘lmadi.','Не удалось открыть сообщения.');
        } else notice('Xabarlar bo‘limi topilmadi.','Раздел сообщений не найден.');
      } else if (index===2) { // Reports: task-related, guide instead of a dead click.
        const select=$('wp53-task-select');
        const action=$('wp74-go-report');
        if (select?.value && action && !action.disabled) {
          action.click();
        } else {
          if (details) { details.hidden=false; details.open=true; }
          const box=$('wp74-console'); if (box) box.hidden=false;
          scroll(select || details || main);
          notice('Hisobot uchun avval vazifani tanlang.',
                 'Чтобы отправить отчёт, сначала выберите задачу.');
        }
      } else if (index===3) { // Profile: open authorized directory.
        const profile=$('my-directory-tab');
        if (profile && !profile.classList.contains('hidden')) profile.click();
        else $('staff-profile-open')?.click();
        setTimeout(()=>scroll($('directory-workspace')),30);
      }
    }, true);

    // Original task/history filtering must run first; then reveal where the data is.
    nav.addEventListener('click', event => {
      if (!worker() || !(event.target instanceof Element)) return;
      const tab=event.target.closest('[data-worker-tab]');
      if (!tab) return;
      if (details) { details.hidden=false; details.open=true; }
      setTimeout(() => {
        const goal= tab.dataset.workerTab==='history' ? $('staff-issues') || details
                         : $('wp53') || details;
        scroll(goal);
      },45);
    });

    // Existing admin actions already have dedicated controllers; fallback only
    // when their target remains hidden after the normal click has completed.
    const adminRoutes={
      'admin-command-tab':['command','admin-command-workspace'],
      'admin-map-tab':['map','admin-map-workspace'],
      'admin-control-tab':['control','admin-control-workspace'],
      'admin-settings-tab':['settings','admin-settings-workspace'],
      'admin-employees-tab':['employees','admin-employees-workspace'],
      'admin-archive-tab':['archive','admin-employees-workspace'],
      'admin-analytics-tab':['analytics','admin-analytics-workspace'],
      'dispatch-tab':['dispatch','dispatch-workspace'],
      'directory-approval-tab':['review','directory-review-workspace'],
      'staff-add-tab':['create','admin-onboard-workspace'],
    };
    nav.addEventListener('click', event => {
      if (!admin() || !(event.target instanceof Element)) return;
      const link=event.target.closest('button.sidebar-tab');
      const route=link && adminRoutes[link.id];
      if (!route) return;
      setTimeout(() => {
        if (!admin()) return;
        const pane=$(route[1]);
        if (pane?.classList.contains('hidden') &&
            typeof window.binoDirectoryMode === 'function') {
          window.binoDirectoryMode(route[0]);
        }
        if (pane && !pane.classList.contains('hidden')) scroll(pane);
      }, 30);
    });
  }
  if (document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',initStaff,{once:true});
  else initStaff();
})();

;
/* === web-only-v28.js === */
/* BINO SIGNAL website-only PWA bootstrap. No Telegram dependency. */
'use strict';
(() => {
    const status=document.getElementById('phone-verify-status');
    const T=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    async function updatePhoneNotice(){
        if(!status)return;
        try {
            const res=await fetch('/api/meta',{credentials:'same-origin'});
            if(!res.ok)throw Error();
            const meta=await res.json();
            status.textContent=meta.phone_verification_required
                ?T('🔒 Telefon tasdiqlash xizmati hali ulanmagan. Murojaat yuborish vaqtincha cheklangan.',
                    '🔒 Подтверждение номера пока не подключено. Отправка обращений временно ограничена.')
                :T('ℹ️ Sinov rejimi: kiritilgan telefon raqami hali SMS orqali tasdiqlanmaydi.',
                    'ℹ️ Тестовый режим: номер телефона пока не подтверждается по SMS.');
        }catch {status.textContent=T('Telefon tekshiruvi holatini olishda xato.','Не удалось проверить статус подтверждения телефона.');}
    }
    if(!document.getElementById('sms-send'))updatePhoneNotice();
    const supported='serviceWorker' in navigator;
    if(supported && (location.protocol==='https:' || location.hostname==='localhost' || location.hostname==='127.0.0.1')){
        window.addEventListener('load',()=>navigator.serviceWorker.getRegistrations()
    .then(registrations => Promise.all(
        registrations
            .filter(reg => reg.scope.startsWith(location.origin + '/'))
            .map(reg => reg.unregister())
    ))
    .catch(()=>{}),{once:true});
    }
})();

;
/* === bsa-motion.js === */
/* =============================================================================
   BINO SIGNAL — MOTION RUNTIME (bsa)
   -----------------------------------------------------------------------------
   Pure enhancement: no data, no network, no storage. It only adds classes that
   the stylesheet animates, and it removes them afterwards so the DOM stays
   clean. If it fails to load (or the user prefers reduced motion) the interface
   behaves exactly as before.
   ========================================================================== */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduceMotion.matches) return; // keep the UI completely still

  root.classList.add('bsa-js');

  /* ------------------------------------------------------------ helpers */
  const raf = window.requestAnimationFrame.bind(window);
  const isVisible = (el) => !el.classList.contains('hidden') &&
    el.getAttribute('aria-hidden') !== 'true' &&
    el.offsetParent !== null;

  /* ------------------------------------------- 1. page / view change entry */
  const VIEW_SELECTOR = '.page, #workspace > section, .staff-content > section, .bs41-view';

  function playEntry(el) {
    if (!el || el.dataset.bsaBusy === '1') return;
    el.dataset.bsaBusy = '1';
    el.classList.remove('bsa-enter');
    // restart the animation even on rapid switching
    void el.offsetWidth;
    el.classList.add('bsa-enter');
    el.addEventListener('animationend', () => {
      el.classList.remove('bsa-enter');
      delete el.dataset.bsaBusy;
    }, { once: true });
  }

  // Only a hidden -> visible transition should animate. Watching the class
  // attribute alone is not enough: adding our own `.bsa-enter` class also
  // mutates it, which used to restart the animation forever.
  const lastVisible = new WeakMap();

  const viewObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (!(el instanceof HTMLElement)) continue;
      if (!el.matches(VIEW_SELECTOR)) continue;
      const now = isVisible(el);
      const before = lastVisible.get(el) ?? false;
      lastVisible.set(el, now);
      if (now && !before) playEntry(el);
    }
  });

  function watchViews() {
    document.querySelectorAll(VIEW_SELECTOR).forEach((el) => {
      lastVisible.set(el, isVisible(el));
      viewObserver.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    });
  }

  /* -------------------------------------------------- 2. staggered reveal */
  const REVEAL_CONTAINERS = [
    '.stats', '.steps', '.issue-grid', '.bs76-citizen-cards', '.panel-list',
    '.bs41-feed', '.wp53-metrics', '.bs92-tasks', '.staff-board', '.employees-grid',
    '.v39-notification-list', '.my-issues', '.brigade-list'
  ].join(',');

  const revealObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('bsa-in');
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

  function markChildren(container) {
    const children = Array.from(container.children);
    let index = 0;
    for (const child of children) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.classList.contains('bsa-reveal')) { index++; continue; }
      if (child.offsetParent === null) continue;
      child.classList.add('bsa-reveal');
      child.style.setProperty('--bsa-i', String(Math.min(index, 8)));
      revealObserver.observe(child);
      index++;
    }
  }

  function revealAll() {
    document.querySelectorAll(REVEAL_CONTAINERS).forEach((container) => {
      markChildren(container);
      // content injected later (search results, new tasks) also gets the effect
      if (container.dataset.bsaWatch === '1') return;
      container.dataset.bsaWatch = '1';
      const observer = new MutationObserver(() => markChildren(container));
      observer.observe(container, { childList: true });
    });
  }

  /* ------------------------------------------------------ 3. number count-up */
  const NUMBER_TARGETS = '.stat strong, .v86-kpi strong, .dispatch-stat strong, .wp53-metrics article strong';
  const animatedValues = new WeakMap();

  function animateNumber(el) {
    const raw = (el.textContent || '').trim();
    if (!/^\d{1,9}$/.test(raw)) return;
    const target = Number(raw);
    const from = animatedValues.get(el);
    if (from === target) return;
    animatedValues.set(el, target);

    const start = typeof from === 'number' ? from : 0;
    if (start === target) return;

    const duration = 550;
    const started = performance.now();
    el.classList.add('bsa-count');

    const step = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      // easeOutCubic: fast start, soft landing
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(start + (target - start) * eased));
      if (progress < 1) raf(step);
      else el.textContent = String(target);
    };
    raf(step);
  }

  const numberObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (el instanceof HTMLElement && el.matches(NUMBER_TARGETS)) animateNumber(el);
    }
  });

  function watchNumbers() {
    document.querySelectorAll(NUMBER_TARGETS).forEach((el) => {
      numberObserver.observe(el, { childList: true, characterData: true, subtree: true });
      const initial = (el.textContent || '').trim();
      if (/^\d{1,9}$/.test(initial)) animatedValues.set(el, Number(initial));
    });
  }

  /* --------------------------------------------------------------- 4. toast */
  function watchToast() {
    const toast = document.getElementById('toast');
    if (!toast) return;
    const sync = () => {
      const visible = toast.style.display !== 'none' && toast.textContent.trim() !== '';
      toast.classList.toggle('bsa-show', visible);
    };
    new MutationObserver(sync).observe(toast, {
      attributes: true, attributeFilter: ['style', 'class'], childList: true, characterData: true, subtree: true,
    });
    sync();
  }

  /* ------------------------------------------------- 5. comfort: scroll to top */
  function smoothScrollTop() {
    if (window.scrollY < 240) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element
      ? event.target.closest('.navbtn, .sidebar-tab, [data-page], [data-bs76-page]')
      : null;
    if (!target) return;
    // let the SPA swap the view first, then glide to the top
    window.setTimeout(smoothScrollTop, 80);
  }, true);

  /* --------------------------------------- 6. keyboard: skip to main content */
  function addSkipLink() {
    const main = document.getElementById('main') || document.getElementById('workspace');
    if (!main || document.querySelector('.bsa-skip')) return;
    const link = document.createElement('a');
    link.className = 'bsa-skip';
    link.href = '#' + main.id;
    link.textContent = 'Asosiy mazmunga o‘tish';
    link.style.cssText = [
      'position:fixed', 'left:12px', 'top:-60px', 'z-index:9999',
      'padding:10px 16px', 'border-radius:10px', 'background:#111820', 'color:#fff',
      'font:600 13px/1.2 system-ui,sans-serif', 'text-decoration:none',
      'transition:top .18s ease', 'box-shadow:0 8px 24px rgba(0,0,0,.45)',
    ].join(';');
    link.addEventListener('focus', () => { link.style.top = '12px'; });
    link.addEventListener('blur', () => { link.style.top = '-60px'; });
    document.body.insertBefore(link, document.body.firstChild);
  }

  /* ------------------------------------------- 7. keyboard: "/" focuses search */
  function addSearchShortcut() {
    const SEARCH = '.staff-find-row input, input[type="search"], input[name="q"]';
    document.addEventListener('keydown', (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const active = document.activeElement;
      if (active && /^(input|textarea|select)$/i.test(active.tagName)) return;
      if (active && active.isContentEditable) return;
      const field = Array.from(document.querySelectorAll(SEARCH))
        .find((el) => el.offsetParent !== null && !el.disabled && !el.readOnly);
      if (!field) return;
      event.preventDefault();
      field.focus();
      field.select?.();
    });
  }

  /* --------------------------------------------------------------- boot-up */
  function start() {
    watchViews();
    revealAll();
    watchNumbers();
    watchToast();
    addSkipLink();
    addSearchShortcut();

    // SPA re-renders: re-scan containers and numbers a moment later
    let timer = 0;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        revealAll();
        watchNumbers();
      }, 350);
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();

;
/* === bsa-layout.js === */
/* =============================================================================
   BINO SIGNAL — LAYOUT RUNTIME (bsl)
   -----------------------------------------------------------------------------
   • scroll progress bar and back-to-top button
   • "compact" state for the sticky top bar
   • fold/unfold for the staff sidebar (remembered in localStorage)
   • ripple effect on buttons
   No data, no network. Everything degrades to the plain page if it fails.
   ========================================================================== */
(() => {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STAFF = document.body.classList.contains('staff-page');
  const STORE_KEY = 'bino_sidebar_collapsed';

  /* ---------------------------------------------------------- scroll widgets */
  function mountScrollWidgets() {
    const progress = document.createElement('div');
    progress.className = 'bsl-progress';
    progress.setAttribute('aria-hidden', 'true');
    document.body.appendChild(progress);

    const toTop = document.createElement('button');
    toTop.type = 'button';
    toTop.className = 'bsl-top';
    toTop.setAttribute('aria-label', 'Boshiga qaytish');
    toTop.textContent = '↑';
    document.body.appendChild(toTop);

    let scheduled = false;
    const update = () => {
      scheduled = false;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      progress.style.transform = `scaleX(${ratio.toFixed(4)})`;
      progress.classList.toggle('bsl-active', ratio > 0.002);

      const y = window.scrollY;
      document.body.classList.toggle('bsa-scrolled', y > 24);
      toTop.classList.toggle('bsl-show', y > 620);
    };

    window.addEventListener('scroll', () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(update);
    }, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();

    toTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ------------------------------------------------------------- fold button */
  function mountFoldButton() {
    if (!STAFF) return;                     // public site is a top bar now
    const bar = document.querySelector('.staff-topbar');
    const sidebar = document.querySelector('.staff-sidebar');
    if (!bar || !sidebar) return;

    if (localStorage.getItem(STORE_KEY) === '1') {
      document.body.classList.add('bsa-side-collapsed');
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bsl-fold';
    button.title = 'Yon panelni yig‘ish / ochish';
    button.setAttribute('aria-label', 'Yon panelni yig‘ish yoki ochish');
    button.innerHTML = '<span aria-hidden="true">☰</span>';

    const sync = () => {
      const folded = document.body.classList.contains('bsa-side-collapsed');
      button.setAttribute('aria-expanded', String(!folded));
    };

    button.addEventListener('click', () => {
      const folded = document.body.classList.toggle('bsa-side-collapsed');
      try { localStorage.setItem(STORE_KEY, folded ? '1' : '0'); } catch { /* private mode */ }
      sync();
    });

    bar.insertBefore(button, bar.firstChild);
    sync();
  }

  /* ------------------------------------------------------------------- ripple */
  const RIPPLE_SELECTOR = '.btn, .navbtn, .sidebar-tab, .bs41-button, .wp53-btn, .bsl-top, .bsl-fold';

  function mountRipple() {
    if (reduceMotion) return;
    document.addEventListener('pointerdown', (event) => {
      const target = event.target instanceof Element ? event.target.closest(RIPPLE_SELECTOR) : null;
      if (!target || target.disabled) return;
      const rect = target.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 18) return;

      target.classList.add('bsl-rippling');
      const dot = document.createElement('span');
      dot.className = 'bsl-ripple';
      dot.style.left = `${event.clientX - rect.left}px`;
      dot.style.top = `${event.clientY - rect.top}px`;
      target.appendChild(dot);
      dot.addEventListener('animationend', () => {
        dot.remove();
        if (!target.querySelector('.bsl-ripple')) target.classList.remove('bsl-rippling');
      }, { once: true });
    }, { passive: true });
  }

  /* --------------------------------------------------------------- boot-up */
  function start() {
    mountScrollWidgets();
    mountFoldButton();
    mountRipple();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();

;
/* === bsg-gold.js === */
/* =============================================================================
   BINO SIGNAL — "OLTIN SHAHAR" runtime
   -----------------------------------------------------------------------------
   Adds the engraved plate to the hero: a third arch ring, three stars and the
   gold caption line. Purely decorative, aria-hidden, removed on reduced motion.
   ========================================================================== */
(() => {
  'use strict';

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  function mountHeroPlate() {
    const hero = document.querySelector('.hero-right');
    if (!hero || hero.querySelector('.bsg-ring3')) return;

    const ring = document.createElement('i');
    ring.className = 'bsg-ring3';
    ring.setAttribute('aria-hidden', 'true');

    const stars = document.createElement('span');
    stars.className = 'bsg-stars';
    stars.setAttribute('aria-hidden', 'true');
    stars.textContent = '✦ ✦ ✦';

    const caption = document.createElement('span');
    caption.className = 'bsg-cap';
    caption.setAttribute('aria-hidden', 'true');
    caption.textContent = 'Oltin shahar · raqamli nazorat';

    hero.append(ring, stars, caption);
  }

  function start() {
    mountHeroPlate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();

;
/* === premium-black-gold-v101.js === */
/* BINO SIGNAL v101: decorative glints only. The old app and button handlers remain unchanged. */
(() => {
  'use strict';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const targets = '#page-home > .hero, .wp53-hero, .bs41-hero, .staff-intro, .banner, .auth-copy';
  const decorate = (element) => {
    if (element.querySelector(':scope > .pg101-motes')) return;
    const layer = document.createElement('span');
    layer.className = 'pg101-motes';
    layer.setAttribute('aria-hidden', 'true');
    for (let index=0; index<9; index++) {
      const mote = document.createElement('i');
      mote.style.setProperty('--x', `${16 + (index * 29) % 77}%`);
      mote.style.setProperty('--y', `${12 + (index * 19) % 69}%`);
      mote.style.setProperty('--delay', `-${(index * 0.71).toFixed(2)}s`);
      layer.appendChild(mote);
    }
    element.appendChild(layer);
  };
  function init() {
    document.querySelectorAll(targets).forEach(decorate);
    // Admin command center can be rendered after authentication.
    const workspace = document.querySelector('#workspace, .staff-content');
    if (!workspace || !('MutationObserver' in window)) return;
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(targets)) decorate(node);
          node.querySelectorAll(targets).forEach(decorate);
        }
      }
    });
    observer.observe(workspace, {subtree:true,childList:true});
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', init,{once:true});
  else init();
})();

;
/* === liquid-glass-v104.js === */
/* v104 visual-only script. No credentials, API calls, mutation of app logic. */
(() => {
  'use strict';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  function init() {
    if (!document.body.classList.contains('lg104') || motion.matches) return;
    const revealTargets = document.querySelectorAll(
      '#page-home .stat, #page-home .bs76-citizen-card, .staff-intro, .wp53-metrics article, .bs41-metric'
    );
    // Short, one-off decorative entry; no content is hidden while JS is unavailable.
    revealTargets.forEach((element, index) => {
      if (index > 17 || element.classList.contains('lg104-enter')) return;
      element.classList.add('lg104-enter');
      element.style.animationDelay = `${Math.min(index % 5, 4) * 65}ms`;
      element.addEventListener('animationend', () => {
        element.classList.remove('lg104-enter');
        element.style.removeProperty('animation-delay');
      }, {once: true});
    });
    if (!finePointer.matches) return;
    // One throttled pointer highlight, limited to already-visible glass cards.
    let pending = 0;
    let active = null;
    document.addEventListener('pointermove', (event) => {
      const target = event.target instanceof Element ? event.target.closest(
        '.stat, .bs76-citizen-card, .staff-board, .wp53-pane, .v86-card, .dispatch-card, .bs41-card'
      ) : null;
      if (active && active !== target) {
        active.style.removeProperty('--lg104-x');
        active.style.removeProperty('--lg104-y');
      }
      active = target;
      if (!target || pending) return;
      const x = event.clientX, y = event.clientY;
      pending = requestAnimationFrame(() => {
        pending = 0;
        if (!target.isConnected) return;
        const rect = target.getBoundingClientRect();
        target.style.setProperty('--lg104-x', `${Math.max(0, Math.min(100, (x-rect.left)/rect.width*100)).toFixed(0)}%`);
        target.style.setProperty('--lg104-y', `${Math.max(0, Math.min(100, (y-rect.top)/rect.height*100)).toFixed(0)}%`);
      });
    }, {passive: true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();

;
/* === staff-private-photos-v333.js === */

(() => {
  'use strict';

  const selector = 'img[data-bino-private-photo]';
  const photoUrls = new Map();

  function release(img) {
    const url = photoUrls.get(img);

    if (url) {
      URL.revokeObjectURL(url);
      photoUrls.delete(img);
    }
  }

  async function loadPhoto(img) {
    if (img.dataset.binoPhotoStarted === '1') return;

    img.dataset.binoPhotoStarted = '1';

    const issueId = img.dataset.binoPrivatePhoto;

    if (!/^[1-9]\d*$/.test(issueId || '')) return;

    let token;

    try {
      token = sessionStorage.getItem('bino_staff');
    } catch {
      return;
    }

    if (!token) return;

    try {
      const response = await fetch(
        '/api/staff/issues/' + issueId + '/photo',
        {
          method: 'GET',
          headers: {
            'X-Bino-Staff-Token': token
          },
          cache: 'no-store',
          credentials: 'same-origin'
        }
      );

      if (!response.ok) {
        throw new Error('Photo request failed');
      }

      const blob = await response.blob();

      if (blob.type !== 'image/jpeg') {
        throw new Error('Unexpected image type');
      }

      if (!img.isConnected) return;

      if (
        sessionStorage.getItem('bino_staff') !== token
      ) {
        return;
      }

      const url = URL.createObjectURL(blob);

      photoUrls.set(img, url);
      img.src = url;

    } catch {
      if (img.isConnected) {
        img.title = document.documentElement.lang === 'ru' ? 'Не удалось загрузить фото' : 'Rasmni yuklab bo‘lmadi';
      }
    }
  }

  function scan(root) {
    if (!(root instanceof Element)) return;

    if (root.matches(selector)) {
      loadPhoto(root);
    }

    root.querySelectorAll(selector).forEach(loadPhoto);
  }

  function releaseRemoved(root) {
    if (!(root instanceof Element)) return;

    if (root.matches(selector)) {
      release(root);
    }

    root.querySelectorAll(selector).forEach(release);
  }

  function init() {
    if (!document.body) return;

    const observer = new MutationObserver(records => {
      for (const record of records) {
        record.removedNodes.forEach(releaseRemoved);
        record.addedNodes.forEach(scan);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    scan(document.body);

    window.addEventListener('pagehide', () => {
      observer.disconnect();

      for (const url of photoUrls.values()) {
        URL.revokeObjectURL(url);
      }

      photoUrls.clear();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      init,
      { once: true }
    );
  } else {
    init();
  }
})();

;
/* === citizen-verification-v122.js === */
/* v21 Citizen phone verification; no personal number may be arbitrarily changed. */
'use strict';
(() => {
    const input = document.querySelector('#report-form input[name="phone"]');
    const status = document.getElementById('phone-verify-status');
    const verifyForm = document.getElementById('phone-code-form');
    const help = document.getElementById('phone-verify-help');
    const codeInput = document.getElementById('phone-code-input');
    const codeBtn = document.getElementById('phone-code-btn');
    const cabinetBtn = document.getElementById('tg-open-cabinet');
    if (!input || !status || !verifyForm || !codeInput || !codeBtn) return;

    let confirmed = '';
    function T(uz, ru) { return document.documentElement.lang === 'ru' ? ru : uz; }

    async function refresh() {
        try {
            const result = await req('/citizen/phone/status');
            if (result.verified) {
                confirmed = result.phone || '';
                input.value = confirmed;
                input.readOnly = true;
                input.title = T('Telegramda tasdiqlangan raqam', 'Номер подтверждён через Telegram');
                status.textContent = T('✅ PROFIL TASDIQLANDI · Telefon: ', '✅ ПРОФИЛЬ ПОДТВЕРЖДЁН · Телефон: ') + confirmed;
                verifyForm.classList.add('hidden');
                if (help) help.classList.add('hidden');
            } else {
                confirmed = '';
                input.readOnly = false;
                input.removeAttribute('title');
                input.placeholder = '+998 90 123 45 67';
                status.textContent = T(
                    '🔒 Murojaat uchun raqamingizni Telegram bot orqali tasdiqlang.',
                    '🔒 Для обращения подтвердите свой номер через Telegram-бота.'
                );
                verifyForm.classList.remove('hidden');
                if (help) help.classList.remove('hidden');
            }
        } catch (e) {
            status.textContent = T('Telefon tekshiruvida xato: ', 'Ошибка проверки: ') + e.message;
        }
    }

    async function submitCode() {
        const entered = codeInput.value.trim().toUpperCase();
        if (!/^[A-Z0-9]{5}$/.test(entered)) {
            status.textContent = T(
                'Telegram botdan olingan 5 belgili kodni kiriting.',
                'Введите 5-значный код из Telegram-бота.'
            );
            codeInput.focus();
            return;
        }
        codeBtn.disabled = true;
        status.textContent = T('Tekshirilmoqda…', 'Проверяем…');
        try {
            await req('/citizen/phone/confirm', {
                method: 'POST',
                body: JSON.stringify({ code: entered })
            });
            codeInput.value = '';
            await refresh();
            window.dispatchEvent(new Event('bino:citizen-changed'));
        } catch (err) {
            status.textContent = err.message;
        } finally {
            codeBtn.disabled = false;
        }
    }

    codeBtn.addEventListener('click', submitCode);
    codeInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitCode();
        }
    });
    cabinetBtn?.addEventListener('click', () => {
        document.querySelector('.navbtn[data-page="track"]')?.click();
    });
    document.getElementById('report-form')?.addEventListener('reset', () => {
        if (confirmed) {
            setTimeout(() => {
                input.value = confirmed;
                input.readOnly = true;
            }, 0);
        }
    });

    req('/meta').then(data => {
        const username = data.login_bot_username || data.bot_username || '';
        if (!/^[a-zA-Z0-9_]{5,32}$/.test(username)) return;
        document.querySelectorAll('[data-bino-login-bot]').forEach(a => {
            a.href = 'https://t.me/' + username;
        });
    }).catch(() => {});

    window.addEventListener('bino:citizen-changed', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refresh();
    });

    refresh();
})();

;
/* === ui-upgrade-v154.js === */
/* BINO SIGNAL V154 — Fixed Dark Theme */
(function () {
  try {
    localStorage.removeItem("bino_v154_theme");
  } catch (e) {}
  document.documentElement.removeAttribute("data-v154-theme");
  document.documentElement.dataset.theme = "dark";
})();
