/* BINO SIGNAL v33: verified website number from bot; no SMS provider required. */
'use strict';
(() => {
    const field=document.querySelector('#report-form input[name="phone"]');
    const status=document.getElementById('phone-verify-status');
    const cabinet=document.getElementById('tg-open-cabinet');
    if(!field || !status)return;
    const t=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    let confirmed='';
    async function refresh(){
        try{
            const r=await fetch('/api/citizen/phone/status',{credentials:'same-origin'});
            const payload=await r.json();
            if(payload.verified){
                confirmed=payload.phone;field.value=confirmed;field.readOnly=true;
                status.textContent=t('✅ Telegram orqali raqamingiz tasdiqlangan.','✅ Ваш номер подтверждён через Telegram.');
            }else{
                confirmed='';field.readOnly=false;
                status.textContent=t('🔐 Murojaat uchun bot orqali raqamingizni tasdiqlang.','🔐 Подтвердите номер через бота, чтобы отправить обращение.');
            }
        }catch(_){status.textContent=t('Tekshiruv vaqtincha ishlamayapti.','Проверка временно недоступна.');}
    }
    cabinet?.addEventListener('click',()=>document.querySelector('.navbtn[data-page="track"]')?.click());
    document.getElementById('report-form')?.addEventListener('reset',()=>{
        if(confirmed)setTimeout(()=>{field.value=confirmed;field.readOnly=true;},0);
    });
    window.addEventListener('bino:citizen-changed',refresh);
    // Refresh verification after returning from Telegram.
    window.addEventListener('pageshow', refresh);

    window.addEventListener('focus', refresh);

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            refresh();
        }
    });

    // Temporarily check verification after opening Telegram.
    const botLink = document.querySelector('[data-bino-login-bot]');

    let pollTimer = null;

    botLink?.addEventListener('click', () => {
        if (pollTimer) clearInterval(pollTimer);

        let attempts = 0;

        pollTimer = setInterval(() => {
            attempts++;

            if (attempts > 36 || confirmed) {
                clearInterval(pollTimer);
                pollTimer = null;
                return;
            }

            if (!document.hidden) {
                refresh();
            }
        }, 5000);
    });

    refresh();
})();
