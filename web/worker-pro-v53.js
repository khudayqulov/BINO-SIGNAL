/* BINO SIGNAL v53 · Worker Pro. Uses the existing staff session; no new login. */
(() => {
  'use strict';
  const root = document.getElementById('wp53');
  if (!root) return;
  const el = (id) => document.getElementById(id);
  const isRu=()=>{try{return (localStorage.getItem('bino_lang') || localStorage.getItem('bino_language')) === 'ru';}catch{return false;}};
  const state = { staff: null, summary: null, detail: null, issueId: null, photos: [], busy: false, summarySeq: 0 };
  const labels = {ASSIGNED:'Biriktirilgan', ON_ROUTE:'Yo‘lda', ON_SITE:'Manzilda'};
  const closed = new Set(['RESOLVED','REJECTED']);
  const esc = (v) => String(v == null ? '' : v);
  const node = (tag, cls, text) => { const x=document.createElement(tag); if(cls)x.className=cls; if(text!=null)x.textContent=esc(text); return x; };
  const clear = (x) => x.replaceChildren();
  function flash(msg, bad=false) { const x=el('wp53-flash'); x.textContent=msg; x.classList.toggle('wp53-error',bad); }
  async function call(path,opts={}) {
    const token = sessionStorage.getItem('bino_staff');
    if (!token) throw Error('Sessiya topilmadi. Chiqib, qayta kiring.');
    const headers = {'X-Bino-Staff-Token':token};
    if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type']='application/json';
    // Pending requests must never leave the dashboard displaying "Yuklanmoqda" forever.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/api/staff/worker-pro'+path,{
        ...opts,headers,cache:'no-store',signal:controller.signal
      });
      if (!response.ok) {
        let detail = '';
        try { const body = await response.json(); if (typeof body.detail === 'string') detail = body.detail; }
        catch { /* errors may not be JSON */ }
        if (response.status === 401 || response.status === 403)
          throw Error('Sessiya yoki ruxsat xatosi (HTTP '+response.status+'). Chiqib, qayta kiring. '+detail);
        if (response.status === 404)
          throw Error('Worker API topilmadi (HTTP 404). Server eski versiyada ishlayotgan bo‘lishi mumkin.');
        if (response.status >= 500)
          throw Error('Server ichki xatosi (HTTP '+response.status+'). CMD oynasidagi xatoni tekshiring.');
        throw Error(detail || 'So‘rov bajarilmadi (HTTP '+response.status+')');
      }
      return await response.json();
    } catch (error) {
      if (error?.name === 'AbortError') throw Error('Server 12 soniyada javob bermadi. Aloqani tekshirib, qayta urinib ko‘ring.');
      if (error instanceof TypeError) throw Error('Serverga ulanib bo‘lmadi. Server ishlayotganini tekshiring.');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  function showSummaryError(message) {
    // A failed API call is an error, not an endless loading animation.
    const picker = el('wp53-task-select');
    clear(picker);
    picker.appendChild(new Option('Vazifalarni yuklab bo‘lmadi', ''));
    picker.disabled = true;
    const box = el('wp53-week');
    clear(box);
    box.append(node('p','wp53-summary-error','⚠ '+message));
    const retry = node('button','wp53-text-btn','↻ Qayta yuklash');
    retry.type = 'button';
    retry.addEventListener('click',loadSummary);
    box.append(retry);
    el('wp53-task-data').textContent = 'Vazifalar yuklanmadi. Xatoni tuzatib qayta urinib ko‘ring.';
    ['wp53-open','wp53-today','wp53-done','wp53-rating'].forEach(id => { el(id).textContent = '—'; });
    state.detail = null;
    disableControls();
    flash(message,true);
  }
  function disableControls() {
    const d=state.detail;
    const can=Boolean(d?.can_edit) && !closed.has(d?.task.status) && d?.task.status!=='PENDING_REVIEW';
    for(const id of ['wp53-stage','wp53-plan','wp53-save-stage','wp53-save-plan','wp53-photo-phase','wp53-photo-file']) el(id).disabled=!can;
    el('wp53-photo-form').querySelector('button').disabled=!can;
    const help=el('wp53-help-form');
    help.querySelectorAll('input,select,textarea,button').forEach(x=>x.disabled=!can || state.staff?.role !== 'worker');
    el('wp53-chat-form').querySelectorAll('input,button').forEach(x=>x.disabled=!d || state.staff?.role!=='worker' || closed.has(d.task.status));
  }
  function renderSummary(d) {
    if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.week))
      throw Error('Server noto‘g‘ri ma’lumot qaytardi. Backend versiyasini tekshiring.');
    el('wp53-task-select').disabled = false;
    el('wp53-open').textContent=d.open;
    el('wp53-today').textContent=d.today;
    el('wp53-done').textContent=d.done;
    el('wp53-rating').textContent=d.rating == null?'—':d.rating.toFixed(1)+' ★';
    el('wp53-rating-note').textContent=d.rating_count ? d.rating_count+' ta baho asosida':'Hali baho yo‘q';
    el('wp53-shift').textContent = d.shift
      ? ((d.shift.available?'● Ishga tayyor':'● Hozir band') +
        (d.shift.zone?'  ·  '+d.shift.zone:'') +
        (d.shift.work_hours?'  ·  '+d.shift.work_hours:''))
      : '';
    const select=el('wp53-task-select'), previous=state.issueId;
    clear(select);
    select.appendChild(new Option('— Vazifani tanlang —',''));
    for (const task of d.tasks) {
      const active = !closed.has(task.status);
      const late = active && task.due_at && Date.parse(task.due_at) <= Date.now();
      const today = active && task.planned_on && task.planned_on === d.today_date;
      const prefix = late ? (isRu()?'⚠ Просрочено · ':'⚠ Muddati o‘tgan · ') :
        today ? (isRu()?'Сегодня · ':'Bugun · ') : '';
      select.appendChild(new Option(prefix+window.BinoIssueLocation.label(task)+' · '+task.title,task.issue_id));
    }
    const chosen=d.tasks.find(t=>t.issue_id===previous) || d.tasks.find(t=>!closed.has(t.status)) || d.tasks[0];
    state.issueId=chosen?.issue_id||null;
    if(chosen)select.value=String(chosen.issue_id);
    renderWeek(d.week,d.today_date);
    if(!chosen) {state.detail=null;el('wp53-task-data').textContent='Hozircha biriktirilgan vazifa yo‘q.';disableControls();return;}
    loadDetail(chosen.issue_id);
  }
  function renderWeek(plans,todayDate) {
    const box=el('wp53-week');clear(box);
    const today = todayDate ? new Date(todayDate+'T12:00:00') : new Date();
    const formatter=new Intl.DateTimeFormat(isRu()?'ru-RU':'uz-UZ',{weekday:'short',day:'numeric',month:'short'});
    for(let i=0;i<7;i++){
      const day=new Date(today);day.setDate(today.getDate()+i);
      const dayId=day.getFullYear()+'-'+String(day.getMonth()+1).padStart(2,'0')+'-'+String(day.getDate()).padStart(2,'0');
      const row=node('div','wp53-day');
      const date=node('div','wp53-day-name',i===0?(isRu()?'СЕГОДНЯ · ':'BUGUN · ')+formatter.format(day):formatter.format(day)); row.append(date);
      const items=plans.filter(x=>x.planned_on===dayId);
      if(!items.length) row.append(node('span','wp53-empty','Reja belgilanmagan'));
      items.forEach(x=>{
        const b=node('button','wp53-plan-chip',window.BinoIssueLocation.label(x)+' · '+x.title);
        b.type='button';b.addEventListener('click',()=>{el('wp53-task-select').value=String(x.issue_id);loadDetail(x.issue_id);root.scrollIntoView({behavior:'smooth',block:'start'});});row.append(b);
      });box.append(row);
    }
  }
  function renderHelp(rows) {
    const box=el('wp53-helps');clear(box);
    if(!rows.length){box.append(node('p','wp53-foot','Hozircha yordam so‘rovi yo‘q.'));return;}
    rows.forEach(x=>{const row=node('p','wp53-help-row');const status=node('strong',x.status==='OPEN'?'wp53-help-pending':'wp53-help-done',x.status==='OPEN'?'Kutilmoqda':'Ko‘rib chiqilgan');row.append(status,document.createTextNode(' · '+x.message));box.append(row);});
  }
  function renderChat(rows) {
    const box=el('wp53-chat');clear(box);
    if(!rows.length) {box.append(node('p','wp53-foot','Hali xabar yo‘q. Birinchi xabarni yuboring.'));return;}
    rows.forEach(x=>{const item=node('div','wp53-bubble'+(x.mine?' mine':''));item.append(node('small','',x.by),node('p','',x.message));box.append(item);});
    box.scrollTop=box.scrollHeight;
  }
  function revokePhotos(){state.photos.forEach(url=>URL.revokeObjectURL(url));state.photos=[];}
  async function renderPhotos(records, id){
    const box=el('wp53-photos');clear(box);revokePhotos();
    if(!records.length){box.append(node('p','wp53-foot','Hali rasm biriktirilmagan.'));return;}
    for(const photo of records.slice(0,12)){
      const card=node('div','wp53-photo');card.append(node('strong','',photo.phase==='before'?'OLDIN':'KEYIN'));
      const img=node('img');img.alt=photo.phase==='before'?'Muammo oldidan foto':'Ishdan keyingi foto';img.loading='lazy';card.append(img);box.append(card);
      try {
        const path = photo.legacy ? '/api/staff/proofs/' : '/api/staff/worker-pro/photos/';
        const res=await fetch(path+photo.id,{headers:{'X-Bino-Staff-Token':sessionStorage.getItem('bino_staff')},cache:'no-store'});
        if(!res.ok)throw Error('Foto yuklanmadi');
        const blob=await res.blob();if(!blob.type.startsWith('image/'))throw Error('Foto turi xato');
        if(!state.staff||state.issueId!==id||!el('wp70-photo-details').open)break;
        const url=URL.createObjectURL(blob);state.photos.push(url);img.src=url;
      } catch { card.append(node('small','','Rasm ochilmadi')); }
    }
  }
  async function loadDetail(id){
    if(!id || !state.staff)return;
    state.issueId=Number(id);el('wp53-task-select').value=String(id);
    el('wp53-task-data').textContent='Yuklanmoqda…';
    try {
      const detail=await call('/issues/'+id);
      if(!state.staff||state.issueId!==Number(id))return;
      state.detail=detail;
      const box=el('wp53-task-data');clear(box);
      box.append(node('strong','',window.BinoIssueLocation.label(detail.task)+' · '+detail.task.title),node('small','',detail.task.address||'Manzil kiritilmagan'));
      const line=node('div','wp53-status-line');line.append(node('span','',detail.task.status),node('span','',labels[detail.task.stage]||detail.task.stage));box.append(line);
      el('wp53-stage').value=detail.task.stage;
      el('wp53-plan').value=detail.task.planned_on||'';
      if (state.staff?.role === 'worker') {
        renderHelp(detail.help);renderChat(detail.chat);
        const count=Array.isArray(detail.photos) ? detail.photos.length : 0;
        const ru = isRu();
        el('wp70-photo-subtitle').textContent = count ? (ru ? `ДО / ПОСЛЕ · ${count} фото` : `OLDIN / KEYIN · ${count} ta rasm`) : (ru ? 'Загрузить и посмотреть фото ДО / ПОСЛЕ' : 'OLDIN / KEYIN rasmlarni yuklash va ko‘rish');
        el('wp70-chat-task').textContent = window.BinoIssueLocation.label(detail.task)+' · '+detail.task.title;
        if (el('wp70-photo-details').open) renderPhotos(detail.photos,Number(id));
        else { revokePhotos(); clear(el('wp53-photos')); }
      }
      disableControls();
    } catch(e){ el('wp53-task-data').textContent=e.message;flash(e.message,true);}
  }
  async function loadSummary() {
    if (!state.staff) return;
    // Ignore older overlapping refresh responses after a newer request starts.
    const seq = ++state.summarySeq;
    const reload = el('wp53-reload');
    reload.disabled = true;
    try {
      const data = await call('/summary');
      if (!state.staff || seq !== state.summarySeq) return;
      state.summary = data;
      renderSummary(data);
      // Notify worker-only widgets after a successful, current summary response.
      document.dispatchEvent(new CustomEvent('bino:worker-summary', {
        detail: {role:state.staff.role, tasks:data.tasks}
      }));
      flash('');
    } catch (e) {
      if (!state.staff || seq !== state.summarySeq) return;
      showSummaryError(e?.message || 'Noma’lum xato');
      document.dispatchEvent(new CustomEvent('bino:worker-summary-error'));
    } finally {
      if (seq === state.summarySeq) reload.disabled = false;
    }
    // Adminning yordam so‘rovlari va suhbatlari alohida Ijro nazorati panelida.
    // Worker uchun mo‘ljallangan UI va takroriy inbox yuklanmaydi.
  }
  async function save(url, method, data, success) {
    if(!state.issueId||state.busy)return false;
    state.busy=true;flash('Saqlanmoqda…');
    const statusId=url==='/photo'?'wp70-photo-status':((url==='/chat'||url==='/help')?'wp70-chat-status':null);
    try {await call('/issues/'+state.issueId+url,{method,body:data instanceof FormData?data:JSON.stringify(data)});
      await loadSummary();flash(success);
      if(statusId)el(statusId).textContent=success;
      return true;
    } catch(e){flash(e.message,true);if(statusId)el(statusId).textContent=e.message;} finally{state.busy=false;}
  }
  async function nearest(){
    if(!state.summary?.tasks.length){flash('Hozircha vazifalar yo‘q.',true);return;}
    if(!navigator.geolocation){flash('GPS ushbu brauzerda mavjud emas.',true);return;}
    flash('Joylashuvni aniqlash uchun ruxsat bering…');
    navigator.geolocation.getCurrentPosition((pos)=>{
      const lat=pos.coords.latitude,lon=pos.coords.longitude;
      const rad=(v)=>v*Math.PI/180;
      const distance=(a,b)=>{const dLat=rad(a-lat),dLon=rad(b-lon);const h=Math.sin(dLat/2)**2+Math.cos(rad(lat))*Math.cos(rad(a))*Math.sin(dLon/2)**2;return 6371*2*Math.asin(Math.sqrt(h));};
      const candidates=state.summary.tasks.filter(x=>!closed.has(x.status) && Number.isFinite(x.latitude) && Number.isFinite(x.longitude));
      if(!candidates.length){flash('Koordinatasi bor faol vazifa topilmadi.',true);return;}
      const sorted=candidates.map(x=>({...x,km:distance(x.latitude,x.longitude)})).sort((a,b)=>a.km-b.km);
      el('wp53-task-select').value=String(sorted[0].issue_id);loadDetail(sorted[0].issue_id);
      flash('Taxminiy eng yaqin: '+window.BinoIssueLocation.label(sorted[0])+' · '+sorted[0].km.toFixed(1)+' km (to‘g‘ri chiziq bo‘yicha).');
    },err=>flash('GPS ishlamadi: '+err.message,true),{enableHighAccuracy:true,timeout:12000,maximumAge:30000});
  }
  function openMap(){
    const task=state.detail?.task;
    if(!task){flash('Avval vazifani tanlang.',true);return;}
    if(!Number.isFinite(task.latitude)||!Number.isFinite(task.longitude)){flash('Bu murojaat koordinatasiz kiritilgan. Manzil: '+(task.address||'ko‘rsatilmagan'),true);return;}
    const lat=task.latitude,lon=task.longitude;
    window.open('https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+'&mlon='+encodeURIComponent(lon)+'#map=17/'+encodeURIComponent(lat)+'/'+encodeURIComponent(lon),'_blank','noopener,noreferrer');
  }
  function initEvents(){
    el('wp53-task-select').addEventListener('change',e=>loadDetail(e.target.value));
    el('wp53-reload').addEventListener('click',loadSummary);
    el('wp53-jump').addEventListener('click',()=>{
      if (state.staff?.role === 'admin') document.querySelector('[data-worker-tab=current]')?.click();
      el('staff-issues').scrollIntoView({behavior:'smooth'});
    });
    el('wp53-save-stage').addEventListener('click',()=>save('/stage','PATCH',{stage:el('wp53-stage').value},'Bosqich saqlandi.'));
    el('wp53-save-plan').addEventListener('click',()=>save('/plan','PUT',{planned_on:el('wp53-plan').value||null},'Reja yangilandi.'));
    el('wp53-map').addEventListener('click',openMap);
    el('wp53-navigation').addEventListener('click',()=>{
      const task=state.detail?.task;
      if(!task || !Number.isFinite(task.latitude) || !Number.isFinite(task.longitude)){
        flash('Vazifa koordinatalari topilmadi.',true);return;
      }
      // The map service can use the device's own position; we never send
      // the worker's GPS coordinates to our backend or store a travel trace.
      const target=encodeURIComponent(task.latitude+','+task.longitude);
      window.open('https://www.google.com/maps/dir/?api=1&destination='+target,'_blank','noopener,noreferrer');
    });
    el('wp53-nearest').addEventListener('click',nearest);
    el('wp53-chat-refresh').addEventListener('click',()=>{if(state.issueId)loadDetail(state.issueId);});
    const photoDetails=el('wp70-photo-details');
    const chatDialog=el('wp70-chat-dialog');
    const chatOpen=el('wp70-open-chat');
    const chatClose=el('wp70-chat-close');
    const closeChat=()=>{if(chatDialog.open)chatDialog.close();};
    chatOpen.addEventListener('click',()=>{
      if(state.staff?.role!=='worker')return;
      if(!chatDialog.open)chatDialog.showModal();
      if(state.issueId)loadDetail(state.issueId);
      else el('wp70-chat-task').textContent='Avval murojaatni tanlang';
      chatClose.focus();
    });
    chatClose.addEventListener('click',closeChat);
    chatDialog.addEventListener('click',(e)=>{if(e.target===chatDialog)closeChat();});
    chatDialog.addEventListener('close',()=>{if(state.staff?.role==='worker' && !root.hidden)chatOpen.focus({preventScroll:true});});
    photoDetails.addEventListener('toggle',()=>{
      if (photoDetails.open && state.staff?.role==='worker' && state.detail?.task) {
        renderPhotos(state.detail.photos||[],state.issueId);
      } else if(!photoDetails.open){revokePhotos();clear(el('wp53-photos'));}
    });
    el('wp53-help-form').addEventListener('submit',async e=>{
      e.preventDefault();const fd=new FormData(e.currentTarget);
      await save('/help','POST',{kind:fd.get('kind'),message:fd.get('message')},'Yordam so‘rovi yuborildi.');
      if(!el('wp53-flash').classList.contains('wp53-error'))e.currentTarget.reset();
    });
    el('wp53-chat-form').addEventListener('submit',async e=>{
      e.preventDefault();const input=el('wp53-chat-input'),message=input.value.trim();if(!message)return;
      await save('/chat','POST',{message},'Xabar yuborildi.');
      if(!el('wp53-flash').classList.contains('wp53-error'))input.value='';
    });
    el('wp53-photo-form').addEventListener('submit',async e=>{
      e.preventDefault();const fd=new FormData(e.currentTarget),photo=fd.get('photo');
      if(!(photo instanceof File)||!photo.size){flash('Rasm tanlang.',true);return;}
      const form = e.currentTarget, submit = form.querySelector('button');
      const issueId = state.issueId, staff = state.staff;
      submit.disabled = true;
      try {
        fd.set('photo',await compressReportPhoto(photo));
        if (issueId !== state.issueId || staff !== state.staff || !form.isConnected) return;
        const saved = await save('/photo','POST',fd,'Rasm yuklandi.');
        if (saved && issueId === state.issueId && staff === state.staff) form.reset();
      } catch {
        flash(isRu()?'Выберите фото до 32 МБ':'32 MB gacha rasm tanlang.',true);
      } finally {
        if (issueId === state.issueId && staff === state.staff) disableControls();
      }
    });
  }
  function applyLanguage() {
    const ru = isRu();
    const translate = (selector, uz, russian) => {
      const x = root.querySelector(selector);
      if (x) x.textContent = ru ? russian : uz;
    };
    const all = [
      ['.wp53-hero p','Bugungi reja, jamoa bilan aloqa va ish natijalari — hammasi bir joyda.','План на сегодня, связь с командой и результаты — всё в одном месте.'],
      ['#wp53-jump','Vazifalarimni ko‘rish ↗','Мои задачи ↗'],
      ['#wp53-reload','↻ Yangilash','↻ Обновить'],
      ['.wp53-metrics article:nth-child(1) small','Faol vazifalar','Активные задачи'],
      ['.wp53-metrics article:nth-child(2) small','Bugungi reja','План на сегодня'],
      ['.wp53-metrics article:nth-child(3) small','Yakunlangan','Завершено'],
      ['.wp53-metrics article:nth-child(4) small','Fuqarolar bahosi','Оценка жителей'],
      ['.wp53-metrics article:nth-child(1) em','Bajarilishi kutilmoqda','Ожидают выполнения'],
      ['.wp53-metrics article:nth-child(2) em','Rejalashtirilganlar','Назначенные работы'],
      ['.wp53-metrics article:nth-child(3) em','Jami bajarilgan ish','Всего выполнено'],
      ['.wp53-primary h3','Vazifa boshqaruvi','Управление задачей'],
      ['.wp53-week h3','Haftalik rejam','План на неделю'],
      ['.wp53-primary .wp53-card-head p','Vazifani tanlang, reja va ijro bosqichlarini yangilang.','Выберите задачу, обновите план и этап работы.'],
      ['.wp53-week .wp53-card-head p','Bugundan boshlab 7 kunlik reja.','План на следующие семь дней.'],
      ['#wp53-save-stage','Bosqichni saqlash','Сохранить этап'],
      ['#wp53-save-plan','Rejani saqlash','Сохранить план'],
      ['#wp53-map','⌖ Xarita va manzil','⌖ Карта и адрес'],
      ['#wp53-navigation','➤ Navigatsiya','➤ Навигация'],
      ['#wp53-nearest','◎ Eng yaqin vazifam','◎ Ближайшая задача'],
      ['#wp70-photo-title','Foto-hisobot','Фотоотчёт'],
      ['#wp70-chat-launch-title','Yordam va suhbat','Помощь и переписка'],
      ['#wp70-photo-hint','Avval vazifani tanlang. Rasmlar mas’ul xodim va adminga ko‘rinadi.','Сначала выберите задачу. Фото видны только исполнителю и администратору.'],
      ['#wp70-chat-launch-subtitle','Admin bilan yozishing yoki yordam so‘rash','Связаться с администратором или запросить помощь'],
      ['#wp53-photo-form button','Rasmni yuklash ↗','Загрузить фото ↗'],
      ['#wp53-help-form button','Yordam so‘rash ↗','Запросить помощь ↗'],
      ['#wp70-help-title','Admindan yordam so‘rash','Запросить помощь администратора'],
      ['#wp70-photo-subtitle','OLDIN / KEYIN rasmlarni yuklash va ko‘rish','Загрузить и посмотреть фото ДО / ПОСЛЕ'],
      ['#wp70-chat-title','Vazifa suhbati','Чат по задаче'],
      ['#wp53-chat-refresh','↻ Yangilash','↻ Обновить'],
    ];
    all.forEach(row => translate(...row));

    const label = (id, uz, russian) => {
      const ctrl = el(id), parent=ctrl?.closest('label');
      if(parent && parent.firstChild?.nodeType===Node.TEXT_NODE)parent.firstChild.nodeValue=ru?russian:uz;
    };
    label('wp53-task-select','Murojaatni tanlash','Выбрать обращение');
    label('wp53-stage','Ijro bosqichi','Этап выполнения');
    label('wp53-plan','Reja sanasi','Дата работ');
    label('wp53-photo-phase','Rasm turi','Тип фото');
    label('wp53-photo-file','Rasm (JPEG/PNG/WebP, 32 MB gacha)','Фото (JPEG/PNG/WebP, до 32 МБ)');
    const kind = el('wp53-chat-input');
    kind.placeholder = ru ? 'Напишите сообщение…' : 'Xabar yozing…';
    el('wp53-stage').options[0].textContent = ru ? '01 — Назначено' : '01 — Biriktirilgan';
    el('wp53-stage').options[1].textContent = ru ? '02 — В пути' : '02 — Yo‘lda';
    el('wp53-stage').options[2].textContent = ru ? '03 — На месте' : '03 — Manzilda';
    if(state.staff?.role === 'worker' && state.detail?.photos?.length) {
      const c=state.detail.photos.length;el('wp70-photo-subtitle').textContent=ru ? `ДО / ПОСЛЕ · ${c} фото` : `OLDIN / KEYIN · ${c} ta rasm`;
    }
    const adminMode = state.staff?.role === 'admin';
    const opsName = el('wp53-ops-label');
    if (opsName) opsName.textContent = adminMode ? (ru ? 'ЦЕНТР УПРАВЛЕНИЯ' : 'ADMIN COMMAND') : 'FIELD OPERATIONS 53';
    const heroDesc = root.querySelector('.wp53-hero p');
    if (adminMode && heroDesc) heroDesc.textContent = ru
      ? 'Выберите задачу и обновите план или этап работы.'
      : 'Vazifani tanlang, ish sanasi yoki bosqichini yangilang.';
    const sideLabel = root.querySelector('.wp53-hero-deco small');
    if (sideLabel) sideLabel.textContent = adminMode ? (ru ? 'ЦЕНТР КОНТРОЛЯ' : 'COMMAND CENTER') : 'FIELD CONTROL';
    el('wp53-title').innerHTML = (state.staff?.role==='admin'
      ? (ru?'Мои задачи':'Mening vazifalarim')
      : (ru?'Мой рабочий день':'Mening ish kunim')) + '<span>.</span>';
    // v73: shorter worker-only wording, preserving the admin console's original labels.
    if (state.staff?.role === 'worker') {
      el('wp53-title').innerHTML = (ru ? 'Рабочий кабинет' : 'Ish kabinetim') + '<span>.</span>';
      translate('.wp53-primary h3', 'Tanlangan vazifa', 'Текущая задача');
      translate('.wp53-primary .wp53-card-head p',
        'Shu yerdan ishni boshlang va bosqichini belgilang.',
        'Выберите задачу и отметьте этап выполнения.');
      translate('.wp53-hero p',
        'Vazifani tanlang, bajarish bosqichini yangilang va hisobot yuboring.',
        'Выберите задачу, обновите этап и отправьте отчёт.');
    }
  }
  window.wp53ApplyLang=applyLanguage;
  initEvents();
  window.wp53Mount=(staff)=>{
    document.dispatchEvent(new CustomEvent('bino:worker-summary-clear'));
    // Role/account switches must not expose another worker's chat or photos even briefly.
    state.summarySeq++;state.staff=staff;state.summary=null;state.detail=null;state.issueId=null;revokePhotos();
    ['wp53-photos','wp53-chat','wp53-helps'].forEach(id=>clear(el(id)));
    el('wp70-chat-task').textContent='Murojaat tanlanmagan';
    el('wp70-chat-status').textContent='Admin bilan xizmat suhbati';
    el('wp70-photo-status').textContent='';
    root.hidden=false;root.classList.toggle('wp53-admin-mode',staff.role==='admin');
    // Admin sees its own operations review, not the worker-only photo/chat/help tools.
    el('wp70-worker-tools').hidden=staff.role!=='worker';
    el('wp70-photo-details').open=false;
    if(el('wp70-chat-dialog').open)el('wp70-chat-dialog').close();
    try { applyLanguage(); } catch (e) { flash('Interfeys tarjimasida xato; vazifalar yuklanmoqda.',true); }
    loadSummary();};
  window.wp53FocusTask=id=>{if(!state.staff||!id)return;loadDetail(id);};
  window.wp53Sync=()=>{if(state.staff)loadSummary();};
  window.wp53Clear=()=>{document.dispatchEvent(new CustomEvent('bino:worker-summary-clear'));if(el('wp70-chat-dialog').open)el('wp70-chat-dialog').close();el('wp70-photo-details').open=false;el('wp70-worker-tools').hidden=true;state.summarySeq++;state.staff=null;state.summary=null;state.issueId=null;state.detail=null;root.hidden=true;root.classList.remove('wp53-admin-mode');revokePhotos();['wp53-chat','wp53-helps','wp53-photos'].forEach(id=>clear(el(id)));};
})();
