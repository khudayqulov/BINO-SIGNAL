/* BINO SIGNAL v16 | Staff-only private Telegram chat verification. */
'use strict';
(function(){
    const node=id=>document.getElementById(id);
    const T=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    let connected=false;
    function labels(){
        node('tg-title').textContent=T('Telegram bildirishnomalari','Уведомления Telegram');
        node('tg-help').textContent=T('Telegram bildirishnomalarini ulash uchun kod oling va uni botga /link KOD ko‘rinishida yuboring.','Для подключения уведомлений получите код и отправьте боту команду /link КОД.');
        node('tg-command-label').textContent=T('Buyruqni BINO SIGNAL botining shaxsiy chatiga yuboring (10 daqiqa amal qiladi):','Отправьте команду в личный чат бота BINO SIGNAL (действует 10 минут):');
        node('tg-warning').textContent=T('⚠️ Kodni boshqa odamga bermang.','⚠️ Не передавайте код другим людям.');
        node('tg-generate').textContent=T('🔗 Kod olish','🔗 Получить код');
        node('tg-unlink').textContent=T('Ulanishni uzish','Отвязать');
        node('tg-close').textContent=T('Yopish','Закрыть');
        node('tg-recent-title').textContent=T('Oxirgi bildirishnomalar','Последние уведомления');
        node('tg-refresh').textContent=T('↻ Yangilash','↻ Обновить');
        node('staff-telegram-open').setAttribute('aria-label',T('Telegram bildirishnomalari','Уведомления Telegram'));
        node('staff-telegram-open').title=node('staff-telegram-open').getAttribute('aria-label');
    }
    async function call(path,options={}){
        if(!S.token)throw Error(T('Avval tizimga kiring.','Сначала войдите.'));
        return req('/staff/telegram'+path,{...options,staff:true});
    }
    function state(linked){
        connected=linked;
        node('tg-link-state').textContent=linked?T('✅ Telegram akkaunti ulangan.','✅ Аккаунт Telegram подключён.'):T('🔔 Telegram hali ulanmagan.','🔔 Telegram ещё не подключён.');
        node('tg-generate').classList.toggle('hidden',linked);
        node('tg-unlink').classList.toggle('hidden',!linked);
        if(linked)node('tg-code-panel').classList.add('hidden');
    }
    async function check(){
        const box=node('tg-feedback');box.textContent='';
        try{state((await call('')).linked);}catch(error){box.textContent=error.message;}
    }
    async function loadRecent(){
        const list=node('tg-recent-list');
        list.textContent=T('Yuklanmoqda…','Загрузка…');
        try{
            const notes=await req('/staff/notifications',{staff:true});
            list.replaceChildren();
            if(!notes.length){const empty=document.createElement('p');empty.textContent=T('Hozircha yangi bildirishnoma yo‘q.','Пока нет уведомлений.');list.append(empty);return;}
            for(const note of notes.slice(0,8)){
                const card=document.createElement('article');card.className='tg-note';
                const badge=document.createElement('small');
                badge.textContent=(note.kind==='profile_review'?T('👤 Profilni tekshirish','👤 Проверка профиля'):T('🛠️ Vazifa','🛠️ Задание'))+' · '+(note.delivered?T('Telegramga yuborildi','Отправлено в Telegram'):T('Navbatda','В очереди'));
                const text=document.createElement('p');text.textContent=note.text||'';
                card.append(badge,text);list.append(card);
            }
        }catch(err){list.textContent=err.message;}
    }
    async function generate(){
        const button=node('tg-generate');button.disabled=true;node('tg-feedback').textContent='';
        try{
            const result=await call('/code',{method:'POST'});
            node('tg-link-command').textContent=result.command;
            node('tg-code-panel').classList.remove('hidden');
        }catch(err){node('tg-feedback').textContent=err.message;}
        finally{button.disabled=false;}
    }
    async function unlink(){
        if(!window.confirm(T('Telegram ulanishini uzamizmi?','Отвязать Telegram?')))return;
        try{await call('',{method:'DELETE'});state(false);node('tg-feedback').textContent=T('Ulanish uzildi.','Подключение отключено.');}
        catch(err){node('tg-feedback').textContent=err.message;}
    }
    function close(){node('telegram-modal').classList.add('hidden');node('tg-link-command').textContent='';node('tg-code-panel').classList.add('hidden');}
    node('staff-telegram-open').addEventListener('click',()=>{if(!S.staff)return;labels();node('telegram-modal').classList.remove('hidden');check();loadRecent();});
    node('tg-generate').addEventListener('click',generate);
    node('tg-unlink').addEventListener('click',unlink);
    node('tg-refresh').addEventListener('click',loadRecent);
    node('tg-close').addEventListener('click',close);
    node('telegram-modal').addEventListener('click',e=>{if(e.target===e.currentTarget)close();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!node('telegram-modal').classList.contains('hidden'))close();});
    document.querySelectorAll('.staff-lang-trigger').forEach(b=>b.addEventListener('click',()=>setTimeout(()=>{labels();if(!node('telegram-modal').classList.contains('hidden'))state(connected);},0)));
})();
