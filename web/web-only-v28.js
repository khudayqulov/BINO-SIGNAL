/* BINO SIGNAL website-only PWA bootstrap. No Telegram dependency. */
'use strict';
(() => {
    const status=document.getElementById('phone-verify-status');
    const T=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    async function updatePhoneNotice(){
        if(!status)return;
        try {
            const res=await fetch('/api/meta',{credentials:'same-origin'});
            if(!res.ok)throw Error();
            const meta=await res.json();
            status.textContent=meta.phone_verification_required
                ?T('🔒 Telefon tasdiqlash xizmati hali ulanmagan. Murojaat yuborish vaqtincha cheklangan.',
                    '🔒 Подтверждение номера пока не подключено. Отправка обращений временно ограничена.')
                :T('ℹ️ Sinov rejimi: kiritilgan telefon raqami hali SMS orqali tasdiqlanmaydi.',
                    'ℹ️ Тестовый режим: номер телефона пока не подтверждается по SMS.');
        }catch {status.textContent=T('Telefon tekshiruvi holatini olishda xato.','Не удалось проверить статус подтверждения телефона.');}
    }
    if(!document.getElementById('sms-send'))updatePhoneNotice();
    const supported='serviceWorker' in navigator;
    if(supported && (location.protocol==='https:' || location.hostname==='localhost' || location.hostname==='127.0.0.1')){
        window.addEventListener('load',()=>navigator.serviceWorker.getRegistrations()
    .then(registrations => Promise.all(
        registrations
            .filter(reg => reg.scope.startsWith(location.origin + '/'))
            .map(reg => reg.unregister())
    ))
    .catch(()=>{}),{once:true});
    }
})();
