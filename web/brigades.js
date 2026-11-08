/* BINO SIGNAL v15 — brigades: role-protected API + bilingual admin UI. */
'use strict';
(function(){
    const $ = id => document.getElementById(id);
    const esc = s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const t = (uz,ru) => language==='ru'?ru:uz;
    let teams=[],workers=[],editing=null;
    function translate(){
        const entries={
            'brigade-heading-text':['👷‍♂️ Brigadalar markazi','👷‍♂️ Управление бригадами'],
            'brigade-heading-help':['2–12 xodimdan brigada tuzing. Rahbar ishni boshlaydi va yakuniy hisobotni yuboradi.','Создавайте бригады от 2 до 12 человек. Руководитель начинает работу и отправляет отчёт.'],
            'brigade-editor-title':[editing?'⚙️ Brigadani tahrirlash':'＋ Yangi brigada yaratish',editing?'⚙️ Редактировать бригаду':'＋ Создать бригаду'],
            'brigade-name-label':['Brigada nomi','Название бригады'],
            'brigade-leader-label':['Brigada rahbari','Руководитель бригады'],
            'brigade-members-label':['A’zolar (rahbar bilan kamida 2 kishi)','Участники (не менее 2 человек с руководителем)'],
            'brigade-active-text':['Brigada faol','Бригада активна'],
            'brigade-save':[editing?'O‘zgarishlarni saqlash':'＋ Brigadani yaratish',editing?'Сохранить изменения':'＋ Создать бригаду'],
            'brigade-cancel':['Bekor qilish','Отмена']
        };
        for(const [id,pair] of Object.entries(entries)){const el=$(id);if(el)el.textContent=t(...pair);}
        render();
    }
    function workerName(id){return workers.find(w=>w.id===id)?.name||'—';}
    function memberInputs(selected=[]){
        $('brigade-members').innerHTML=workers.map(w=>`<label class="brigade-member-option"><input type="checkbox" value="${w.id}" ${selected.includes(w.id)?'checked':''}><span>👤 ${esc(w.name)}</span><small>${w.open_tasks}/${w.capacity}</small></label>`).join('');
        $('brigade-leader').innerHTML='<option value="">'+t('Rahbarni tanlang','Выберите руководителя')+'</option>'+workers.map(w=>`<option value="${w.id}">${esc(w.name)}</option>`).join('');
    }
    function render(){
        $('brigade-count').textContent=String(teams.length);
        $('brigade-list').innerHTML=teams.length?teams.map(team=>`<article class="brigade-card"><div class="brigade-card-top"><span class="brigade-icon">👷‍♂️</span><span class="brigade-state ${team.active?'is-active':''}">${team.active?t('Faol','Активна'):t('Nofaol','Неактивна')}</span></div><h4>${esc(team.name)}</h4><p>★ ${t('Rahbar','Руководитель')}: <b>${esc(workerName(team.leader_id))}</b></p><div class="brigade-chips">${team.members.map(m=>`<span class="brigade-chip">${m.is_leader?'★ ':''}${esc(m.name)}</span>`).join('')}</div><button type="button" class="btn btn-light brigade-edit-btn" data-edit-team="${team.id}">${t('⚙️ Sozlash','⚙️ Настроить')}</button></article>`).join(''):
        `<p class="brigade-empty">${t('Hozircha brigadalar yaratilmagan. Yangi brigada yarating.','Бригад пока нет. Создайте первую бригаду.')}</p>`;
    }
    function edit(team){
        editing=team?.id||null;
        memberInputs((team?.members||[]).map(m=>m.id));
        const form=$('brigade-form');form.elements.name.value=team?.name||'';
        $('brigade-leader').value=team?String(team.leader_id):'';
        $('brigade-active').checked=team?team.active:true;
        $('brigade-cancel').classList.toggle('hidden',!editing);
        $('brigade-feedback').textContent='';
        $('brigade-editor').open=true;translate();
    }
    async function load(){
        if(S.staff?.role!=='admin')return;
        try{
            const [list,board]=await Promise.all([req('/staff/brigades',{staff:true}),req('/staff/dispatch/board?page=1&per_page=1',{staff:true})]);
            teams=list;workers=board.workers;
            const selected=[...$('brigade-members').querySelectorAll('input:checked')].map(c=>Number(c.value));
            const leader=$('brigade-leader').value;
            memberInputs(selected);
            if(leader)$('brigade-leader').value=leader;
            render();
        }catch(error){$('brigade-list').textContent=error.message;}
    }
    $('dispatch-tab').addEventListener('click',()=>{load();translate();});
    $('dispatch-refresh').addEventListener('click',load);
    $('brigade-list').addEventListener('click',event=>{
        const btn=event.target.closest('[data-edit-team]');
        if(btn){const team=teams.find(x=>x.id===Number(btn.dataset.editTeam));if(team)edit(team);}
    });
    $('brigade-cancel').addEventListener('click',()=>edit(null));
    $('brigade-leader').addEventListener('change',event=>{
        const box=$('brigade-members').querySelector(`input[value="${event.target.value}"]`);
        if(box)box.checked=true;
    });
    $('brigade-form').addEventListener('submit',async event=>{
        event.preventDefault();
        const form=event.currentTarget;
        const leader_id=Number($('brigade-leader').value);
        const member_ids=[...$('brigade-members').querySelectorAll('input:checked')].map(x=>Number(x.value));
        const message=$('brigade-feedback');
        if(!leader_id||!member_ids.includes(leader_id)||member_ids.length<2||member_ids.length>12){
            message.textContent=t('2–12 a’zo tanlang va rahbar ham a’zo bo‘lsin.','Выберите 2–12 участников, включая руководителя.');return;
        }
        const button=$('brigade-save');button.disabled=true;
        try{
            await req(editing?'/staff/brigades/'+editing:'/staff/brigades',{
                method:editing?'PUT':'POST',staff:true,body:JSON.stringify({
                    name:form.elements.name.value.trim(),leader_id,member_ids,active:$('brigade-active').checked})});
            edit(null);await load();$('dispatch-refresh').click();
            toast(t('✅ Brigada saqlandi','✅ Бригада сохранена'));
        }catch(error){message.textContent=error.message;}
        finally{button.disabled=false;}
    });
    window.binoBrigadesOnLang=translate;
    // Existing one-click UZ/RU switch: update this view on the same event.
    document.querySelectorAll('.staff-lang-trigger').forEach(button=>button.addEventListener('click',translate));
    translate();
})();
