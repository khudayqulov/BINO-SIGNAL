/* BINO SIGNAL map/GPS addon v43 — no fake address or location results. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const B = window.BinoGeo;
    const ROOT = '/api/bs-map';
    const CENTER = [41.568824, 64.202665]; // approximate city center, NOT an administrative boundary
    const COPY = {
        uz: {
            pilot:'Zarafshon shahri • Pilot loyiha',title:'Joylashuvni aniq tanlang',subtitle:'GPS, binolar va murojaatlar — bitta interaktiv xaritada.',
            choose:'📍 Manzil tanlash',issues:'🛠 Murojaatlar',gps:'◎ GPS',buildings:'▣ Binolar',address:'Manzil tanlash',
            clickBuilding:'Binoni yoki xaritadagi nuqtani bosing. Nomaʼlum manzilni qoʻlda yozish mumkin.',
            searchLabel:'Manzil bo‘yicha qidirish',searchBtn:'Qidir',addressLabel:'Tasdiqlanadigan manzil',
            precision:'GPS aniqligi',selected:'Tanlangan nuqta',confirm:'✓ Manzilni tasdiqlash',
            integration:'Tasdiqlanganda sayt formasiga maʼlumot uzatish hodisasi yaratiladi.',
            reportTitle:'Murojaatlar xaritasi',publicOnly:'Xaritada faqat ommaga ruxsat berilgan maʼlumotlar ko‘rsatiladi.',
            status:'Holati bo‘yicha',all:'Hammasi',new:'Yangi',progress:'Jarayonda',resolved:'Hal qilingan',
            priority:'Yuqori ustuvorlik (10+ tasdiq)',prioritySmall:'10+ tasdiq',refresh:'↻ Yangilash',
            foot:'GPS aniqligi qurilma va sharoitga bog‘liq. Yakuniy manzilni o‘zingiz tasdiqlang.'
        },
        ru: {
            pilot:'Город Зарафшан • Пилотный проект',title:'Выберите точное местоположение',subtitle:'GPS, здания и обращения на одной интерактивной карте.',
            choose:'📍 Выбор адреса',issues:'🛠 Обращения',gps:'◎ GPS',buildings:'▣ Здания',address:'Выбор адреса',
            clickBuilding:'Нажмите на здание или точку на карте. Адрес можно ввести вручную.',
            searchLabel:'Поиск адреса',searchBtn:'Найти',addressLabel:'Подтверждаемый адрес',
            precision:'Точность GPS',selected:'Выбранная точка',confirm:'✓ Подтвердить адрес',
            integration:'После подтверждения событие передаёт данные в форму сайта.',
            reportTitle:'Карта обращений',publicOnly:'На карте видны только разрешённые для публикации сведения.',
            status:'По статусу',all:'Все',new:'Новые',progress:'В работе',resolved:'Решены',
            priority:'Высокий приоритет (10+ подтверждений)',prioritySmall:'10+ подтверждений',refresh:'↻ Обновить',
            foot:'Точность GPS зависит от устройства и условий. Подтвердите адрес вручную.'
        }
    };
    const state = {
        map: null, boundary: null, boundaryLayer: null, buildingLayer: null, pickedMarker: null,
        gpsCircle: null, gpsMarker: null, watchId: null, gpsDeadline: null, bestFix: null,
        selection: null, issues: [], issueLayer: null, issueMarkers: new Map(), mode: 'select',
        lang: localStorage.getItem('bs-lang') === 'ru' ? 'ru' : 'uz',
        theme: localStorage.getItem('bs-theme') === 'light' ? 'light' : 'dark',
        addressRequest: 0
    };
    const phrases = {
        uz: { loading:'Yuklanmoqda…', boundaryReady:'✓ Zarafshon chegarasi yuklandi', boundaryFail:'⚠ Aniq shahar chegarasi mavjud emas — joylashuvni tekshirib tasdiqlang',
            outside:'Tanlangan nuqta Zarafshon shahar chegarasidan tashqarida.',
            inside:'✓ Nuqta shahar chegarasida', unknown:'Chegara tekshirilmadi. Manzilni ehtiyotkorlik bilan tasdiqlang.',
            tap:'Xaritadagi nuqtani yoki binoni bosing.', needAddress:'Manzil yozing yoki bino tanlang.',
            chosen:'Manzil tanlandi. Endi uni tasdiqlang.', saved:'✓ Tanlangan manzil saytdagi formaga uzatildi.',
            noGPS:'GPS ushbu qurilmada ishlamaydi.', https:'GPS ishlashi uchun HTTPS yoki localhost kerak.',
            gpsStart:'GPS aniqlanmoqda…', gpsStopped:'GPS kuzatuvi to‘xtatildi.',
            gpsDenied:'Joylashuvga ruxsat berilmadi. Xaritadan qo‘lda tanlang.', gpsTimeout:'GPS javob bermadi. Xaritadan qo‘lda tanlang.',
            gpsError:'GPSda xatolik. Nuqtani qo‘lda tanlashingiz mumkin.', gpsWeak:'GPS taxminiy. Xaritadan aniq binoni tekshiring.',
            noBuildings:'Bu hududda xaritada belgilangan bino topilmadi. Nuqtani qo‘lda tanlang.',
            zoom:'Binolarni yuklash uchun xaritani 17+ darajagacha yaqinlashtiring.',
            buildingErr:'Bino maʼlumotlari yuklanmadi. Xaritadan nuqta tanlash mumkin.',
            searchNone:'Qidiruv natijasi yo‘q. Xarita yoki qo‘lda manzildan foydalaning.',
            searchErr:'Qidiruv xizmati ishlamayapti. Xaritadan tanlang yoki manzilni yozing.',
            issueErr:'Murojaat maʼlumotlari hali ulanmagan yoki servis ishlamayapti.',
            issues:'ta murojaat', confirmations:'tasdiq'
        },
        ru: { loading:'Загрузка…', boundaryReady:'✓ Граница Зарафшана загружена', boundaryFail:'⚠ Нет точной границы города — проверьте расположение вручную',
            outside:'Точка находится за пределами Зарафшана.',
            inside:'✓ Точка внутри городской границы', unknown:'Граница не проверена. Убедитесь в правильности адреса.',
            tap:'Нажмите на карту или здание.', needAddress:'Введите адрес или выберите здание.',
            chosen:'Место выбрано. Подтвердите адрес.', saved:'✓ Адрес передан в форму сайта.',
            noGPS:'GPS недоступен на этом устройстве.', https:'Для GPS требуется HTTPS или localhost.',
            gpsStart:'Определение GPS…', gpsStopped:'Отслеживание GPS остановлено.',
            gpsDenied:'Нет разрешения на геолокацию. Выберите место на карте.', gpsTimeout:'GPS не ответил. Выберите место на карте.',
            gpsError:'Ошибка GPS. Можно выбрать место вручную.', gpsWeak:'GPS неточен. Проверьте здание на карте.',
            noBuildings:'Здания не найдены. Можно выбрать точку вручную.',
            zoom:'Для загрузки зданий увеличьте масштаб до 17 или выше.',
            buildingErr:'Не удалось загрузить здания. Выберите точку на карте.',
            searchNone:'Адрес не найден. Введите его вручную или выберите место на карте.',
            searchErr:'Поиск недоступен. Используйте карту или ручной ввод.',
            issueErr:'Данные обращений не подключены или сервис недоступен.',
            issues:'обращений', confirmations:'подтверждений'
        }
    };
    function t(key) { return phrases[state.lang][key] || key; }
    function say(message, level='') { $('boundaryWarn').textContent = message; $('boundaryWarn').className = 'notice ' + level; }
    function hint(message) { $('mapHint').textContent = message; }
    function setBusy(node, active) { node.disabled = !!active; }

    async function json(url, timeout=16000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const response = await fetch(url, { signal: controller.signal, credentials:'same-origin' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return await response.json();
        } finally { clearTimeout(timer); }
    }

    // Security: always use our server as the single API entry point.
    // Do not bypass server-side rate limits or disclose GPS via third-party
    // browser fallbacks when a backend returns an error.
    async function fetchGeo(name, params={}) {
        const encoded = new URLSearchParams(params);
        return json(ROOT + '/' + name + (encoded.toString() ? '?' + encoded : ''), 24000);
    }

    function inCity(lat, lon) {
        return state.boundary ? B.inGeoJSON([lon, lat], state.boundary) : null;
    }
    function showBoundary() {
        const status = state.selection && inCity(state.selection.lat, state.selection.lon);
        if (status === false) say(t('outside'), 'error');
        else if (status === true) say(t('inside'), 'success');
        else say(t('unknown'));
        $('confirm').disabled = !state.selection || status === false || !$('address').value.trim();
    }
    async function loadBoundary() {
        const cached = readCache('boundary', 7 * 864e5);
        if (cached && polygon(cached)) setBoundary(cached);
        try {
            const result = await fetchGeo('boundary', {});
            const data = result.geojson || result;
            if (!polygon(data)) throw new Error('No polygon');
            setBoundary(data); writeCache('boundary', data);
        } catch (err) {
            if (!state.boundary) {
                // An official GeoJSON can be placed here by the project owner.
                try {
                    const local = await json('data/zarafshon_boundary.geojson', 5000);
                    if (polygon(local)) setBoundary(local);
                } catch (_) { /* missing boundary is explicitly shown */ }
            }
            if (!state.boundary) $('boundaryFlag').textContent = t('boundaryFail');
        }
        showBoundary();
    }
    function polygon(data) {
        if (!data) return false;
        if (data.type === 'Feature') return polygon(data.geometry);
        if (data.type === 'FeatureCollection') return data.features.some(polygon);
        return (data.type === 'Polygon' || data.type === 'MultiPolygon') && Array.isArray(data.coordinates);
    }
    function setBoundary(data) {
        state.boundary = data;
        if (state.boundaryLayer) state.map.removeLayer(state.boundaryLayer);
        state.boundaryLayer = L.geoJSON(data, { interactive:false, style:{ color:'#d5a64b', weight:2, dashArray:'7 5', fillOpacity:.035 } }).addTo(state.map);
        $('boundaryFlag').textContent = t('boundaryReady');
        showBoundary();
    }
    function cacheKey(key) { return 'bs-map-v43-' + key; }
    function writeCache(key, value) {
        try { localStorage.setItem(cacheKey(key), JSON.stringify({ at:Date.now(), value })); } catch (_) { /* storage may be disabled */ }
    }
    function readCache(key, ttl) {
        try {
            const item = JSON.parse(localStorage.getItem(cacheKey(key)) || 'null');
            return item && Date.now() - item.at < ttl ? item.value : null;
        } catch (_) { return null; }
    }

    async function selectPoint(lat, lon, suggestedAddress='', source='map') {
        if (!B.validPoint({lat, lon})) return;
        const repeatGPS = source === 'gps' && state.selection?.source === 'gps';
        if (source !== 'gps' && state.watchId !== null) gpsStop(false);
        const request = ++state.addressRequest;
        state.selection = {lat:Number(lat), lon:Number(lon), source};
        if (!state.pickedMarker) {
            state.pickedMarker = L.marker([lat,lon], { draggable:true, title:'Tanlangan manzil' }).addTo(state.map);
            state.pickedMarker.on('dragend', () => {
                const p = state.pickedMarker.getLatLng(); selectPoint(p.lat, p.lng, '', 'marker');
            });
        } else state.pickedMarker.setLatLng([lat,lon]);
        $('picked').textContent = Number(lat).toFixed(5) + ', ' + Number(lon).toFixed(5);
        $('coords').textContent = $('picked').textContent;
        $('result').textContent = '';
        if (repeatGPS) { showBoundary(); return; }
        if (suggestedAddress) $('address').value = suggestedAddress;
        else {
            $('address').value = '';
            try {
                const result = await fetchGeo('reverse', {lat,lon});
                if (request === state.addressRequest && (result.label || result.address)) $('address').value = String(result.label || result.address).slice(0,260);
            } catch (_) { /* user can enter address manually */ }
        }
        if (request === state.addressRequest) { showBoundary(); hint(t('chosen')); }
    }

    function gpsStop(announce=true) {
        if (state.watchId !== null) navigator.geolocation.clearWatch(state.watchId);
        if (state.gpsDeadline) clearTimeout(state.gpsDeadline);
        state.watchId = null; state.gpsDeadline = null;
        $('stopGPS').disabled = true; $('gps').disabled = false;
        if (announce) hint(t('gpsStopped'));
    }
    function gpsStart() {
        if (!navigator.geolocation) { hint(t('noGPS')); return; }
        if (!window.isSecureContext) { hint(t('https')); return; }
        gpsStop(false);
        state.bestFix = null;
        hint(t('gpsStart'));
        $('gps').disabled = true; $('stopGPS').disabled = false;
        state.watchId = navigator.geolocation.watchPosition(position => {
            const fix = {lat:position.coords.latitude, lon:position.coords.longitude,
                accuracy:position.coords.accuracy, timestamp:position.timestamp};
            if (!B.validPoint(fix) || !B.betterFix(fix, state.bestFix)) return;
            // Do not silently move an already hand-picked address outside the pilot.
            if (inCity(fix.lat, fix.lon) === false) { hint(t('outside')); return; }
            state.bestFix = fix;
            $('accuracy').textContent = '±' + Math.round(fix.accuracy) + ' m';
            if (!state.gpsMarker) {
                state.gpsMarker = L.circleMarker([fix.lat,fix.lon], {radius:7, weight:2, color:'#fff', fillColor:'#2d91ef', fillOpacity:1}).addTo(state.map);
                state.gpsCircle = L.circle([fix.lat,fix.lon], {radius:fix.accuracy, color:'#3897f1', weight:1, fillOpacity:.12}).addTo(state.map);
            } else {
                state.gpsMarker.setLatLng([fix.lat,fix.lon]);
                state.gpsCircle.setLatLng([fix.lat,fix.lon]).setRadius(fix.accuracy);
            }
            if (!state.selection || state.selection.source === 'gps') selectPoint(fix.lat,fix.lon,'','gps');
            state.map.setView([fix.lat,fix.lon], Math.max(state.map.getZoom(),17));
            hint(fix.accuracy > 80 ? t('gpsWeak') : t('chosen'));
        }, error => {
            hint(error.code === 1 ? t('gpsDenied') : error.code === 3 ? t('gpsTimeout') : t('gpsError'));
            gpsStop(false);
        }, {enableHighAccuracy:true, timeout:16000, maximumAge:0});
        state.gpsDeadline = setTimeout(() => gpsStop(false), 40000);
    }

    async function loadBuildings() {
        if (state.map.getZoom() < 17) { hint(t('zoom')); return; }
        const b = state.map.getBounds();
        const s = b.getSouth(),w = b.getWest(),n = b.getNorth(),e = b.getEast();
        const cacheId = [s,w,n,e].map(n => Math.round(n*1000)/1000).join(':');
        let data = readCache('buildings:' + cacheId, 600000);
        setBusy($('loadBuildings'), true); hint(t('loading'));
        try {
            if (!data) {
                const query = new URLSearchParams({south:s,west:w,north:n,east:e});
                data = await json(ROOT + '/buildings?' + query.toString(), 30000);
                writeCache('buildings:' + cacheId, data);
            }
            const features = Array.isArray(data.features) ? data.features : [];
            if (state.buildingLayer) state.map.removeLayer(state.buildingLayer);
            state.buildingLayer = L.geoJSON({type:'FeatureCollection',features}, {
                style:{color:'#d4a44d',weight:1.5,fillColor:'#ecc56e',fillOpacity:.2},
                onEachFeature(feature, layer) {
                    layer.on('click', event => {
                        L.DomEvent.stopPropagation(event.originalEvent);
                        const tags = feature.properties || {};
                        const name = [tags['addr:street'],tags['addr:housenumber']].filter(Boolean).join(', ') ||
                            [tags['addr:place'],tags['addr:housenumber']].filter(Boolean).join(', ');
                        const point = event.latlng;
                        selectPoint(point.lat,point.lng,name,'building');
                    });
                }
            }).addTo(state.map);
            hint(features.length ? features.length + ' ta bino tanlash mumkin.' : t('noBuildings'));
        } catch (_) { hint(t('buildingErr')); }
        finally { setBusy($('loadBuildings'), false); }
    }
    async function searchAddress(event) {
        event.preventDefault();
        const query = $('search').value.trim();
        if (query.length < 3) { hint(t('needAddress')); return; }
        $('searchResults').replaceChildren();
        const submit = $('searchForm').querySelector('button'); setBusy(submit,true);
        try {
            const data = await fetchGeo('search', {q:query});
            const rows = Array.isArray(data.results) ? data.results.slice(0,6) : [];
            if (!rows.length) hint(t('searchNone'));
            rows.forEach(row => {
                const point = {lat:row.lat, lon:row.lon ?? row.lng};
                if (!B.validPoint(point)) return;
                const btn = document.createElement('button'); btn.type='button';
                btn.textContent = String(row.label || row.name || query).slice(0,140);
                btn.addEventListener('click', () => {
                    state.map.setView([point.lat,point.lon],17);
                    selectPoint(point.lat,point.lon,row.label || row.name,'search');
                    $('searchResults').replaceChildren();
                });
                $('searchResults').appendChild(btn);
            });
        } catch (_) { hint(t('searchErr')); }
        finally { setBusy(submit,false); }
    }

    function issueIcon(issue) {
        const css = issue.priority ? 'priority' : issue.status;
        return L.divIcon({className:'',html:'<div class="map-pin '+css+'"></div>',iconSize:[19,19],iconAnchor:[9,9]});
    }
    function issuePopup(issue) {
        const node=document.createElement('div');
        const strong=document.createElement('strong'); strong.textContent=issue.category;
        const p=document.createElement('p'); p.textContent=issue.publicAddress || issue.lat.toFixed(5)+', '+issue.lon.toFixed(5);
        const small=document.createElement('small');
        small.textContent=COPY[state.lang][issue.status] + ' · ' + issue.confirmations + ' ' + t('confirmations') + (issue.priority ? ' ⚠' : '');
        node.append(strong,p,small);
        return node;
    }
    function renderIssues() {
        if (state.issueLayer) state.issueLayer.clearLayers();
        state.issueMarkers.clear(); $('issueList').replaceChildren();
        const filter=$('filter').value;
        const shown=state.issues.filter(x => filter==='all' || (filter==='priority' ? x.priority : x.status===filter));
        $('issuesCount').textContent=shown.length+' '+t('issues');
        shown.slice(0,500).forEach((issue,i)=>{
            const marker=L.marker([issue.lat,issue.lon],{icon:issueIcon(issue)})
                .bindPopup(() => issuePopup(issue));
            state.issueLayer.addLayer(marker); state.issueMarkers.set(issue.id+'-'+i,marker);
        });
        shown.slice(0,100).forEach((issue,i)=>{
            const btn=document.createElement('button'); btn.type='button'; btn.className='issue-item';
            const title=document.createElement('b'); title.textContent=issue.category;
            const note=document.createElement('small');
            note.textContent=issue.publicAddress || '№ '+(issue.id || (i+1));
            btn.append(title,note);
            btn.addEventListener('click',()=>{
                state.map.setView([issue.lat,issue.lon],17);
                state.issueMarkers.get(issue.id+'-'+i)?.openPopup();
            });
            $('issueList').appendChild(btn);
        });
    }
    async function loadIssues() {
        $('issuesCount').textContent=t('loading');
        try {
            const data=await fetchGeo('issues',{});
            const rows=Array.isArray(data) ? data : data.issues;
            if (!Array.isArray(rows)) throw new Error('Unknown format');
            state.issues=rows.slice(0,5000).map(B.normalizeIssue).filter(Boolean);
            renderIssues();
        } catch (_) {
            state.issues=[]; renderIssues(); $('issuesCount').textContent=t('issueErr');
        }
    }
    function switchMode(next) {
        state.mode=next;
        $('selectPanel').hidden=next!=='select'; $('issuesPanel').hidden=next!=='issues';
        $('mode-select').setAttribute('aria-pressed',String(next==='select'));
        $('mode-issues').setAttribute('aria-pressed',String(next==='issues'));
        if (state.issueLayer) state.map[ next==='issues'?'addLayer':'removeLayer' ](state.issueLayer);
        if (next==='issues') loadIssues();
        state.map.invalidateSize({pan:false});
    }
    function confirmPoint() {
        const selected=state.selection;
        if (!selected) return;
        if (inCity(selected.lat,selected.lon)===false) {say(t('outside'),'error');return;}
        const address=$('address').value.trim(); if (!address) {say(t('needAddress'),'error');return;}
        const payload={selectedAt:Date.now(),lat:selected.lat,lon:selected.lon,address,source:selected.source,
            gpsAccuracyM:selected.source==='gps' ? (state.bestFix?.accuracy ?? null) : null,
            cityBoundaryVerified:inCity(selected.lat,selected.lon)===true,
            buildingSelected:selected.source==='building'};
        window.BinoSignalLastLocation=Object.freeze(payload);
        try { sessionStorage.setItem('binosignal:locationselected:v43',JSON.stringify(payload)); } catch (_) { /* privacy mode */ }
        window.dispatchEvent(new CustomEvent('binosignal:locationselected',{detail:payload}));
        const returnPath = new URLSearchParams(location.search).get('return');
        if (returnPath) {
            try {
                const target = new URL(returnPath, location.origin);
                if (target.origin === location.origin && target.pathname.startsWith('/')) {
                    location.assign(target.pathname + target.search + target.hash);
                    return;
                }
            } catch (_) { /* stay on map */ }
        }
        $('result').textContent=t('saved');
    }
    function translate() {
        document.documentElement.lang=state.lang;
        document.querySelectorAll('[data-i18n]').forEach(el=>{el.textContent=COPY[state.lang][el.dataset.i18n]||el.textContent;});
        $('lang').textContent=state.lang==='uz'?'RU':'UZ';
        if (state.boundary) $('boundaryFlag').textContent=t('boundaryReady');
        else $('boundaryFlag').textContent=t('boundaryFail');
        showBoundary();
        if (state.mode==='issues') renderIssues();
    }
    function init() {
        if (!window.L || !B) { $('map').hidden=true; $('mapFallback').hidden=false;return; }
        document.documentElement.dataset.theme=state.theme;
        state.map=L.map('map',{zoomControl:true,scrollWheelZoom:false}).setView(CENTER,14);
        // Authenticated portal may link to exact coordinates. They are not published to the public issue feed.
        const focusText = new URLSearchParams(location.search).get('point');
        if (focusText) {
            const parts = focusText.split(',');
            const lat=Number(parts[0]),lon=Number(parts[1]);
            if (parts.length===2 && B.validPoint({lat,lon}) &&
                B.distanceMeters({lat,lon},{lat:CENTER[0],lon:CENTER[1]}) < 27000) {
                state.map.setView([lat,lon],17);
                L.circleMarker([lat,lon],{radius:8,color:'#fff1b9',weight:3,fillColor:'#c28d3d',fillOpacity:.9})
                    .addTo(state.map).bindPopup('Tanlangan murojaat manzili').openPopup();
            }
        }
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
            attribution:'© OpenStreetMap contributors',maxZoom:19,maxNativeZoom:19
        }).addTo(state.map);
        state.issueLayer=L.layerGroup();
        state.map.on('click',e=>{if (state.mode==='select') selectPoint(e.latlng.lat,e.latlng.lng,'','map');});
        state.map.on('mousemove',e=>{$('coords').textContent=e.latlng.lat.toFixed(5)+', '+e.latlng.lng.toFixed(5);});
        state.map.on('mouseout',()=>{if(state.selection)$('coords').textContent=$('picked').textContent;});
        if (window.ResizeObserver) new ResizeObserver(()=>state.map.invalidateSize({pan:false})).observe($('map'));
        $('gps').addEventListener('click',gpsStart);
        $('stopGPS').addEventListener('click',()=>gpsStop());
        $('loadBuildings').addEventListener('click',loadBuildings);
        $('searchForm').addEventListener('submit',searchAddress);
        $('address').addEventListener('input',showBoundary);
        $('confirm').addEventListener('click',confirmPoint);
        $('filter').addEventListener('change',renderIssues);
        $('mode-select').addEventListener('click',()=>switchMode('select'));
        $('mode-issues').addEventListener('click',()=>switchMode('issues'));
        $('refreshIssues').addEventListener('click',loadIssues);
        $('lang').addEventListener('click',()=>{state.lang=state.lang==='uz'?'ru':'uz';localStorage.setItem('bs-lang',state.lang);translate();});
        $('theme').addEventListener('click',()=>{state.theme=state.theme==='dark'?'light':'dark';localStorage.setItem('bs-theme',state.theme);document.documentElement.dataset.theme=state.theme;});
        document.addEventListener('visibilitychange',()=>{if(document.hidden)gpsStop(false);});
        window.addEventListener('pagehide',()=>gpsStop(false));
        $('boundaryFlag').textContent=t('loading');
        translate(); loadBoundary();
    }
    // Leaflet and these modules are loaded with `defer`, preserving evaluation order.
    init();
})();
