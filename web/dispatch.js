/* BINO SIGNAL v14 — admin-only matching and manual dispatch board. */
'use strict';
(function () {
    const E = id => document.getElementById(id);
    const T = (uz, ru) => language === 'ru' ? ru : uz;
    const H = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    let data = {queue:[],workers:[],summary:{}}, shortages = {groups:[],summary:{}}, selectedWorker = null, currentPage = 1;
    function labels() {
        const words = {
            'dispatch-nav-label':['Vazifalarni taqsimlash','Распределение заявок'],
            'dispatch-title':['Aqlli taqsimlash markazi','Центр распределения задач'],
            'dispatch-explain':['Muammo turi, xizmat hududi, bandlik va navbatchilikka ko‘ra mos xodimlar tavsiya qilinadi. Tayinlashni administrator tasdiqlaydi.','Рекомендуем исполнителей по типу проблемы, району, занятости и смене. Назначение подтверждает администратор.'],
            'dispatch-refresh':['↻ Yangilash','↻ Обновить'],
            'dispatch-previous':['← Oldingi','← Назад'],
            'dispatch-next':['Keyingi →','Далее →'],
            'dispatch-metric-pending':['Taqsimlanmagan','Без исполнителя'],
            'dispatch-metric-unmatched':['Bu sahifada mos ijrochi yo‘q','Нет подходящих на странице'],
            'dispatch-metric-workers':['Xodimlar','Сотрудники'],
            'dispatch-metric-available':['Bo‘sh ijrochilar','Свободные исполнители'],
            'dispatch-queue-title':['📋 Taqsimlash navbati','📋 Очередь заявок'],
            'dispatch-queue-note':['Yuqori ustuvorlikdagi muammolar birinchi ko‘rsatiladi','Сначала показываются приоритетные обращения'],
            'dispatch-workers-title':['👷 Xodimlar va yuklama','👷 Исполнители и нагрузка'],
            'dispatch-workers-note':['Yo‘nalish, hudud va sig‘imni sozlang','Настройте категории, район и лимит'],
            'dispatch-settings-summary':['⚙️ Xodimning ish yo‘nalishini sozlash','⚙️ Настроить специализацию сотрудника'],
            'dispatch-config-select-label':['Xodimni tanlang','Выберите сотрудника'],
            'dispatch-config-zone-label':['Hudud (ixtiyoriy, manzildagi so‘z)','Район (необязательно, текст адреса)'],
            'dispatch-config-cap-label':['Bir vaqtdagi vazifalar limiti','Лимит одновременных задач'],
            'dispatch-config-available-label':['Xodim navbatchilikda / ishga tayyor','Сотрудник на смене / доступен'],
            'dispatch-config-cats':['Qaysi muammolar bilan ishlaydi?','Какие виды проблем решает?'],
            'dispatch-save-worker':['Sozlamalarni saqlash','Сохранить настройки'],
            'dispatch-new-summary':['＋ Yangi xodim qo‘shish','＋ Добавить сотрудника'],
            'dispatch-new-name-label':['Ism va familiya','Имя и фамилия'],
            'dispatch-new-login-label':['Login (lotincha)','Логин (латиницей)'],
            'dispatch-new-pwd-label':['Vaqtinchalik parol (12+ belgi)','Временный пароль (от 12 знаков)'],
            'dispatch-new-zone-label':['Hudud (ixtiyoriy)','Район (необязательно)'],
            'dispatch-new-cap-label':['Maksimal faol vazifalar','Лимит активных задач'],
            'dispatch-new-available-label':['Xodim ishga tayyor','Сотрудник доступен'],
            'dispatch-new-cats':['Faoliyat yo‘nalishlari','Специализации'],
            'dispatch-create-worker':['＋ Xodimni qo‘shish','＋ Добавить сотрудника'],
            'dispatch-shortages-nav-label':['Mutaxassis yetishmayapti','Не хватает специалистов'],
            'dispatch-shortages-title':['⚠️ Mutaxassis yetishmayapti','⚠️ Не хватает специалистов'],
            'dispatch-shortages-explain':['Mos xodimi bo‘lmagan murojaatlar. Murojaatni qabul qilish mumkin, ammo boshqa soha mutaxassisiga yuborish bloklanadi.','Заявки без подходящего сотрудника. Принять обращение можно, но передать его специалисту другого профиля нельзя.'],
            'dispatch-shortages-lbl-missing':['— kerakli yo‘nalishda xodim yo‘q','— нет специалиста нужного профиля'],
            'dispatch-shortages-lbl-unavailable':['— bor, lekin hozir mos emas','— есть, но сейчас недоступен']
        };
        for(const [id,options] of Object.entries(words)) { const node=E(id); if(node)node.textContent=T(...options); }
        renderCategories(); renderQueue();renderWorkers();renderShortages();
    }
    function renderCategories(){
        for(const id of ['dispatch-categories-edit','dispatch-categories-new']){
            const target=E(id);const wasChecked=new Set([...target.querySelectorAll(':checked')].map(x=>x.value));
            target.replaceChildren();
            for(const cat of S.categories){
                const label=document.createElement('label');label.className='dispatch-cat-choice';
                const input=document.createElement('input');input.type='checkbox';input.name='categories';input.value=cat.id;input.checked=wasChecked.has(cat.id);
                const text=document.createElement('span');text.textContent=catName(cat.id);
                label.append(input,text);target.append(label);
            }
        }
    }
    function renderWorkers(){
        const list=E('dispatch-workers');
        if(!data.workers.length){list.innerHTML=`<p class="dispatch-empty">${T('Xodim hali yo‘q. Pastda yangi xodim qo‘shing.','Нет сотрудников. Добавьте нового ниже.')}</p>`;return;}
        list.innerHTML=data.workers.map(w=>`<button type="button" class="dispatch-worker-row ${selectedWorker===w.id?'chosen':''}" data-pick-worker="${w.id}">
            <span class="dispatch-avatar">👷</span><span class="dispatch-worker-desc"><strong>${H(w.name)}</strong><small>${H(w.zone||T('Butun shahar','Весь город'))} · ${w.categories.length} ${T('yo‘nalish','категорий')}</small></span>
            <span class="dispatch-workload"><strong>${w.open_tasks}/${w.capacity}</strong><small>${w.available?(w.open_tasks>=w.capacity?T('Band','Занят'):T('Ishda','На смене')):T('Ishda emas','Не в смене')}</small></span></button>`).join('');
    }
    function renderQueue(){
        const box=E('dispatch-queue');
        if(!data.queue.length){box.innerHTML=`<div class="dispatch-empty">✅ ${T('Barcha faol murojaatlar taqsimlangan!','Все активные обращения распределены!')}</div>`;return;}
        box.innerHTML=data.queue.map(i=>{
            const buttons=i.recommended.map(id=>{
                const w=data.workers.find(x=>x.id===id);
                return w?`<button type="button" class="dispatch-assign" data-assign-issue="${i.id}" data-assign-worker="${w.id}">👷 ${H(w.name)} <small>${w.open_tasks}/${w.capacity}</small> →</button>`:'';
            }).join('');
            const teams=(i.recommended_brigades||[]).map(id=>{
                const team=(data.brigades||[]).find(b=>b.id===id);
                return team?`<button type="button" class="dispatch-assign brigade-assign" data-assign-team="${team.id}" data-assign-issue="${i.id}">👷‍♂️ ${H(team.name)} (${team.members.length}) →</button>`:'';
            }).join('');
            return `<article class="dispatch-issue"><div class="dispatch-issue-head"><span>${H(window.BinoIssueLocation.label(i))} · ${H(catName(i.category))}</span>${priorityBadge(i.priority)}</div>
            <h4>${H(i.title)}</h4><p class="dispatch-address">📍 ${H(i.address||T('Manzil ko‘rsatilmagan','Адрес не указан'))}</p>
            <div class="dispatch-meta">👥 ${i.votes} · ${H(statusName(i.status))}</div>
            <div class="dispatch-recommend"><div class="dispatch-recommend-title">${T('Tavsiya etilgan ijrochilar','Рекомендуемые исполнители')}</div>
            ${buttons}${teams}${!buttons&&!teams?`<p class="dispatch-warn">⚠️ ${T('Mos bo‘sh ijrochi yoki brigada yo‘q. Yo‘nalish, hudud va bandlikni tekshiring.','Нет подходящего исполнителя или бригады. Проверьте специализацию, район и загрузку.')}</p>`:''}</div></article>`;
        }).join('');
    }
    function renderShortages(){
        const count = shortages.summary || {};
        const noOne = Number(count.issues_without_specialist || 0);
        const unavailable = Number(count.issues_unavailable || 0);
        E('dispatch-shortages-no-specialist').textContent=String(noOne);
        E('dispatch-shortages-unavailable').textContent=String(unavailable);
        E('dispatch-shortages-total').textContent=String(noOne+unavailable);
        E('dispatch-shortages-nav-count').textContent=String(noOne+unavailable);
        const box=E('dispatch-shortages-list');
        if(!(shortages.groups||[]).length){
            box.innerHTML=`<p class="dispatch-shortages-ok">✅ ${T('Barcha taqsimlanmagan murojaatlarga mos xodim mavjud.','Для всех нераспределённых заявок есть подходящие сотрудники.')}</p>`;
            return;
        }
        box.innerHTML=shortages.groups.map(group=>{
            const missing=group.reason==='NO_SPECIALIST';
            const caption=missing
                ?T('Bu yo‘nalishda faol mutaxassis ro‘yxatdan o‘tmagan.','Нет активного сотрудника с этой специализацией.')
                :T('Mos mutaxassis bor, ammo hudud, navbatchilik yoki yuklama sabab hozir tayinlab bo‘lmaydi.','Специалист есть, но сейчас недоступен из-за района, смены или загрузки.');
            const examples=(group.examples||[]).map(ex=>`<li><div><strong>${H(ex.title)}</strong><small>📍 ${H(ex.address||'—')}</small></div>${ex.status==='NEW'?`<button class="dispatch-keep-queue" type="button" data-await-issue="${Number(ex.id)}">${T('Qabul qilish','Принять')}</button>`:`<span class="dispatch-queue-label">${T('Navbatda','В очереди')}</span>`}</li>`).join('');
            return `<article class="dispatch-shortage-card ${missing?'dispatch-shortage-critical':'dispatch-shortage-busy'}">
              <div class="dispatch-shortage-heading"><span class="dispatch-shortage-icon" aria-hidden="true">${missing?'⛔':'🕒'}</span><div><strong>${H(group.name)}</strong><small>${H(caption)}</small></div><span class="dispatch-shortage-count">${Number(group.issue_count)}</span></div>
              <ul class="dispatch-shortage-examples">${examples}</ul>
              <div class="dispatch-shortage-actions"><button type="button" data-shortage-action="${missing?'add':'configure'}" class="dispatch-shortage-primary">${missing?T('＋ Mutaxassis qo‘shish','＋ Добавить специалиста'):T('⚙️ Xodimlarni sozlash','⚙️ Настроить сотрудников')}</button>${missing?`<button type="button" data-shortage-action="configure" class="dispatch-shortage-secondary">${T('Mavjud xodim yo‘nalishini sozlash','Настроить профиль действующего сотрудника')}</button>`:''}</div>
            </article>`;
        }).join('');
    }
    async function loadShortages(){
        if(S.staff?.role!=='admin' || E('workspace').classList.contains('hidden'))return;
        const status=E('dispatch-shortages-status');
        const session=S.token;
        status.textContent=T('Tekshirilmoqda…','Проверка…');
        try{
            const response=await req('/staff/dispatch/shortages',{staff:true});
            if(S.staff?.role!=='admin' || session!==S.token)return;
            shortages=response;
            renderShortages();status.textContent='';
        }catch(error){
            status.textContent=T('Mutaxassislar tekshiruvi: ','Проверка специалистов: ')+error.message;
            E('dispatch-shortages-list').replaceChildren();
        }
    }
    function setStats(){
        for(const [key,id] of [['unassigned','dispatch-count-pending'],['without_match','dispatch-count-unmatched'],['workers','dispatch-count-workers'],['available','dispatch-count-available']]) E(id).textContent=String(data.summary[key]??'—');
        E('dispatch-pending-badge').textContent=String(data.summary.unassigned??'0');
        const pg=data.pagination||{page:currentPage,per_page:30,total:data.queue.length,has_next:false};
        E('dispatch-page-label').textContent=T(`Sahifa ${pg.page} · Jami ${pg.total}`,`Стр. ${pg.page} · Всего ${pg.total}`);
        E('dispatch-previous').disabled=pg.page<=1;
        E('dispatch-next').disabled=!pg.has_next;
    }
    async function load(){
        if(S.staff?.role!=='admin')return;
        E('dispatch-queue').textContent=T('Yuklanmoqda…','Загрузка…');
        try{
            data=await req('/staff/dispatch/board?page='+currentPage+'&per_page=30',{staff:true});
            setStats();renderQueue();renderWorkers();await loadShortages();
            const choice=E('dispatch-worker-choice');const prev=choice.value;
            choice.innerHTML='<option value="">—</option>'+data.workers.map(w=>`<option value="${w.id}">${H(w.name)}</option>`).join('');
            if(data.workers.some(w=>String(w.id)===prev))choice.value=prev;
        }catch(error){E('dispatch-queue').textContent=error.message;}
    }
    function selectWorker(id){
        const worker=data.workers.find(w=>w.id===id);if(!worker)return;
        selectedWorker=id;
        const form=E('dispatch-config-form');
        E('dispatch-worker-choice').value=String(id);
        form.elements.zone.value=worker.zone;
        form.elements.capacity.value=String(worker.capacity);
        form.elements.available.checked=worker.available;
        for(const x of E('dispatch-categories-edit').querySelectorAll('input')) x.checked=worker.categories.includes(x.value);
        E('dispatch-worker-config').open=true;
        renderWorkers();
    }
    function payload(form){
        const f=new FormData(form);
        return {zone:String(f.get('zone')||'').trim(),capacity:Number(f.get('capacity')),
                available:f.has('available'),categories:f.getAll('categories').map(String)};
    }
    E('dispatch-tab').addEventListener('click',async()=>{
        if(S.staff?.role!=='admin')return;
        window.binoDirectoryMode('dispatch');
        labels();await load();
    });
    E('dispatch-shortages-tab').addEventListener('click',()=>{
        if(S.staff?.role!=='admin')return;
        E('dispatch-tab').click();
        requestAnimationFrame(()=>E('dispatch-shortages').scrollIntoView({behavior:'smooth',block:'start'}));
    });
    E('dispatch-refresh').addEventListener('click',load);
    E('dispatch-previous').addEventListener('click',()=>{if(currentPage>1){currentPage--;load();}});
    E('dispatch-next').addEventListener('click',()=>{if(data.pagination?.has_next){currentPage++;load();}});
    E('dispatch-worker-choice').addEventListener('change',e=>selectWorker(Number(e.target.value)));
    E('dispatch-workers').addEventListener('click',e=>{
        const b=e.target.closest('[data-pick-worker]');if(b)selectWorker(Number(b.dataset.pickWorker));
    });
    E('dispatch-shortages-list').addEventListener('click',async e=>{
        const action=e.target.closest('[data-shortage-action]');
        if(action){
            if(action.dataset.shortageAction==='add'){
                E('staff-add-tab').click();
            }else{
                const pane=E('dispatch-worker-config');pane.open=true;
                pane.scrollIntoView({behavior:'smooth',block:'center'});
                E('dispatch-worker-choice').focus({preventScroll:true});
            }
            return;
        }
        const b=e.target.closest('[data-await-issue]');
        if(!b)return;
        b.disabled=true;
        try{
            await req('/staff/issues/'+Number(b.dataset.awaitIssue),{method:'PATCH',staff:true,
                body:JSON.stringify({status:'REVIEWING',note:'Murojaat qabul qilindi. Mos mutaxassis tayinlanishi kutilmoqda.'})});
            toast(T('✅ Murojaat qabul qilindi, mutaxassis navbatda kutilmoqda','✅ Обращение принято, ожидается специалист'));
            await load();await loadPanel();
        }catch(error){toast(error.message);b.disabled=false;}
    });
    E('dispatch-queue').addEventListener('click',async e=>{
        const b=e.target.closest('[data-assign-issue]');if(!b)return;
        if(b.dataset.assignTeam){
            const team=(data.brigades||[]).find(t=>t.id===Number(b.dataset.assignTeam));
            if(!team||!window.confirm(T(`Vazifani ${team.name} brigadasiga biriktirasizmi?`,`Назначить задачу бригаде «${team.name}»?`)))return;
            b.disabled=true;
            try{
                await req('/staff/brigades/assign',{method:'POST',staff:true,body:JSON.stringify({issue_id:Number(b.dataset.assignIssue),brigade_id:team.id})});
                toast(T('✅ Vazifa brigadaga biriktirildi','✅ Задача назначена бригаде'));
                await load();await loadPanel();
            }catch(error){toast(error.message);b.disabled=false;await load();}
            return;
        }
        const worker=data.workers.find(w=>w.id===Number(b.dataset.assignWorker));
        if(!worker||!window.confirm(T(`Vazifani ${worker.name}ga biriktirasizmi?`,`Назначить задачу сотруднику ${worker.name}?`)))return;
        b.disabled=true;
        try{
            await req('/staff/dispatch/assign',{method:'POST',staff:true,body:JSON.stringify({issue_id:Number(b.dataset.assignIssue),worker_id:worker.id})});
            toast(T('✅ Vazifa biriktirildi','✅ Задача назначена'));
            await load();await loadPanel();
        }catch(error){toast(error.message);b.disabled=false;await load();}
    });
    E('dispatch-config-form').addEventListener('submit',async e=>{
        e.preventDefault();const id=Number(E('dispatch-worker-choice').value);
        if(!id){E('dispatch-config-feedback').textContent=T('Avval xodim tanlang','Сначала выберите сотрудника');return;}
        const b=E('dispatch-save-worker');b.disabled=true;
        try{await req('/staff/dispatch/workers/'+id,{method:'PUT',staff:true,body:JSON.stringify(payload(e.target))});
            E('dispatch-config-feedback').textContent=T('✅ Sozlamalar saqlandi','✅ Настройки сохранены');await load();
        }catch(error){E('dispatch-config-feedback').textContent=error.message;}
        finally{b.disabled=false;}
    });
    // Keep the sidebar shortage badge updated even when Dispatch is not open.
    const workspace=E('workspace');
    new MutationObserver(()=>{
        if(!workspace.classList.contains('hidden') && S.staff?.role==='admin')loadShortages();
        else {shortages={groups:[],summary:{}};renderShortages();}
    }).observe(workspace,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',()=>{
        if(!document.hidden && S.staff?.role==='admin')loadShortages();
    });
    setInterval(()=>{
        if(!document.hidden && S.staff?.role==='admin')loadShortages();
    },60000);
    window.binoDispatchOnLang=labels;
    labels();
})();
