/* BINO SIGNAL v20 · Admin-provisioned staff with one-time temporary credentials. */
'use strict';
(function(){
    const E=id=>document.getElementById(id);
    const T=(uz,ru)=>language==='ru'?ru:uz;
    let secretTimer=null;
    function clearSecret(){
        if(secretTimer){clearTimeout(secretTimer);secretTimer=null;}
        E('onboard-created-login').textContent='';
        E('onboard-created-password').textContent='';
        E('dispatch-new-credentials').classList.add('hidden');
        E('onboard-instructions').classList.remove('hidden');
    }
    function translations(){
        const fields={
            'staff-add-nav-label':['Xodim qo‘shish','Добавить сотрудника'],
            'onboard-title':['👷 Xodim qo‘shish','👷 Добавить сотрудника'],
            'onboard-intro':['Xodimning ismi va loginini belgilang. Bir martalik parol tizim tomonidan xavfsiz yaratiladi.','Укажите имя и логин сотрудника. Временный одноразовый пароль генерируется автоматически.'],
            'onboard-form-title':['Yangi xodim ma’lumotlari','Данные нового сотрудника'],
            'onboard-password-note':['🔐 Vaqtinchalik parol avtomatik yaratiladi va faqat bir marta ko‘rsatiladi. Xodim birinchi kirishda uni almashtiradi.','🔐 Временный пароль генерируется автоматически и показывается один раз. При первом входе сотрудник его заменит.'],
            'onboard-step-title':['02 / MAXFIY PAROL','02 / СЕКРЕТНЫЙ ПАРОЛЬ'],
            'onboard-side-title':['Bir martalik kirish','Первый вход'],
            'onboard-side-desc':['Yaratilgach, login va vaqtinchalik parol shu yerda ko‘rinadi. Parol bazaga ochiq holda yozilmaydi.','После создания здесь появятся логин и временный пароль. Пароль не хранится в открытом виде.'],
            'onboard-login-label':['Login','Логин'],
            'onboard-temporary-label':['Vaqtinchalik parol','Временный пароль'],
            'onboard-secret-warning':['⚠️ Parolni xodimga xavfsiz yo‘l bilan bering. Bu yerda qayta ko‘rsatilmaydi.','⚠️ Передайте пароль сотруднику по безопасному каналу. Здесь повторно он не появится.'],
            'onboard-hide-secret':['✕ Yashirish','✕ Скрыть'],
            'onboard-flow':['1. Admin login tanlaydi.\n2. Tizim vaqtinchalik parol beradi.\n3. Xodim kirib yangi parol o‘rnatadi.','1. Админ задаёт логин.\n2. Система выдаёт временный пароль.\n3. Сотрудник устанавливает новый пароль.']
        };
        for(const [id,txt] of Object.entries(fields))if(E(id))E(id).textContent=T(...txt);
    }
    window.binoOnboardOnMode=mode=>{if(mode!=='create')clearSecret();};
    window.binoOnboardOnLang=translations;
    E('staff-add-tab').addEventListener('click',()=>{
        if(S.staff?.role!=='admin')return;
        window.binoDirectoryMode('create');
        if(window.binoDispatchOnLang)window.binoDispatchOnLang();
        translations();
        E('dispatch-new-form').elements.display_name.focus();
    });
    E('onboard-hide-secret').addEventListener('click',clearSecret);
    E('dispatch-new-form').addEventListener('submit',async e=>{
        e.preventDefault();
        if(S.staff?.role!=='admin')return;
        const form=e.currentTarget, button=E('dispatch-create-worker'),msg=E('dispatch-new-feedback');
        clearSecret();
        const input=new FormData(form);
        const body={display_name:String(input.get('display_name')||'').trim(),
            username:String(input.get('username')||'').trim(),
            categories:input.getAll('categories').map(String),
            zone:String(input.get('zone')||'').trim(),
            capacity:Number(input.get('capacity')),
            available:input.has('available')};
        button.disabled=true;msg.textContent=T('Xodim yaratilmoqda…','Создаём сотрудника…');
        try{
            const employee=await req('/staff/admin/workers',{method:'POST',staff:true,body:JSON.stringify(body)});
            form.reset();
            E('onboard-created-login').textContent=employee.username;
            E('onboard-created-password').textContent=employee.temporary_password;
            E('dispatch-new-credentials').classList.remove('hidden');
            E('onboard-instructions').classList.add('hidden');
            msg.textContent=T('✅ Xodim yaratildi. Login va vaqtinchalik parolni hozir xavfsiz tarzda yetkazing.','✅ Сотрудник создан. Передайте логин и временный пароль по защищённому каналу.');
            secretTimer=setTimeout(clearSecret,120000);
        }catch(error){msg.textContent=error.message;}
        finally{button.disabled=false;}
    });
    translations();
})();
