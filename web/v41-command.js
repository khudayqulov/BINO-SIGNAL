/* BINO SIGNAL v41: administrator-only Command Center + Zarafshon city issue map.
   Security: no credentials in DOM; textContent for all user-provided content;
   server enforces admin permission on every endpoint. */
'use strict';
(() => {
    const E = id => document.getElementById(id);
    if (!E('admin-command-workspace')) return;
    const tr = (uz, ru) => document.documentElement.lang === 'ru' ? ru : uz;
    const closed = new Set(['RESOLVED', 'REJECTED']);
    const statuses = {
        NEW: ['Yangi', 'Новое'], REVIEWING: ['Ko‘rib chiqilmoqda', 'Рассматривается'],
        FORWARDED: ['Biriktirilgan', 'Назначено'], IN_PROGRESS: ['Jarayonda', 'В работе'],
        PENDING_REVIEW: ['Tekshiruvda', 'На проверке'], RESOLVED: ['Hal qilingan', 'Решено'],
        REJECTED: ['Rad etilgan', 'Отклонено']
    };
    const lang = (pairs, fallback) => pairs ? tr(...pairs) : fallback;
    const stat = key => lang(statuses[key], key);
    let commandCache = null, mapCache = null, mapInstance = null, mapLayer = null;
    let markers = new Map(), mapLoading = null, overviewLoading = false, activeMode = '';
    let selectedMapIssue = null, liveInterval = null;
    const currentAdmin = () => S.staff?.role === 'admin' && Boolean(S.token);
    const text = (tag, className, value) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (value !== undefined) node.textContent = String(value);
        return node;
    };
    const fmtDate = value => {
        if (!value) return '—';
        const date = new Date(value);
        if (Number.isNaN(date.valueOf())) return '—';
        return date.toLocaleDateString(document.documentElement.lang === 'ru' ? 'ru-RU' : 'uz-UZ',
            { day: '2-digit', month: 'short', year: 'numeric' });
    };
    const ageHours = value => {
        const stamp = new Date(value).valueOf();
        return Number.isFinite(stamp) ? (Date.now() - stamp) / 3600000 : 0;
    };
    function allowOnlyAdmin() { return currentAdmin(); }
    function go(mode) {
        if (!allowOnlyAdmin() || !window.binoDirectoryMode) return;
        if (mode === 'map') mode = 'citymap';
        if (mode === 'tasks') {
            S.workerTab = 'current'; S.quick = 'all';
            E('staff-search').value = '';
            E('staff-status-filter').value = 'all'; E('staff-priority-filter').value = 'all';
        }
        window.binoDirectoryMode(mode);
        activeMode = mode;
        if (mode === 'command') refreshCommand();
        if (mode === 'citymap') refreshMap();
        if (mode === 'tasks') updateStaffFilters();
        if (mode === 'employees') E('admin-employees-tab').click();
        if (mode === 'review') E('directory-approval-tab').click();
        if (mode === 'dispatch') E('dispatch-tab').click();
        if (mode === 'analytics') E('admin-analytics-tab').click();
        if (mode === 'create') E('staff-add-tab').click();
        window.scrollTo({ top: 0, behavior: 'auto' });
    }
    async function openIssue(id) {
        if (!allowOnlyAdmin()) return;
        const numericId = Number(id);
        if (!Number.isSafeInteger(numericId) || numericId < 1) return;
        let issue = S.staffIssues.find(i => i.id === numericId);
        if (!issue) {
            try {
                issue = await req('/staff/admin/issues/' + numericId, { staff: true });
                if (!allowOnlyAdmin()) return;
                S.staffIssues.unshift(issue);
            } catch (error) { if (typeof toast === 'function') toast(error.message); return; }
        }
        go('tasks');
        S.workerTab = closed.has(issue.status) ? 'history' : 'current';
        updateWorkerTabUI(); updateStaffFilters();
        if (S.staffIssues.some(i => i.id === numericId)) selectStaffIssue(numericId);
        E('staff-detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    function renderCommand(data) {
        const counts = data.status || {};
        const cards = [
            [tr('Jami murojaatlar', 'Всего обращений'), data.total, tr('Barcha davr', 'За всё время')],
            [tr('Jarayonda', 'В работе'), counts.IN_PROGRESS || 0, tr('Faol ijro', 'Текущие работы')],
            [tr('Tekshiruvda', 'На проверке'), data.pending_review || 0, tr('Hisobot tasdig‘i', 'Проверка отчёта')],
            [tr('Hal qilingan', 'Решено'), counts.RESOLVED || 0, tr('Yakunlangan', 'Выполнено')]
        ];
        const wrap = E('command-metrics'); wrap.replaceChildren();
        for (const [label, value, subtitle] of cards) {
            const el = text('div', 'command-metric');
            el.append(text('span', '', label), text('strong', '', Number(value).toLocaleString()), text('small', '', subtitle));
            wrap.append(el);
        }
        const attention = E('command-attention-list'); attention.replaceChildren();
        const n = Number(data.unassigned || 0) + Number(data.pending_review || 0) + Number(data.over_48h || 0);
        E('command-alert-count').textContent = String(n);
        if (!(data.attention || []).length) attention.append(text('p', 'command-empty',
            tr('Hozircha alohida nazorat talab qiladigan murojaatlar yo‘q.', 'Нет обращений, требующих особого внимания.')));
        for (const item of (data.attention || [])) {
            const badge = item.status === 'PENDING_REVIEW' ? tr('Tekshiruv', 'Проверка') :
                item.unassigned ? tr('Ijrochi yo‘q', 'Без исполнителя') : tr('48+ soat', '48+ часов');
            const button = text('button', 'command-attention-item'); button.type = 'button';
            const dot = text('i', 'command-issue-dot'); dot.dataset.status = item.status;
            const desc = text('span', 'command-issue-copy');
            desc.append(text('b', '', item.title), text('small', '', `${item.code} · ${badge} · ${item.address || ''}`));
            button.append(dot, desc, text('span', 'command-issue-arrow', '→'));
            button.addEventListener('click', () => openIssue(item.id)); attention.append(button);
        }
        const recent = E('command-recent-list'); recent.replaceChildren();
        if (!(data.recent || []).length) recent.append(text('p', 'command-empty',
            tr('Murojaatlar hali mavjud emas.', 'Пока нет обращений.')));
        for (const item of (data.recent || [])) {
            const button = text('button', 'command-recent-item'); button.type = 'button';
            const dot = text('i', 'command-issue-dot'); dot.dataset.status = item.status;
            const desc = text('span', 'command-issue-copy');
            desc.append(text('b', '', item.title), text('small', '', `${item.code} · ${stat(item.status)} · ${fmtDate(item.created_at)}`));
            button.append(dot, desc, text('span', 'command-issue-arrow', '→'));
            button.addEventListener('click', () => openIssue(item.id)); recent.append(button);
        }
        E('command-updated').textContent = tr('Yangilandi: ', 'Обновлено: ') +
            new Date(data.generated_at).toLocaleTimeString(document.documentElement.lang === 'ru' ? 'ru-RU' : 'uz-UZ',
                { hour: '2-digit', minute: '2-digit' }) +
            ` · ${tr('Ijrochi biriktirilmagan', 'Без исполнителя')}: ${data.unassigned} · 48h+: ${data.over_48h}`;
    }
    async function refreshCommand() {
        if (!allowOnlyAdmin() || E('admin-command-workspace').classList.contains('hidden') || overviewLoading) return;
        overviewLoading = true;
        E('command-refresh').disabled = true;
        try {
            commandCache = await req('/staff/admin/command', { staff: true });
            if (allowOnlyAdmin()) renderCommand(commandCache);
        } catch (error) { E('command-updated').textContent = error.message || 'Ma’lumotlar yuklanmadi'; }
        finally { overviewLoading = false; E('command-refresh').disabled = false; }
    }
    function mapColor(status) {
        if (status === 'RESOLVED') return '#51c790';
        if (status === 'REJECTED') return '#e66d75';
        if (status === 'IN_PROGRESS') return '#edbb50';
        if (status === 'PENDING_REVIEW') return '#a1c3ec';
        return '#eac98d';
    }
    function mapMatches(row) {
        const status = E('command-map-status').value;
        const category = E('command-map-category').value;
        const q = E('command-map-search').value.trim().toLocaleLowerCase();
        return (status === 'all' || (status === 'active' && !closed.has(row.status)) || row.status === status)
            && (category === 'all' || category === row.category)
            && (!q || [row.title, row.code, row.address, row.category].some(v => String(v || '').toLocaleLowerCase().includes(q)));
    }
    function listMap(data) {
        if (!mapCache || !allowOnlyAdmin()) return;
        const rows = mapCache.items.filter(mapMatches);
        E('command-map-count').textContent = tr(`${rows.length} ta nuqta`, `${rows.length} точек`);
        E('command-map-nav-count').textContent = String(mapCache.total);
        E('command-map-list-count').textContent = String(rows.length);
        E('command-map-note').textContent = mapCache.truncated
            ? tr(`Faqat oxirgi ${mapCache.shown} ta koordinatali murojaat ko‘rsatilmoqda (jami ${mapCache.total}).`,
                `Показаны последние ${mapCache.shown} обращений с координатами из ${mapCache.total}.`)
            : tr('Zarafshon hududidagi koordinatasi mavjud murojaatlar.', 'Обращения с координатами в границах Зарафшана.');
        const list = E('command-map-results'); list.replaceChildren();
        if (!rows.length) list.append(text('p', 'command-empty', tr('Filtr bo‘yicha murojaat topilmadi.', 'По выбранному фильтру ничего не найдено.')));
        for (const item of rows.slice(0, 45)) {
            const button = text('button', 'command-map-item'); button.type = 'button';
            button.dataset.issueId = String(item.id);
            button.classList.toggle('is-selected', selectedMapIssue === item.id);
            const lines = text('span', '');
            lines.append(text('b', '', item.title), text('small', '', `${item.code} · ${item.address || 'Zarafshon'}`));
            const status = text('em', '', stat(item.status)); status.dataset.status = item.status; lines.append(status);
            button.append(text('span', 'command-map-pin', '⌖'), lines);
            button.addEventListener('click', () => {
                selectedMapIssue = item.id;
                list.querySelectorAll('.command-map-item').forEach(el => el.classList.toggle('is-selected', el === button));
                const marker = markers.get(item.id);
                if (marker && mapInstance) {
                    mapInstance.setView([item.lat, item.lng], Math.max(mapInstance.getZoom(), 15));
                    marker.openPopup();
                } else openIssue(item.id);
            });
            list.append(button);
        }
        if (rows.length > 45) list.append(text('p', 'command-note',
            tr('Ro‘yxatda dastlabki 45 ta murojaat ko‘rsatilgan. Qidiruv orqali boshqalarini toping.',
               'Показаны первые 45 обращений. Для остальных используйте поиск.')));
        if (mapLayer && mapInstance && window.L) {
            mapLayer.clearLayers(); markers.clear();
            const target = rows.slice(0, 1000);
            for (const item of target) {
                if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue;
                const color = mapColor(item.status);
                const marker = L.circleMarker([item.lat, item.lng], {
                    radius: 8, color: '#091c14', weight: 2, fillColor: color, fillOpacity: .92
                });
                const popup = text('div', 'command-map-popup');
                popup.append(text('b', '', item.title), text('small', '', `${item.code} · ${item.address || ''}`),
                    text('small', '', stat(item.status)));
                const open = text('button', 'command-popup-open', tr('Murojaatni boshqarish ↗', 'Управлять обращением ↗'));
                open.type = 'button'; open.addEventListener('click', () => openIssue(item.id)); popup.append(open);
                marker.bindPopup(popup);
                marker.on('click', () => { selectedMapIssue = item.id; });
                marker.addTo(mapLayer); markers.set(item.id, marker);
            }
        }
    }
    function initMap() {
        if (!window.L || mapInstance) return Boolean(mapInstance);
        const canvas = E('command-map-canvas');
        mapInstance = L.map(canvas, { scrollWheelZoom: false, preferCanvas: true }).setView([41.5716, 64.2053], 13);
        const tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
        });
        let tileErrors = 0, tileLoaded = false;
        tileLayer.on('tileerror', () => {
            if (++tileErrors >= 3 && !tileLoaded) E('command-map-fallback').classList.remove('hidden');
        });
        tileLayer.on('tileload', () => {
            tileLoaded = true; E('command-map-fallback').classList.add('hidden');
        });
        tileLayer.addTo(mapInstance);
        mapLayer = L.layerGroup().addTo(mapInstance);
        window.setTimeout(() => { if (mapInstance) mapInstance.invalidateSize(); }, 100);
        return true;
    }
    let leafletPromise = null;
    function loadLeaflet() {
        if (window.L) return Promise.resolve(true);
        if (leafletPromise) return leafletPromise;
        leafletPromise = new Promise(resolve => {
            const style = document.createElement('link');
            style.rel = 'stylesheet';
            style.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
            style.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
            style.crossOrigin = 'anonymous'; document.head.append(style);
            const script = document.createElement('script');
            script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
            script.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
            script.crossOrigin = 'anonymous'; script.onload = () => resolve(Boolean(window.L));
            script.onerror = () => resolve(false); document.head.append(script);
            window.setTimeout(() => resolve(Boolean(window.L)), 8000);
        });
        return leafletPromise;
    }
    async function refreshMap() {
        if (!allowOnlyAdmin() || E('admin-citymap-workspace').classList.contains('hidden') || mapLoading) return;
        E('command-map-refresh').disabled = true;
        mapLoading = (async () => {
            try {
                const [data, loaded] = await Promise.all([
                    req('/staff/admin/map/issues', { staff: true }), loadLeaflet()
                ]);
                if (!allowOnlyAdmin()) return;
                mapCache = data;
                const categories = E('command-map-category');
                const saved = categories.value;
                categories.replaceChildren(new Option(tr('Barcha turlar', 'Все категории'), 'all'));
                for (const cat of [...new Set(data.items.map(x => x.category))].sort()) {
                    categories.append(new Option(typeof catName === 'function' ? catName(cat) : cat, cat));
                }
                if ([...categories.options].some(x => x.value === saved)) categories.value = saved;
                E('command-map-fallback').classList.toggle('hidden',loaded);
                if (loaded) initMap();
                listMap(data);
                if (mapInstance) window.setTimeout(() => mapInstance.invalidateSize(), 120);
            } catch (error) {
                E('command-map-results').replaceChildren(text('p', 'command-empty', error.message || 'Yuklab bo‘lmadi'));
            } finally { E('command-map-refresh').disabled = false; mapLoading = null; }
        })();
        return mapLoading;
    }
    E('admin-command-tab').addEventListener('click', () => go('command'));
    E('admin-citymap-tab').addEventListener('click', () => go('citymap'));
    E('command-refresh').addEventListener('click', refreshCommand);
    E('command-map-refresh').addEventListener('click', refreshMap);
    E('command-map-status').addEventListener('change', listMap);
    E('command-map-category').addEventListener('change', listMap);
    E('command-map-search').addEventListener('input', listMap);
    document.querySelectorAll('[data-command-go]').forEach(button => button.addEventListener('click', () => go(button.dataset.commandGo)));
    // Keep the existing UZ/RU staff language switch functional in new admin views.
    const staticTranslations = [
        ['#admin-command-tab span:not(.sidebar-ico):not(.command-nav-spark)', 'Boshqaruv markazi', 'Центр управления'],
        ['#admin-citymap-tab span:not(.sidebar-ico):not(.sidebar-count)', 'Shahar xaritasi', 'Карта города'],
        ['#admin-command-workspace .command-hero h2', 'Shahar nazorati.<br><em>Bir markazda.</em>', 'Контроль города.<br><em>В одном центре.</em>', true],
        ['#admin-command-workspace .command-hero p', 'Zarafshondagi murojaatlar, ijro holati va muhim vazifalar — administratorning yagona boshqaruv panelida.', 'Обращения Зарафшана, их исполнение и важные задачи — в одной панели администратора.'],
        ['#admin-command-workspace [data-command-go="tasks"].command-primary', 'Murojaatlarni boshqarish', 'Управлять обращениями'],
        ['#admin-command-workspace [data-command-go="map"].command-secondary', '⌖ Shahar xaritasi', '⌖ Карта города'],
        ['#admin-command-workspace .command-toolbar strong', 'Operatsion holat', 'Состояние системы'],
        ['#command-refresh', '↻ Yangilash', '↻ Обновить'],
        ['#command-map-refresh', '↻ Yangilash', '↻ Обновить'],
        ['#admin-command-workspace .command-attention .command-kicker', 'NAZORAT TALAB QILADI', 'ТРЕБУЕТ ВНИМАНИЯ'],
        ['#admin-command-workspace .command-attention h3', 'Diqqat markazida', 'В центре внимания'],
        
        ['#admin-command-workspace .command-attention .command-text-action', 'Taqsimlash ↗', 'Распределить ↗'],
        ['#admin-command-workspace .command-city-card .command-kicker', 'HUDUDIY KO‘RINISH', 'ГОРОД НА КАРТЕ'],
        ['#admin-command-workspace .command-city-card h3', 'Zarafshon xaritasi', 'Карта Зарафшана'],
        ['#admin-command-workspace .command-city-card>p', 'Koordinatasi mavjud murojaatlarni interaktiv xaritada ko‘ring va bevosita vazifaga o‘ting.', 'Смотрите обращения с координатами на интерактивной карте и переходите к задачам.'],
        ['#admin-command-workspace .command-map-cta', 'Xaritani ochish', 'Открыть карту'],
        ['#admin-command-workspace .command-recent .command-kicker', 'OXIRGI FAOLLIK', 'ПОСЛЕДНИЕ СОБЫТИЯ'],
        ['#admin-command-workspace .command-recent h3', 'Yangi murojaatlar', 'Последние обращения'],
        ['#admin-command-workspace .command-recent .command-text-action', 'Barchasi ↗', 'Все ↗'],
        ['#admin-command-workspace .command-quick .command-kicker', 'TEZKOR AMALLAR', 'БЫСТРЫЕ ДЕЙСТВИЯ'],
        ['#admin-command-workspace .command-quick h3', 'Boshqaruv', 'Управление'],
        ['#admin-command-workspace [data-command-go="dispatch"] b', 'Vazifalarni taqsimlash', 'Распределение задач'],
        ['#admin-command-workspace [data-command-go="dispatch"] small', 'Ijrochilar va brigadalar', 'Исполнители и бригады'],
        ['#admin-command-workspace [data-command-go="employees"] b', 'Xodimlar', 'Сотрудники'],
        ['#admin-command-workspace [data-command-go="employees"] small', 'Faol xodimlar ro‘yxati', 'Список сотрудников'],
        ['#admin-command-workspace [data-command-go="analytics"] b', 'Statistika', 'Статистика'],
        ['#admin-command-workspace [data-command-go="analytics"] small', 'Davrlar va hisobot', 'Периоды и отчёты'],
        ['#admin-command-workspace [data-command-go="review"] b', 'Profil tekshiruvi', 'Проверка профилей'],
        ['#admin-command-workspace [data-command-go="review"] small', 'Tasdiqlash navbati', 'Очередь на проверку'],
        ['#admin-citymap-workspace .command-map-heading h2', 'Zarafshon <em>murojaatlar xaritasi</em>', 'Зарафшан: <em>карта обращений</em>', true],
        ['#admin-citymap-workspace .command-map-heading p', 'Pin ustiga bosing — murojaatni ko‘ring va boshqarish paneliga o‘ting. Xaritada faqat koordinatasi mavjud murojaatlar chiqadi.', 'Нажмите на метку, чтобы открыть обращение. На карте показаны обращения только с координатами.'],
        ['#admin-citymap-workspace .command-map-filters label:nth-child(1) span', 'Holat', 'Статус'],
        ['#admin-citymap-workspace .command-map-filters label:nth-child(2) span', 'Muammo turi', 'Категория'],
        ['#admin-citymap-workspace .command-map-filters label:nth-child(3) span', 'Qidirish', 'Поиск'],
        ['#admin-citymap-workspace .command-map-results h3', 'Hududdagi murojaatlar', 'Обращения на карте'],
        ['#command-map-status option[value="all"]', 'Barcha holatlar', 'Все статусы'],
        ['#command-map-status option[value="active"]', 'Ochiq', 'Открытые'],
        ['#command-map-status option[value="IN_PROGRESS"]', 'Jarayonda', 'В работе'],
        ['#command-map-status option[value="PENDING_REVIEW"]', 'Tekshiruvda', 'На проверке'],
        ['#command-map-status option[value="RESOLVED"]', 'Hal qilingan', 'Решено'],
        ['#command-map-status option[value="REJECTED"]', 'Rad etilgan', 'Отклонено']
    ];
    function syncCommandLang() {
        for (const [selector, uz, ru, isHtml] of staticTranslations) {
            const element = document.querySelector(selector); if (!element) continue;
            const value = tr(uz, ru);
            // These two heading strings are fixed application copy, never user-generated.
            if (isHtml) element.innerHTML = value;
            else if (element.matches('.command-primary, .command-map-cta, .command-attention h3') && element.firstChild?.nodeType === 3) element.firstChild.textContent = value + ' ';
            else element.textContent = value;
        }
        E('command-map-search').placeholder = tr('Kod, manzil, muammo nomi…', 'Код, адрес, описание…');
        if (commandCache && currentAdmin()) renderCommand(commandCache);
        if (mapCache && currentAdmin()) listMap();
    }
    window.binoCommandOnLang = syncCommandLang;
    syncCommandLang();

    window.binoCommandReady = function (role) {
        const admin = role === 'admin';
        for (const id of ['admin-command-tab', 'admin-citymap-tab']) E(id).classList.toggle('hidden', !admin);
        if (admin) {
            go('command');
            if (liveInterval) clearInterval(liveInterval);
            liveInterval = window.setInterval(() => {
                if (!currentAdmin()) { clearInterval(liveInterval); liveInterval = null; return; }
                if (!E('admin-command-workspace').classList.contains('hidden')) refreshCommand();
            }, 60000);
        } else { activeMode = ''; if (liveInterval) clearInterval(liveInterval); liveInterval = null; }
    };
    window.binoCommandPanelUpdated = function () {
        // The existing staff board remains authoritative for task editing.
        if (currentAdmin() && commandCache && activeMode === 'command') renderCommand(commandCache);
    };
})();
