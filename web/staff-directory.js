/* BINO SIGNAL v13 – worker self-service directory + administrator moderation. */
'use strict';
(function(){
    const E=id=>document.getElementById(id);
    const txt=(uz,ru)=>language==='ru'?ru:uz;
    const safe=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const sections=[document.querySelector('.staff-intro'),E('staff-stats'),document.querySelector('.staff-board')];
    let display='tasks', lastProfile=null, employees=[], selectedEmployee=null;
    let citizenPage = 1;
    let searchTerm = '';
    E('citizen-search').addEventListener('submit', event => {
        event.preventDefault();
        searchTerm = E('citizen-search-term').value.trim();
        loadCitizens();
    });
    E('citizen-search').addEventListener('reset', () => {
        searchTerm = '';
        loadCitizens();
    });
    let citizenRequest;
    const citizenDate = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tashkent', dateStyle: 'short', timeStyle: 'short',
    });

    function clearCitizenList() {
        citizenRequest?.abort();
        citizenRequest = undefined;
        citizenPage = 1;
        searchTerm = '';
        E('citizen-search-term').value = '';
        E('admin-citizens-rows').replaceChildren();
        E('admin-citizens-status').textContent = '';
        E('admin-citizens-prev').disabled = true;
        E('admin-citizens-next').disabled = true;
    }

    async function loadCitizens(page = 1) {
        if (display !== 'citizens' || S.staff?.role !== 'admin') return;
        citizenRequest?.abort();
        const request = new AbortController();
        citizenRequest = request;
        const rows = E('admin-citizens-rows');
        const status = E('admin-citizens-status');
        const prev = E('admin-citizens-prev');
        const next = E('admin-citizens-next');
        prev.disabled = next.disabled = true;
        rows.replaceChildren();
        status.textContent = txt('Yuklanmoqda…', 'Загрузка…');
        try {
            const result = await req('/staff/admin/citizens/search', {
                method: 'POST', body: JSON.stringify({query:searchTerm, page}),
                staff: true, cache: 'no-store', signal: request.signal,
            });
            if (request.signal.aborted || S.staff?.role !== 'admin') return;
            for (const citizen of result.items) {
                const row = rows.insertRow();
                const date = citizen.created_at && new Date(citizen.created_at);
                const values = [
                    citizen.full_name || txt('Ism kiritilmagan', 'Имя не указано'),
                    citizen.phone,
                    date && Number.isFinite(date.getTime()) ? citizenDate.format(date) : '—',
                ];
                for (const value of values) row.insertCell().textContent = value;
            }
            citizenPage = page;
            prev.disabled = page === 1;
            next.disabled = !result.has_more;
            status.textContent = result.items.length
                ? txt(`${page}-sahifa`, `Страница ${page}`)
                : txt('Bu sahifada fuqarolar yo‘q.', 'На этой странице нет граждан.');
        } catch {
            if (request.signal.aborted) return;
            status.textContent = txt('Ro‘yxat yuklanmadi. Qayta urinib ko‘ring.', 'Не удалось загрузить список. Попробуйте снова.');
            prev.disabled = citizenPage === 1;
        }
    }

    window.binoClearCitizenList = clearCitizenList;
    window.binoClearEmployees = () => {
        employees = [];
        selectedEmployee = null;
        E('admin-employees-search').value = '';
    };
    function setMessage(message,error=false){const box=E('directory-feedback');box.textContent=message;box.classList.toggle('error',error);}
    const headings = {
        create: ['Xodim qo‘shish','Добавить сотрудника'],
        dispatch: ['Vazifa berish','Назначить задачу'],
        profile: ['Mening ommaviy profilim','Мой публичный профиль'],
        employees: ['Xodimlar','Сотрудники'],
        archive: ['Arxiv','Архив'],
        analytics: ['Statistika','Статистика'],
        personal: ['Mening vazifalarim','Мои задачи'],
        command: ['Bosh sahifa','Главная'],
        map: ['Shahar xaritasi','Карта города'],
        control: ['Nazorat markazi','Контроль'],
        settings: ['Sozlamalar','Настройки'],
        citizens: ['Fuqarolar','Граждане'],
        review: ['Xodim profillarini tekshirish','Проверка профилей']
    };
    function updateHeading() {
        if (headings[display]) E('page-heading').textContent = txt(...headings[display]);
    }
    function mode(next){
        if (['citizens','personal'].includes(next) && S.staff?.role !== 'admin') return;
        if (display === 'citizens' && next !== 'citizens') clearCitizenList();
        display=next;
        const personal = next === 'personal';
        E('wp53').hidden = S.staff?.role === 'admin' && !personal;
        E('admin-personal-tab').classList.toggle('is-active', personal);
        E('admin-personal-tab').setAttribute('aria-pressed', String(personal));
        sections.forEach(n=>n?.classList.toggle('hidden',next!=='tasks'));
        E('directory-workspace').classList.toggle('hidden',next!=='profile');
        E('directory-review-workspace').classList.toggle('hidden',next!=='review');
        E('admin-employees-workspace').classList.toggle('hidden',!['employees','archive'].includes(next));
        E('admin-citizens-workspace').classList.toggle('hidden',next!=='citizens');
        E('admin-citizens-tab').classList.toggle('is-active',next==='citizens');
        E('admin-citizens-tab').setAttribute('aria-pressed',String(next==='citizens'));
        E('dispatch-workspace')?.classList.toggle('hidden',next!=='dispatch');
        E('admin-onboard-workspace')?.classList.toggle('hidden',next!=='create');
        E('admin-analytics-workspace')?.classList.toggle('hidden',next!=='analytics');
        for(const [id,name] of [['admin-command-workspace','command'],['admin-map-workspace','map'],['admin-control-workspace','control'],['admin-settings-workspace','settings']]) E(id)?.classList.toggle('hidden',next!==name);
        for(const [id,name] of [['admin-command-tab','command'],['admin-map-tab','map'],['admin-control-tab','control'],['admin-settings-tab','settings'],['admin-brigades-tab','brigades']]) {const tab=E(id);tab?.classList.toggle('is-active',name===next);tab?.setAttribute('aria-pressed',String(name===next));}
        E('admin-analytics-tab')?.classList.toggle('is-active',next==='analytics');
        E('admin-analytics-tab')?.setAttribute('aria-pressed',String(next==='analytics'));
        const staffSection = ['employees','archive','create','review'].includes(next);
        E('admin-employees-tab').classList.toggle('is-active',staffSection);
        E('admin-active-tab')?.classList.toggle('is-active',next==='employees');
        E('admin-archived-tab')?.classList.toggle('is-active',next==='archive');
        E('admin-employees-title').textContent=next==='archive'?txt('🗄️ Xodimlar arxivi','🗄️ Архив сотрудников'):txt('👥 Xodimlar','👥 Сотрудники');
        E('admin-employees-tab')?.setAttribute('aria-pressed',String(staffSection));
        E('staff-add-tab')?.classList.toggle('is-active',next==='create');
        E('staff-add-tab')?.setAttribute('aria-pressed',String(next==='create'));
        if(window.binoOnboardOnMode)window.binoOnboardOnMode(next);
        E('dispatch-tab')?.classList.toggle('is-active',next==='dispatch');
        E('dispatch-tab')?.setAttribute('aria-pressed',String(next==='dispatch'));
        for(const [id,state] of [['my-directory-tab','profile'],['directory-approval-tab','review']]){
            const b=E(id);b.classList.toggle('is-active',state===next);b.setAttribute('aria-pressed',String(state===next));
        }
        if(next!=='tasks'){
            document.querySelectorAll('#worker-tabs [data-worker-tab]').forEach(b=>{b.classList.remove('is-active');b.setAttribute('aria-pressed','false');});
            updateHeading();
        }else{
            setRoleTexts();
            updateWorkerTabUI();
        }
    }
    function status(s){return ({DRAFT:txt('Qoralama','Черновик'),PENDING:txt('Tekshiruvda','На проверке'),PUBLISHED:txt('Tasdiqlangan ✓','Одобрен ✓'),REJECTED:txt('Qaytarilgan','Отклонён')})[s]||s;}
    function applyProfile(profile){
        lastProfile=profile;
        const form=E('directory-form');
        for(const name of ['position','organization','specialization','work_hours','about'])form.elements[name].value=profile[name]||'';
        form.elements.public_phone.value=profile.saved_public_phone||'';
        form.elements.show_public_phone.checked=Boolean(profile.show_public_phone);
        E('directory-name').textContent=profile.name||S.staff.display_name||S.staff.username;
        form.elements.display_name.value=S.staff.display_name||'';
        E('directory-status').textContent=status(profile.status);
        E('directory-status').dataset.status=profile.status;
        E('directory-direction').textContent=(profile.direction_badge?.icon||'🛠️')+' '+(profile.specialization||txt('Yo‘nalish kiritilmagan','Специализация не указана'));
        // Also refresh the sticker beside the employee name in the sidebar.
        if(typeof window.binoApplyStaffSpecialty==='function')window.binoApplyStaffSpecialty(profile);
        E('directory-completed').textContent=Number(profile.completed_tasks||0);
        E('directory-total').textContent=Number(profile.total_tasks||0);
        E('directory-rating').textContent=profile.average_stars==null?'—':'⭐ '+Number(profile.average_stars).toFixed(2)+'/5 ('+Number(profile.ratings_count||0)+')';
        E('directory-rating-breakdown').innerHTML=ratingProfile(profile);
        E('directory-completed-label').textContent=txt('✅ Bajarilgan vazifalar','✅ Выполнено задач');
        E('directory-total-label').textContent=txt('📋 Jami vazifalar','📋 Всего задач');
        E('directory-rating-label').textContent=txt('⭐ Murojaatlar bahosi','⭐ Оценка обращений');
        const avatar=E('directory-avatar');avatar.textContent='👷';
        form.elements.photo.value='';
        const current=E('directory-private-photo');if(current){current.remove();}
        E('directory-reason-wrap').classList.toggle('directory-reason-required',Boolean(profile.has_approved_profile));
        E('directory-reason').required=false; // Drafts can be saved; final submission validates the reason.
        if(profile.status){loadOwnPhoto();}
    }
    async function loadOwnPhoto(){
        try{
            const response=await fetch('/api/staff/directory/me/photo',{headers:{'X-Bino-Staff-Token':S.token},cache:'no-store'});
            if(!response.ok)return;
            const blob=await response.blob();if(!blob.type.startsWith('image/'))return;
            const url=URL.createObjectURL(blob), img=document.createElement('img');img.id='directory-private-photo';img.src=url;img.alt='';
            img.onload=()=>URL.revokeObjectURL(url);img.onerror=()=>URL.revokeObjectURL(url);
            E('directory-avatar').textContent='';E('directory-avatar').append(img);
        }catch(_){/* optional */}
    }
    async function loadMine(){
        try{const p=await req('/staff/directory/me',{staff:true});applyProfile(p);setMessage('');}
        catch(e){setMessage(e.message,true);}
    }
    async function saveDraft(e){
        if(e)e.preventDefault();const form=E('directory-form');
        const formdata=new FormData(form);
        E('directory-save').disabled=true;E('directory-submit').disabled=true;
        try{
            const name=String(formdata.get('display_name')||'').trim();
            if(!name||name.length<2)throw Error(txt('Ism va familiyangizni yozing.','Введите имя и фамилию.'));
            if(name!==S.staff.display_name){
                const person=await req('/staff/profile',{method:'PATCH',staff:true,body:JSON.stringify({display_name:name})});
                S.staff={...S.staff,...person};
                document.getElementById('staff-username').textContent=name;
                setRoleTexts();
                mode('profile');
            }
            const vals={};for(const key of ['position','organization','specialization','work_hours','about','public_phone'])vals[key]=String(formdata.get(key)||'').trim();
            vals.show_public_phone=form.elements.show_public_phone.checked;
            if(vals.show_public_phone&&!vals.public_phone)throw Error(txt('Avval xizmat telefonini kiriting.','Сначала укажите рабочий номер.'));
            await req('/staff/directory/me',{method:'PUT',staff:true,body:JSON.stringify(vals)});
            await loadMine();
            setMessage(txt('✅ Ma’lumotlar qoralama sifatida saqlandi.','✅ Данные сохранены как черновик.'));
            return true;
        }catch(e){setMessage(e.message,true);return false;}
        finally{E('directory-save').disabled=false;E('directory-submit').disabled=false;}
    }
    async function submitDraft(){
        if(!E('directory-form').reportValidity())return;
        const saved=await saveDraft();if(!saved)return;
        try{const reason=E('directory-reason').value.trim();
            if(lastProfile?.has_approved_profile && reason.length<10)throw Error(txt('O‘zgartirish sababini kamida 10 belgi bilan yozing.','Укажите причину изменений (минимум 10 символов).'));
            const p=await req('/staff/directory/me/submit',{method:'POST',staff:true,body:JSON.stringify({reason})});applyProfile(p);E('directory-reason').value='';
            setMessage(txt('✅ Profil administrator tekshiruviga yuborildi. Admin panelida va Telegram ulangan bo‘lsa botda xabar paydo bo‘ladi.','✅ Профиль отправлен администратору. Появится в панели и, если подключён Telegram, бот пришлёт уведомление.'));
        }catch(e){setMessage(e.message,true);}
    }
    function renderReasonAndChanges(review){
        if(!review)return '';
        const labels={name:txt('Ism','Имя'),position:txt('Lavozim','Должность'),organization:txt('Tashkilot','Организация'),specialization:txt('Yo‘nalish','Специализация'),work_hours:txt('Ish vaqti','График'),about:txt('Ma’lumot','Описание'),public_phone:txt('Ish telefoni','Рабочий телефон'),show_public_phone:txt('Telefonni ko‘rsatish','Публикация номера')};
        const fmt=value=>typeof value==='boolean'?(value?'✓':'—'):safe(value||'—');
        return `<div class="review-diff"><h4>${txt('📝 O‘zgartirish sababi','📝 Причина изменения')}</h4><p class="review-reason">${safe(review.reason||txt('Birinchi profil','Первый профиль'))}</p><h4>${txt('Nimalar o‘zgardi?','Что изменилось?')}</h4>${!review.changes?.length?`<p>${txt('O‘zgarish aniqlanmadi','Изменений не обнаружено')}</p>`:review.changes.map(c=>`<div class="review-diff-row"><strong>${labels[c.field]||safe(c.field)}</strong><div><span>− ${fmt(c.before)}</span><span>＋ ${fmt(c.after)}</span></div></div>`).join('')}</div>`;
    }
    async function loadReview(){
        const box=E('directory-pending-list');box.textContent=txt('Yuklanmoqda…','Загрузка…');
        try{
            const items=await req('/staff/directory/review',{staff:true});
            if(!items.length){box.innerHTML=`<div class="directory-empty">✅ ${txt('Hozircha tekshiruv kutilayotgan profil yo‘q.','Нет профилей, ожидающих проверки.')}</div>`;return;}
            box.innerHTML=items.map(p=>`<article class="review-card"><div class="review-head"><div class="review-avatar" data-review-avatar="${Number(p.id)}">👷</div><div><h3>${safe(p.name)}</h3><small>${safe(p.organization)}</small></div><span class="directory-status" data-status="PENDING">${status('PENDING')}</span></div><dl><dt>${txt('Lavozim','Должность')}</dt><dd>${safe(p.position)}</dd><dt>${txt('Yo‘nalish','Сфера')}</dt><dd>${safe(p.specialization)}</dd><dt>${txt('Ommaviy ish telefoni','Публичный рабочий номер')}</dt><dd>${p.show_public_phone&&p.public_phone?safe(p.public_phone):txt('E’lon qilinmaydi','Не публикуется')}</dd><dt>${txt('Ish vaqti','График')}</dt><dd>${safe(p.work_hours||'—')}</dd><dt>${txt('Ta’rif','О себе')}</dt><dd class="user-content">${safe(p.about||'—')}</dd></dl>${renderReasonAndChanges(p.review)}<div class="review-actions"><button class="btn btn-gold" type="button" data-review-id="${Number(p.id)}" data-review-approve="true">✓ ${txt('Tasdiqlash','Одобрить')}</button><button class="btn btn-light" type="button" data-review-id="${Number(p.id)}" data-review-approve="false">✕ ${txt('Qaytarish','Отклонить')}</button></div></article>`).join('');
            for(const p of items) loadReviewPhoto(p.id);
        }catch(e){box.textContent=e.message;}
    }
    async function loadReviewPhoto(id){
        try{
            const r=await fetch('/api/staff/directory/review/'+id+'/photo',{headers:{'X-Bino-Staff-Token':S.token},cache:'no-store'});
            if(!r.ok)return;
            const blob=await r.blob();if(!blob.type.startsWith('image/'))return;
            const node=document.querySelector('[data-review-avatar="'+id+'"]');if(!node)return;
            const url=URL.createObjectURL(blob),im=document.createElement('img');im.alt='';im.src=url;
            im.onload=()=>URL.revokeObjectURL(url);im.onerror=()=>URL.revokeObjectURL(url);
            node.textContent='';node.append(im);
        }catch(_){/* optional photo */}
    }
    async function reviewClick(e){
        const b=e.target.closest('[data-review-id]');if(!b)return;
        b.disabled=true;
        try{await req('/staff/directory/'+Number(b.dataset.reviewId)+'/decision',{method:'POST',staff:true,body:JSON.stringify({approve:b.dataset.reviewApprove==='true'})});
            toast(txt('Profil holati yangilandi','Статус профиля обновлён'));await loadReview();
        }catch(err){toast(err.message);b.disabled=false;}
    }
    function fmtDate(date){if(!date)return '—';try{return new Date(date).toLocaleString(language==='ru'?'ru-RU':'uz-UZ',{dateStyle:'short',timeStyle:'short'});}catch(_){return '—';}}
    function score(value){return value==null?txt('Baholanmagan','Нет оценок'):'⭐ '+Number(value).toFixed(2)+' / 5';}
    function ratingProfile(p){
        const n=Number(p.ratings_count)||0, avg=p.average_stars==null?null:Number(p.average_stars);
        const bars=[5,4,3,2,1].map(star=>{
            const count=Number((p.rating_breakdown||{})[String(star)])||0;
            return `<div class="v25-rating-row"><span>${star}★</span><span class="v25-rating-bar"><i style="width:${n?Math.round(count/n*100):0}%"></i></span><span>${count}</span></div>`;
        }).join('');
        return `<section class="v25-admin-rating"><div class="v25-admin-rating-head"><span class="v25-admin-score">⭐ ${avg==null?'—':avg.toFixed(2)}/5</span><span>${n} ${txt('ta baho','оценок')}</span></div><div class="v25-rating-rows">${bars}</div><small>${txt('Reyting xodim qatnashgan yakunlangan murojaatlarga qo‘yilgan; brigada ishlari ham hisobda.','Оценки относятся к выполненным обращениям, включая командные работы.')}</small></section>`;
    }

    function renderEmployees(){
        const q=E('admin-employees-search').value.trim().toLocaleLowerCase();
        const filtered=employees.filter(p=>[p.name,p.username,p.position,p.organization,p.specialization].some(v=>(v||'').toLocaleLowerCase().includes(q)));
        const list=E('admin-employees-list');
        list.innerHTML=filtered.length?filtered.map(p=>`<button type="button" class="admin-employee-card ${selectedEmployee===p.id?'chosen':''}" data-employee="${p.id}"><span class="admin-employee-photo">${safe(p.direction_badge?.icon||'🛠️')}</span><span class="admin-employee-person"><strong>${safe(p.name)} ${p.is_active?'':'🔒'}</strong><small>${safe(p.position||p.username)} · ${safe(p.organization||'—')}</small><span class="work-direction">${safe(p.direction_badge?.icon||'🛠️')} ${safe(p.specialization||txt('Yo‘nalish belgilanmagan','Специализация не указана'))}</span><span class="admin-employee-mini">✅ ${p.resolved}/${p.total_tasks} · ${score(p.average_stars)} · ${p.is_active?txt('Faol','Активен'):txt('Arxiv','Архив')}</span></span><span aria-hidden="true">→</span></button>`).join(''):`<div class="directory-empty">${txt('Xodim topilmadi.','Сотрудники не найдены.')}</div>`;
    }
    async function loadEmployees(){
        E('admin-employees-list').textContent=txt('Yuklanmoqda…','Загрузка…');
        const token = S.token;
        const view = display;
        try{
            const result = await req('/staff/admin/employees?view='+(view==='archive'?'archive':'active'),{staff:true});
            if (token !== S.token || view !== display) return;
            employees = result;
            if(selectedEmployee&&!employees.some(p=>p.id===selectedEmployee)){selectedEmployee=null;E('admin-employee-details').innerHTML='<div class="directory-empty">'+txt('Xodimni tanlang.','Выберите сотрудника.')+'</div>';}
            renderEmployees();if(selectedEmployee)await openEmployee(selectedEmployee);}
        catch(err){E('admin-employees-list').textContent=err.message;}
    }
    async function openEmployee(id){
        selectedEmployee=id;renderEmployees();const box=E('admin-employee-details');box.textContent=txt('Yuklanmoqda…','Загрузка…');
        const token = S.token;
        try{const p=await req('/staff/admin/employees/'+id,{staff:true});
          if (token !== S.token || id !== selectedEmployee) return;
          box.innerHTML=`<div class="admin-employee-header"><span>👷</span><div><h3>${safe(p.name)}</h3><small>@${safe(p.username)} · ${safe(p.organization||'—')}</small></div><b class="directory-status" data-status="${safe(p.status)}">${status(p.status)}</b></div>
          <p class="admin-employee-position">${safe(p.position||'—')} · ${safe(p.organization||'—')}</p>
          <div class="work-direction v23-direction-large">${safe(p.direction_badge?.icon||'🛠️')} ${safe(p.specialization||txt('Yo‘nalish belgilanmagan','Специализация не указана'))}</div>
          ${p.is_active?`<button type="button" class="btn v23-offboard-danger" data-offboard-id="${Number(p.id)}">${txt('⛔ Akkauntni o‘chirish','⛔ Удалить учётную запись')}</button>`:`<p class="v23-archived">🔒 ${txt('Akkaunt o‘chirilgan; hisobot tarixi saqlangan.','Учётная запись отключена; история сохранена.')} ${safe(p.deactivated_reason||'')}</p>`}
          <div class="admin-employee-stats"><div><b>${p.total_tasks}</b><small>${txt('Vazifalar','Задач')}</small></div><div><b>${p.resolved}</b><small>${txt('Yakunlangan','Завершено')}</small></div><div><b>${p.active}</b><small>${txt('Faol','Активных')}</small></div><div><b>${score(p.average_stars)}</b><small>${txt('Murojaatlar bahosi','Оценки заявок')} (${p.ratings_count})</small></div></div>
          <p>${txt('Yakunlangan vazifalar ulushi','Доля выполненных задач')} · ${p.total_tasks ? Math.round(100*p.resolved/p.total_tasks)+'%' : '—'}</p>
          ${ratingProfile(p)}
          <p class="admin-employee-clarification">${txt('⭐ Baholar xodimga shaxsan emas, u ishlagan murojaatlarga berilgan. Brigada ishlari ham hisobga olinadi.','⭐ Это оценки заявок, в которых участвовал сотрудник, включая бригадные работы.')}</p>
          <div class="admin-employee-block"><h4>${txt('📋 Bajargan va joriy vazifalari','📋 Задачи и выполненные работы')}</h4>${!p.tasks.length?`<p>${txt('Vazifalar hali mavjud emas.','Задач пока нет.')}</p>`:p.tasks.map(i=>`<article class="admin-task"><div><strong>${safe(i.code)}</strong> <span class="directory-status">${safe(i.status)}</span> <small>${fmtDate(i.updated_at)}</small></div><b>${safe(i.title)}</b><small>📍 ${safe(i.address)} · ${i.assigned_as==='brigade'?txt('Brigada','Бригада'):txt('Yakka','Индивидуально')} · 📸 ${i.proofs_submitted}</small>${i.rating?`<p class="admin-task-rating">${'★'.repeat(i.rating)}${'☆'.repeat(5-i.rating)} · ${safe(i.comment||'—')}</p>`:''}</article>`).join('')}</div>
          <div class="admin-employee-block"><h4>${txt('🧰 Xodimning amaldagi harakatlari','🧰 Реальные действия сотрудника')}</h4>${!p.activity?.length?`<p>${txt('Hozircha qayd etilgan ish harakati yo‘q.','Пока действий не зарегистрировано.')}</p>`:p.activity.map(a=>`<article class="admin-task"><div><strong>${safe(a.issue_code)}</strong><span class="directory-status">${safe(a.action)}</span><small>${fmtDate(a.at)}</small></div><p>${safe(a.note)}</p></article>`).join('')}</div>
          <div class="admin-employee-block"><h4>${txt('📝 Profil o‘zgarishlari tarixi','📝 История изменений профиля')}</h4>${!p.profile_reviews.length?`<p>${txt('Hozircha so‘rov yo‘q.','Запросов пока нет.')}</p>`:p.profile_reviews.map(rev=>`<div class="admin-review-history"><strong>${safe(rev.decision)} · ${fmtDate(rev.submitted_at)}</strong>${renderReasonAndChanges(rev)}</div>`).join('')}</div>`;
        }catch(err){box.textContent=err.message;}
    }
    let retiringEmployee=null;
    function closeRetirement(){retiringEmployee=null;E('v23-offboard-modal').classList.add('hidden');E('v23-offboard-form').reset();E('v23-offboard-feedback').textContent='';}
    function openRetirement(employee){
        if(S.staff?.role!=='admin'||!employee.is_active)return;
        retiringEmployee=employee;
        E('v23-offboard-subject').textContent=employee.name+' · @'+employee.username;
        E('v23-offboard-title').textContent=txt('Xodim akkauntini o‘chirish','Удаление учётной записи');
        E('v23-offboard-explain').textContent=txt('Kirish yopiladi, profil aholiga ko‘rinmaydi. Ishlar, baholar va audit saqlanadi. Ochiq vazifa yoki faol brigada mavjud bo‘lsa, avval ularni qayta taqsimlang.','Вход будет отключён, публичный профиль скрыт, а работы и история сохранены. Сначала перераспределите активные задачи и выведите сотрудника из действующей бригады.');
        E('v23-offboard-reason-label').firstChild.textContent=txt('O‘chirish sababi (kamida 8 belgi)','Причина (минимум 8 символов)');
        E('v23-offboard-confirm-label').firstChild.textContent=txt('Tasdiqlash uchun xodim loginini yozing','Для подтверждения введите логин сотрудника');
        E('v23-offboard-submit').textContent=txt('⛔ Akkauntni o‘chirish','⛔ Удалить учётную запись');
        E('v23-offboard-cancel').textContent=txt('Bekor qilish','Отмена');
        E('v23-offboard-modal').classList.remove('hidden');E('v23-offboard-reason').focus();
    }
    E('admin-employee-details').addEventListener('click',e=>{
        const btn=e.target.closest('[data-offboard-id]');
        if(!btn||S.staff?.role!=='admin')return;
        const id=Number(btn.dataset.offboardId);const person=employees.find(p=>p.id===id);
        if(person)openRetirement(person);
    });
    E('v23-offboard-cancel').addEventListener('click',closeRetirement);
    E('v23-offboard-modal').addEventListener('click',e=>{if(e.target===E('v23-offboard-modal'))closeRetirement();});
    E('v23-offboard-modal').addEventListener('keydown',e=>{if(e.key==='Escape')closeRetirement();});
    E('v23-offboard-form').addEventListener('submit',async e=>{
        e.preventDefault();if(!retiringEmployee)return;
        const message=E('v23-offboard-feedback'),button=E('v23-offboard-submit');
        if(E('v23-offboard-confirm').value.trim()!==retiringEmployee.username){message.textContent=txt('Login noto‘g‘ri yozilgan.','Неверно указан логин.');return;}
        button.disabled=true;message.textContent=txt('Tekshirilmoqda…','Проверка…');
        try{const id=retiringEmployee.id;
            await req('/staff/admin/employees/'+id,{method:'DELETE',staff:true,body:JSON.stringify({reason:E('v23-offboard-reason').value,confirm_username:E('v23-offboard-confirm').value.trim()})});
            closeRetirement();selectedEmployee=null;await loadEmployees();E('admin-employee-details').innerHTML='<div class="directory-empty">'+txt('Akkaunt arxivga o‘tkazildi. Uni 🗄️ Arxiv bo‘limida ko‘rishingiz mumkin.','Аккаунт перенесён в архив.')+'</div>';
        }catch(err){message.textContent=err.message;}
        finally{button.disabled=false;}
    });
    window.binoDirectoryReady=function(role){
        E('my-directory-tab').classList.toggle('hidden',role!=='worker');
        E('directory-approval-tab').classList.toggle('hidden',role!=='admin');
        E('admin-employees-tab').classList.toggle('hidden',role!=='admin');
        if(display!=='tasks')mode('tasks');
    };
    window.binoDirectoryOnLang=function(){
        if(lastProfile){
            E('directory-status').textContent=status(lastProfile.status);
            E('directory-completed-label').textContent=txt('✅ Bajarilgan vazifalar','✅ Выполнено задач');
            E('directory-total-label').textContent=txt('📋 Jami vazifalar','📋 Всего задач');
            E('directory-rating-label').textContent=txt('⭐ Murojaatlar bahosi','⭐ Оценка обращений');
        }
        E('admin-employees-nav').textContent=txt('Xodimlar','Сотрудники');
        E('admin-employees-title').textContent=display==='archive'?txt('🗄️ Xodimlar arxivi','🗄️ Архив сотрудников'):'👥 '+txt('Xodimlar','Сотрудники');
        E('admin-active-tab').textContent=txt('👥 Faol xodimlar','👥 Действующие');
        E('admin-archived-tab').textContent=txt('🗄️ Arxiv','🗄️ Архив');
        E('admin-employees-desc').textContent=txt('Xodimlarning vazifalari, natijalari va murojaatlar baholari.','Сотрудники, выполненные работы и оценки обращений.');
        E('admin-employees-search').placeholder=txt('Ism, login, tashkilot yoki lavozim bo‘yicha qidiring','Поиск по имени, логину, организации или должности');
        E('directory-reason-label').textContent=txt('📝 Nega ma’lumotlaringizni o‘zgartiryapsiz?','📝 Почему вы меняете данные?');
        E('directory-reason-hint').textContent=txt('Tasdiqlangan profilni o‘zgartirsangiz, sabab majburiy. Uni faqat administrator ko‘radi.','При изменении утвержденного профиля причина обязательна и видна только администратору.');
        E('directory-reason').placeholder=txt('Masalan: lavozimim yoki tashkilotim o‘zgardi...','Например: изменились должность или организация...');
        if(['employees','archive'].includes(display)){renderEmployees();if(selectedEmployee)openEmployee(selectedEmployee);}
        updateHeading();
        if(['dispatch','create'].includes(display)&&window.binoDispatchOnLang)window.binoDispatchOnLang();
        if(window.binoOnboardOnLang)window.binoOnboardOnLang();
        if(window.binoAdminCenterOnLang)window.binoAdminCenterOnLang();
        if(display==='review')loadReview();
        if(display==='citizens'){
            loadCitizens(citizenPage);
        }
    };
    E('admin-personal-tab').addEventListener('click',()=>mode('personal'));
    window.binoDirectoryMode=mode;
    E('my-directory-tab').addEventListener('click',()=>{if(S.staff?.role!=='worker')return;mode('profile');loadMine();});
    E('directory-approval-tab').addEventListener('click',()=>{if(S.staff?.role!=='admin')return;mode('review');loadReview();});
    E('admin-employees-tab').addEventListener('click',()=>{if(S.staff?.role!=='admin')return;mode('employees');loadEmployees();});
    E('admin-citizens-tab').addEventListener('click',()=>{
        if(S.staff?.role!=='admin')return;
        mode('citizens');
        loadCitizens();
    });
    E('admin-citizens-prev').addEventListener('click',()=>loadCitizens(citizenPage-1));
    E('admin-citizens-next').addEventListener('click',()=>loadCitizens(citizenPage+1));
    E('admin-citizens-refresh').addEventListener('click',()=>loadCitizens(citizenPage));
    function showArchiveView(archived){if(S.staff?.role!=='admin')return;selectedEmployee=null;mode(archived?'archive':'employees');E('admin-employee-details').innerHTML='<div class="directory-empty">'+txt('Ko‘rish uchun xodimni tanlang.','Выберите сотрудника.')+'</div>';loadEmployees();}
    E('admin-active-tab').addEventListener('click',()=>showArchiveView(false));
    E('admin-archived-tab').addEventListener('click',()=>showArchiveView(true));
    E('admin-employees-search').addEventListener('input',renderEmployees);
    E('admin-employees-list').addEventListener('click',e=>{const b=e.target.closest('[data-employee]');if(b)openEmployee(Number(b.dataset.employee));});
    document.querySelectorAll('#worker-tabs [data-worker-tab]').forEach(b=>b.addEventListener('click',()=>mode('tasks')));
    E('directory-form').addEventListener('submit',saveDraft);
    E('directory-submit').addEventListener('click',submitDraft);
    E('directory-pending-list').addEventListener('click',reviewClick);
    E('directory-photo').addEventListener('change',async e=>{
        const file=e.target.files?.[0];if(!file)return;
        if(file.size>6*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){
            setMessage(txt('JPG, PNG yoki WebP formatidagi 6 MB gacha rasm tanlang.','Выберите фото JPG, PNG или WebP размером до 6 МБ.'),true);e.target.value='';return;
        }
        const state=E('directory-photo-state');state.textContent=txt('⏳ Rasm saqlanmoqda…','⏳ Сохранение фотографии…');
        const previous=E('directory-avatar').querySelector('img');
        // The preview appears immediately; the backend validates/re-encodes the image.
        const tmp=URL.createObjectURL(file),preview=document.createElement('img');preview.alt='';preview.src=tmp;
        E('directory-avatar').replaceChildren(preview);
        try{
            const body=new FormData();body.append('photo',file);
            await req('/staff/directory/me/photo',{method:'POST',staff:true,body});
            state.textContent=txt('✅ Rasm saqlandi.','✅ Фото сохранено.');
            setMessage(txt('📸 Rasm yuklandi. Profil ma’lumotlari tekshiruvga alohida yuboriladi.','📸 Фото загружено. Данные профиля отправляются на проверку отдельно.'));
        }catch(err){state.textContent='';setMessage(err.message,true);if(previous)E('directory-avatar').replaceChildren(previous);else E('directory-avatar').textContent='👷';}
        finally{URL.revokeObjectURL(tmp);e.target.value='';}
    });
    if(S.staff)window.binoDirectoryReady(S.staff.role);
})();
