/* BINO SIGNAL v2: Personal progress feed, in-page camera, map actions. */
'use strict';
let capturedPhoto = null;
let cameraStream = null;
let photoObjectUrl = null;
const cameraVideo = document.getElementById('camera-video');

function stopCamera() {
    if(cameraStream) cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
    if(cameraVideo) {cameraVideo.pause();cameraVideo.srcObject = null;}
    document.getElementById('camera-shell').classList.add('hidden');
}
function clearPhoto() {
    capturedPhoto = null;
    document.getElementById('photo-file').value = '';
    document.getElementById('native-camera').value = '';
    if(photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
    photoObjectUrl = null;
    document.getElementById('preview-img').removeAttribute('src');
    document.getElementById('photo-preview').classList.add('hidden');
}
function choosePhoto(file) {
    if(!file) return;
    if(!file.type.startsWith('image/')) {toast('Faqat rasm fayllari mumkin'); return;}
    if(file.size > 6*1024*1024) {toast('Rasm 6 MB dan oshmasin'); return;}
    clearPhoto();
    capturedPhoto = file;
    photoObjectUrl = URL.createObjectURL(file);
    document.getElementById('preview-img').src = photoObjectUrl;
    document.getElementById('photo-info').textContent = `${file.name} · ${(file.size/1024/1024).toFixed(2)} MB`;
    document.getElementById('photo-preview').classList.remove('hidden');
    stopCamera();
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
    const c=document.createElement('canvas');
    let w=cameraVideo.videoWidth, h=cameraVideo.videoHeight;
    const scale=Math.min(1,1800/Math.max(w,h));
    c.width=Math.round(w*scale);c.height=Math.round(h*scale);
    c.getContext('2d').drawImage(cameraVideo,0,0,c.width,c.height);
    c.toBlob(blob=> {
        if(!blob){toast('Surat saqlanmadi');return;}
        choosePhoto(new File([blob],`bino-surat-${Date.now()}.jpg`,{type:'image/jpeg'}));
    },'image/jpeg',0.82);
}
// v19: Owner-only live work updates and verified responsible staff info.
function ownerTr(uz,ru){return document.documentElement.lang==='ru'?ru:uz;}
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

    return `<div class="owner-report-top"><div class="row between"><span class="issue-meta issue-location-v71" title="${esc(i.code)}">${esc(window.BinoIssueLocation.label(i))}</span>${priorityBadge(i.priority)}</div><h3 class="user-content">${esc(i.title)}</h3><div class="row between"><span class="badge" data-status="${esc(i.status)}">${esc(ownerStatus(i.status))}</span><span class="issue-meta">👥 ${Number(i.votes)||0}</span></div><p class="issue-meta">📍 <span class="user-content">${esc(i.address||ownerTr('Xaritadagi nuqta','Точка на карте'))}</span></p></div>${ownerPhoto}${assignee}${latest}<section class="owner-work-history"><h4>🕘 ${ownerTr('Murojaatning bajarilish jarayoni','Ход выполнения обращения')}</h4><ol class="timeline">${timeline||'<li>—</li>'}</ol></section>${rateBlock}`;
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
