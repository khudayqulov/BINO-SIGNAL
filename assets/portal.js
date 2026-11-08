(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const S = {user:null,csrf:null,tab:'reports',reports:[],workers:[],brigades:[],notifications:[],details:null,telegram:false,tgConfig:null};
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const statuses={new:'Yangi',assigned:'Biriktirilgan',in_progress:'Jarayonda',resolved:'Yakunlangan'};
    const cats=['Yo‘llar','Ko‘cha chiroqlari','Chiqindi','Suv quvurlari','Obodonlashtirish','Sovuq suv','Issiq suv','Elektr energiyasi','Internet ishlamay qolishi'];
    const roleLabels={citizen:'👤 Fuqaro kabineti',worker:'👷 Xodim kabineti',admin:'👑 Admin Command Center'};
    const time = d => d ? String(d).replace('T',' ').slice(0,19) : '—';
    function formData(form){return Object.fromEntries(new FormData(form).entries());}
    function alertText(message,success=false){const el=$('alert');el.textContent=message;el.className='alert'+(success?' success':'');el.hidden=false;el.scrollIntoView({block:'nearest',behavior:'smooth'});}
    function clearAlert(){ $('alert').hidden=true; }
    async function api(path,method='GET',body=null){
        const opt={method,credentials:'same-origin',headers:{}};
        if(body!==null){opt.headers['Content-Type']='application/json';opt.body=JSON.stringify(body);}
        if(method!=='GET' && S.csrf)opt.headers['X-CSRF-Token']=S.csrf;
        let res;
        try{res=await fetch(path,opt);}catch(err){throw new Error('Server bilan aloqa yo‘q. Internet yoki lokal serverni tekshiring.');}
        const type=res.headers.get('content-type') || '';
        const data=type.includes('json')?await res.json().catch(()=>({})):{};
        if(!res.ok)throw new Error(data.error || ('Server xatosi '+res.status));
        return data;
    }
    const guarded = fn => async(...args)=>{try{clearAlert();await fn(...args);}catch(e){alertText(e.message||String(e));}};
    async function loadMe(){const result=await api('/api/auth/me');S.user=result.user;S.csrf=result.csrf;renderLogin();if(S.user)await refreshAll();}
    function renderLogin(){
        $('auth').hidden=!!S.user;$('workspace').hidden=!S.user;$('logout').hidden=!S.user;
        $('who').textContent=S.user?S.user.display_name:'Mehmon';
        if(!S.user)return;
        $('roleName').textContent=roleLabels[S.user.role];$('welcome').textContent='Assalomu alaykum, '+S.user.display_name+'!';
        document.querySelectorAll('[data-role]').forEach(el=>{el.hidden=!el.dataset.role.split(' ').includes(S.user.role);});
        $('workerSelf').hidden=S.user.role!=='worker';$('adminTeam').hidden=S.user.role!=='admin';
        if(S.user.role==='worker'){
            $('toggleAvailable').textContent=S.user.available?'🟢 Navbatchiman — to‘xtatish':'⚪ Navbatchi emasman — boshlash';
            $('profileForm').elements.display_name.value=S.user.display_name;
            $('profileForm').elements.zone.value=S.user.zone || '';
        }
        if(S.user.role!=='citizen' && ['create','public','telegram'].includes(S.tab))S.tab='reports';
        if(S.user.role!=='admin' && S.tab==='analytics')S.tab='reports';
        showTab(S.tab);
    }
    function showTab(tab){S.tab=tab;
        document.querySelectorAll('.tabs button[data-tab]').forEach(btn=>btn.classList.toggle('active',btn.dataset.tab===tab));
        document.querySelectorAll('#workspace > section.panel').forEach(el=>{el.hidden=el.id!=='tab-'+tab;});
        if(tab==='public')guarded(loadPublic)();
        if(tab==='analytics')guarded(loadAnalytics)();
        if(tab==='team')guarded(loadTeam)();
        if(tab==='notifications')guarded(loadNotifications)();
        if(tab==='telegram')guarded(loadTelegram)();
    }
    async function refreshAll(){
        S.reports=(await api('/api/reports')).reports;
        renderReports();
        await loadNotifications();
        if(S.user.role==='admin')await loadAnalytics();
        if(S.user.role==='worker' || S.user.role==='admin')await loadTeam();
        if(S.user.role==='citizen'){await loadTelegram();await loadPublic();}
    }
    function statusChip(s){return `<span class="tag ${esc(s)}">${esc(statuses[s]||s)}</span>`;}
    function empty(text){return `<div class="empty">${esc(text)}</div>`;}
    function renderReports(){
        const filter=$('reportFilter').value;
        $('reportHelp').textContent=S.user.role==='citizen'?'Siz yuborgan murojaatlar':S.user.role==='worker'?'Sizga va brigadangizga biriktirilgan vazifalar':'Shahardagi barcha murojaatlar';
        const rows=S.reports.filter(r=>filter==='all'||(filter==='priority'?r.priority:r.status===filter));
        $('reportsList').innerHTML=rows.length?rows.map(r=>`<button type="button" class="ticket" data-open="${r.id}">
          <span class="eyebrow">#${r.id} · ${esc(r.category)}</span><h4>${esc(r.title)}</h4>
          <div>${statusChip(r.status)} ${r.priority?'<span class="tag danger">⚠️ 10+ tasdiq</span>':''}</div>
          <p>📍 ${esc(r.address)}<br>📅 ${time(r.created_at)}<br>👍 ${r.confirmations} ta tasdiq</p>
          <span class="eyebrow">Batafsil →</span></button>`).join(''):empty('Hozircha murojaat yo‘q.');
    }
    async function loadPublic(){
        if(!S.user || S.user.role!=='citizen')return;
        const data=await api('/api/bs-map/issues');
        const others=(data.issues||[]).filter(r=>!S.reports.some(own=>String(own.id)===String(r.id)));
        $('publicWorkers').innerHTML=empty('Xodimlar yuklanmoqda…');
        const staff=await api('/api/workers/public');
        $('publicWorkers').innerHTML=staff.workers.length?staff.workers.map(w=>`<div class="ticket"><strong>🛠️ ${esc(w.display_name)}</strong><p>${esc(w.category||'Mutaxassis')} · ${esc(w.zone||'Zarafshon')}<br>✅ ${w.resolved_reports} ta yakunlangan ish · ⭐ ${w.average_rating??'—'}</p></div>`).join(''):empty('Hozircha xodimlar kiritilmagan.');
        $('publicList').innerHTML=others.length?others.slice(0,100).map(r=>`<div class="ticket">
           <span class="eyebrow">#${esc(r.id)} · ${esc(r.category)}</span><h4>${esc(statuses[r.status]||r.status)}</h4>
           ${r.priority?'<span class="tag danger">⚠️ Yuqori ustuvorlik</span>':''}
           <p>📍 ${esc(r.public_address)} · taxminiy nuqta<br>👍 ${Number(r.confirmations)||0} tasdiq</p>
           ${r.status==='resolved'?'<span class="muted">Murojaat yakunlangan</span>':(!S.telegram ? '<span class="muted">🔒 Avval Telegram orqali telefonni tasdiqlang.</span>' : `<button class="btn secondary" type="button" data-confirm="${esc(r.id)}">👍 Muammoni tasdiqlayman</button>`)}
           </div>`).join(''):empty('Boshqa ommaviy murojaatlar hali yo‘q.');
    }
    async function loadTelegram(){
        if(!S.user || S.user.role!=='citizen')return;
        const conf=S.tgConfig||await api('/api/telegram/config');
        const state=await api('/api/telegram/status');
        S.telegram=!!state.verified;
        $('tgStatus').textContent=state.verified ? '✅ Telefon bog‘langan: '+state.phone_hint :
            (conf.enabled?'⚠️ Telefon hali tasdiqlanmagan. Ovoz berish uchun tasdiqlang.':'⚠️ Bot hali serverda sozlanmagan.');
        $('tgLinkForm').hidden=state.verified || !conf.enabled;
        $('tgUnlinkForm').hidden=!state.verified;
        $('tgAccountLink').hidden=!conf.enabled;
        if(conf.enabled)$('tgAccountLink').href='https://t.me/'+conf.username;
        $('tgHowto').hidden=state.verified;
    }
    async function loadNotifications(){
        if(!S.user)return;
        S.notifications=(await api('/api/notifications')).notifications;
        const unread=S.notifications.filter(x=>!x.is_read).length;
        $('unreadCount').textContent=unread?'('+unread+')':'';
        $('notificationsList').innerHTML=S.notifications.length?S.notifications.map(n=>`<div class="ticket">
           <span class="eyebrow">${n.is_read?'O‘qilgan':'● Yangi'} · ${time(n.created_at)}</span>
           <p>${esc(n.message)}</p>${n.report_id?`<button class="mini-btn" type="button" data-notif-report="${n.report_id}">#${n.report_id} ni ochish</button>`:''}</div>`).join(''):empty('Bildirishnoma yo‘q.');
    }
    async function loadTeam(){
        if(S.user.role==='citizen')return;
        const [a,b]=await Promise.all([api('/api/workers'),api('/api/brigades')]);
        S.workers=a.workers;S.brigades=b.brigades;
        $('workersList').innerHTML=S.workers.length?S.workers.map(w=>`<div class="ticket"><strong>${esc(w.display_name)}</strong><p>🛠️ ${esc(w.category||'Yo‘nalish belgilanmagan')}<br>📍 ${esc(w.zone||'Hudud belgilanmagan')}</p>
           <span class="tag ${w.available?'resolved':'new'}">${w.available?'🟢 Navbatchi':'⚪ Mavjud emas'}</span></div>`).join(''):empty('Hozircha xodim yo‘q.');
        $('brigadesList').innerHTML=S.brigades.length?S.brigades.map(b=>`<div class="ticket"><strong>🛠 ${esc(b.name)}</strong><p>Yo‘nalish: ${esc(b.category||'Umumiy')}<br>Hudud: ${esc(b.zone||'Belgilanmagan')}<br>Sig‘im: ${b.capacity}</p><span class="eyebrow">Rahbar: ${esc(b.leader_name||'Belgilanmagan')}<br>Tarkib: ${b.members.map(m=>esc(m.display_name)).join(', ')||'Bo‘sh'}</span>${S.user.role==='admin'?`<div class="inline-actions"><button class="mini-btn" type="button" data-brigade-toggle="${b.id}" data-now="${b.available}">${b.available?'⏸ Navbatchilikni to‘xtatish':'▶ Navbatchilikni boshlash'}</button></div>`:''}</div>`).join(''):empty('Brigada yo‘q.');
        if(S.user.role==='admin'){
            $('teamBrigadeSelect').innerHTML=S.brigades.map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join('');
            $('teamWorkerSelect').innerHTML=S.workers.map(w=>`<option value="${w.id}">${esc(w.display_name)}</option>`).join('');
            updateLeaderOptions();
            const pending=(await api('/api/profile-requests')).requests;
            $('profileRequests').innerHTML=pending.length?pending.map(p=>`<div class="line"><strong>#${p.id} ${esc(p.current_name)}</strong> → ${esc(p.proposed_name)}, ${esc(p.proposed_zone)}
               <small>Sabab: ${esc(p.reason)} · ${esc(p.status)}</small>
               ${p.status==='pending'?`<button type="button" class="mini-btn" data-review="${p.id}" data-accept="true">Tasdiqlash</button><button class="mini-btn" type="button" data-review="${p.id}" data-accept="false">Rad etish</button>`:''}</div>`).join(''):empty('Profil so‘rovlari yo‘q.');
        }
    }
    function updateLeaderOptions(){
        const selected=Array.from($('teamWorkerSelect').selectedOptions,x=>({id:x.value,name:x.textContent}));
        const current=$('teamLeaderSelect').value;
        $('teamLeaderSelect').innerHTML=selected.map(w=>`<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
        if(selected.some(w=>w.id===current))$('teamLeaderSelect').value=current;
    }
    function barChart(id,counts){
        const rows=Object.entries(counts||{}).sort((a,b)=>b[1]-a[1]);
        const max=Math.max(1,...rows.map(x=>Number(x[1])));
        $(id).innerHTML=rows.length?rows.map(([name,count])=>`<div class="barline"><span class="barname">${esc(statuses[name]||name)}</span>
          <div class="barbg"><div class="barfill" style="width:${100*count/max}%"></div></div><strong>${count}</strong></div>`).join(''):empty('Statistika hali yo‘q');
    }
    async function loadAnalytics(){
        if(S.user.role!=='admin')return;
        const data=await api('/api/analytics');
        $('statCards').innerHTML=[['Murojaatlar',data.totals.all],['📱 Tasdiqlangan fuqarolar',data.totals.verified_citizens],['🔒 Tasdiqsiz fuqarolar',data.totals.unverified_citizens],['⚠️ Ustuvor',data.totals.urgent],['Biriktirilmagan',data.totals.unassigned],['✅ Yakunlangan',data.totals.resolved],['⏱ O‘rtacha bajarish (soat)',data.totals.avg_resolution_hours]]
            .map(([name,value])=>`<div class="surface"><span class="muted">${name}</span><div class="metric">${Number(value)}</div></div>`).join('');
        barChart('statusChart',data.by_status);barChart('categoryChart',data.by_category);
        barChart('dailyChart',Object.fromEntries((data.daily||[]).map(r=>[r.day,r.n])));
        $('workerMetrics').innerHTML=data.workers.length?data.workers.map(w=>`<tr><td>${esc(w.display_name)}</td><td>${w.active_reports}</td><td>${w.resolved_reports}</td><td>${w.average_rating??'—'} ⭐</td></tr>`).join(''):'<tr><td colspan="4">Hozircha xodim yo‘q</td></tr>';
        $('auditList').innerHTML=data.audit.length?data.audit.map(x=>`<div class="line">${time(x.created_at)} · <strong>${esc(x.actor||'Tizim')}</strong> · ${esc(x.action)} · ${esc(x.subject)}</div>`).join(''):empty('Jurnal hali bo‘sh');
    }
    function accessReport(r){return S.user.role==='admin' || (S.user.role==='worker' && (r.assigned_worker_id===S.user.id || r.assigned_brigade_id));}
    async function openReport(rid){
        const result=await api('/api/reports/'+rid);
        const r=result.report;S.details=r;
        $('detailHeading').textContent='#'+r.id+' · '+r.title;
        const canManage=accessReport(r);
        const commentRows=r.comments.map(c=>`<div class="line"><strong>${esc(c.display_name)}</strong><small>${time(c.created_at)}</small>${esc(c.message)}</div>`).join('')||'<p class="muted">Hali izoh yo‘q</p>';
        const photos=r.photos.map(p=>`<a href="/api/photos/${p.id}" target="_blank" rel="noopener"><img loading="lazy" src="/api/photos/${p.id}" alt="${esc(p.name)}"><span class="sr">${esc(p.name)}</span></a>`).join('')||'<p class="muted">Rasmlar yo‘q</p>';
        let tools='';
        if(canManage && S.user.role==='admin' && r.status!=='resolved')tools+=`<div class="surface"><h4>Mas’ulga biriktirish</h4><div class="inline-actions"><select id="assignType"><option value="worker">Xodim</option><option value="brigade">Brigada</option></select><select id="assignTarget"></select><button type="button" class="btn secondary" data-detail-action="assign">Biriktirish</button><button type="button" class="btn ghost" data-detail-action="recommend">✨ Tavsiya olish</button><button type="button" class="btn primary" data-detail-action="autoassign">⚡ Avtomatik taqsimlash</button></div><div id="recommendArea"></div></div>`;
        if(canManage)tools+=`<div class="surface"><h4>Holatni boshqarish</h4><div class="inline-actions">${r.status==='assigned'?'<button class="btn secondary" data-status="in_progress">▶ Ish boshlandi</button>':''}
            ${r.status==='new' && S.user.role==='admin'?'<button class="btn secondary" data-status="assigned">📌 Biriktirilgan</button>':''}
            ${r.status==='in_progress'?'<button class="btn secondary" data-status="resolved">✅ Yakunlash (foto talab qilinadi)</button>':''}
            ${r.status==='resolved' && S.user.role==='admin'?'<button class="btn secondary" data-status="new">↶ Qayta ochish</button>':''}</div></div>`;
        let rate='';
        if(S.user.role==='citizen' && r.citizen_id===S.user.id && r.status==='resolved' && !r.rating)rate=`<form id="ratingForm" class="surface"><h4>⭐ Bajarilgan ishni baholang</h4><label>Baho <select name="stars"><option value="5">5 — A’lo</option><option value="4">4 — Yaxshi</option><option value="3">3 — O‘rtacha</option><option value="2">2 — Qoniqarsiz</option><option value="1">1 — Yomon</option></select></label><label>Izoh<textarea name="comment" maxlength="700" rows="2"></textarea></label><button class="btn secondary" type="submit">Bahoni saqlash</button></form>`;
        else if(r.rating)rate=`<div class="surface">⭐ <strong>${r.rating.stars}/5</strong> · ${esc(r.rating.comment||'Izohsiz')}</div>`;
        $('detailBody').innerHTML=`<div class="detail-grid"><p><span class="muted">Holat</span><br>${statusChip(r.status)}</p><p><span class="muted">Kategoriya</span><br>${esc(r.category)}</p>
          <p><span class="muted">Tasdiqlar</span><br>${r.confirmations} ${r.priority?'⚠️ Yuqori ustuvorlik':''}</p><p><span class="muted">Yaratilgan</span><br>${time(r.created_at)}</p>
          <p><span class="muted">Xodim</span><br>${esc(r.worker_name||'Belgilanmagan')}</p><p><span class="muted">Brigada</span><br>${esc(r.brigade_name||'Belgilanmagan')}</p></div>
          <p><strong>Muammo:</strong> ${esc(r.description)}</p><p><strong>📍 Manzil:</strong> ${esc(r.address)}<br><small class="muted">${r.lat.toFixed(6)}, ${r.lon.toFixed(6)} · GPS ± ${r.gps_accuracy_m==null?'—':r.gps_accuracy_m+' m'}</small></p>
          <div class="inline-actions"><a class="btn ghost" href="/map.html?point=${encodeURIComponent(r.lat+','+r.lon)}">Xaritada ko‘rish ↗</a></div>
          ${tools}<section class="surface"><h4>📷 Foto-hisobotlar (${r.photos.length}/12)</h4><div class="photo-grid">${photos}</div>
          <form id="uploadForm"><label>Rasm (JPEG, PNG, WebP; max 1.5 MB)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required></label><button type="submit" class="btn secondary">Rasm biriktirish</button></form></section>
          <section class="surface"><h4>💬 Izohlar</h4>${commentRows}<form id="commentForm"><label>Izoh<textarea name="message" rows="2" required maxlength="700" minlength="2"></textarea></label><button type="submit" class="btn ghost">Izoh yuborish</button></form></section>${rate}`;
        if(canManage && S.user.role==='admin'){
            const opts =()=>$('assignTarget').innerHTML=($('assignType').value==='worker'?S.workers:S.brigades)
                .map(x=>`<option value="${x.id}">${esc(x.display_name||x.name)}</option>`).join('');
            $('assignType').addEventListener('change',opts);opts();
        }
        $('detailDialog').showModal();
    }
    async function refreshDetails(){if(S.details)await openReport(S.details.id);await refreshAll();}
    async function viewRecommendations(){
        const data=await api('/api/reports/'+S.details.id+'/recommendations');
        $('recommendArea').innerHTML=`<p class="muted">${esc(data.note)}</p>`+
            (data.workers.length?'<h4>Xodimlar</h4>':'')+data.workers.map(w=>`<div class="line">${esc(w.name)} · ${esc(w.category)} · faol ${w.active_reports} · ball ${w.score}
              <button type="button" class="mini-btn" data-suggest="worker:${w.id}">Tanlash</button></div>`).join('')+
            (data.brigades.length?'<h4>Brigadalar</h4>':'')+data.brigades.map(b=>`<div class="line">${esc(b.name)} · faol ${b.active_reports} · ball ${b.score}
              <button type="button" class="mini-btn" data-suggest="brigade:${b.id}">Tanlash</button></div>`).join('');
    }
    async function readAsBase64(file){
        return await new Promise((resolve,reject)=>{
            const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);
            reader.onerror=()=>reject(new Error('Rasm o‘qilmadi'));reader.readAsDataURL(file);
        });
    }
    async function createReport(e){
        e.preventDefault();const b=formData(e.target);
        if(!b.lat||!b.lon)throw new Error('GPS/xaritadan koordinata tanlang.');
        const payload={...b,lat:Number(b.lat),lon:Number(b.lon),gps_accuracy_m:b.gps_accuracy_m?Number(b.gps_accuracy_m):null};
        const result=await api('/api/reports','POST',payload);
        e.target.reset();alertText('#'+result.id+' murojaat yuborildi',true);showTab('reports');await refreshAll();
    }
    function setup(){
        api('/api/telegram/config').then(conf=>{
            S.tgConfig=conf;
            $('tgLoginForm').hidden=!conf.enabled;
            if(conf.enabled)$('tgStartLink').href='https://t.me/'+conf.username;
        }).catch(()=>{});
        $('tgLoginForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();const d=await api('/api/telegram/login','POST',formData(e.target));
            S.user=d.user;S.csrf=d.csrf;e.target.reset();renderLogin();await refreshAll();
            alertText('Telegram orqali muvaffaqiyatli kirdingiz',true);
        }));
        $('tgLinkForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();await api('/api/telegram/link','POST',formData(e.target));
            e.target.reset();await loadTelegram();await loadPublic();alertText('Telefon bog‘landi!',true);
        }));
        $('tgUnlinkForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();await api('/api/telegram/unlink','POST',formData(e.target));
            e.target.reset();await loadTelegram();await loadPublic();alertText('Telegram bog‘lanishi uzildi',true);
        }));
        [ ['categoryCreate',false],['categoryWorker',true],['categoryBrigade',true]].forEach(([id,optional])=>{
            $(id).innerHTML=(optional?'<option value="">Barcha yo‘nalishlar</option>':'<option value="">Tanlang</option>')+
                cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
        });
        $('loginForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();const d=await api('/api/auth/login','POST',formData(e.target));S.user=d.user;S.csrf=d.csrf;
            e.target.reset();renderLogin();await refreshAll();alertText('Tizimga muvaffaqiyatli kirdingiz',true);
        }));
        $('registerForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();await api('/api/auth/register','POST',formData(e.target));
            e.target.reset();alertText('Hisob yaratildi. Endi login va parol bilan kiring.',true);
        }));
        $('logout').addEventListener('click',guarded(async()=>{await api('/api/auth/logout','POST',{});S.user=null;S.csrf=null;S.telegram=false;renderLogin();clearAlert();}));
        $('tabs').addEventListener('click',e=>{const btn=e.target.closest('button[data-tab]');if(btn&&!btn.hidden)showTab(btn.dataset.tab);});
        $('reportFilter').addEventListener('change',renderReports);
        $('refresh').addEventListener('click',guarded(async()=>{await refreshAll();alertText('Ma’lumotlar yangilandi',true);}));
        $('createForm').addEventListener('submit',guarded(createReport));
        $('reportsList').addEventListener('click',guarded(async e=>{
            const b=e.target.closest('[data-open]');if(b)await openReport(Number(b.dataset.open));
        }));
        $('publicList').addEventListener('click',guarded(async e=>{
            const b=e.target.closest('[data-confirm]');if(!b)return;
            const d=await api('/api/reports/'+Number(b.dataset.confirm)+'/confirm','POST',{});
            alertText('Tasdiq qabul qilindi. Jami '+d.confirmations+' ta',true);await loadPublic();
        }));
        $('notificationsList').addEventListener('click',guarded(async e=>{
            const b=e.target.closest('[data-notif-report]');if(b)await openReport(Number(b.dataset.notifReport));
        }));
        $('readNotifications').addEventListener('click',guarded(async()=>{await api('/api/notifications/read','POST',{});await loadNotifications();}));
        $('closeDialog').addEventListener('click',()=>$('detailDialog').close());
        $('detailDialog').addEventListener('click',e=>{if(e.target===$('detailDialog'))$('detailDialog').close();});
        $('detailBody').addEventListener('click',guarded(async e=>{
            const b=e.target.closest('[data-status],[data-detail-action],[data-suggest]');if(!b||!S.details)return;
            const rid=S.details.id;
            if(b.dataset.status){await api('/api/reports/'+rid+'/status','POST',{status:b.dataset.status});await refreshDetails();return;}
            if(b.dataset.detailAction==='recommend'){await viewRecommendations();return;}
            if(b.dataset.detailAction==='autoassign'){
                const a=await api('/api/reports/'+rid+'/autoassign','POST',{});
                await refreshDetails();alertText('Avtomatik taqsimlandi: '+a.assigned_to+' #'+a.id,true);return;
            }
            if(b.dataset.suggest){const [type,id]=b.dataset.suggest.split(':');$('assignType').value=type;
                $('assignType').dispatchEvent(new Event('change'));$('assignTarget').value=id;return;}
            if(b.dataset.detailAction==='assign'){
                const target=$('assignTarget').value;if(!target)throw new Error('Avval xodim yoki brigada yarating.');
                const key=$('assignType').value==='worker'?'worker_id':'brigade_id';
                await api('/api/reports/'+rid+'/assign','POST',{[key]:Number(target)});await refreshDetails();
            }
        }));
        $('detailBody').addEventListener('submit',guarded(async e=>{
            e.preventDefault();if(!S.details)return;
            const rid=S.details.id;
            if(e.target.id==='commentForm'){
                await api('/api/reports/'+rid+'/comments','POST',formData(e.target));
            }else if(e.target.id==='ratingForm'){
                const b=formData(e.target);await api('/api/reports/'+rid+'/rate','POST',{stars:Number(b.stars),comment:b.comment});
            }else if(e.target.id==='uploadForm'){
                const file=e.target.elements.photo.files[0];
                if(!file)throw new Error('Rasmni tanlang');
                if(file.size>1_500_000)throw new Error('Rasm 1.5 MB dan katta');
                if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('JPEG, PNG yoki WebP kerak');
                const data=await readAsBase64(file);
                await api('/api/reports/'+rid+'/photos','POST',{name:file.name.slice(0,90),mime:file.type,data});
            }
            await refreshDetails();
        }));
        $('toggleAvailable').addEventListener('click',guarded(async()=>{
            await api('/api/workers/'+S.user.id+'/availability','POST',{available:!S.user.available});
            const me=await api('/api/auth/me');S.user=me.user;S.csrf=me.csrf;renderLogin();alertText('Navbatchilik holati yangilandi',true);
        }));
        $('profileForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();await api('/api/profile-requests','POST',formData(e.target));
            alertText('Profil ma’lumoti adminga tasdiqqa yuborildi',true);e.target.elements.reason.value='';
        }));
        $('newWorkerForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();await api('/api/workers','POST',formData(e.target));e.target.reset();await loadTeam();
            alertText('Yangi xodim yaratildi. Parolni xodimga xavfsiz yetkazing.',true);
        }));
        $('newBrigadeForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();const b=formData(e.target);b.capacity=Number(b.capacity);
            await api('/api/brigades','POST',b);e.target.reset();await loadTeam();alertText('Brigada yaratildi',true);
        }));
        $('teamWorkerSelect').addEventListener('change',updateLeaderOptions);
        $('brigadesList').addEventListener('click',guarded(async e=>{
            const b=e.target.closest('[data-brigade-toggle]');if(!b)return;
            await api('/api/brigades/'+b.dataset.brigadeToggle+'/availability','POST',{available:b.dataset.now==='0'});
            await loadTeam();alertText('Brigada navbatchiligi yangilandi',true);
        }));
        $('membersForm').addEventListener('submit',guarded(async e=>{
            e.preventDefault();const bid=Number($('teamBrigadeSelect').value);
            if(!bid)throw new Error('Brigada yo‘q');
            const ids=Array.from($('teamWorkerSelect').selectedOptions,x=>Number(x.value));
            await api('/api/brigades/'+bid+'/members','POST',{worker_ids:ids,leader_id:Number($('teamLeaderSelect').value)});await loadTeam();alertText('Brigada tarkibi saqlandi',true);
        }));
        $('profileRequests').addEventListener('click',guarded(async e=>{
            const b=e.target.closest('[data-review]');if(!b)return;
            await api('/api/profile-requests/'+b.dataset.review+'/review','POST',{accept:b.dataset.accept==='true'});
            await loadTeam();alertText('So‘rov ko‘rib chiqildi',true);
        }));
        // Near-real-time refresh while the tab is visible. No continuous GPS tracking.
        setInterval(()=>{if(!document.hidden && S.user){guarded(async()=>{
            S.reports=(await api('/api/reports')).reports;renderReports();await loadNotifications();
            if(S.user.role==='admin' && S.tab==='analytics')await loadAnalytics();
        })();}},25000);
        window.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.user)guarded(loadNotifications)();});
        loadMe().catch(e=>alertText('Serverga ulanish xatosi: '+e.message));
    }
    setup();
})();
