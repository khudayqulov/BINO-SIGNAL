/* v21 Citizen phone verification; no personal number may be arbitrarily changed. */
'use strict';
(() => {
    const input=document.querySelector('#report-form input[name="phone"]');
    const status=document.getElementById('phone-verify-status');
    const verifyForm=document.getElementById('phone-code-form');
    const help=document.getElementById('phone-verify-help');
    if(!input || !status || !verifyForm)return;
    function T(uz,ru){return document.documentElement.lang==='ru'?ru:uz;}
    async function refresh(){
        try {
            const result=await req('/citizen/phone/status');
            if(result.verified){
                input.value=result.phone;input.readOnly=true;input.title=T('Telegramda tasdiqlangan raqam','Номер подтверждён через Telegram');
                status.textContent=T('✅ PROFIL TASDIQLANDI · Telefon: ','✅ ПРОФИЛЬ ПОДТВЕРЖДЁН · Телефон: ')+result.phone;
                verifyForm.classList.add('hidden');help.classList.add('hidden');
            }else{
                input.readOnly=false;input.placeholder='+998 90 123 45 67';
                status.textContent=T('🔒 Murojaat uchun raqamingizni Telegram bot orqali tasdiqlang.',
                    '🔒 Для обращения подтвердите свой номер через Telegram-бота.');
                verifyForm.classList.remove('hidden');help.classList.remove('hidden');
            }
        } catch(e){status.textContent=T('Telefon tekshiruvida xato: ','Ошибка проверки: ')+e.message;}
    }
    async function submitCode(){
        const button=document.getElementById('phone-code-btn');button.disabled=true;
        status.textContent=T('Tekshirilmoqda…','Проверяем…');
        try{
            await req('/citizen/phone/confirm',{method:'POST',body:JSON.stringify({code:document.getElementById('phone-code-input').value.trim()})});
            document.getElementById('phone-code-input').value='';await refresh();
        }catch(err){status.textContent=err.message;}finally{button.disabled=false;}
    }
    document.getElementById('phone-code-btn').addEventListener('click',submitCode);
    document.getElementById('phone-code-input').addEventListener('keydown',e=>{
        if(e.key==='Enter'){e.preventDefault();submitCode();}
    });
    req('/meta').then(data => {
        if(!data.bot_username)return;
        const link=document.createElement('a');
        link.href='https://t.me/'+data.bot_username;
        link.target='_blank';link.rel='noopener noreferrer';
        link.textContent=T('🤖 Telegram botni ochish ↗','🤖 Открыть Telegram-бота ↗');
        link.className='btn btn-light';link.style.margin='7px 0 12px';
        help.before(link);
    }).catch(()=>{});
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refresh();
    });

    refresh();
})();
