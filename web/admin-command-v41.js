/* BINO SIGNAL v41 · GOLD COMMAND CENTER (admin-only UI; server enforces roles). */
'use strict';
(() => {
    const E = id => document.getElementById(id);
    const lang = (uz, ru) => document.documentElement.lang === 'ru' ? ru : uz;
    const isAdmin = () => typeof S !== 'undefined' && S.staff?.role === 'admin';
    const statusLabels = {
        NEW:['Yangi','Новое'], REVIEWING:['Ko‘rib chiqilmoqda','Рассматривается'],
        FORWARDED:['Biriktirilgan','Назначено'],IN_PROGRESS:['Jarayonda','В работе'],
        PENDING_REVIEW:['Tekshiruvda','На проверке'],RESOLVED:['Hal qilindi','Решено'],
        REJECTED:['Rad etildi','Отклонено']
    };
    const status = name => lang(...(statusLabels[name] || [name, name]));
    const textEl = (tag, className, text) => {const n=document.createElement(tag); if(className)n.className=className; n.textContent=String(text ?? '');return n;};
    const button = (className, title, handler) => {const b=textEl('button',className,title);b.type='button';b.addEventListener('click',handler);return b;};
    const isClosed = status => ['RESOLVED','REJECTED'].includes(status);
    const ageHours = timestamp => timestamp ? Math.max(0, Math.floor((Date.now() - Date.parse(timestamp)) / 3600000)) : 0;
    const prettyAge = time => {const hours=ageHours(time);return hours<24?`${hours} ${lang('soat','час')}`:`${Math.floor(hours/24)} ${lang('kun','дн.')}`;};
    const locationLabel = issue => window.BinoIssueLocation.label(issue);
    const time = date => date ? new Date(date).toLocaleString(document.documentElement.lang === 'ru' ? 'ru-RU' : 'uz-UZ',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : '—';
    const safeWarning = () => {try{const v=Number(localStorage.getItem('bino_admin_warning_v41'));return [12,24,48,72,168].includes(v)?v:48;}catch{return 48;}};
    const saveWarning = number => {try{localStorage.setItem('bino_admin_warning_v41',String(number));}catch{}};
    let dashboard=null, mapData=null, selected=null, leaflet=null, markerLayer=null, markers=new Map(), mapPage=1, fetchId=0;
    let mapLoader=null, mapFetchBusy=false, pendingMapLoad=false, assignedBusy=false;
    const activeView = id => !E(id).classList.contains('hidden');
    const goto = name => {
        if(!isAdmin())return;
        if(name==='tasks'){
            window.binoDirectoryMode('tasks');
            document.querySelector('[data-worker-tab="current"]')?.click();
        } else if(name==='brigades') {
            window.binoDirectoryMode('dispatch');
            document.getElementById('brigade-zone')?.scrollIntoView({block:'start',behavior:'smooth'});
        } else if(name==='review'){
            E('directory-approval-tab').click();
        } else if(name==='archive'){
            E('admin-archived-tab').click();
        } else if(['analytics','employees','dispatch'].includes(name)){
            E(({analytics:'admin-analytics-tab',employees:'admin-employees-tab',dispatch:'dispatch-tab'})[name]).click();
        } else {
            window.binoDirectoryMode(name);
            if(name==='command')loadDashboard();
            if(name==='control')loadDashboard();
            if(name==='map')loadMap();
            if(name==='settings')loadSettings();
        }
    };
    const queue = E('admin-queue');
    const rows = E('queue-rows');
    const more = E('queue-next');
    let queueRequest;
    queue.addEventListener('close', () => {
        queueRequest?.abort();
        rows.replaceChildren();
    });
    E('staff-logout').addEventListener('click', () => queue.close());

    async function showQueue(kind, label, page = 1) {
        if (!isAdmin()) return;
        if (kind === 'citizens') return E('admin-citizens-tab').click();
        if (kind === 'workers') return E('admin-employees-tab').click();
        queueRequest?.abort();
        const request = queueRequest = new AbortController();
        E('queue-title').textContent = label;
        if (page === 1) {
            rows.replaceChildren();
            queue.showModal();
        }
        more.hidden = true;
        const note = textEl('p', '', lang('Yuklanmoqda…','Загрузка…'));
        rows.append(note);
        try {
            const params = new URLSearchParams({kind, page, warning_hours:safeWarning()});
            const data = await req('/staff/admin/queue?' + params, {staff:true, signal:request.signal});
            if (request.signal.aborted || !isAdmin()) return;
            note.remove();
            for (const item of data.items) rows.append(issueEntry(item));
            if (!rows.childElementCount) rows.textContent = lang('Murojaatlar yo‘q','Нет обращений');
            more.hidden = !data.has_more;
            more.onclick = () => showQueue(kind, label, page+1);
        } catch (error) {
            if (!request.signal.aborted) note.textContent = error.message;
        }
    }

    async function openIssue(id) {
        const token = S.token;
        try {
            const [item] = await req('/staff/issues?issue_id='+Number(id), {staff:true});
            if (!isAdmin() || token !== S.token) return;
            if (!item) throw Error(lang('Murojaat topilmadi','Обращение не найдено'));
            queue.close();
            S.staffIssues = [item, ...S.staffIssues.filter(row => row.id !== item.id)];
            E('staff-search').value = item.code;
            E('staff-priority-filter').value = 'all';
            goto('tasks');
            selectStaffIssue(item.id);
            E('staff-detail').scrollIntoView({block:'start'});
        } catch (error) { toast(error.message); }
    }

    const metrics = (container, values) => {
        container.replaceChildren();
        for(const [icon,label,num,tone,kind] of values){
            const card = kind ? button('bs41-metric', '', () => showQueue(kind,label)) : textEl('div','bs41-metric');
            if(tone)card.dataset.tone=tone;
            card.append(textEl('span','bs41-metric-icon',icon),textEl('strong','',num),textEl('small','',label));
            container.append(card);
        }
    };
    function issueEntry(issue, includeAge=false){
        const row=button('bs41-entry','',()=>openIssue(issue.id));
        const copy=textEl('div','bs41-entry-copy');
        const main=textEl('strong','',issue.title || issue.code);
        const sub=textEl('small','',`${issue.address ? locationLabel(issue) : issue.code} · ${includeAge?prettyAge(issue.created_at):time(issue.created_at)}`);
        copy.append(main,sub);
        const badge=textEl('span','bs41-status',status(issue.status));badge.dataset.status=issue.status;
        row.append(copy,badge);
        return row;
    }
    function fillFeed(container, items, emptyText, aged=false){
        container.replaceChildren();
        if(!items.length){container.append(textEl('p','bs41-empty',emptyText));return;}
        for(const issue of items)container.append(issueEntry(issue,aged));
    }
    async function loadDashboard(){
        if(!isAdmin() || (!activeView('admin-command-workspace') && !activeView('admin-control-workspace')))return;
        const hours=safeWarning();
        E('bs41-warning-hours').value=String(hours);
        try{
            const token = S.token;
            const data=await req(`/staff/admin/command-center?warning_hours=${hours}`,{staff:true});
            if (token !== S.token || !isAdmin()) return;
            dashboard=data;
            const m=data.metrics;
            metrics(E('bs41-home-metrics'),[
                ['◎',lang('Bugun tushgan','За сегодня'),m.today,null,'today'],
                ['⌁',lang('Biriktirilmagan','Без исполнителя'),m.unassigned,null,'unassigned'],
                ['↗',lang('Jarayonda','В работе'),m.in_progress,'progress','in_progress'],
                ['!',lang('Muddati o‘tgan','Просрочено'),m.overdue,'attention','overdue']
            ]);
            metrics(E('bs41-more-metrics'),[
                ['◈',lang('Jami murojaatlar','Всего обращений'),m.total,null,'total'],
                ['◎',lang('Ochiq','Открыто'),m.open,null,'open'],
                ['✓',lang('Hal qilingan','Решено'),m.resolved,'resolved','resolved'],
                ['✕',lang('Rad etilgan','Отклонено'),m.rejected,'rejected','rejected'],
                ['♛',lang('Faol xodimlar','Сотрудники'),m.workers,null,'workers'],
                ['♙',lang('Fuqarolar','Граждане'),m.citizens,null,'citizens'],
                ['+',lang('Bugun ro‘yxatdan o‘tganlar','Новые граждане за сегодня'),m.joined_today],
                ['★',lang('O‘rtacha baho','Средняя оценка'),m.rating ?? '—',null,'rated']
            ]);
            fillFeed(E('bs41-home-aging'),data.aging_items,lang('Hozircha kechikish belgisi yo‘q.','Нет обращений, требующих внимания.'),true);
            fillFeed(E('bs41-home-recent'),data.recent_items,lang('Murojaatlar yo‘q.','Обращений пока нет.'));
            metrics(E('bs41-control-metrics'),[
                ['!',lang(`${hours} soatdan oshgan`,`Старше ${hours} ч`),m.aging,'attention'],
                ['⌁',lang('Biriktirilmagan','Без исполнителя'),m.unassigned],
                ['↑',lang('10+ tasdiqli','10+ подтверждений'),m.high_priority,'attention'],
                ['◷',lang('Bugun tushgan','За сегодня'),m.today],
                ['☑',lang('Profil tekshiruvlari','Проверка профилей'),m.profile_reviews]
            ]);
            fillFeed(E('bs41-control-list'),data.aging_items,lang('Ushbu mezon bo‘yicha murojaat yo‘q.','По этому условию обращений нет.'),true);
            E('bs41-home-note').textContent=lang(`Yangilangan: ${time(data.generated_at)}. Ogohlantirish — murojaat ${hours} soatdan oshgan, bu rasmiy ijro muddati emas.`,`Обновлено: ${time(data.generated_at)}. Сигнал — с момента подачи прошло ${hours} ч; это не официальный срок.`);
        }catch(error){
            for(const id of ['bs41-home-metrics','bs41-more-metrics','bs41-control-metrics']) E(id).textContent=error.message;
        }
    }
    function loadSettings(){E('bs41-settings-warning').value=String(safeWarning());}
    function urlWithFilter(){
        const params=new URLSearchParams({status:E('bs41-map-status').value,category:E('bs41-map-category').value,search:E('bs41-map-search').value.trim(),page:String(mapPage),per_page:'250'});
        return '/staff/admin/city-map?'+params;
    }
    function leafletLib(){
        if(window.L)return Promise.resolve(true);
        if(mapLoader)return mapLoader;
        mapLoader=new Promise(resolve=>{
            const link=document.createElement('link');link.rel='stylesheet';link.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
            link.integrity='sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';link.crossOrigin='anonymous';document.head.append(link);
            const script=document.createElement('script');script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';script.crossOrigin='anonymous';
            const timer=setTimeout(()=>{mapLoader=null;resolve(false);},10000);script.onload=()=>{clearTimeout(timer);resolve(Boolean(window.L));};script.onerror=()=>{clearTimeout(timer);mapLoader=null;resolve(false);};document.head.append(script);
        });return mapLoader;
    }
    async function makeMap(){
        if(leaflet)return;
        const loaded=await leafletLib();
        if(!loaded){E('bs41-map-help').textContent=lang('Xarita kutubxonasi yuklanmadi. Ro‘yxatdan foydalanishingiz mumkin.','Карта не загрузилась. Используйте список.');return;}
        if(!activeView('admin-map-workspace'))return;
        leaflet=L.map('bs41-city-map',{center:[41.5716,64.2053],zoom:13,preferCanvas:true,scrollWheelZoom:false});
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(leaflet);
        markerLayer=L.layerGroup().addTo(leaflet);
        setTimeout(()=>leaflet?.invalidateSize(),100);
    }
    const colors={RESOLVED:'#39c58f',REJECTED:'#f47d85',IN_PROGRESS:'#e99a6e',PENDING_REVIEW:'#b58bfa',FORWARDED:'#eaba72',REVIEWING:'#84b0f7',NEW:'#68a2ea'};
    function shownItems(){
        return mapData?.items || [];
    }
    function renderMapItems(){
        const items=shownItems();
        const list=E('bs41-map-list');list.replaceChildren();
        if(markerLayer)markerLayer.clearLayers();markers.clear();
        if(!items.length)list.append(textEl('p','bs41-empty',lang('Murojaat topilmadi. Filtrlarni o‘zgartiring.','Обращения не найдены. Измените фильтры.')));
        const bounds=[];
        for(const issue of items){
            const row=button('bs41-map-row'+(selected?.id===issue.id?' is-selected':''),'',()=>pickIssue(issue));
            const badge=textEl('i','bs41-map-dot');badge.style.background=colors[issue.status]||'#cfb879';
            const copy=textEl('span','bs41-map-row-text');copy.append(textEl('b','',issue.title),textEl('small','',`${locationLabel(issue)} · ${issue.has_location?'📍 Xaritada':'⚠ Koordinatasi yo‘q'}`));
            if(!issue.has_location){badge.style.background='#79889b';row.title=lang('Joylashuv nuqtasi yo‘q','Точка на карте отсутствует');}
            row.append(badge,copy);list.append(row);
            if(leaflet && issue.has_location && Number.isFinite(issue.lat) && Number.isFinite(issue.lng)){
                const marker=L.circleMarker([issue.lat,issue.lng],{radius:8,color:'#061713',weight:2,fillColor:colors[issue.status]||'#e2c278',fillOpacity:.92});
                const tooltip=textEl('span','',`${locationLabel(issue)}: ${issue.title}`);marker.bindTooltip(tooltip);
                marker.on('click',()=>pickIssue(issue));marker.addTo(markerLayer);markers.set(issue.id,marker);
                bounds.push([issue.lat,issue.lng]);
            }
        }
        if(leaflet){
            leaflet.invalidateSize();
            if(bounds.length>0 && !selected)leaflet.fitBounds(bounds,{padding:[22,22],maxZoom:15});
            else if (!bounds.length && !selected)leaflet.setView([41.5716,64.2053],13);
        }
    }
    async function pickIssue(issue){
        selected=issue;
        renderMapItems();
        markers.get(issue.id)?.openTooltip();
        if(leaflet && markers.has(issue.id))leaflet.panTo([issue.lat,issue.lng],{animate:true});
        const host=E('bs41-selected');host.replaceChildren();
        host.append(textEl('span','bs41-eyebrow',locationLabel(issue)),textEl('h3','',issue.title),textEl('p','',`📍 ${issue.address||lang('Manzil yozilmagan','Адрес не указан')}`));
        if(!issue.has_location)host.append(textEl('p','bs72-location-warning',lang('⚠ Koordinata yo‘q yoki pilot hududidan tashqarida. Xaritada taxminiy nuqta qo‘yilmadi.','⚠ Нет координат или они вне пилотной зоны. Приблизительная точка не создана.')));
        const info=textEl('div','bs41-detail-info');
        const state=textEl('span','bs41-status',status(issue.status));state.dataset.status=issue.status;
        info.append(state,textEl('span','',`👥 ${issue.votes}`),textEl('span','',`◷ ${time(issue.created_at)}`));
        host.append(info);
        // The map cannot infer a correct building from a code. Offer an explicit audited fix.
        const correct=button('bs41-button',lang('📍 Noto‘g‘ri manzilni tuzatish','📍 Исправить местоположение'),()=>{
            if(host.querySelector('.bs72-map-edit'))return;
            const form=document.createElement('form');form.className='bs72-map-edit';
            const guide=textEl('p','',lang('1. Xaritadan joyni bosing. 2. To‘g‘ri manzilni yozing. 3. Sababini kiriting. 4. Tasdiqlang.','1. Выберите место на карте. 2. Введите адрес. 3. Укажите причину. 4. Подтвердите.'));
            form.append(guide);
            const latInput=document.createElement('input');latInput.type='number';latInput.step='any';latInput.required=true;latInput.min='41.535';latInput.max='41.625';latInput.placeholder='Latitude';latInput.value=issue.has_location?String(issue.lat):'';
            const lngInput=document.createElement('input');lngInput.type='number';lngInput.step='any';lngInput.required=true;lngInput.min='64.145';lngInput.max='64.270';lngInput.placeholder='Longitude';lngInput.value=issue.has_location?String(issue.lng):'';
            const address=document.createElement('input');address.required=true;address.minLength=3;address.maxLength=260;address.value=issue.address||'';address.placeholder=lang('Masalan: 3-mikrorayon, 5-uy','Например: 3-микрорайон, дом 5');
            const reason=document.createElement('textarea');reason.required=true;reason.minLength=10;reason.maxLength=300;reason.rows=2;reason.placeholder=lang('Nega manzil o‘zgartirilyapti? (10+ belgi)','Причина изменения (10+ символов)');
            const field=(name,control)=>{const label=document.createElement('label');label.textContent=name;label.append(control);form.append(label);};
            const pair=document.createElement('div');pair.className='bs72-coord-pair';pair.append(latInput,lngInput);form.append(pair);
            field(lang('Manzil','Адрес'),address);field(lang('Sabab','Причина'),reason);
            const pick=button('bs41-button',lang('✥ Xaritadan nuqta tanlash','✥ Выбрать на карте'),()=>{
                if(!leaflet){toast(lang('Xarita yuklanmagan','Карта не загружена'));return;}
                const message=textEl('p','bs72-pick-status',lang('Xaritada kerakli nuqtani bir marta bosing.','Кликните на нужную точку карты.'));
                form.querySelector('.bs72-pick-status')?.remove();form.append(message);
                leaflet.once('click',ev=>{if(!form.isConnected)return;latInput.value=ev.latlng.lat.toFixed(6);lngInput.value=ev.latlng.lng.toFixed(6);message.textContent=lang('✅ Nuqta tanlandi. Endi manzil va sababni tasdiqlang.','✅ Точка выбрана. Подтвердите адрес и причину.');});
            });form.append(pick);
            const save=button('bs41-button bs41-primary',lang('Tasdiqlab saqlash','Подтвердить и сохранить'),()=>{form.requestSubmit();});form.append(save);
            const cancel=button('bs41-button',lang('Bekor qilish','Отмена'),()=>form.remove());form.append(cancel);
            const report=textEl('p','bs72-pick-status','');form.append(report);
            form.addEventListener('submit',async event=>{
                event.preventDefault();if(!form.reportValidity())return;
                const lat=Number(latInput.value),lng=Number(lngInput.value);
                if(!Number.isFinite(lat)||!Number.isFinite(lng))return;
                const confirmed=confirm(lang(`${locationLabel(issue)} uchun manzil va koordinatalarni o‘zgartirishni tasdiqlaysizmi?`,`Изменить адрес и координаты для ${locationLabel(issue)}?`));
                if(!confirmed)return;
                save.disabled=true;report.textContent=lang('Saqlanmoqda…','Сохранение…');
                try{
                    await req(`/staff/admin/city-map/${issue.id}/location`,{staff:true,method:'POST',body:JSON.stringify({lat,lng,address:address.value.trim(),reason:reason.value.trim()})});
                    toast(lang('✅ Manzil yangilandi','✅ Адрес обновлён'));selected=null;await loadMap();
                }catch(error){report.textContent=error.message;save.disabled=false;}
            });
            host.append(form);address.focus();
        });
        host.append(correct);
        const assign=textEl('div','bs41-assign');host.append(assign);
        if(isClosed(issue.status)){assign.append(textEl('p','bs41-empty',lang('Yakunlangan murojaat.','Завершённое обращение.')));return;}
        assign.append(textEl('p','',lang('Mos ijrochini tekshirish…','Подбор исполнителя…')));
        try{
            const result=await req(`/staff/admin/city-map/${issue.id}/candidates`,{staff:true});
            if(selected?.id!==issue.id)return;
            assign.replaceChildren();
            if(!result.assignable){assign.append(textEl('p','bs41-empty',lang('Murojaat allaqachon biriktirilgan yoki jarayonda.','Обращение уже назначено или в работе.')));return;}
            if(!result.workers.length){assign.append(textEl('p','bs41-empty',lang('Mos bo‘sh xodim topilmadi. Taqsimlash markazini tekshiring.','Нет подходящего свободного сотрудника.')));}
            else{
                const select=document.createElement('select');select.id='bs41-assign-worker';
                select.append(new Option(lang('Ijrochini tanlang','Выберите исполнителя'),''));
                result.workers.forEach(w=>select.append(new Option(`${w.name} · ${w.open_tasks}/${w.capacity}`,String(w.id))));
                const submit=button('bs41-button bs41-primary',lang('Biriktirish →','Назначить →'),async()=>{
                    const workerId=Number(select.value);if(!workerId || assignedBusy)return;
                    const name=select.selectedOptions[0].textContent;
                    if(!confirm(lang(`${locationLabel(issue)} murojaatini ${name}ga biriktirasizmi?`,`Назначить ${locationLabel(issue)} сотруднику ${name}?`)))return;
                    assignedBusy=true;submit.disabled=true;
                    try{await req('/staff/dispatch/assign',{method:'POST',staff:true,body:JSON.stringify({issue_id:issue.id,worker_id:workerId})});
                        toast(lang('✅ Vazifa biriktirildi','✅ Задача назначена'));await loadMap();loadPanel();
                    }catch(error){toast(error.message);submit.disabled=false;}
                    finally{assignedBusy=false;}
                });
                assign.append(select,submit);
            }
            assign.append(button('bs41-button',lang('📍 Taqsimlash markazi','📍 Центр распределения'),()=>goto('dispatch')));
        }catch(error){if(selected?.id===issue.id)assign.textContent=error.message;}
    }
    async function loadMap(){
        if(!isAdmin() || !activeView('admin-map-workspace'))return;
        if(mapFetchBusy){pendingMapLoad=true;return;}
        mapFetchBusy=true;const id=++fetchId;
        E('bs41-map-list').textContent=lang('Yuklanmoqda…','Загрузка…');
        try{
            const result=await req(urlWithFilter(),{staff:true});
            if(id!==fetchId)return;
            mapData=result;selected=null;E('bs41-selected').textContent=lang('Xarita yoki ro‘yxatdan murojaatni tanlang.','Выберите обращение на карте или в списке.');
            const pages=Math.max(1,Math.ceil(result.total/result.per_page));
            E('bs41-map-page').textContent=String(result.page);E('bs41-map-pages').textContent=`${result.page} / ${pages}`;
            E('bs41-map-count').textContent=lang(`${result.total} murojaat · ${result.located} xaritada · ${result.without_location} manzil nuqtasisiz`,`${result.total} обращений · ${result.located} на карте · ${result.without_location} без точных координат`);
            E('bs41-map-help').textContent=lang('Xaritada ushbu sahifadagi mavjud koordinatalar. Pilot hududi taxminiy; rasmiy chegara emas.','На карте точки текущей страницы. Пилотная зона приблизительная.');
            E('bs41-map-prev').disabled=mapPage<=1;E('bs41-map-next').disabled=!result.has_next;
            renderMapItems();
            await makeMap();
            if(id===fetchId)renderMapItems();
        }catch(error){E('bs41-map-list').textContent=error.message;}
        finally{mapFetchBusy=false;if(pendingMapLoad){pendingMapLoad=false;loadMap();}}
    }
    function exportReport(){
        if(!isAdmin())return;
        E('export-btn')?.click();
    }
    // Menu is installed once and remains hidden for workers.
    const menu={ 'admin-command-tab':'command','admin-map-tab':'map','admin-control-tab':'control','admin-settings-tab':'settings' };
    for(const [id,destination] of Object.entries(menu))E(id)?.addEventListener('click',()=>goto(destination));
    E('admin-brigades-tab')?.addEventListener('click',()=>goto('brigades'));
    document.addEventListener('click',event=>{
        const target=event.target.closest('[data-bs41-go]');if(target && isAdmin())goto(target.dataset.bs41Go);
    });
    for(const id of ['bs41-home-refresh','bs41-control-refresh'])E(id).addEventListener('click',loadDashboard);
    E('bs41-warning-hours').addEventListener('change',event=>{
        saveWarning(Number(event.target.value));loadDashboard();
    });
    E('bs41-settings-save').addEventListener('click',()=>{
        saveWarning(Number(E('bs41-settings-warning').value));
        E('bs41-settings-feedback').textContent=lang('✅ Saqlandi','✅ Сохранено');
    });
    E('bs41-settings-export').addEventListener('click',exportReport);
    E('bs41-map-refresh').addEventListener('click',loadMap);
    for(const id of ['bs41-map-status','bs41-map-category'])E(id).addEventListener('change',()=>{mapPage=1;loadMap();});
    let searchTimer;E('bs41-map-search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{mapPage=1;loadMap();},320);});
    E('bs41-map-prev').addEventListener('click',()=>{if(mapPage>1){mapPage--;loadMap();}});
    E('bs41-map-next').addEventListener('click',()=>{if(mapData?.has_next){mapPage++;loadMap();}});
    const categories={roads:'🛣️ Yo‘llar',lights:'💡 Yoritish',waste:'🗑️ Chiqindi',pipes:'💧 Quvurlar',parks:'🌳 Obodonlashtirish',traffic:'🚦 Belgilar',cold_water:'🚰 Sovuq suv',hot_water:'♨️ Issiq suv',electricity:'⚡ Elektr',internet:'🌐 Internet',heating:'🔥 Isitish',lift:'🛗 Lift',building:'🏢 Bino',other:'➕ Boshqa'};
    for(const [value,label] of Object.entries(categories))E('bs41-map-category').append(new Option(label,value));
    const translatable = {
        'admin-command-tab':['Bosh sahifa','Главная'],
        'admin-map-tab':['Shahar xaritasi','Карта города'],
        'admin-control-tab':['Nazorat va kechikish','Контроль сроков'],
        'admin-brigades-tab':['Brigadalar','Бригады'],
        'admin-settings-tab':['Sozlamalar','Настройки']
    };
    window.binoAdminCenterOnLang=()=>{
        for(const [id,values] of Object.entries(translatable)){
            const target=E(id)?.querySelector('span');if(target)target.textContent=lang(...values);
        }
        const headings={
            'bs41-home-title':['Bugungi holat','Обзор'],
            'bs41-map-title':['🗺️ Shahar muammolari xaritasi','🗺️ Карта городских проблем'],
            'bs41-control-title':['⏰ Nazorat markazi','⏰ Центр контроля'],
            'bs41-settings-title':['⚙️ Administrator sozlamalari','⚙️ Настройки администратора']
        };
        for(const [id,values] of Object.entries(headings))E(id).textContent=lang(...values);
        const currentlyActive=['admin-command-workspace','admin-control-workspace'].some(activeView);
        if(currentlyActive && dashboard)loadDashboard();
        if(activeView('admin-map-workspace')&&mapData)renderMapItems();
    };
    window.setInterval(()=>{if(isAdmin() && (activeView('admin-command-workspace')||activeView('admin-control-workspace')))loadDashboard();},60000);
    window.binoAdminCenterStart=()=>{
        if(!isAdmin())return;
        window.binoAdminCenterOnLang();
        goto('command');
        window.bino57OpsRefresh?.();
    };
})();
