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
    const revoke = $('#citizen-revoke');
    revoke.textContent = t('Boshqa qurilmalardan chiqish','Выйти на других устройствах');
    revoke.addEventListener('click', async () => {
        if (!confirm(t('Boshqa qurilmalardagi sessiyalar yopilsinmi?', 'Завершить остальные сеансы?'))) return;
        revoke.disabled = true;
        try {
            const result = await call('sessions/revoke-others','POST',{});
            $('#citizen-revoke-status').textContent = t('Yopilgan sessiyalar soni — ', 'Завершено сеансов — ') + result.revoked;
        } catch (error) {
            $('#citizen-revoke-status').textContent = error.message;
        } finally { revoke.disabled = false; }
    });
    $('#citizen-v32-logout').addEventListener('click',async()=>{
        const btn=$('#citizen-v32-logout');btn.disabled=true;
        try{await call('logout','POST',{});
            document.getElementById('report-phone').value = '';
            document.getElementById('phone-code-input').value = '';
            $('#citizen-v32-verified-phone').textContent = '';
            $('#citizen-v32-edit-name').value = '';
            $('#citizen-v32-greeting').textContent = '';
            name.value = '';
            document.getElementById('keep-photo').checked = false;
            document.getElementById('report-draft-discard').click();
            document.getElementById('track-form').reset();
            document.getElementById('track-result').replaceChildren();
            document.getElementById('success-card').replaceChildren();
            document.getElementById('success-card').classList.add('hidden');
            clearTrackedPhoto();
            showLogin();code.value='';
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
