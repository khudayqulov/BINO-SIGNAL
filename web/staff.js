// BINO ADMIN ALL ISSUES FIX 1115
/* BINO SIGNAL v11 | Staff-only dashboard — no citizen navigation or citizen pages. */
'use strict';
const $=window.BinoShared.select, $$=window.BinoShared.selectAll;
const API='/api';
const S={token:sessionStorage.getItem('bino_staff')||'',staff:null,categories:[],staffIssues:[],members:[],workerTab:'current',selectedIssue:null,quick:'all'};
const dict={
    uz:{staff_title:'✦ XODIMLAR UCHUN ALOHIDA PORTAL',auth_slogan:'Shahar uchun xizmat. <span>Natija uchun mas’uliyat.</span>',auth_descr:'Bu sahifa faqat vakolatli xodimlar va administratorlarga mo‘ljallangan. Fuqarolar paneli bu yerda ko‘rsatilmaydi.',language:'Til',directory_my:'Mening ommaviy profilim',directory_review:'Xodim profillarini tekshirish',directory_kicker:'✦ SHAHRIMIZ XODIMLARI',directory_title:'Mening ommaviy profilim',directory_explain:'Bu ma’lumotlar faqat administrator tasdiqlagandan keyin fuqarolarga ko‘rinadi. Uy manzili, shaxsiy telefon yoki hujjat raqamini kiritmang.',directory_photo_help:'Rasm darhol saqlanadi. Tasdiqlangan profil rasmi avtomatik yangilanadi.',directory_name:'Ism va familiya *',directory_photo:'Profil fotosurati (ixtiyoriy)',directory_photo_max:'Rasm · 6 MB gacha',directory_position:'Lavozim *',directory_org:'Tashkilot yoki xizmat bo‘limi *',directory_spec:'Faoliyat yo‘nalishi *',directory_hours:'Ish vaqti (ixtiyoriy)',directory_about:'Men haqimda / tajriba (ixtiyoriy)',directory_phone:'Barcha ko‘ra oladigan ish telefoni (ixtiyoriy)',directory_phone_help:'Faqat e’lon qilishga ruxsat berilgan xizmat raqamini yozing.',directory_phone_consent:'Ish raqamimni hammaga ko‘rsatishga roziman',directory_save:'Qoralamani saqlash',directory_submit:'Tekshiruvga yuborish →',directory_right_heading:'Aholiga qanday ko‘rinadi?',directory_right_body:'Fuqarolar tasdiqlangan profil va ruxsat etilgan ish raqamini ko‘radi.',directory_safe:'Login, parol va maxfiy aloqa raqamlari ommaga chiqmaydi.',directory_verified:'Administrator tasdiqlaganidan keyin e’lon qilinadi.',directory_check_kicker:'✦ ADMINISTRATOR NAZORATI',directory_review_help:'Profilni tekshirib tasdiqlang yoki rad eting.',login_title:'Xodim sifatida kirish',login_hint:'Ish kabinetiga kirish uchun login va parolingizni kiriting.',username:'Ism yoki login',password:'Parol',sign_in:'Kabinetga kirish',secure_access:'HIMOYALANGAN KIRISH',login_footnote:'Kirish faqat tasdiqlangan xodimlar uchun.',profile_title:'Xodim ismini sozlash',profile_name:'Ism va familiya',profile_help:'Ismingiz panelda ko‘rinadi. Keyingi safar shu ism bilan ham kirishingiz mumkin.',urgent:'🔴 Muhim',board_description:'Murojaatlarni tanlang, tafsilotlarni ko‘ring va ijro jarayonini boshqaring.',citizen_link:'← Fuqarolar saytiga qaytish',navigation:'ISH BO‘LIMLARI',current_tasks:'Joriy vazifalar',work_history:'Mening ish tarixim',gold_city:'Oltin shaharga xizmat qilamiz',workspace:'ISHCHI KABINET',logout:'Chiqish ↗',welcome:'✦ ZARAFSHON · XIZMAT PANELI',total_tasks:'Jami vazifalar',new_tasks:'Yangi',in_progress:'Jarayonda',completed:'Hal qilingan',tasks_label:'MUROJAATLAR',refresh:'↻ Yangilash',add_building:'＋ Bino qo‘shish',export:'↓ CSV hisobot',search_placeholder:'Vazifa, manzil yoki murojaat raqami…',status:'Holat',priority:'Ustuvorlik',all:'Barchasi',active:'Bajariladiganlar',pending:'Tekshiruvda',closed:'Yakunlanganlar',high:'🔴 Yuqori',medium:'🟡 O‘rtacha',low:'🟢 Past',select_issue:'← Ko‘rish uchun murojaatni tanlang.',building_name:'Bino nomi',street:'Ko‘cha',number:'Raqami',save:'Saqlash',cancel:'Bekor qilish',portal_footer:'Faqat vakolatli xodimlar uchun',admin:'Administrator',worker:'Ijrochi',admin_title:'Administrator paneli',worker_title:'Mening vazifalarim',admin_sub:'Barcha murojaatlarni boshqaring va mas’ullarni tayinlang.',worker_sub:'Sizga biriktirilgan ishlarni shu yerdan boshqaring.',greeting:'Assalomu alaykum!',loading:'Yuklanmoqda…',change_kicker:'✦ BINO SIGNAL · BIRINCHI KIRISH',change_title:'Vaqtinchalik parolni almashtiring',change_hint:'Xavfsizlik uchun xodim ish kabinetidan foydalanishdan oldin yangi parol o‘rnatishi kerak.',change_current:'Admin bergan vaqtinchalik parol',change_new:'Yangi parol (kamida 12 belgi)',change_confirm:'Yangi parolni takrorlang',change_tip:'Vaqtinchalik parol boshqa ishlamaydi. Yangi parolni hech kimga bermang.',change_save:'🔒 Parolni almashtirish',change_cancel:'Chiqish'},
    ru:{staff_title:'✦ ОТДЕЛЬНЫЙ ПОРТАЛ СОТРУДНИКОВ',auth_slogan:'На благо города. <span>С ответственностью за результат.</span>',auth_descr:'Эта страница предназначена только для сотрудников и администраторов. Панели жителей здесь нет.',language:'Язык',directory_my:'Мой публичный профиль',directory_review:'Проверка профилей сотрудников',directory_kicker:'✦ СОТРУДНИКИ ГОРОДА',directory_title:'Мой публичный профиль',directory_explain:'Информация станет видна жителям только после одобрения администратором. Не вводите домашний адрес, личный телефон или паспорт.',directory_photo_help:'Фото сохраняется сразу. У опубликованного профиля обновляется автоматически.',directory_name:'Имя и фамилия *',directory_photo:'Фото профиля (необязательно)',directory_photo_max:'Изображение · до 6 МБ',directory_position:'Должность *',directory_org:'Организация или отдел *',directory_spec:'Сфера деятельности *',directory_hours:'График работы (необязательно)',directory_about:'О себе / опыт (необязательно)',directory_phone:'Публичный рабочий номер (необязательно)',directory_phone_help:'Укажите только номер, разрешённый к публикации.',directory_phone_consent:'Разрешаю показывать рабочий номер всем посетителям',directory_save:'Сохранить черновик',directory_submit:'Отправить на проверку →',directory_right_heading:'Что увидят жители?',directory_right_body:'Жители видят подтверждённый профиль и открытый рабочий номер.',directory_safe:'Логин, пароль и личные контактные данные не публикуются.',directory_verified:'Публикация только после проверки администратора.',directory_check_kicker:'✦ КОНТРОЛЬ АДМИНИСТРАТОРА',directory_review_help:'Проверьте данные, подтвердите или отклоните профиль.',login_title:'Вход для сотрудников',login_hint:'Введите логин и пароль для доступа к рабочему кабинету.',username:'Имя или логин',password:'Пароль',sign_in:'Войти в кабинет',secure_access:'ЗАЩИЩЁННЫЙ ВХОД',login_footnote:'Доступ предоставляется только авторизованным сотрудникам.',profile_title:'Настройка имени сотрудника',profile_name:'Имя и фамилия',profile_help:'Имя появится в кабинете. В дальнейшем по нему тоже можно входить.',urgent:'🔴 Важные',board_description:'Выберите обращение, просмотрите подробности и управляйте исполнением.',citizen_link:'← Вернуться на сайт жителей',navigation:'РАБОЧИЕ РАЗДЕЛЫ',current_tasks:'Текущие задачи',work_history:'История работ',gold_city:'Работаем для золотого города',workspace:'РАБОЧИЙ КАБИНЕТ',logout:'Выход ↗',welcome:'✦ ЗАРАФШАН · РАБОЧАЯ ПАНЕЛЬ',total_tasks:'Всего задач',new_tasks:'Новые',in_progress:'В работе',completed:'Решено',tasks_label:'ОБРАЩЕНИЯ',refresh:'↻ Обновить',add_building:'＋ Добавить дом',export:'↓ Экспорт CSV',search_placeholder:'Поиск задачи, адреса или номера…',status:'Статус',priority:'Приоритет',all:'Все',active:'К выполнению',pending:'На проверке',closed:'Завершённые',high:'🔴 Высокий',medium:'🟡 Средний',low:'🟢 Низкий',select_issue:'← Выберите обращение для просмотра.',building_name:'Название дома',street:'Улица',number:'Номер',save:'Сохранить',cancel:'Отмена',portal_footer:'Только для уполномоченных сотрудников',admin:'Администратор',worker:'Исполнитель',admin_title:'Панель администратора',worker_title:'Мои задачи',admin_sub:'Управляйте обращениями и назначайте исполнителей.',worker_sub:'Управляйте назначенными задачами здесь.',greeting:'Здравствуйте!',loading:'Загрузка…',change_kicker:'✦ BINO SIGNAL · ПЕРВЫЙ ВХОД',change_title:'Смените временный пароль',change_hint:'Для безопасности перед доступом к кабинету установите собственный пароль.',change_current:'Временный пароль от администратора',change_new:'Новый пароль (от 12 символов)',change_confirm:'Повторите новый пароль',change_tip:'Временный пароль больше не будет действовать. Не сообщайте новый пароль никому.',change_save:'🔒 Сменить пароль',change_cancel:'Выйти'}
};
let language=(localStorage.getItem('bino_lang')||localStorage.getItem('bino_language'))==='ru'?'ru':'uz';
const t=k=>(dict[language]?.[k]||dict.uz[k]||k);
const tr=(uz,ru)=>language==='ru'?ru:uz;
const statusUz={NEW:'Yangi',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Yo‘naltirildi',IN_PROGRESS:'Jarayonda',PENDING_REVIEW:'Tekshiruv kutilmoqda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
const statusRu={NEW:'Новое',REVIEWING:'На рассмотрении',FORWARDED:'Передано',IN_PROGRESS:'В работе',PENDING_REVIEW:'Проверка отчёта',RESOLVED:'Решено',REJECTED:'Отклонено'};
const priorityUz={LOW:'Past',MEDIUM:'O‘rtacha',HIGH:'Yuqori'};
const priorityRu={LOW:'Низкий',MEDIUM:'Средний',HIGH:'Высокий'};
function statusName(x){return (language==='ru'?statusRu:statusUz)[x]||x;}
function esc(value){return window.BinoShared.escapeHtml(value);}
function el(tag,html){return window.BinoShared.element(tag,html);}
function priorityBadge(p){const name=(language==='ru'?priorityRu:priorityUz)[p]||p;return `<span class="badge ${String(p).toLowerCase()}">${p==='HIGH'?'🔴':p==='MEDIUM'?'🟡':'🟢'} ${esc(name)}</span>`;}
const ruCategories={roads:'🛣️ Дороги и асфальт',lights:'💡 Уличное освещение',waste:'🗑️ Вывоз мусора',pipes:'💧 Водопровод',parks:'🌳 Благоустройство',traffic:'🚦 Дорожные знаки',cold_water:'🚰 Холодная вода',hot_water:'♨️ Горячая вода',electricity:'⚡ Электроснабжение',internet:'🌐 Не работает интернет',heating:'🔥 Отопление',lift:'🛗 Лифт',building:'🏚️ Состояние здания',other:'➕ Другая проблема'};
function catName(id){return language==='ru'?(ruCategories[id]||id):(S.categories.find(x=>x.id===id)?.name||id);}
function timeOf(date){return date?new Date(date).toLocaleDateString(language==='ru'?'ru-RU':'uz-UZ',{day:'2-digit',month:'2-digit',year:'numeric'}):'—';}
function toast(msg){return window.BinoShared.toast(msg);}
async function req(path,opts={}){
    const headers={...(opts.headers||{})};
    if(opts.staff&&S.token)headers['X-Bino-Staff-Token']=S.token;
    if(opts.body&&!(opts.body instanceof FormData))headers['Content-Type']='application/json';
    const r=await fetch(API+path,{...opts,headers,credentials:'same-origin'});
    const text=await r.text();let body;try{body=JSON.parse(text);}catch{body={detail:text};}
    if(!r.ok){const err=new Error(typeof body.detail==='string'?body.detail:'Xatolik: '+r.status);err.status=r.status;throw err;}
    return body;
}
function applyLang(){
    document.documentElement.lang=language;
    document.querySelectorAll('.staff-lang-picker').forEach(p=>{
        p.querySelector('.active-lang-label').textContent=language==='ru'?'RU':'UZ';
        p.querySelector('.active-lang-flag').textContent=language==='ru'?'🇷🇺':'🇺🇿';
        const trigger=p.querySelector('.staff-lang-trigger');
        const hint=language==='ru'?'O‘zbek tiliga o‘tish / Переключить на узбекский':'Rus tiliga o‘tish / Переключить на русский';
        trigger.setAttribute('aria-label',hint);trigger.title=hint;trigger.dataset.language=language;
    });
    $$('[data-t]').forEach(node=>{const key=node.dataset.t; if(key==='auth_slogan')node.innerHTML=t(key);else node.textContent=t(key);});
    $$('[data-placeholder]').forEach(node=>node.placeholder=t(node.dataset.placeholder));
    $('#staff-login-username').placeholder=tr('Xodim ismi yoki login','Имя сотрудника или логин');
    $('#toggle-password').setAttribute('aria-label',tr($('#staff-login-password').type==='password'?'Parolni ko‘rsatish':'Parolni yashirish',$('#staff-login-password').type==='password'?'Показать пароль':'Скрыть пароль'));
    $('#profile-name').placeholder=tr('Masalan: Alisher Karimov','Например: Алишер Каримов');
    if(S.staff){setRoleTexts();updateWorkerTabUI();renderStaffList();if(S.selectedIssue)selectStaffIssue(S.selectedIssue);}
    if(window.binoDirectoryOnLang)window.binoDirectoryOnLang();
    if(window.binoStaffResetOnLang)window.binoStaffResetOnLang();
    if(window.wp53ApplyLang)window.wp53ApplyLang();
    try {
        const isRu = (localStorage.getItem("bino_lang") || localStorage.getItem("bino_language") || language) === "ru";
        const mapSummary = document.querySelector("#staff-v41-map-wrap summary");
        if(mapSummary) mapSummary.textContent = isRu ? "🗺️ Карта задач" : "🗺️ Vazifalar xaritasi";
        const mapRefreshBtn = document.getElementById("bs41-map-refresh");
        if(mapRefreshBtn) mapRefreshBtn.textContent = isRu ? "↻ Обновить" : "↻ Yangilash";
        const mapP = document.querySelector("#admin-map-workspace .bs41-hero p");
        if(mapP) mapP.textContent = isRu ? "Выберите точку, просмотрите обращение и назначьте исполнителя." : "Nuqtani tanlang, murojaatni ko‘ring va mos ijrochini biriktiring.";
        const noteEl = document.querySelector(".bs72-map-note");
        if(noteEl) noteEl.innerHTML = isRu ? "📍 <strong>Цвета:</strong> <span>🔵 Новое</span> <span>🟠 В работе</span> <span>🟢 Решено</span> <span>🔴 Отклонено</span> <span>⚠️ Без координат остаются в списке</span>" : "📍 <strong>Ranglar:</strong> <span>🔵 Yangi</span> <span>🟠 Jarayonda</span> <span>🟢 Hal qilingan</span> <span>🔴 Rad etilgan</span> <span>⚠️ Koordinatasizlar ro‘yxatda qoladi</span>";
        const optAll = document.querySelector('#bs41-map-status option[value="all"]');
        if(optAll) optAll.textContent = isRu ? "Все" : "Barchasi";
        const statusMap = isRu
            ? {NEW:'Новое',REVIEWING:'На рассмотрении',FORWARDED:'Передано',IN_PROGRESS:'В работе',PENDING_REVIEW:'На проверке',RESOLVED:'Решено',REJECTED:'Отклонено'}
            : {NEW:'Yangi',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Biriktirilgan',IN_PROGRESS:'Jarayonda',PENDING_REVIEW:'Tekshiruvda',RESOLVED:'Hal qilingan',REJECTED:'Rad etilgan'};
        for (const [val, label] of Object.entries(statusMap)) {
            const opt = document.querySelector('#bs41-map-status option[value="' + val + '"]');
            if (opt) opt.textContent = label;
        }
        const optCatAll = document.querySelector('#bs41-map-category option[value="all"]');
        if(optCatAll) optCatAll.textContent = isRu ? "Все категории" : "Barcha muammolar";
        const toolbarLabels = document.querySelectorAll('#admin-map-workspace .bs41-map-toolbar label');
        const labelTexts = isRu ? ['Статус ', 'Категория ', 'Поиск '] : ['Holat ', 'Yo‘nalish ', 'Qidiruv '];
        toolbarLabels.forEach((lbl, idx) => {
            if (lbl.firstChild && lbl.firstChild.nodeType === 3 && labelTexts[idx]) lbl.firstChild.nodeValue = labelTexts[idx];
        });
        const mapSearch = document.getElementById("bs41-map-search");
        if(mapSearch) mapSearch.placeholder = isRu ? "Микрорайон, дом, проблема или код…" : "Mikrorayon, uy, muammo yoki kod…";
    } catch(e) {}
}
function setRoleTexts(){
    const admin=S.staff.role==='admin';
    $('#staff-role').textContent=t(admin?'admin':'worker');
    $('#page-heading').textContent=t(admin?'admin_title':'worker_title');
    $('#staff-subtitle').textContent=t(admin?'admin_sub':'worker_sub');
    $('#staff-greeting').textContent=t('greeting')+' '+(S.staff.display_name||S.staff.username)+'!';
    $('#label-current').textContent=admin?(language==='ru'?'Обращения':'Murojaatlar'):t('current_tasks');
    $('#label-history').textContent=admin?(language==='ru'?'Закрытые':'Yopilgan'):t('work_history');
    updateStaffIdentityBadge();
}
// Match the sidebar identity sticker to the worker's chosen specialty.
function updateStaffIdentityBadge(){
    const icon=$('#staff-icon');
    if(!icon || !S.staff) return;
    const admin=S.staff.role==='admin';
    const badge=admin?'🛡️':(S.staff.direction_badge?.icon||'🛠️');
    const desc=admin?tr('Administrator','Администратор'):
        (S.staff.specialization||tr('Yo‘nalish hali ko‘rsatilmagan','Специализация пока не указана'));
    icon.textContent=badge;
    icon.title=desc;
    icon.setAttribute('aria-label',admin?desc:tr('Xodim yo‘nalishi: ','Специализация сотрудника: ')+desc);
}
// The editable profile may change without a new login.
window.binoApplyStaffSpecialty=function(profile){
    if(!S.staff || S.staff.role!=='worker' || !profile)return;
    S.staff.specialization=String(profile.specialization||'');
    S.staff.direction_badge=profile.direction_badge||{icon:'🛠️',name:S.staff.specialization};
    updateStaffIdentityBadge();
};
// v31: All staff and administrator views always use the dark theme.
function enforceDarkTheme(){
    document.documentElement.dataset.theme='dark';
    try{localStorage.removeItem('bino_theme');}catch{}
}
function showWorkspace(){
    // Gate locally cached offline notes to the active worker account.
    if(S.staff?.role === 'worker' && !S.staff.must_change_password) sessionStorage.setItem('bino_offline_staff_id', String(S.staff.id));
    else sessionStorage.removeItem('bino_offline_staff_id');
    if(S.staff?.must_change_password){showPasswordChange();return;}
    $('#password-change-view').classList.add('hidden');
    $('#login-view').classList.add('hidden');$('#workspace').classList.remove('hidden');
    document.body.classList.toggle('wp53-worker-mode', S.staff.role === 'worker');
    if (window.wp53Mount) window.wp53Mount(S.staff);
    $('#staff-username').textContent=S.staff.display_name||S.staff.username;setRoleTexts();
    $$('.admin-only').forEach(e=>e.classList.toggle('hidden',S.staff.role!=='admin'));
    loadPanel();
    if(window.binoDirectoryReady)window.binoDirectoryReady(S.staff.role);
    if(S.staff.role==='admin' && typeof window.binoAdminCenterStart==='function')window.binoAdminCenterStart();
    if(window.binoSmartBoot)window.binoSmartBoot(S.staff);
    if(window.binoSmartOfflineBoot)window.binoSmartOfflineBoot(S.staff);
}
function showPasswordChange(){
    $('#login-view').classList.add('hidden');
    $('#workspace').classList.add('hidden');
    $('#password-change-view').classList.remove('hidden');
    $('#password-change-form').reset();
    $('#password-change-feedback').textContent='';
    $('#password-change-form').elements.current_password.focus();
}
async function login(e){
    e.preventDefault();const form=e.currentTarget,btn=$('#login-submit'),out=$('#login-message');
    btn.disabled=true;out.textContent=t('loading');
    try{const fd=new FormData(form),res=await req('/staff/login',{method:'POST',body:JSON.stringify({username:fd.get('username'),password:fd.get('password')})});
        if(!['worker','admin'].includes(res.role))throw Error('Bu rol uchun kirish ruxsat etilmagan');
        S.token=res.token;sessionStorage.setItem('bino_staff',res.token);
        S.staff=await req('/staff/me',{staff:true});form.reset();out.textContent='';showWorkspace();
    }catch(err){out.textContent=err.message;sessionStorage.removeItem('bino_staff');S.token='';}
    finally{btn.disabled=false;}
}
async function logout(callServer=true){
    const revoke = callServer && S.token ? req('/staff/logout',{method:'POST',staff:true}) : null;
    window.binoSmartOfflineBoot?.(null);
    if(window.wp53Clear)window.wp53Clear();
    document.body.classList.remove('wp53-worker-mode');
    S.staff=null;S.staffIssues=[];S.members=[];S.selectedIssue=null;S.token='';S.workerTab='current';S.quick='all';
    clearAccountSecurity();
    window.binoClearCitizenList?.();
    window.binoClearEmployees?.();
    $('#admin-queue')?.close();
    for (const id of ['staff-issues','staff-detail','admin-employee-details','admin-employees-list','bs41-home-recent','bs41-home-aging','bs57-ops-pending','bs57-ops-help','bs57-ops-chat']) {
        document.getElementById(id)?.replaceChildren();
    }
    $('#staff-search').value = '';
    sessionStorage.removeItem('bino_staff');
    sessionStorage.removeItem('bino_offline_staff_id');
    if(workerProofUrl){URL.revokeObjectURL(workerProofUrl);workerProofUrl=null;}
    $('#workspace').classList.add('hidden');$('#password-change-view').classList.add('hidden');$('#login-view').classList.remove('hidden');
    $('#login-message').textContent='';$('#login-form').reset();$('#staff-login-password').type='password';$('#toggle-password').setAttribute('aria-pressed','false');$('#profile-modal').classList.add('hidden');
    try { await revoke; } catch { /* Browser session already cleared. */ }
}
async function loadPanel(){
    if(!S.staff)return;
    const token = S.token;
    try{
        const [issues,stats]=await Promise.all([req('/staff/issues',{staff:true}),req('/staff/stats',{staff:true})]);
        if (!S.staff || token !== S.token) return;
        const members = S.staff.role === 'admin' ? await req('/staff/members',{staff:true}) : [];
        if (!S.staff || token !== S.token) return;
        S.members = members;
        S.staffIssues=issues;
        if (window.wp53Sync) window.wp53Sync();
        if(window.binoStaffMapRefresh)window.binoStaffMapRefresh();
        const n=[stats.total,stats.new,stats.in_progress,stats.done];
        $$('#staff-stats .stat strong').forEach((e,i)=>e.textContent=String(n[i]));
        updateWorkerTabUI();
        updateStaffFilters();
        if(S.selectedIssue && filteredStaffIssues().some(i=>i.id===S.selectedIssue))selectStaffIssue(S.selectedIssue);
    }catch(err){if(token !== S.token)return; if(err.status===401){toast(language==='ru'?'Сессия завершена':'Sessiya tugadi');await logout(false);}else toast(err.message);}
}
function updateWorkerTabUI(){
    if(!S.staff)return;
    const closed=S.staffIssues.filter(i=>['RESOLVED','REJECTED'].includes(i.status));
    $('#worker-history-count').textContent=String(closed.length);
    $('#worker-current-count').textContent=String(S.staff.role==='admin'?S.staffIssues.length:S.staffIssues.length-closed.length);
    $$('#worker-tabs .worker-tab').forEach(b=>{
        const active=b.dataset.workerTab===S.workerTab && (S.staff.role!=='admin' || !$('.staff-board').classList.contains('hidden'));
        b.classList.toggle('is-active',active);
        b.setAttribute('aria-pressed',String(active));
        if(active)$('#board-title').textContent= S.workerTab==='history' ? (S.staff.role==='admin'?(language==='ru'?'Закрытые обращения':'Yakunlangan murojaatlar'):t('work_history')) : (S.staff.role==='admin'?(language==='ru'?'Обращения':'Murojaatlar'):t('current_tasks'));
    });
}
function changeWorkerTab(tab){
    if(!S.staff||!['current','history'].includes(tab))return;
    S.workerTab=tab;
    // Keep the explicit search text while resetting incompatible status filter.
    $('#staff-status-filter').value='all';S.quick='all';
    updateWorkerTabUI();
    updateStaffFilters();
}
// v8 Employee workspace. Permission checks always happen again on the server.
let workerProofUrl=null;
function workerSort(a,b){
    const p={HIGH:0,MEDIUM:1,LOW:2};
    const group=x=>['RESOLVED','REJECTED'].includes(x.status)?3:x.status==='PENDING_REVIEW'?2:x.status==='IN_PROGRESS'?0:1;
    return group(a)-group(b) || (p[a.priority]??3)-(p[b.priority]??3) || new Date(a.created_at)-new Date(b.created_at);
}
function filteredStaffIssues(){
    const q=($('#staff-search')?.value||'').trim().toLocaleLowerCase();
    const st=$('#staff-status-filter')?.value||'all', pr=$('#staff-priority-filter')?.value||'all';
    return [...S.staffIssues].filter(i=>{
        if(S.staff){
            const closed=['RESOLVED','REJECTED'].includes(i.status);
            if(S.workerTab==='history'?!closed:(S.staff.role!=='admin'&&closed))return false;
        }
        const match=!q||[i.code,i.title,i.address,catName(i.category)].some(v=>String(v||'').toLocaleLowerCase().includes(q));
        const state=st==='all'||(st==='active'&&['NEW','REVIEWING','FORWARDED'].includes(i.status))||
            (st==='closed'&&['RESOLVED','REJECTED'].includes(i.status))||i.status===st;
        const quick=S.quick==='all'||(S.quick==='HIGH'?i.priority==='HIGH':i.status===S.quick);
        return match&&state&&quick&&(pr==='all'||i.priority===pr);
    }).sort(S.staff?.role==='worker'?workerSort:(a,b)=>new Date(b.created_at)-new Date(a.created_at));
}
function updateStaffFilters(){
    const selectedStatus = $('#staff-status-filter')?.value;

    // Yakunlangan murojaatlar tanlanganda arxiv rejimiga o'tish.
    if (selectedStatus === 'closed' && S.workerTab !== 'history') {
        changeWorkerTab('history');
        return;
    }

    // Faol murojaatlar tanlanganda joriy vazifalarga qaytish.
    if (selectedStatus === 'active' && S.workerTab !== 'current') {
        changeWorkerTab('current');
        return;
    }

    renderStaffList();
    updateQuickCounts();
    const visible=filteredStaffIssues();
    if(!visible.some(i=>i.id===S.selectedIssue)){
        if(visible.length)selectStaffIssue(visible[0].id);
        else {S.selectedIssue=null;$('#staff-detail').innerHTML='<div class="placeholder">'+tr('Filtr bo‘yicha vazifa topilmadi.','Нет задач по выбранному фильтру.')+'</div>';}
    }
}
function updateQuickCounts(){
    const inTab=S.staffIssues.filter(i=>S.workerTab==='history'?['RESOLVED','REJECTED'].includes(i.status):(S.staff?.role==='admin'||!['RESOLVED','REJECTED'].includes(i.status)));
    const pairs={'all':inTab.length,'HIGH':inTab.filter(i=>i.priority==='HIGH').length,'IN_PROGRESS':inTab.filter(i=>i.status==='IN_PROGRESS').length,'PENDING_REVIEW':inTab.filter(i=>i.status==='PENDING_REVIEW').length};
    for(const [id,count] of Object.entries(pairs)){
        const el=$('#'+({'all':'quick-all','HIGH':'quick-high','IN_PROGRESS':'quick-in-progress','PENDING_REVIEW':'quick-pending'}[id]));if(el)el.textContent=String(count);
    }
    $$('.quick-chip').forEach(b=>{const active=b.dataset.quick===S.quick;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
}
function renderStaffList(){
    const box=$('#staff-issues');box.innerHTML='';
    const filtered=filteredStaffIssues();
    const totalInTab=S.staffIssues.filter(i=>S.workerTab==='history'?['RESOLVED','REJECTED'].includes(i.status):(S.staff?.role==='admin'||!['RESOLVED','REJECTED'].includes(i.status))).length;
    $('#staff-filter-count').textContent=tr(`${filtered.length} ta / ${totalInTab} ta murojaat`,`${filtered.length} из ${totalInTab} обращений`);
    if(!filtered.length){box.innerHTML='<div class="empty">🔎 '+(S.workerTab==='history'?tr('Yakunlangan ishlar topilmadi.','Нет завершённых работ.'):tr('Mos vazifa topilmadi. Filtrlarni o‘zgartiring.','Нет подходящих задач. Измените фильтры.'))+'</div>';return;}
    filtered.forEach(i=>{
        const bt=el('div',`<button type="button" data-issue-id="${i.id}" data-status="${esc(i.status)}" class="task worker-task ${S.selectedIssue===i.id?'selected':''}" aria-pressed="${S.selectedIssue===i.id}"><div class="task-eyebrow"><span class="task-code">${esc(window.BinoIssueLocation.label(i))}</span>${priorityBadge(i.priority)}</div><strong class="task-title">${esc(i.title)}</strong>${i.brigade?`<small class="brigade-task-chip">👷‍♂️ ${esc(i.brigade.name)}</small>`:''}<small class="staff-address">📍 ${esc(i.address||tr('Xaritadagi nuqta','Точка на карте'))}</small><div class="task-foot"><span class="task-state" data-status="${esc(i.status)}">${esc(statusName(i.status))}</span><small>👥 ${i.votes} <span>·</span> ${esc(timeOf(i.created_at))}</small><span class="task-arrow" aria-hidden="true">→</span></div></button>`).firstElementChild;
        if (!['RESOLVED','REJECTED'].includes(i.status) && i.due_at && Date.parse(i.due_at) <= Date.now()) {
            const warning = document.createElement('strong');
            warning.className = 'deadline-alert';
            warning.textContent = tr('⚠ Muddati o‘tgan','⚠ Просрочено');
            bt.prepend(warning);
        }
        bt.addEventListener('click',()=>{selectStaffIssue(i.id);if(window.matchMedia('(max-width:870px)').matches){$('#staff-detail').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});}});box.append(bt);
    });
}

// BINO SIGNAL v112 NOTES DISPLAY FIX
function renderStaffIssueNotes(issue) {
    const events = Array.isArray(issue.history)
        ? issue.history : [];

    const latest = [...events].reverse();

    const hasText = e =>
        typeof e?.message === 'string' &&
        e.message.trim().length > 0;

    const worker = latest.find(e =>
        e.actor === 'worker' &&
        e.status === 'PENDING_REVIEW' &&
        hasText(e)
    );

    const admin = latest.find(e =>
        e.actor === 'admin' &&
        ['IN_PROGRESS', 'RESOLVED', 'REJECTED']
            .includes(e.status) &&
        hasText(e)
    );

    const parts = [];

    function add(title, entry) {
        if (!entry) return;

        parts.push(`
            <div class="detail-note user-content">
                <b>${title}</b>
                <br>${esc(entry.message)}
            </div>
        `);
    }

    add(
        tr('📋 Xodim hisoboti:',
           '📋 Отчёт сотрудника:'),
        worker
    );

    add(
        tr('🛡️ Admin izohi:',
           '🛡️ Комментарий администратора:'),
        admin
    );

    const fallback = String(
        issue.resolution_note || ''
    ).trim();

    if (
        fallback &&
        fallback !== worker?.message?.trim() &&
        fallback !== admin?.message?.trim()
    ) {
        parts.push(`
            <div class="detail-note user-content">
                <b>${tr('📝 Eski izoh / hisobot:',
                       '📝 Предыдущий комментарий / отчёт:')}</b>
                <br>${esc(fallback)}
            </div>
        `);
    }

    return parts.join('');
}

function selectStaffIssue(id){
    const i=S.staffIssues.find(x=>x.id===id);if(!i){S.selectedIssue=null;return;}
    if(workerProofUrl){URL.revokeObjectURL(workerProofUrl);workerProofUrl=null;}
    S.selectedIssue=id;
    if(window.binoStaffMapSelect)window.binoStaffMapSelect(id);
    $$('#staff-issues .task').forEach(n=>{
        const isSelected=Number(n.dataset.issueId)===id;
        n.classList.toggle('selected',isSelected);n.setAttribute('aria-pressed',String(isSelected));
    });
    const isAdmin=S.staff.role==='admin';const canEdit=!['RESOLVED','REJECTED'].includes(i.status);
    const staffList=isAdmin?`<label>${tr("Ijrochi biriktirish","Назначить исполнителя")}<select name="assigned_to"><option value="">${tr("O‘zgartirilmasin","Без изменений")}</option>${S.members.filter(x=>x.role==='worker').map(x=>`<option value="${x.id}" ${i.assigned_to===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select><small class="dispatch-legacy-note">${tr('Faqat yo‘nalishi, hududi va ish vaqti mos bo‘lgan xodimga ruxsat beriladi. Mos xodimni «Vazifalarni taqsimlash» bo‘limida tekshiring.','Разрешены только подходящие по профилю, району и смене сотрудники. Проверьте их в разделе распределения.')}</small></label>`:'';
    const safeCoords=i.lat!==null&&i.lat!==undefined&&i.lng!==null&&i.lng!==undefined&&Number.isFinite(Number(i.lat))&&Number.isFinite(Number(i.lng));
    const mapHref=safeCoords?`https://www.openstreetmap.org/?mlat=${encodeURIComponent(i.lat)}&mlon=${encodeURIComponent(i.lng)}#map=17/${encodeURIComponent(i.lat)}/${encodeURIComponent(i.lng)}`:null;
    const phone=String(i.phone||'');const dial=/^\+?[0-9 ()\-]{9,30}$/.test(phone)?phone.replace(/[^+0-9]/g,''):null;
    const history=(i.history||[]).slice().reverse().map(h=>`<li class="${h.kind==='PROGRESS'?'progress-item':''}"><strong>${h.kind==='PROGRESS'?tr('📣 Ish jarayonidagi yangilik','📣 Новости о ходе работ'):esc(statusName(h.status))}</strong><small>${esc(timeOf(h.created_at))}</small>${h.message?`<p class="user-content">${esc(h.message)}</p>`:''}</li>`).join('');
    const proofs=(i.proofs||[]).map(p=>`<div class="proof-entry"><button type="button" class="btn btn-light proof-open" data-proof-id="${Number(p.id)}">📷 ${esc(timeOf(p.created_at))} — ${tr("Suratni ko‘rish","Посмотреть фото")}</button></div>`).join('');
    const isMemberOnly=!!(i.brigade && S.staff.role==='worker' && S.staff.id!==i.brigade.leader_id);
    const brigadeBox=i.brigade?`<div class="brigade-worker-note"><b>👷‍♂️ ${tr('Brigada','Бригада')}: ${esc(i.brigade.name)}</b><small>${tr('Rahbar','Руководитель')}: ${esc(i.brigade.members.find(m=>m.is_leader)?.name||'—')}</small><div class="brigade-worker-pills">${i.brigade.members.map(m=>`<span class="brigade-worker-pill">${m.is_leader?'★ ':''}${esc(m.name)}</span>`).join('')}</div>${isMemberOnly?`<small>${tr('Siz brigada a’zosisiz. Ishni boshlash va hisobotni topshirishni rahbar bajaradi.','Вы участник бригады. Начало работы и отчёт оформляет руководитель.')}</small>`:''}</div>`:'';
    const actions=isMemberOnly?`<div class="detail-note">ℹ️ ${tr('Brigada a’zosi uchun ko‘rish rejimi.','Режим просмотра для участника бригады.')}</div>`:isAdmin?`<form id="update-form">${staffList}<label>${tr("Holat","Статус")}<select name="status"><option value="">${tr("O‘zgartirilmasin","Без изменений")}</option>${['NEW','REVIEWING','FORWARDED','IN_PROGRESS','REJECTED'].map(x=>`<option value="${x}">${esc(statusName(x))}</option>`).join('')}</select></label><label>${tr("Izoh / bajarilgan ish hisoboti","Комментарий / отчёт о работе")}<textarea name="note" rows="3" maxlength="1000" placeholder="${tr("Nima ish bajarildi?","Что было сделано?")}"></textarea></label><button type="submit" class="btn btn-gold btn-wide">${tr("Saqlash →","Сохранить →")}</button><p id="update-status" class="message" role="status"></p></form>`:
        (['NEW','REVIEWING','FORWARDED'].includes(i.status)?`<div class="work-action"><h3>${tr("Vazifani boshlash","Начать задачу")}</h3><p>${tr("Barcha ma’lumotlarni ko‘rib chiqing va ishni boshlang.","Изучите детали и приступайте к работе.")}</p><button type="button" class="btn btn-gold btn-wide" id="worker-start">${tr("▶ Ishni boshlash","▶ Начать работу")}</button><p id="worker-action-status" class="message" role="status"></p></div>`:
        i.status==='IN_PROGRESS'?`<form id="worker-finish-form" class="work-action" enctype="multipart/form-data"><h3>${tr("📋 Bajarilgan ish hisoboti","📋 Отчёт о работе")}</h3><label>${tr("Nima ish bajarildi?","Что было сделано?")} <span class="required">*</span><textarea name="note" minlength="10" maxlength="1000" required rows="4" placeholder="${tr("Masalan: nosoz kabel almashtirildi va ta’minot tiklandi…","Например: заменён кабель, подача восстановлена…")}"></textarea></label><label>${tr("📸 Bajarilgan ish fotosurati","📸 Фото выполненной работы")} <small>${tr("(majburiy, 32 MB gacha, avtomatik siqiladi)","(обязательно, до 32 МБ, автоматическое сжатие)")}</small><input name="photo" type="file" accept="image/*" capture="environment" id="worker-photo" required></label><p class="helper">${tr("Telefoningizda «Suratga olish» imkoniyati paydo bo‘ladi. Foto administrator tekshiruvi uchun maxfiy saqlanadi.","Вы можете снять фото на телефон. Оно доступно только уполномоченным сотрудникам.")}</p><div id="worker-photo-preview" class="worker-photo-preview hidden"></div><button type="submit" class="btn btn-gold btn-wide" id="worker-submit-report">${tr("✓ Tekshiruvga yuborish","✓ Отправить на проверку")}</button><p id="worker-action-status" class="message" role="status"></p></form>`:
        `<div class="detail-note">${i.status==='PENDING_REVIEW'?tr("⏳ Hisobotingiz administrator tekshiruvida.","⏳ Ваш отчёт проверяет администратор."):tr("✅ Bu vazifa yakunlangan yoki yopilgan.","✅ Задача завершена или закрыта.")}</div>`);
    $('#staff-detail').innerHTML=`<div class="row between"><span class="issue-meta">${esc(window.BinoIssueLocation.label(i))}</span>${priorityBadge(i.priority)}</div><h2 class="detail-title">${esc(i.title)}</h2><div class="worker-meta-row"><span class="badge" data-status="${esc(i.status)}">${esc(statusName(i.status))}</span><span>👥 ${i.votes} ${tr("ta tasdiq","подтверждений")}</span><span>🕒 ${esc(timeOf(i.created_at))}</span></div><div class="worker-address"><b>📍 ${esc(i.address||tr("Koordinatalar orqali","По координатам"))}</b>${mapHref?`<a class="btn btn-light" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">${tr("🧭 Xaritada ko‘rish ↗","🧭 Открыть карту ↗")}</a>`:''}</div><div class="worker-detail-body"><div><h3>${tr("Muammo tavsifi","Описание проблемы")}</h3><p class="user-content">${esc(i.description)}</p></div><div class="worker-side-data"><div><small>${tr("Muammo turi","Категория проблемы")}</small><strong>${esc(catName(i.category))}</strong></div><div><small>${tr("Fuqaro bilan bog‘lanish","Связаться с жителем")}</small><strong>${dial?`<a href="tel:${esc(dial)}">☎ ${esc(phone)}</a>`:esc(phone||'—')}</strong></div></div></div>${brigadeBox}${i.photo_url?`<figure class="worker-figure"><img data-bino-private-photo="${Number(i.id)}" alt="${tr("Murojaat rasmi","Фото обращения")}" loading="lazy"><figcaption>${tr("Fuqaro biriktirgan foto","Фото от жителя")}</figcaption></figure>`:''}${renderStaffIssueNotes(i)}${i.feedback?`<section class="worker-section"><h3>⭐ ${tr('Fuqaroning bahosi','Оценка жителя')}: ${Number(i.feedback.stars)}/5</h3><p class="user-content">${esc(i.feedback.comment||'—')}</p></section>`:''}<div class="worker-section">${!isMemberOnly&&i.status==='IN_PROGRESS'?`<form id="work-progress-form" class="work-progress-form"><h3>${tr('📣 Fuqarolar uchun ish yangiligi','📣 Новости о ходе работ для жителей')}</h3><p>${tr('Qaysi ish bosqichi bajarilayotganini yozing. Xabar murojaat yuborgan fuqaroga ko‘rinadi. Shaxsiy ma’lumot kiritmang.','Опишите текущий этап. Сообщение увидит автор обращения. Не указывайте личные данные.')}</p><label>${tr('Yangilik matni','Текст новости')}<textarea name="message" minlength="10" maxlength="600" rows="3" placeholder="${tr('Masalan: mutaxassislar manzilga yetib bordi, nosozlik tekshirilmoqda.','Например: специалисты прибыли, неисправность проверяется.')}" required></textarea></label><button class="btn btn-gold" type="submit" id="work-progress-send">${tr('📨 Yangilikni e’lon qilish','📨 Опубликовать новость')}</button><p class="message" id="work-progress-status" role="status"></p></form>`:''}${actions}</div>${proofs?`<div class="worker-section"><h3>${tr("📷 Ish bo‘yicha fotosuratlar","📷 Фотоотчёты")}</h3>${proofs}<div id="proof-view" aria-live="polite"></div></div>`:''}<div class="worker-section"><h3>${tr("🕒 Jarayon tarixi","🕒 История изменений")}</h3><ol class="timeline">${history||`<li>${tr("Hozircha tarix yo‘q.","История отсутствует.")}</li>`}</ol></div>`;
    if (isAdmin && i.has_after_photo) {
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.className = 'btn btn-light';
        revoke.textContent = tr('Yakuniy rasmni muallifdan yashirish','Скрыть итоговое фото от автора');
        revoke.addEventListener('click',async () => {
            if (!confirm(revoke.textContent+'?')) return;
            try {
                await req('/staff/admin/issues/'+i.id+'/after-photo',{staff:true,method:'DELETE'});
                i.has_after_photo = false;
                revoke.remove();
            } catch (error) { toast(error.message); }
        });
        $('#staff-detail').append(revoke);
    }
    const update = $('#update-form');
    if (update) {
        update.addEventListener('submit',e=>updateStaffIssue(e,i.id));
        const worker = update.elements.assigned_to;
        if (worker && !i.assigned_to && !i.brigade && ['NEW','REVIEWING'].includes(i.status)) {
            const assign = document.createElement('button');
            assign.type = 'button';
            assign.className = 'btn btn-gold';
            assign.textContent = tr('Tanlangan xodimga berish','Назначить сотрудника');
            assign.disabled = true;
            worker.addEventListener('change', () => { assign.disabled = !worker.value; });
            assign.addEventListener('click',async () => {
                if (!worker.value || S.selectedIssue !== i.id) return;
                assign.disabled = true;
                try {
                    await req('/staff/issues/'+i.id,{method:'PATCH',staff:true,body:JSON.stringify({assigned_to:Number(worker.value)})});
                    toast(tr('Vazifa berildi','Задача назначена'));
                    await loadPanel();
                } catch (error) { toast(error.message); assign.disabled=false; }
            });
            worker.closest('label').after(assign);
        }
    }
    if($('#work-progress-form'))$('#work-progress-form').addEventListener('submit',e=>publishWorkProgress(e,i.id));
    if($('#worker-start'))$('#worker-start').addEventListener('click',()=>workerStart(i.id));
    if($('#worker-finish-form')){
        $('#worker-finish-form').addEventListener('submit',e=>workerFinish(e,i.id));
        $('#worker-photo').addEventListener('change',e=>{
            const file=e.target.files?.[0];const box=$('#worker-photo-preview');
            if(!file){box.classList.add('hidden');return;}
            box.classList.remove('hidden');box.textContent=`📎 ${file.name} (${(file.size/1024/1024).toFixed(2)} MB)`;
        });
    }
    $$('.proof-open').forEach(b=>b.addEventListener('click',()=>openProof(Number(b.dataset.proofId),i.id)));
    // Select card even if sorted or filtered (index would be incorrect).
    $$('#staff-issues .task').forEach(n=>{const selected=n.dataset.issueId===String(id);n.classList.toggle('selected',selected);n.setAttribute('aria-pressed',String(selected));});
}
async function publishWorkProgress(e,id){
    e.preventDefault();const form=e.currentTarget,button=$('#work-progress-send'),status=$('#work-progress-status');
    const message=String(new FormData(form).get('message')||'').trim();
    if(message.length<10){status.textContent=tr('Kamida 10 belgi yozing.','Введите не менее 10 символов.');return;}
    button.disabled=true;status.textContent=tr('Yangilik joylanmoqda…','Публикация…');
    try{await req('/staff/issues/'+id+'/progress',{method:'POST',staff:true,body:JSON.stringify({message})});
        toast(tr('Yangilik fuqaroga ko‘rinadi!','Новость видна жителю!'));await loadPanel();}
    catch(err){button.disabled=false;status.textContent=err.message;}
}
async function workerStart(id){
    const btn=$('#worker-start'),box=$('#worker-action-status');btn.disabled=true;box.textContent=tr('Saqlanmoqda…','Сохранение…');
    try{await req('/staff/issues/'+id,{method:'PATCH',staff:true,body:JSON.stringify({status:'IN_PROGRESS'})});toast(tr('Ish boshlandi','Работа начата'));await loadPanel();}
    catch(err){btn.disabled=false;box.textContent=err.message;}
}
async function workerFinish(e,id){
    e.preventDefault();const form=e.currentTarget,box=$('#worker-action-status'),btn=$('#worker-submit-report');
    const fd=new FormData(form);const note=String(fd.get('note')||'').trim();
    const photo=fd.get('photo');
    if(note.length<10){box.textContent=tr('Bajarilgan ish haqida kamida 10 belgi yozing.','Опишите выполненную работу минимум 10 символами.');return;}
    if (photo instanceof File && photo.size) {
        btn.disabled = true;
        try { fd.set('photo', await compressReportPhoto(photo)); }
        catch { box.textContent=tr('32 MB gacha rasm tanlang.','Выберите фото до 32 МБ.'); btn.disabled=false; return; }
        if (!form.isConnected || S.selectedIssue !== id) return;
    }
    if(photo instanceof File && photo.size===0)fd.delete('photo');
    btn.disabled=true;box.textContent=tr('Hisobot yuborilmoqda…','Отправка отчёта…');
    try{await req('/staff/issues/'+id+'/finish',{method:'POST',staff:true,body:fd});toast(tr('Hisobot administrator tekshiruviga yuborildi','Отчёт отправлен на проверку'));await loadPanel();}
    catch(err){btn.disabled=false;box.textContent=err.message;}
}
async function openProof(proofId,issueId){
    const box=$('#proof-view');if(!box)return;
    box.textContent='Rasm yuklanmoqda…';
    try{
        const r=await fetch(API+'/staff/proofs/'+proofId,{headers:{'X-Bino-Staff-Token':S.token}});
        if(!r.ok)throw Error('Rasmni ochib bo‘lmadi ('+r.status+')');
        const blob=await r.blob();if(blob.type!=='image/jpeg')throw Error('Fayl rasm emas');
        if(S.selectedIssue!==issueId)return;
        if(workerProofUrl)URL.revokeObjectURL(workerProofUrl);
        workerProofUrl=URL.createObjectURL(blob);
        const before = $('#staff-detail img[data-bino-private-photo]');
        box.replaceChildren();
        box.classList.add('proof-pair');
        for (const original of before ? [true,false] : [false]) {
            const figure = document.createElement('figure');
            const image = document.createElement('img');
            const label = document.createElement('figcaption');
            label.textContent = original ? tr('Oldin','До') : tr('Keyin','После');
            image.alt = label.textContent;
            if (original) image.dataset.binoPrivatePhoto = String(issueId);
            else image.src = workerProofUrl;
            figure.append(label,image);
            box.append(figure);
        }
    }catch(e){box.textContent=e.message;}
}
async function updateStaffIssue(e,id){e.preventDefault();const fd=new FormData(e.currentTarget),status=fd.get('status'),assigned=fd.get('assigned_to'),note=fd.get('note');
    if(!status&&!assigned&&!note){toast(tr('O‘zgarish tanlanmagan','Изменения не выбраны'));return;}
    const data={note};if(status)data.status=status;if(assigned)data.assigned_to=Number(assigned);
    try{await req('/staff/issues/'+id,{method:'PATCH',staff:true,body:JSON.stringify(data)});toast(tr('O‘zgarish saqlandi','Изменения сохранены'));await loadPanel();}catch(err){$('#update-status').textContent=err.message;}
}
async function addBuilding(e){e.preventDefault();const form=e.currentTarget,data=Object.fromEntries(new FormData(form));for(const k of ['lat','lng']){if(data[k]==='')data[k]=null;else data[k]=Number(data[k]);}
    try{const r=await req('/staff/buildings',{method:'POST',staff:true,body:JSON.stringify(data)});$('#building-status').textContent=`✅ ${r.name} qo‘shildi`;form.reset();toast('Bino bazaga qo‘shildi');}catch(err){$('#building-status').textContent=err.message;}
}
async function exportCsv(){try{
    const response=await fetch(API+'/staff/export.csv',{headers:{'X-Bino-Staff-Token':S.token}});
    if(!response.ok)throw Error('Hisobot olinmadi');const blob=await response.blob();const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download='bino_reports.csv';a.click();URL.revokeObjectURL(url);
}catch(err){toast(err.message);}}


async function boot(){
    enforceDarkTheme();
    applyLang();
    try{const meta=await req('/meta');S.categories=meta.categories||[];}
    catch(err){toast('Server bilan aloqa yo‘q: '+err.message);}
    if(S.token){
        try{
            S.staff=await req('/staff/me',{staff:true});
            if(!['admin','worker'].includes(S.staff.role))throw Error('Role');
            showWorkspace();
        }catch{await logout(false);}
    }
}
$('#password-change-form').addEventListener('submit',async e=>{
    e.preventDefault();const form=e.currentTarget, b=$('#password-change-submit'), out=$('#password-change-feedback');
    const old=form.elements.current_password.value,newPass=form.elements.new_password.value,confirm=form.elements.confirm_password.value;
    if(newPass!==confirm){out.textContent=tr('Yangi parollar mos kelmayapti','Новые пароли не совпадают');return;}
    if(old===newPass){out.textContent=tr('Yangi parol boshqacha bo‘lishi kerak','Новый пароль должен отличаться');return;}
    b.disabled=true;out.textContent=t('loading');
    try{
        await req('/staff/change-password',{method:'POST',staff:true,body:JSON.stringify({current_password:old,new_password:newPass})});
        await logout(false);
        $('#login-message').textContent=tr('✅ Parol yangilandi. Yangi parolingiz bilan kiring.','✅ Пароль изменён. Войдите с новым паролем.');
        $('#staff-login-username').focus();
    }catch(err){out.textContent=err.message;}
    finally{b.disabled=false;}
});
$('#password-change-logout').addEventListener('click',()=>logout());
$('#login-form').addEventListener('submit',login);
$('#staff-logout').addEventListener('click',()=>logout());
document.querySelectorAll('.staff-lang-picker').forEach(p=>{
    p.querySelector('.staff-lang-trigger').addEventListener('click',()=>{
        language=language==='uz'?'ru':'uz';
        try{localStorage.setItem('bino_language',language);localStorage.setItem('bino_lang',language);}catch{}
        applyLang();
        p.classList.remove('language-changed');void p.offsetWidth;p.classList.add('language-changed');
        window.setTimeout(()=>p.classList.remove('language-changed'),460);
    });
});
window.addEventListener('storage',event=>{
    if(event.key==='bino_lang'&&(event.newValue==='uz'||event.newValue==='ru')){
        language=event.newValue;applyLang();
    }
});
$('#toggle-password').addEventListener('click',()=>{
    const input=$('#staff-login-password');const show=input.type==='password';input.type=show?'text':'password';
    $('#toggle-password').setAttribute('aria-pressed',String(show));
    $('#toggle-password').setAttribute('aria-label',tr(show?'Parolni yashirish':'Parolni ko‘rsatish',show?'Скрыть пароль':'Показать пароль'));
    $('#toggle-password').title=$('#toggle-password').getAttribute('aria-label');
    input.focus();
});
let securityVersion = 0;
function clearAccountSecurity(){
    securityVersion++;
    $('#admin-security').hidden = true;
    $('#security-command').textContent = '';
    $('#security-instructions').textContent = '';
    $('#security-chat').disabled = true;
}
new MutationObserver(() => {
    if ($('#profile-modal').classList.contains('hidden')) clearAccountSecurity();
}).observe($('#profile-modal'), {attributes:true, attributeFilter:['class']});

async function openAccountSecurity(){
    clearAccountSecurity();
    $('#staff-revoke').textContent = tr('Boshqa qurilmalardan chiqish','Выйти на других устройствах');
    if (S.staff?.role !== 'admin') return;
    $('#admin-security').hidden = false;
    $('#audit-link').textContent = tr('Harakatlar tarixi','Журнал действий');
    const version = securityVersion;
    const button = $('#security-chat');
    button.textContent = 'Telegram…';
    try {
        const state = await req('/staff/telegram',{staff:true});
        if (version !== securityVersion) return;
        button.textContent = state.linked ? tr('Telegramni uzish','Отключить Telegram') : tr('Telegramni ulash','Подключить Telegram');
        button.dataset.linked = String(state.linked);
        button.disabled = false;
    } catch (error) {
        if (version === securityVersion) $('#security-instructions').textContent = error.message;
    }
}
$('#security-chat').addEventListener('click', async e => {
    const button = e.currentTarget;
    const version = securityVersion;
    const linked = button.dataset.linked === 'true';
    if (linked && !confirm(tr('Telegram xabarlari uzilsinmi?', 'Отключить сообщения Telegram?'))) return;
    button.disabled = true;
    try {
        if (linked) {
            await req('/staff/telegram',{staff:true,method:'DELETE'});
            if (version === securityVersion) await openAccountSecurity();
        } else {
            const data = await req('/staff/telegram/code',{staff:true,method:'POST'});
            if (version !== securityVersion) return;
            $('#security-instructions').textContent = tr('10 daqiqa ichida BINO SIGNAL botiga shaxsiy chatda yuboring. Kodni boshqalarga bermang.','Отправьте боту BINO SIGNAL в личном чате в течение 10 минут. Не передавайте код другим.');
            $('#security-command').textContent = data.command;
        }
    } catch (error) {
        if (version === securityVersion) {
            button.disabled = false;
            $('#security-instructions').textContent = error.message;
        }
    }
});
$('#staff-revoke').addEventListener('click', async e => {
    if (!confirm(tr('Boshqa qurilmalardagi sessiyalar yopilsinmi?', 'Завершить остальные сеансы?'))) return;
    const button = e.currentTarget;
    button.disabled = true;
    try {
        const result = await req('/staff/sessions/revoke-others',{method:'POST',staff:true});
        toast(tr('Yopilgan sessiyalar soni — ', 'Завершено сеансов — ') + result.revoked);
    } catch (error) { toast(error.message); }
    finally { button.disabled = false; }
});
$('#staff-profile-open').addEventListener('click',()=>{
    if(!S.staff)return;
    openAccountSecurity();
    $('#profile-name').value=S.staff.display_name===S.staff.username?'':S.staff.display_name;
    $('#profile-message').textContent='';$('#profile-modal').classList.remove('hidden');$('#profile-name').focus();
});
$('#profile-cancel').addEventListener('click',()=>$('#profile-modal').classList.add('hidden'));
$('#profile-modal').addEventListener('click',e=>{if(e.target.id==='profile-modal')e.currentTarget.classList.add('hidden');});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#profile-modal').classList.contains('hidden'))$('#profile-modal').classList.add('hidden');});
$('#profile-form').addEventListener('submit',async e=>{
    e.preventDefault();const box=$('#profile-message');const button=e.currentTarget.querySelector('[type=submit]');button.disabled=true;
    try{
        S.staff=await req('/staff/profile',{method:'PATCH',staff:true,body:JSON.stringify({display_name:$('#profile-name').value.trim()})});
        $('#staff-username').textContent=S.staff.display_name;setRoleTexts();$('#profile-modal').classList.add('hidden');toast(tr('Ismingiz saqlandi','Имя сохранено'));
    }catch(err){box.textContent=err.message;}
    finally{button.disabled=false;}
});
$$('.quick-chip').forEach(b=>b.addEventListener('click',()=>{S.quick=b.dataset.quick;$('#staff-status-filter').value='all';$('#staff-priority-filter').value='all';updateStaffFilters();}));
$$('#worker-tabs [data-worker-tab]').forEach(e=>e.addEventListener('click',()=>changeWorkerTab(e.dataset.workerTab)));
$('#refresh-panel').addEventListener('click',loadPanel);
for(const id of ['staff-search','staff-status-filter','staff-priority-filter']){
    $('#'+id).addEventListener(id==='staff-search'?'input':'change',updateStaffFilters);
}
$('#add-building-btn').addEventListener('click',()=>$('#add-building-modal').classList.remove('hidden'));
$('#cancel-building').addEventListener('click',()=>$('#add-building-modal').classList.add('hidden'));
$('#building-form').addEventListener('submit',addBuilding);
$('#export-btn').addEventListener('click',exportCsv);
boot();
