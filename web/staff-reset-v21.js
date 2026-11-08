/* BINO SIGNAL v21 · Only staff-admin can reset a worker account. */
'use strict';
(() => {
    const E=id=>document.getElementById(id);
    const form=E('staff-reset-form');if(!form)return;
    const choice=E('reset-worker-choice'),box=E('reset-credentials');
    let hideTimer=null;
    const T=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    function hide(){clearTimeout(hideTimer);box.classList.add('hidden');E('reset-temporary-password').textContent='';}
    async function load(){
        if(S.staff?.role!=='admin')return;
        try{
            const result=await req('/staff/dispatch/board',{staff:true});
            const rows=result.workers||[];
            choice.replaceChildren(new Option(T('— Xodim —','— Сотрудник —'),''));
            rows.forEach(x=>choice.append(new Option(x.name+' ('+x.username+')',String(x.id))));
        }catch(error){E('reset-result').textContent=error.message;}
    }
    window.binoStaffResetOnLang=()=>{
        const fields={
            'reset-heading':['🔐 Xodim parolini tiklash','🔐 Сброс пароля сотрудника'],
            'reset-help':['Xodim parolini unutsa, administrator yangi bir martalik parol beradi. Eski sessiyalar darhol tugatiladi.','Если сотрудник забыл пароль, администратор выдаёт новый временный пароль. Старые сеансы завершаются.'],
            'reset-worker-label':['Xodimni tanlang','Выберите сотрудника'],
            'reset-submit':['Yangi vaqtinchalik parol berish','Выдать новый временный пароль'],
            'reset-pass-label':['Bir marta ko‘rsatiladigan parol','Пароль показывается один раз'],
            'reset-hide':['✕ Yashirish','✕ Скрыть']
        };
        Object.entries(fields).forEach(([id,words])=>{E(id).textContent=T(...words);});
    };
    E('staff-add-tab')?.addEventListener('click',()=>{hide();load();window.binoStaffResetOnLang();});
    E('reset-hide').addEventListener('click',hide);
    form.addEventListener('submit',async e=>{
        e.preventDefault();hide();
        const id=Number(choice.value);if(!Number.isInteger(id)||id<=0)return;
        if(!confirm(T('Xodimning eski paroli va barcha sessiyalarini bekor qilamizmi?',
                      'Сбросить пароль и завершить все сеансы сотрудника?')))return;
        const btn=E('reset-submit');btn.disabled=true;
        try{
            const data=await req('/staff/admin/workers/'+id+'/reset-password',{method:'POST',staff:true});
            E('reset-temporary-password').textContent=data.temporary_password;
            box.classList.remove('hidden');
            E('reset-result').textContent=T('✅ Vaqtinchalik parolni xodimga xavfsiz yetkazing.','✅ Передайте временный пароль сотруднику безопасно.');
            hideTimer=setTimeout(hide,90000);
        }catch(error){E('reset-result').textContent=error.message;}finally{btn.disabled=false;}
    });
})();
