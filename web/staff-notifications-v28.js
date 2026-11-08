/* Staff in-website notifications, no external messaging service. */
'use strict';
(() => {
    const el=id=>document.getElementById(id);
    const modal=el('web-notify-modal');const open=el('staff-notifications-open');
    if(!modal||!open)return;
    const T=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    function close(){modal.classList.add('hidden');}
    async function refresh(){
        const box=el('web-notify-list');box.textContent=T('Yuklanmoqda…','Загрузка…');
        if(!S.token){box.textContent=T('Avval tizimga kiring.','Сначала войдите.');return;}
        try{
            const notes=await req('/staff/notifications',{staff:true});box.replaceChildren();
            if(!notes.length){const p=document.createElement('p');p.textContent=T('Hozircha bildirishnoma yo‘q.','Пока уведомлений нет.');box.append(p);return;}
            for(const note of notes.slice(0,20)){
                const card=document.createElement('article');card.className='tg-note';
                const tag=document.createElement('small');tag.textContent=note.kind==='profile_review'
                    ?T('👤 Profilni tekshirish','👤 Проверка профиля')
                    :T('🛠️ Vazifa','🛠️ Задание');
                const msg=document.createElement('p');msg.textContent=note.text||'';
                card.append(tag,msg);box.append(card);
            }
        }catch(e){box.textContent=e.message;}
    }
    open.addEventListener('click',()=>{if(!S.token)return;modal.classList.remove('hidden');refresh();});
    el('web-notify-refresh').addEventListener('click',refresh);
    el('web-notify-close').addEventListener('click',close);
    modal.addEventListener('click',e=>{if(e.target===modal)close();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!modal.classList.contains('hidden'))close();});
    document.querySelectorAll('.staff-lang-trigger').forEach(b=>b.addEventListener('click',()=>setTimeout(()=>{
        el('webnotify-title').textContent=T('Saytdagi bildirishnomalar','Уведомления на сайте');
        el('webnotify-help').textContent=T('Yangi vazifalar va administrator xabarlari shu yerda ko‘rinadi.',
            'Здесь отображаются новые задания и сообщения администратора.');
        el('web-notify-heading').textContent=T('Oxirgi bildirishnomalar','Последние уведомления');
        el('web-notify-refresh').textContent=T('↻ Yangilash','↻ Обновить');
        el('web-notify-close').textContent=T('Yopish','Закрыть');
    },0)));
})();
