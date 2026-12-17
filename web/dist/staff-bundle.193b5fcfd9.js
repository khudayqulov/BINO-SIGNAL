;
/* === issue-location-v71.js === */
/* BINO SIGNAL v71: presentation-only house / microdistrict label.
   Never replace issue.code in APIs, tracking, notifications or the database.
   No network geocoding, and no guessed house number from coordinates. */
(function (root) {
    'use strict';
    const part = '[0-9]{1,4}[A-Za-zА-Яа-яЁё]?';
    const flags = 'iu';
    const districtTerm = '(?:mikro\\s*rayon|mikrorayon|mikro\\s*tuman|mikrotuman|м[иі]крорайон|мкр\\.?|mkr\\.?|mavze|массив)';
    const houseTerm = '(?:uy|dom|дом|bino|д\\.|house)';
    const safe = value => typeof value === 'string' ? value.trim().slice(0, 260) : '';
    const ruNow = () => typeof document !== 'undefined' && document.documentElement.lang === 'ru';
    function label(issue, opts = {}) {
        const ru = opts.lang ? opts.lang === 'ru' : ruNow();
        const districtWord = ru ? 'микрорайон' : 'mikrorayon';
        const houseWord = ru ? 'дом' : 'uy';
        const source = safe(issue && issue.address);
        const building = issue && issue.building && typeof issue.building === 'object' ? issue.building : null;
        let district = null;
        let house = null;
        let districtStyle = '';
        let detailSource = source;

        // Prefer a linked building's official data if it exists.
        if (building) {
            detailSource = [safe(building.street), safe(building.name), safe(building.number)]
                .filter(Boolean).join(', ') || source;
        }
        const text = detailSource.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
        const dm = text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${part})\\s*[- ]*(${districtTerm})(?![\\p{L}\\p{N}])`, flags)) ||
                   text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${districtTerm})\\s*(?:№|N|no\\.?|number|#)?\\s*(${part})(?![\\p{L}\\p{N}])`, flags));
        if (dm) {
            district = /^\d/.test(dm[1]) ? dm[1] : dm[2];
            if (/mavze|массив/i.test(dm[0])) districtStyle = ru ? 'массив' : 'mavze';
        }
        // A clearly labeled house number is safe to show; preserve letter suffixes.
        const hm = text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${part})\\s*[- ]*(${houseTerm})(?![\\p{L}\\p{N}])`, flags)) ||
                   text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${houseTerm})\\s*(?:№|#)?\\s*(${part})(?![\\p{L}\\p{N}])`, flags));
        if (hm) house = /^\d/.test(hm[1]) ? hm[1] : hm[2];

        // With an explicit microdistrict, a comma-separated bare number is a house.
        if (!house && district) {
            const pieces = text.split(/[,;]/).map(s => s.trim());
            const numeric = pieces.find(x => new RegExp(`^${part}$`, flags).test(x) && x !== district);
            if (numeric) house = numeric;
        }
        // Local shorthand: "5-6" in an address field means 5th microdistrict / 6th house.
        // Only interpret when the entire input is exactly two integer components.
        if (!house && !district && /^\d{1,2}\s*-\s*\d{1,3}$/.test(text)) {
            [district, house] = text.split('-').map(x => x.trim());
        }
        if (building && !house && safe(building.number) && /^[\dA-Za-zА-Яа-яЁё/-]{1,12}$/.test(safe(building.number))) {
            house = safe(building.number);
        }
        const parts = [];
        if (district) parts.push(`${district}-${districtStyle || districtWord}`);
        if (house) parts.push(`${house}-${houseWord}`);
        if (parts.length) {
            if (district && !house && source && source !== text && source.length < 70) return parts[0] + ' · ' + source;
            if (!district && house && /zarafshon|зарафшан/i.test(text)) parts.push(ru ? 'Зарафшан' : 'Zarafshon');
            return parts.join(', ');
        }
        // Address is user-entered free text; never fabricate a location from a random code.
        if (source) return source;
        return ru ? 'Адрес не указан' : 'Manzil ko‘rsatilmagan';
    }
    root.BinoIssueLocation = Object.freeze({label});
})(typeof window !== 'undefined' ? window : globalThis);

;
/* === shared-ui.js === */
/* BINO SIGNAL common browser helpers – loaded once per page before app.js or staff.js. */
'use strict';
(function (global) {
    const escapeMap = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
    global.BinoShared = Object.freeze({
        select: selector => document.querySelector(selector),
        selectAll: selector => [...document.querySelectorAll(selector)],
        escapeHtml: value => String(value ?? '').replace(/[&<>"']/g, character => escapeMap[character]),
        element: (tag, html) => {
            const node = document.createElement(tag);
            node.innerHTML = html;
            return node;
        },
        toast: message => {
            const node = document.querySelector('#toast');
            if (!node) return;
            node.textContent = message;
            node.style.display = 'block';
            clearTimeout(global.binoToast);
            global.binoToast = setTimeout(() => { node.style.display = 'none'; }, 4000);
        }
    });
})(window);

// Both submission forms use the same pixel and upload limits.
const uploadPhotoLimit = 6 * 1024 * 1024;
function resizeReportPhoto(source, width, height) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1800 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d', {alpha: false});
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob?.type === 'image/jpeg' && blob.size <= uploadPhotoLimit) resolve(blob);
            else reject(new Error('JPEG conversion failed'));
        }, 'image/jpeg', 0.82);
    });
}

async function compressReportPhoto(file) {
    if (!file.type.startsWith('image/') || file.size > 32 * 1024 * 1024) throw Error('Invalid image');
    const image = new Image();
    const source = URL.createObjectURL(file);
    const canUploadOriginal = file.size <= uploadPhotoLimit && !/^image\/hei[cf]/i.test(file.type);
    try {
        image.src = source;
        await image.decode();
        const {naturalWidth: width, naturalHeight: height} = image;
        const jpeg = await resizeReportPhoto(image, width, height);
        if (canUploadOriginal && Math.max(width, height) <= 1800 && jpeg.size >= file.size) return file;
        return new File([jpeg], file.name.replace(/\.[^.]+$/, '') + '.jpg', {type: 'image/jpeg'});
    } catch (error) {
        if (canUploadOriginal && image.naturalWidth && image.naturalWidth * image.naturalHeight <= 25_000_000) return file;
        throw error;
    } finally {
        URL.revokeObjectURL(source);
    }
}

;
/* === staff.js === */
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

;
/* === staff-directory.js === */
/* BINO SIGNAL v13 – worker self-service directory + administrator moderation. */
'use strict';
(function(){
    const E=id=>document.getElementById(id);
    const txt=(uz,ru)=>language==='ru'?ru:uz;
    const safe=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const sections=[document.querySelector('.staff-intro'),E('staff-stats'),document.querySelector('.staff-board')];
    let display='tasks', lastProfile=null, employees=[], selectedEmployee=null;
    let citizenPage = 1;
    let searchTerm = '';
    E('citizen-search').addEventListener('submit', event => {
        event.preventDefault();
        searchTerm = E('citizen-search-term').value.trim();
        loadCitizens();
    });
    E('citizen-search').addEventListener('reset', () => {
        searchTerm = '';
        loadCitizens();
    });
    let citizenRequest;
    const citizenDate = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tashkent', dateStyle: 'short', timeStyle: 'short',
    });

    function clearCitizenList() {
        citizenRequest?.abort();
        citizenRequest = undefined;
        citizenPage = 1;
        searchTerm = '';
        E('citizen-search-term').value = '';
        E('admin-citizens-rows').replaceChildren();
        E('admin-citizens-status').textContent = '';
        E('admin-citizens-prev').disabled = true;
        E('admin-citizens-next').disabled = true;
    }

    async function loadCitizens(page = 1) {
        if (display !== 'citizens' || S.staff?.role !== 'admin') return;
        citizenRequest?.abort();
        const request = new AbortController();
        citizenRequest = request;
        const rows = E('admin-citizens-rows');
        const status = E('admin-citizens-status');
        const prev = E('admin-citizens-prev');
        const next = E('admin-citizens-next');
        prev.disabled = next.disabled = true;
        rows.replaceChildren();
        status.textContent = txt('Yuklanmoqda…', 'Загрузка…');
        try {
            const result = await req('/staff/admin/citizens/search', {
                method: 'POST', body: JSON.stringify({query:searchTerm, page}),
                staff: true, cache: 'no-store', signal: request.signal,
            });
            if (request.signal.aborted || S.staff?.role !== 'admin') return;
            for (const citizen of result.items) {
                const row = rows.insertRow();
                const date = citizen.created_at && new Date(citizen.created_at);
                const values = [
                    citizen.full_name || txt('Ism kiritilmagan', 'Имя не указано'),
                    citizen.phone,
                    date && Number.isFinite(date.getTime()) ? citizenDate.format(date) : '—',
                ];
                for (const value of values) row.insertCell().textContent = value;
            }
            citizenPage = page;
            prev.disabled = page === 1;
            next.disabled = !result.has_more;
            status.textContent = result.items.length
                ? txt(`${page}-sahifa`, `Страница ${page}`)
                : txt('Bu sahifada fuqarolar yo‘q.', 'На этой странице нет граждан.');
        } catch {
            if (request.signal.aborted) return;
            status.textContent = txt('Ro‘yxat yuklanmadi. Qayta urinib ko‘ring.', 'Не удалось загрузить список. Попробуйте снова.');
            prev.disabled = citizenPage === 1;
        }
    }

    window.binoClearCitizenList = clearCitizenList;
    window.binoClearEmployees = () => {
        employees = [];
        selectedEmployee = null;
        E('admin-employees-search').value = '';
    };
    function setMessage(message,error=false){const box=E('directory-feedback');box.textContent=message;box.classList.toggle('error',error);}
    const headings = {
        create: ['Xodim qo‘shish','Добавить сотрудника'],
        dispatch: ['Vazifa berish','Назначить задачу'],
        profile: ['Mening ommaviy profilim','Мой публичный профиль'],
        employees: ['Xodimlar','Сотрудники'],
        archive: ['Arxiv','Архив'],
        analytics: ['Statistika','Статистика'],
        personal: ['Mening vazifalarim','Мои задачи'],
        command: ['Bosh sahifa','Главная'],
        map: ['Shahar xaritasi','Карта города'],
        control: ['Nazorat markazi','Контроль'],
        settings: ['Sozlamalar','Настройки'],
        citizens: ['Fuqarolar','Граждане'],
        review: ['Xodim profillarini tekshirish','Проверка профилей']
    };
    function updateHeading() {
        if (headings[display]) E('page-heading').textContent = txt(...headings[display]);
    }
    function mode(next){
        if (['citizens','personal'].includes(next) && S.staff?.role !== 'admin') return;
        if (display === 'citizens' && next !== 'citizens') clearCitizenList();
        display=next;
        const personal = next === 'personal';
        E('wp53').hidden = S.staff?.role === 'admin' && !personal;
        E('admin-personal-tab').classList.toggle('is-active', personal);
        E('admin-personal-tab').setAttribute('aria-pressed', String(personal));
        sections.forEach(n=>n?.classList.toggle('hidden',next!=='tasks'));
        E('directory-workspace').classList.toggle('hidden',next!=='profile');
        E('directory-review-workspace').classList.toggle('hidden',next!=='review');
        E('admin-employees-workspace').classList.toggle('hidden',!['employees','archive'].includes(next));
        E('admin-citizens-workspace').classList.toggle('hidden',next!=='citizens');
        E('admin-citizens-tab').classList.toggle('is-active',next==='citizens');
        E('admin-citizens-tab').setAttribute('aria-pressed',String(next==='citizens'));
        E('dispatch-workspace')?.classList.toggle('hidden',next!=='dispatch');
        E('admin-onboard-workspace')?.classList.toggle('hidden',next!=='create');
        E('admin-analytics-workspace')?.classList.toggle('hidden',next!=='analytics');
        for(const [id,name] of [['admin-command-workspace','command'],['admin-map-workspace','map'],['admin-control-workspace','control'],['admin-settings-workspace','settings']]) E(id)?.classList.toggle('hidden',next!==name);
        for(const [id,name] of [['admin-command-tab','command'],['admin-map-tab','map'],['admin-control-tab','control'],['admin-settings-tab','settings'],['admin-brigades-tab','brigades']]) {const tab=E(id);tab?.classList.toggle('is-active',name===next);tab?.setAttribute('aria-pressed',String(name===next));}
        E('admin-analytics-tab')?.classList.toggle('is-active',next==='analytics');
        E('admin-analytics-tab')?.setAttribute('aria-pressed',String(next==='analytics'));
        const staffSection = ['employees','archive','create','review'].includes(next);
        E('admin-employees-tab').classList.toggle('is-active',staffSection);
        E('admin-active-tab')?.classList.toggle('is-active',next==='employees');
        E('admin-archived-tab')?.classList.toggle('is-active',next==='archive');
        E('admin-employees-title').textContent=next==='archive'?txt('🗄️ Xodimlar arxivi','🗄️ Архив сотрудников'):txt('👥 Xodimlar','👥 Сотрудники');
        E('admin-employees-tab')?.setAttribute('aria-pressed',String(staffSection));
        E('staff-add-tab')?.classList.toggle('is-active',next==='create');
        E('staff-add-tab')?.setAttribute('aria-pressed',String(next==='create'));
        if(window.binoOnboardOnMode)window.binoOnboardOnMode(next);
        E('dispatch-tab')?.classList.toggle('is-active',next==='dispatch');
        E('dispatch-tab')?.setAttribute('aria-pressed',String(next==='dispatch'));
        for(const [id,state] of [['my-directory-tab','profile'],['directory-approval-tab','review']]){
            const b=E(id);b.classList.toggle('is-active',state===next);b.setAttribute('aria-pressed',String(state===next));
        }
        if(next!=='tasks'){
            document.querySelectorAll('#worker-tabs [data-worker-tab]').forEach(b=>{b.classList.remove('is-active');b.setAttribute('aria-pressed','false');});
            updateHeading();
        }else{
            setRoleTexts();
            updateWorkerTabUI();
        }
    }
    function status(s){return ({DRAFT:txt('Qoralama','Черновик'),PENDING:txt('Tekshiruvda','На проверке'),PUBLISHED:txt('Tasdiqlangan ✓','Одобрен ✓'),REJECTED:txt('Qaytarilgan','Отклонён')})[s]||s;}
    function applyProfile(profile){
        lastProfile=profile;
        const form=E('directory-form');
        for(const name of ['position','organization','specialization','work_hours','about'])form.elements[name].value=profile[name]||'';
        form.elements.public_phone.value=profile.saved_public_phone||'';
        form.elements.show_public_phone.checked=Boolean(profile.show_public_phone);
        E('directory-name').textContent=profile.name||S.staff.display_name||S.staff.username;
        form.elements.display_name.value=S.staff.display_name||'';
        E('directory-status').textContent=status(profile.status);
        E('directory-status').dataset.status=profile.status;
        E('directory-direction').textContent=(profile.direction_badge?.icon||'🛠️')+' '+(profile.specialization||txt('Yo‘nalish kiritilmagan','Специализация не указана'));
        // Also refresh the sticker beside the employee name in the sidebar.
        if(typeof window.binoApplyStaffSpecialty==='function')window.binoApplyStaffSpecialty(profile);
        E('directory-completed').textContent=Number(profile.completed_tasks||0);
        E('directory-total').textContent=Number(profile.total_tasks||0);
        E('directory-rating').textContent=profile.average_stars==null?'—':'⭐ '+Number(profile.average_stars).toFixed(2)+'/5 ('+Number(profile.ratings_count||0)+')';
        E('directory-rating-breakdown').innerHTML=ratingProfile(profile);
        E('directory-completed-label').textContent=txt('✅ Bajarilgan vazifalar','✅ Выполнено задач');
        E('directory-total-label').textContent=txt('📋 Jami vazifalar','📋 Всего задач');
        E('directory-rating-label').textContent=txt('⭐ Murojaatlar bahosi','⭐ Оценка обращений');
        const avatar=E('directory-avatar');avatar.textContent='👷';
        form.elements.photo.value='';
        const current=E('directory-private-photo');if(current){current.remove();}
        E('directory-reason-wrap').classList.toggle('directory-reason-required',Boolean(profile.has_approved_profile));
        E('directory-reason').required=false; // Drafts can be saved; final submission validates the reason.
        if(profile.status){loadOwnPhoto();}
    }
    async function loadOwnPhoto(){
        try{
            const response=await fetch('/api/staff/directory/me/photo',{headers:{'X-Bino-Staff-Token':S.token},cache:'no-store'});
            if(!response.ok)return;
            const blob=await response.blob();if(!blob.type.startsWith('image/'))return;
            const url=URL.createObjectURL(blob), img=document.createElement('img');img.id='directory-private-photo';img.src=url;img.alt='';
            img.onload=()=>URL.revokeObjectURL(url);img.onerror=()=>URL.revokeObjectURL(url);
            E('directory-avatar').textContent='';E('directory-avatar').append(img);
        }catch(_){/* optional */}
    }
    async function loadMine(){
        try{const p=await req('/staff/directory/me',{staff:true});applyProfile(p);setMessage('');}
        catch(e){setMessage(e.message,true);}
    }
    async function saveDraft(e){
        if(e)e.preventDefault();const form=E('directory-form');
        const formdata=new FormData(form);
        E('directory-save').disabled=true;E('directory-submit').disabled=true;
        try{
            const name=String(formdata.get('display_name')||'').trim();
            if(!name||name.length<2)throw Error(txt('Ism va familiyangizni yozing.','Введите имя и фамилию.'));
            if(name!==S.staff.display_name){
                const person=await req('/staff/profile',{method:'PATCH',staff:true,body:JSON.stringify({display_name:name})});
                S.staff={...S.staff,...person};
                document.getElementById('staff-username').textContent=name;
                setRoleTexts();
                mode('profile');
            }
            const vals={};for(const key of ['position','organization','specialization','work_hours','about','public_phone'])vals[key]=String(formdata.get(key)||'').trim();
            vals.show_public_phone=form.elements.show_public_phone.checked;
            if(vals.show_public_phone&&!vals.public_phone)throw Error(txt('Avval xizmat telefonini kiriting.','Сначала укажите рабочий номер.'));
            await req('/staff/directory/me',{method:'PUT',staff:true,body:JSON.stringify(vals)});
            await loadMine();
            setMessage(txt('✅ Ma’lumotlar qoralama sifatida saqlandi.','✅ Данные сохранены как черновик.'));
            return true;
        }catch(e){setMessage(e.message,true);return false;}
        finally{E('directory-save').disabled=false;E('directory-submit').disabled=false;}
    }
    async function submitDraft(){
        if(!E('directory-form').reportValidity())return;
        const saved=await saveDraft();if(!saved)return;
        try{const reason=E('directory-reason').value.trim();
            if(lastProfile?.has_approved_profile && reason.length<10)throw Error(txt('O‘zgartirish sababini kamida 10 belgi bilan yozing.','Укажите причину изменений (минимум 10 символов).'));
            const p=await req('/staff/directory/me/submit',{method:'POST',staff:true,body:JSON.stringify({reason})});applyProfile(p);E('directory-reason').value='';
            setMessage(txt('✅ Profil administrator tekshiruviga yuborildi. Admin panelida va Telegram ulangan bo‘lsa botda xabar paydo bo‘ladi.','✅ Профиль отправлен администратору. Появится в панели и, если подключён Telegram, бот пришлёт уведомление.'));
        }catch(e){setMessage(e.message,true);}
    }
    function renderReasonAndChanges(review){
        if(!review)return '';
        const labels={name:txt('Ism','Имя'),position:txt('Lavozim','Должность'),organization:txt('Tashkilot','Организация'),specialization:txt('Yo‘nalish','Специализация'),work_hours:txt('Ish vaqti','График'),about:txt('Ma’lumot','Описание'),public_phone:txt('Ish telefoni','Рабочий телефон'),show_public_phone:txt('Telefonni ko‘rsatish','Публикация номера')};
        const fmt=value=>typeof value==='boolean'?(value?'✓':'—'):safe(value||'—');
        return `<div class="review-diff"><h4>${txt('📝 O‘zgartirish sababi','📝 Причина изменения')}</h4><p class="review-reason">${safe(review.reason||txt('Birinchi profil','Первый профиль'))}</p><h4>${txt('Nimalar o‘zgardi?','Что изменилось?')}</h4>${!review.changes?.length?`<p>${txt('O‘zgarish aniqlanmadi','Изменений не обнаружено')}</p>`:review.changes.map(c=>`<div class="review-diff-row"><strong>${labels[c.field]||safe(c.field)}</strong><div><span>− ${fmt(c.before)}</span><span>＋ ${fmt(c.after)}</span></div></div>`).join('')}</div>`;
    }
    async function loadReview(){
        const box=E('directory-pending-list');box.textContent=txt('Yuklanmoqda…','Загрузка…');
        try{
            const items=await req('/staff/directory/review',{staff:true});
            if(!items.length){box.innerHTML=`<div class="directory-empty">✅ ${txt('Hozircha tekshiruv kutilayotgan profil yo‘q.','Нет профилей, ожидающих проверки.')}</div>`;return;}
            box.innerHTML=items.map(p=>`<article class="review-card"><div class="review-head"><div class="review-avatar" data-review-avatar="${Number(p.id)}">👷</div><div><h3>${safe(p.name)}</h3><small>${safe(p.organization)}</small></div><span class="directory-status" data-status="PENDING">${status('PENDING')}</span></div><dl><dt>${txt('Lavozim','Должность')}</dt><dd>${safe(p.position)}</dd><dt>${txt('Yo‘nalish','Сфера')}</dt><dd>${safe(p.specialization)}</dd><dt>${txt('Ommaviy ish telefoni','Публичный рабочий номер')}</dt><dd>${p.show_public_phone&&p.public_phone?safe(p.public_phone):txt('E’lon qilinmaydi','Не публикуется')}</dd><dt>${txt('Ish vaqti','График')}</dt><dd>${safe(p.work_hours||'—')}</dd><dt>${txt('Ta’rif','О себе')}</dt><dd class="user-content">${safe(p.about||'—')}</dd></dl>${renderReasonAndChanges(p.review)}<div class="review-actions"><button class="btn btn-gold" type="button" data-review-id="${Number(p.id)}" data-review-approve="true">✓ ${txt('Tasdiqlash','Одобрить')}</button><button class="btn btn-light" type="button" data-review-id="${Number(p.id)}" data-review-approve="false">✕ ${txt('Qaytarish','Отклонить')}</button></div></article>`).join('');
            for(const p of items) loadReviewPhoto(p.id);
        }catch(e){box.textContent=e.message;}
    }
    async function loadReviewPhoto(id){
        try{
            const r=await fetch('/api/staff/directory/review/'+id+'/photo',{headers:{'X-Bino-Staff-Token':S.token},cache:'no-store'});
            if(!r.ok)return;
            const blob=await r.blob();if(!blob.type.startsWith('image/'))return;
            const node=document.querySelector('[data-review-avatar="'+id+'"]');if(!node)return;
            const url=URL.createObjectURL(blob),im=document.createElement('img');im.alt='';im.src=url;
            im.onload=()=>URL.revokeObjectURL(url);im.onerror=()=>URL.revokeObjectURL(url);
            node.textContent='';node.append(im);
        }catch(_){/* optional photo */}
    }
    async function reviewClick(e){
        const b=e.target.closest('[data-review-id]');if(!b)return;
        b.disabled=true;
        try{await req('/staff/directory/'+Number(b.dataset.reviewId)+'/decision',{method:'POST',staff:true,body:JSON.stringify({approve:b.dataset.reviewApprove==='true'})});
            toast(txt('Profil holati yangilandi','Статус профиля обновлён'));await loadReview();
        }catch(err){toast(err.message);b.disabled=false;}
    }
    function fmtDate(date){if(!date)return '—';try{return new Date(date).toLocaleString(language==='ru'?'ru-RU':'uz-UZ',{dateStyle:'short',timeStyle:'short'});}catch(_){return '—';}}
    function score(value){return value==null?txt('Baholanmagan','Нет оценок'):'⭐ '+Number(value).toFixed(2)+' / 5';}
    function ratingProfile(p){
        const n=Number(p.ratings_count)||0, avg=p.average_stars==null?null:Number(p.average_stars);
        const bars=[5,4,3,2,1].map(star=>{
            const count=Number((p.rating_breakdown||{})[String(star)])||0;
            return `<div class="v25-rating-row"><span>${star}★</span><span class="v25-rating-bar"><i style="width:${n?Math.round(count/n*100):0}%"></i></span><span>${count}</span></div>`;
        }).join('');
        return `<section class="v25-admin-rating"><div class="v25-admin-rating-head"><span class="v25-admin-score">⭐ ${avg==null?'—':avg.toFixed(2)}/5</span><span>${n} ${txt('ta baho','оценок')}</span></div><div class="v25-rating-rows">${bars}</div><small>${txt('Reyting xodim qatnashgan yakunlangan murojaatlarga qo‘yilgan; brigada ishlari ham hisobda.','Оценки относятся к выполненным обращениям, включая командные работы.')}</small></section>`;
    }

    function renderEmployees(){
        const q=E('admin-employees-search').value.trim().toLocaleLowerCase();
        const filtered=employees.filter(p=>[p.name,p.username,p.position,p.organization,p.specialization].some(v=>(v||'').toLocaleLowerCase().includes(q)));
        const list=E('admin-employees-list');
        list.innerHTML=filtered.length?filtered.map(p=>`<button type="button" class="admin-employee-card ${selectedEmployee===p.id?'chosen':''}" data-employee="${p.id}"><span class="admin-employee-photo">${safe(p.direction_badge?.icon||'🛠️')}</span><span class="admin-employee-person"><strong>${safe(p.name)} ${p.is_active?'':'🔒'}</strong><small>${safe(p.position||p.username)} · ${safe(p.organization||'—')}</small><span class="work-direction">${safe(p.direction_badge?.icon||'🛠️')} ${safe(p.specialization||txt('Yo‘nalish belgilanmagan','Специализация не указана'))}</span><span class="admin-employee-mini">✅ ${p.resolved}/${p.total_tasks} · ${score(p.average_stars)} · ${p.is_active?txt('Faol','Активен'):txt('Arxiv','Архив')}</span></span><span aria-hidden="true">→</span></button>`).join(''):`<div class="directory-empty">${txt('Xodim topilmadi.','Сотрудники не найдены.')}</div>`;
    }
    async function loadEmployees(){
        E('admin-employees-list').textContent=txt('Yuklanmoqda…','Загрузка…');
        const token = S.token;
        const view = display;
        try{
            const result = await req('/staff/admin/employees?view='+(view==='archive'?'archive':'active'),{staff:true});
            if (token !== S.token || view !== display) return;
            employees = result;
            if(selectedEmployee&&!employees.some(p=>p.id===selectedEmployee)){selectedEmployee=null;E('admin-employee-details').innerHTML='<div class="directory-empty">'+txt('Xodimni tanlang.','Выберите сотрудника.')+'</div>';}
            renderEmployees();if(selectedEmployee)await openEmployee(selectedEmployee);}
        catch(err){E('admin-employees-list').textContent=err.message;}
    }
    async function openEmployee(id){
        selectedEmployee=id;renderEmployees();const box=E('admin-employee-details');box.textContent=txt('Yuklanmoqda…','Загрузка…');
        const token = S.token;
        try{const p=await req('/staff/admin/employees/'+id,{staff:true});
          if (token !== S.token || id !== selectedEmployee) return;
          box.innerHTML=`<div class="admin-employee-header"><span>👷</span><div><h3>${safe(p.name)}</h3><small>@${safe(p.username)} · ${safe(p.organization||'—')}</small></div><b class="directory-status" data-status="${safe(p.status)}">${status(p.status)}</b></div>
          <p class="admin-employee-position">${safe(p.position||'—')} · ${safe(p.organization||'—')}</p>
          <div class="work-direction v23-direction-large">${safe(p.direction_badge?.icon||'🛠️')} ${safe(p.specialization||txt('Yo‘nalish belgilanmagan','Специализация не указана'))}</div>
          ${p.is_active?`<button type="button" class="btn v23-offboard-danger" data-offboard-id="${Number(p.id)}">${txt('⛔ Akkauntni o‘chirish','⛔ Удалить учётную запись')}</button>`:`<p class="v23-archived">🔒 ${txt('Akkaunt o‘chirilgan; hisobot tarixi saqlangan.','Учётная запись отключена; история сохранена.')} ${safe(p.deactivated_reason||'')}</p>`}
          <div class="admin-employee-stats"><div><b>${p.total_tasks}</b><small>${txt('Vazifalar','Задач')}</small></div><div><b>${p.resolved}</b><small>${txt('Yakunlangan','Завершено')}</small></div><div><b>${p.active}</b><small>${txt('Faol','Активных')}</small></div><div><b>${score(p.average_stars)}</b><small>${txt('Murojaatlar bahosi','Оценки заявок')} (${p.ratings_count})</small></div></div>
          <p>${txt('Yakunlangan vazifalar ulushi','Доля выполненных задач')} · ${p.total_tasks ? Math.round(100*p.resolved/p.total_tasks)+'%' : '—'}</p>
          ${ratingProfile(p)}
          <p class="admin-employee-clarification">${txt('⭐ Baholar xodimga shaxsan emas, u ishlagan murojaatlarga berilgan. Brigada ishlari ham hisobga olinadi.','⭐ Это оценки заявок, в которых участвовал сотрудник, включая бригадные работы.')}</p>
          <div class="admin-employee-block"><h4>${txt('📋 Bajargan va joriy vazifalari','📋 Задачи и выполненные работы')}</h4>${!p.tasks.length?`<p>${txt('Vazifalar hali mavjud emas.','Задач пока нет.')}</p>`:p.tasks.map(i=>`<article class="admin-task"><div><strong>${safe(i.code)}</strong> <span class="directory-status">${safe(i.status)}</span> <small>${fmtDate(i.updated_at)}</small></div><b>${safe(i.title)}</b><small>📍 ${safe(i.address)} · ${i.assigned_as==='brigade'?txt('Brigada','Бригада'):txt('Yakka','Индивидуально')} · 📸 ${i.proofs_submitted}</small>${i.rating?`<p class="admin-task-rating">${'★'.repeat(i.rating)}${'☆'.repeat(5-i.rating)} · ${safe(i.comment||'—')}</p>`:''}</article>`).join('')}</div>
          <div class="admin-employee-block"><h4>${txt('🧰 Xodimning amaldagi harakatlari','🧰 Реальные действия сотрудника')}</h4>${!p.activity?.length?`<p>${txt('Hozircha qayd etilgan ish harakati yo‘q.','Пока действий не зарегистрировано.')}</p>`:p.activity.map(a=>`<article class="admin-task"><div><strong>${safe(a.issue_code)}</strong><span class="directory-status">${safe(a.action)}</span><small>${fmtDate(a.at)}</small></div><p>${safe(a.note)}</p></article>`).join('')}</div>
          <div class="admin-employee-block"><h4>${txt('📝 Profil o‘zgarishlari tarixi','📝 История изменений профиля')}</h4>${!p.profile_reviews.length?`<p>${txt('Hozircha so‘rov yo‘q.','Запросов пока нет.')}</p>`:p.profile_reviews.map(rev=>`<div class="admin-review-history"><strong>${safe(rev.decision)} · ${fmtDate(rev.submitted_at)}</strong>${renderReasonAndChanges(rev)}</div>`).join('')}</div>`;
        }catch(err){box.textContent=err.message;}
    }
    let retiringEmployee=null;
    function closeRetirement(){retiringEmployee=null;E('v23-offboard-modal').classList.add('hidden');E('v23-offboard-form').reset();E('v23-offboard-feedback').textContent='';}
    function openRetirement(employee){
        if(S.staff?.role!=='admin'||!employee.is_active)return;
        retiringEmployee=employee;
        E('v23-offboard-subject').textContent=employee.name+' · @'+employee.username;
        E('v23-offboard-title').textContent=txt('Xodim akkauntini o‘chirish','Удаление учётной записи');
        E('v23-offboard-explain').textContent=txt('Kirish yopiladi, profil aholiga ko‘rinmaydi. Ishlar, baholar va audit saqlanadi. Ochiq vazifa yoki faol brigada mavjud bo‘lsa, avval ularni qayta taqsimlang.','Вход будет отключён, публичный профиль скрыт, а работы и история сохранены. Сначала перераспределите активные задачи и выведите сотрудника из действующей бригады.');
        E('v23-offboard-reason-label').firstChild.textContent=txt('O‘chirish sababi (kamida 8 belgi)','Причина (минимум 8 символов)');
        E('v23-offboard-confirm-label').firstChild.textContent=txt('Tasdiqlash uchun xodim loginini yozing','Для подтверждения введите логин сотрудника');
        E('v23-offboard-submit').textContent=txt('⛔ Akkauntni o‘chirish','⛔ Удалить учётную запись');
        E('v23-offboard-cancel').textContent=txt('Bekor qilish','Отмена');
        E('v23-offboard-modal').classList.remove('hidden');E('v23-offboard-reason').focus();
    }
    E('admin-employee-details').addEventListener('click',e=>{
        const btn=e.target.closest('[data-offboard-id]');
        if(!btn||S.staff?.role!=='admin')return;
        const id=Number(btn.dataset.offboardId);const person=employees.find(p=>p.id===id);
        if(person)openRetirement(person);
    });
    E('v23-offboard-cancel').addEventListener('click',closeRetirement);
    E('v23-offboard-modal').addEventListener('click',e=>{if(e.target===E('v23-offboard-modal'))closeRetirement();});
    E('v23-offboard-modal').addEventListener('keydown',e=>{if(e.key==='Escape')closeRetirement();});
    E('v23-offboard-form').addEventListener('submit',async e=>{
        e.preventDefault();if(!retiringEmployee)return;
        const message=E('v23-offboard-feedback'),button=E('v23-offboard-submit');
        if(E('v23-offboard-confirm').value.trim()!==retiringEmployee.username){message.textContent=txt('Login noto‘g‘ri yozilgan.','Неверно указан логин.');return;}
        button.disabled=true;message.textContent=txt('Tekshirilmoqda…','Проверка…');
        try{const id=retiringEmployee.id;
            await req('/staff/admin/employees/'+id,{method:'DELETE',staff:true,body:JSON.stringify({reason:E('v23-offboard-reason').value,confirm_username:E('v23-offboard-confirm').value.trim()})});
            closeRetirement();selectedEmployee=null;await loadEmployees();E('admin-employee-details').innerHTML='<div class="directory-empty">'+txt('Akkaunt arxivga o‘tkazildi. Uni 🗄️ Arxiv bo‘limida ko‘rishingiz mumkin.','Аккаунт перенесён в архив.')+'</div>';
        }catch(err){message.textContent=err.message;}
        finally{button.disabled=false;}
    });
    window.binoDirectoryReady=function(role){
        E('my-directory-tab').classList.toggle('hidden',role!=='worker');
        E('directory-approval-tab').classList.toggle('hidden',role!=='admin');
        E('admin-employees-tab').classList.toggle('hidden',role!=='admin');
        if(display!=='tasks')mode('tasks');
    };
    window.binoDirectoryOnLang=function(){
        if(lastProfile){
            E('directory-status').textContent=status(lastProfile.status);
            E('directory-completed-label').textContent=txt('✅ Bajarilgan vazifalar','✅ Выполнено задач');
            E('directory-total-label').textContent=txt('📋 Jami vazifalar','📋 Всего задач');
            E('directory-rating-label').textContent=txt('⭐ Murojaatlar bahosi','⭐ Оценка обращений');
        }
        E('admin-employees-nav').textContent=txt('Xodimlar','Сотрудники');
        E('admin-employees-title').textContent=display==='archive'?txt('🗄️ Xodimlar arxivi','🗄️ Архив сотрудников'):'👥 '+txt('Xodimlar','Сотрудники');
        E('admin-active-tab').textContent=txt('👥 Faol xodimlar','👥 Действующие');
        E('admin-archived-tab').textContent=txt('🗄️ Arxiv','🗄️ Архив');
        E('admin-employees-desc').textContent=txt('Xodimlarning vazifalari, natijalari va murojaatlar baholari.','Сотрудники, выполненные работы и оценки обращений.');
        E('admin-employees-search').placeholder=txt('Ism, login, tashkilot yoki lavozim bo‘yicha qidiring','Поиск по имени, логину, организации или должности');
        E('directory-reason-label').textContent=txt('📝 Nega ma’lumotlaringizni o‘zgartiryapsiz?','📝 Почему вы меняете данные?');
        E('directory-reason-hint').textContent=txt('Tasdiqlangan profilni o‘zgartirsangiz, sabab majburiy. Uni faqat administrator ko‘radi.','При изменении утвержденного профиля причина обязательна и видна только администратору.');
        E('directory-reason').placeholder=txt('Masalan: lavozimim yoki tashkilotim o‘zgardi...','Например: изменились должность или организация...');
        if(['employees','archive'].includes(display)){renderEmployees();if(selectedEmployee)openEmployee(selectedEmployee);}
        updateHeading();
        if(['dispatch','create'].includes(display)&&window.binoDispatchOnLang)window.binoDispatchOnLang();
        if(window.binoOnboardOnLang)window.binoOnboardOnLang();
        if(window.binoAdminCenterOnLang)window.binoAdminCenterOnLang();
        if(display==='review')loadReview();
        if(display==='citizens'){
            loadCitizens(citizenPage);
        }
    };
    E('admin-personal-tab').addEventListener('click',()=>mode('personal'));
    window.binoDirectoryMode=mode;
    E('my-directory-tab').addEventListener('click',()=>{if(S.staff?.role!=='worker')return;mode('profile');loadMine();});
    E('directory-approval-tab').addEventListener('click',()=>{if(S.staff?.role!=='admin')return;mode('review');loadReview();});
    E('admin-employees-tab').addEventListener('click',()=>{if(S.staff?.role!=='admin')return;mode('employees');loadEmployees();});
    E('admin-citizens-tab').addEventListener('click',()=>{
        if(S.staff?.role!=='admin')return;
        mode('citizens');
        loadCitizens();
    });
    E('admin-citizens-prev').addEventListener('click',()=>loadCitizens(citizenPage-1));
    E('admin-citizens-next').addEventListener('click',()=>loadCitizens(citizenPage+1));
    E('admin-citizens-refresh').addEventListener('click',()=>loadCitizens(citizenPage));
    function showArchiveView(archived){if(S.staff?.role!=='admin')return;selectedEmployee=null;mode(archived?'archive':'employees');E('admin-employee-details').innerHTML='<div class="directory-empty">'+txt('Ko‘rish uchun xodimni tanlang.','Выберите сотрудника.')+'</div>';loadEmployees();}
    E('admin-active-tab').addEventListener('click',()=>showArchiveView(false));
    E('admin-archived-tab').addEventListener('click',()=>showArchiveView(true));
    E('admin-employees-search').addEventListener('input',renderEmployees);
    E('admin-employees-list').addEventListener('click',e=>{const b=e.target.closest('[data-employee]');if(b)openEmployee(Number(b.dataset.employee));});
    document.querySelectorAll('#worker-tabs [data-worker-tab]').forEach(b=>b.addEventListener('click',()=>mode('tasks')));
    E('directory-form').addEventListener('submit',saveDraft);
    E('directory-submit').addEventListener('click',submitDraft);
    E('directory-pending-list').addEventListener('click',reviewClick);
    E('directory-photo').addEventListener('change',async e=>{
        const file=e.target.files?.[0];if(!file)return;
        if(file.size>6*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){
            setMessage(txt('JPG, PNG yoki WebP formatidagi 6 MB gacha rasm tanlang.','Выберите фото JPG, PNG или WebP размером до 6 МБ.'),true);e.target.value='';return;
        }
        const state=E('directory-photo-state');state.textContent=txt('⏳ Rasm saqlanmoqda…','⏳ Сохранение фотографии…');
        const previous=E('directory-avatar').querySelector('img');
        // The preview appears immediately; the backend validates/re-encodes the image.
        const tmp=URL.createObjectURL(file),preview=document.createElement('img');preview.alt='';preview.src=tmp;
        E('directory-avatar').replaceChildren(preview);
        try{
            const body=new FormData();body.append('photo',file);
            await req('/staff/directory/me/photo',{method:'POST',staff:true,body});
            state.textContent=txt('✅ Rasm saqlandi.','✅ Фото сохранено.');
            setMessage(txt('📸 Rasm yuklandi. Profil ma’lumotlari tekshiruvga alohida yuboriladi.','📸 Фото загружено. Данные профиля отправляются на проверку отдельно.'));
        }catch(err){state.textContent='';setMessage(err.message,true);if(previous)E('directory-avatar').replaceChildren(previous);else E('directory-avatar').textContent='👷';}
        finally{URL.revokeObjectURL(tmp);e.target.value='';}
    });
    if(S.staff)window.binoDirectoryReady(S.staff.role);
})();

;
/* === dispatch.js === */
/* BINO SIGNAL v14 — admin-only matching and manual dispatch board. */
'use strict';
(function () {
    const E = id => document.getElementById(id);
    const T = (uz, ru) => language === 'ru' ? ru : uz;
    const H = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    let data = {queue:[],workers:[],summary:{}}, shortages = {groups:[],summary:{}}, selectedWorker = null, currentPage = 1;
    function labels() {
        const words = {
            'dispatch-nav-label':['Vazifa berish','Назначить задачу'],
            'dispatch-title':['Vazifa berish','Назначить задачу'],
            'dispatch-explain':['Muammo turi, xizmat hududi, bandlik va navbatchilikka ko‘ra mos xodimlar tavsiya qilinadi. Tayinlashni administrator tasdiqlaydi.','Рекомендуем исполнителей по типу проблемы, району, занятости и смене. Назначение подтверждает администратор.'],
            'dispatch-refresh':['↻ Yangilash','↻ Обновить'],
            'dispatch-previous':['← Oldingi','← Назад'],
            'dispatch-next':['Keyingi →','Далее →'],
            'dispatch-metric-pending':['Taqsimlanmagan','Без исполнителя'],
            'dispatch-metric-unmatched':['Bu sahifada mos ijrochi yo‘q','Нет подходящих на странице'],
            'dispatch-metric-workers':['Xodimlar','Сотрудники'],
            'dispatch-metric-available':['Bo‘sh ijrochilar','Свободные исполнители'],
            'dispatch-queue-title':['📋 Taqsimlash navbati','📋 Очередь заявок'],
            'dispatch-queue-note':['Yuqori ustuvorlikdagi muammolar birinchi ko‘rsatiladi','Сначала показываются приоритетные обращения'],
            'dispatch-workers-title':['👷 Xodimlar va yuklama','👷 Исполнители и нагрузка'],
            'dispatch-workers-note':['Yo‘nalish, hudud va sig‘imni sozlang','Настройте категории, район и лимит'],
            'dispatch-settings-summary':['⚙️ Xodimning ish yo‘nalishini sozlash','⚙️ Настроить специализацию сотрудника'],
            'dispatch-config-select-label':['Xodimni tanlang','Выберите сотрудника'],
            'dispatch-config-zone-label':['Hudud (ixtiyoriy, manzildagi so‘z)','Район (необязательно, текст адреса)'],
            'dispatch-config-cap-label':['Bir vaqtdagi vazifalar limiti','Лимит одновременных задач'],
            'dispatch-config-available-label':['Xodim navbatchilikda / ishga tayyor','Сотрудник на смене / доступен'],
            'dispatch-config-cats':['Qaysi muammolar bilan ishlaydi?','Какие виды проблем решает?'],
            'dispatch-save-worker':['Sozlamalarni saqlash','Сохранить настройки'],
            'dispatch-new-summary':['＋ Yangi xodim qo‘shish','＋ Добавить сотрудника'],
            'dispatch-new-name-label':['Ism va familiya','Имя и фамилия'],
            'dispatch-new-login-label':['Login (lotincha)','Логин (латиницей)'],
            'dispatch-new-pwd-label':['Vaqtinchalik parol (12+ belgi)','Временный пароль (от 12 знаков)'],
            'dispatch-new-zone-label':['Hudud (ixtiyoriy)','Район (необязательно)'],
            'dispatch-new-cap-label':['Maksimal faol vazifalar','Лимит активных задач'],
            'dispatch-new-available-label':['Xodim ishga tayyor','Сотрудник доступен'],
            'dispatch-new-cats':['Faoliyat yo‘nalishlari','Специализации'],
            'dispatch-create-worker':['＋ Xodimni qo‘shish','＋ Добавить сотрудника'],
            'dispatch-shortages-nav-label':['Mutaxassis yetishmayapti','Не хватает специалистов'],
            'dispatch-shortages-title':['⚠️ Mutaxassis yetishmayapti','⚠️ Не хватает специалистов'],
            'dispatch-shortages-explain':['Mos xodimi bo‘lmagan murojaatlar. Murojaatni qabul qilish mumkin, ammo boshqa soha mutaxassisiga yuborish bloklanadi.','Заявки без подходящего сотрудника. Принять обращение можно, но передать его специалисту другого профиля нельзя.'],
            'dispatch-shortages-lbl-missing':['— kerakli yo‘nalishda xodim yo‘q','— нет специалиста нужного профиля'],
            'dispatch-shortages-lbl-unavailable':['— bor, lekin hozir mos emas','— есть, но сейчас недоступен']
        };
        for(const [id,options] of Object.entries(words)) { const node=E(id); if(node)node.textContent=T(...options); }
        renderCategories(); renderQueue();renderWorkers();renderShortages();
    }
    function renderCategories(){
        for(const id of ['dispatch-categories-edit','dispatch-categories-new']){
            const target=E(id);const wasChecked=new Set([...target.querySelectorAll(':checked')].map(x=>x.value));
            target.replaceChildren();
            for(const cat of S.categories){
                const label=document.createElement('label');label.className='dispatch-cat-choice';
                const input=document.createElement('input');input.type='checkbox';input.name='categories';input.value=cat.id;input.checked=wasChecked.has(cat.id);
                const text=document.createElement('span');text.textContent=catName(cat.id);
                label.append(input,text);target.append(label);
            }
        }
    }
    function renderWorkers(){
        const list=E('dispatch-workers');
        if(!data.workers.length){list.innerHTML=`<p class="dispatch-empty">${T('Xodim hali yo‘q. Pastda yangi xodim qo‘shing.','Нет сотрудников. Добавьте нового ниже.')}</p>`;return;}
        list.innerHTML=data.workers.map(w=>`<button type="button" class="dispatch-worker-row ${selectedWorker===w.id?'chosen':''}" data-pick-worker="${w.id}">
            <span class="dispatch-avatar">👷</span><span class="dispatch-worker-desc"><strong>${H(w.name)}</strong><small>${H(w.zone||T('Butun shahar','Весь город'))} · ${w.categories.length} ${T('yo‘nalish','категорий')}</small></span>
            <span class="dispatch-workload"><strong>${w.open_tasks}/${w.capacity}</strong><small>${w.available?(w.open_tasks>=w.capacity?T('Band','Занят'):T('Ishda','На смене')):T('Ishda emas','Не в смене')}</small></span></button>`).join('');
    }
    function renderQueue(){
        const box=E('dispatch-queue');
        if(!data.queue.length){box.innerHTML=`<div class="dispatch-empty">✅ ${T('Barcha faol murojaatlar taqsimlangan!','Все активные обращения распределены!')}</div>`;return;}
        box.innerHTML=data.queue.map(i=>{
            const buttons=i.recommended.map(id=>{
                const w=data.workers.find(x=>x.id===id);
                return w?`<button type="button" class="dispatch-assign" data-assign-issue="${i.id}" data-assign-worker="${w.id}">👷 ${H(w.name)} <small>${w.open_tasks}/${w.capacity}</small> →</button>`:'';
            }).join('');
            const teams=(i.recommended_brigades||[]).map(id=>{
                const team=(data.brigades||[]).find(b=>b.id===id);
                return team?`<button type="button" class="dispatch-assign brigade-assign" data-assign-team="${team.id}" data-assign-issue="${i.id}">👷‍♂️ ${H(team.name)} (${team.members.length}) →</button>`:'';
            }).join('');
            return `<article class="dispatch-issue"><div class="dispatch-issue-head"><span>${H(window.BinoIssueLocation.label(i))} · ${H(catName(i.category))}</span>${priorityBadge(i.priority)}</div>
            <h4>${H(i.title)}</h4><p class="dispatch-address">📍 ${H(i.address||T('Manzil ko‘rsatilmagan','Адрес не указан'))}</p>
            <div class="dispatch-meta">👥 ${i.votes} · ${H(statusName(i.status))}</div>
            <div class="dispatch-recommend"><div class="dispatch-recommend-title">${T('Tavsiya etilgan ijrochilar','Рекомендуемые исполнители')}</div>
            ${buttons}${teams}${!buttons&&!teams?`<p class="dispatch-warn">⚠️ ${T('Mos bo‘sh ijrochi yoki brigada yo‘q. Yo‘nalish, hudud va bandlikni tekshiring.','Нет подходящего исполнителя или бригады. Проверьте специализацию, район и загрузку.')}</p>`:''}</div></article>`;
        }).join('');
    }
    function renderShortages(){
        const count = shortages.summary || {};
        const noOne = Number(count.issues_without_specialist || 0);
        const unavailable = Number(count.issues_unavailable || 0);
        E('dispatch-shortages-no-specialist').textContent=String(noOne);
        E('dispatch-shortages-unavailable').textContent=String(unavailable);
        E('dispatch-shortages-total').textContent=String(noOne+unavailable);
        E('dispatch-shortages-nav-count').textContent=String(noOne+unavailable);
        const box=E('dispatch-shortages-list');
        if(!(shortages.groups||[]).length){
            box.innerHTML=`<p class="dispatch-shortages-ok">✅ ${T('Barcha taqsimlanmagan murojaatlarga mos xodim mavjud.','Для всех нераспределённых заявок есть подходящие сотрудники.')}</p>`;
            return;
        }
        box.innerHTML=shortages.groups.map(group=>{
            const missing=group.reason==='NO_SPECIALIST';
            const caption=missing
                ?T('Bu yo‘nalishda faol mutaxassis ro‘yxatdan o‘tmagan.','Нет активного сотрудника с этой специализацией.')
                :T('Mos mutaxassis bor, ammo hudud, navbatchilik yoki yuklama sabab hozir tayinlab bo‘lmaydi.','Специалист есть, но сейчас недоступен из-за района, смены или загрузки.');
            const examples=(group.examples||[]).map(ex=>`<li><div><strong>${H(ex.title)}</strong><small>📍 ${H(ex.address||'—')}</small></div>${ex.status==='NEW'?`<button class="dispatch-keep-queue" type="button" data-await-issue="${Number(ex.id)}">${T('Qabul qilish','Принять')}</button>`:`<span class="dispatch-queue-label">${T('Navbatda','В очереди')}</span>`}</li>`).join('');
            return `<article class="dispatch-shortage-card ${missing?'dispatch-shortage-critical':'dispatch-shortage-busy'}">
              <div class="dispatch-shortage-heading"><span class="dispatch-shortage-icon" aria-hidden="true">${missing?'⛔':'🕒'}</span><div><strong>${H(group.name)}</strong><small>${H(caption)}</small></div><span class="dispatch-shortage-count">${Number(group.issue_count)}</span></div>
              <ul class="dispatch-shortage-examples">${examples}</ul>
              <div class="dispatch-shortage-actions"><button type="button" data-shortage-action="${missing?'add':'configure'}" class="dispatch-shortage-primary">${missing?T('＋ Mutaxassis qo‘shish','＋ Добавить специалиста'):T('⚙️ Xodimlarni sozlash','⚙️ Настроить сотрудников')}</button>${missing?`<button type="button" data-shortage-action="configure" class="dispatch-shortage-secondary">${T('Mavjud xodim yo‘nalishini sozlash','Настроить профиль действующего сотрудника')}</button>`:''}</div>
            </article>`;
        }).join('');
    }
    async function loadShortages(){
        if(S.staff?.role!=='admin' || E('workspace').classList.contains('hidden'))return;
        const status=E('dispatch-shortages-status');
        const session=S.token;
        status.textContent=T('Tekshirilmoqda…','Проверка…');
        try{
            const response=await req('/staff/dispatch/shortages',{staff:true});
            if(S.staff?.role!=='admin' || session!==S.token)return;
            shortages=response;
            renderShortages();status.textContent='';
        }catch(error){
            status.textContent=T('Mutaxassislar tekshiruvi: ','Проверка специалистов: ')+error.message;
            E('dispatch-shortages-list').replaceChildren();
        }
    }
    function setStats(){
        for(const [key,id] of [['unassigned','dispatch-count-pending'],['without_match','dispatch-count-unmatched'],['workers','dispatch-count-workers'],['available','dispatch-count-available']]) E(id).textContent=String(data.summary[key]??'—');
        E('dispatch-pending-badge').textContent=String(data.summary.unassigned??'0');
        const pg=data.pagination||{page:currentPage,per_page:30,total:data.queue.length,has_next:false};
        E('dispatch-page-label').textContent=T(`Sahifa ${pg.page} · Jami ${pg.total}`,`Стр. ${pg.page} · Всего ${pg.total}`);
        E('dispatch-previous').disabled=pg.page<=1;
        E('dispatch-next').disabled=!pg.has_next;
    }
    async function load(){
        if(S.staff?.role!=='admin')return;
        E('dispatch-queue').textContent=T('Yuklanmoqda…','Загрузка…');
        try{
            data=await req('/staff/dispatch/board?page='+currentPage+'&per_page=30',{staff:true});
            setStats();renderQueue();renderWorkers();await loadShortages();
            const choice=E('dispatch-worker-choice');const prev=choice.value;
            choice.innerHTML='<option value="">—</option>'+data.workers.map(w=>`<option value="${w.id}">${H(w.name)}</option>`).join('');
            if(data.workers.some(w=>String(w.id)===prev))choice.value=prev;
        }catch(error){E('dispatch-queue').textContent=error.message;}
    }
    function selectWorker(id){
        const worker=data.workers.find(w=>w.id===id);if(!worker)return;
        selectedWorker=id;
        const form=E('dispatch-config-form');
        E('dispatch-worker-choice').value=String(id);
        form.elements.zone.value=worker.zone;
        form.elements.capacity.value=String(worker.capacity);
        form.elements.available.checked=worker.available;
        for(const x of E('dispatch-categories-edit').querySelectorAll('input')) x.checked=worker.categories.includes(x.value);
        E('dispatch-worker-config').open=true;
        renderWorkers();
    }
    function payload(form){
        const f=new FormData(form);
        return {zone:String(f.get('zone')||'').trim(),capacity:Number(f.get('capacity')),
                available:f.has('available'),categories:f.getAll('categories').map(String)};
    }
    E('dispatch-tab').addEventListener('click',async()=>{
        if(S.staff?.role!=='admin')return;
        window.binoDirectoryMode('dispatch');
        labels();await load();
    });
    E('dispatch-shortages-tab').addEventListener('click',()=>{
        if(S.staff?.role!=='admin')return;
        requestAnimationFrame(()=>E('dispatch-shortages').scrollIntoView({behavior:'smooth',block:'start'}));
    });
    E('dispatch-refresh').addEventListener('click',load);
    E('dispatch-previous').addEventListener('click',()=>{if(currentPage>1){currentPage--;load();}});
    E('dispatch-next').addEventListener('click',()=>{if(data.pagination?.has_next){currentPage++;load();}});
    E('dispatch-worker-choice').addEventListener('change',e=>selectWorker(Number(e.target.value)));
    E('dispatch-workers').addEventListener('click',e=>{
        const b=e.target.closest('[data-pick-worker]');if(b)selectWorker(Number(b.dataset.pickWorker));
    });
    E('dispatch-shortages-list').addEventListener('click',async e=>{
        const action=e.target.closest('[data-shortage-action]');
        if(action){
            if(action.dataset.shortageAction==='add'){
                E('staff-add-tab').click();
            }else{
                const pane=E('dispatch-worker-config');pane.open=true;
                pane.scrollIntoView({behavior:'smooth',block:'center'});
                E('dispatch-worker-choice').focus({preventScroll:true});
            }
            return;
        }
        const b=e.target.closest('[data-await-issue]');
        if(!b)return;
        b.disabled=true;
        try{
            await req('/staff/issues/'+Number(b.dataset.awaitIssue),{method:'PATCH',staff:true,
                body:JSON.stringify({status:'REVIEWING',note:'Murojaat qabul qilindi. Mos mutaxassis tayinlanishi kutilmoqda.'})});
            toast(T('✅ Murojaat qabul qilindi, mutaxassis navbatda kutilmoqda','✅ Обращение принято, ожидается специалист'));
            await load();await loadPanel();
        }catch(error){toast(error.message);b.disabled=false;}
    });
    E('dispatch-queue').addEventListener('click',async e=>{
        const b=e.target.closest('[data-assign-issue]');if(!b)return;
        if(b.dataset.assignTeam){
            const team=(data.brigades||[]).find(t=>t.id===Number(b.dataset.assignTeam));
            if(!team||!window.confirm(T(`Vazifani ${team.name} brigadasiga biriktirasizmi?`,`Назначить задачу бригаде «${team.name}»?`)))return;
            b.disabled=true;
            try{
                await req('/staff/brigades/assign',{method:'POST',staff:true,body:JSON.stringify({issue_id:Number(b.dataset.assignIssue),brigade_id:team.id})});
                toast(T('✅ Vazifa brigadaga biriktirildi','✅ Задача назначена бригаде'));
                await load();await loadPanel();
            }catch(error){toast(error.message);b.disabled=false;await load();}
            return;
        }
        const worker=data.workers.find(w=>w.id===Number(b.dataset.assignWorker));
        if(!worker||!window.confirm(T(`Vazifani ${worker.name}ga biriktirasizmi?`,`Назначить задачу сотруднику ${worker.name}?`)))return;
        b.disabled=true;
        try{
            await req('/staff/dispatch/assign',{method:'POST',staff:true,body:JSON.stringify({issue_id:Number(b.dataset.assignIssue),worker_id:worker.id})});
            toast(T('✅ Vazifa biriktirildi','✅ Задача назначена'));
            await load();await loadPanel();
        }catch(error){toast(error.message);b.disabled=false;await load();}
    });
    E('dispatch-config-form').addEventListener('submit',async e=>{
        e.preventDefault();const id=Number(E('dispatch-worker-choice').value);
        if(!id){E('dispatch-config-feedback').textContent=T('Avval xodim tanlang','Сначала выберите сотрудника');return;}
        const b=E('dispatch-save-worker');b.disabled=true;
        try{await req('/staff/dispatch/workers/'+id,{method:'PUT',staff:true,body:JSON.stringify(payload(e.target))});
            E('dispatch-config-feedback').textContent=T('✅ Sozlamalar saqlandi','✅ Настройки сохранены');await load();
        }catch(error){E('dispatch-config-feedback').textContent=error.message;}
        finally{b.disabled=false;}
    });
    // Keep the sidebar shortage badge updated even when Dispatch is not open.
    const workspace=E('workspace');
    new MutationObserver(()=>{
        if(!workspace.classList.contains('hidden') && S.staff?.role==='admin')loadShortages();
        else {shortages={groups:[],summary:{}};renderShortages();}
    }).observe(workspace,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',()=>{
        if(!document.hidden && S.staff?.role==='admin')loadShortages();
    });
    setInterval(()=>{
        if(!document.hidden && S.staff?.role==='admin')loadShortages();
    },60000);
    window.binoDispatchOnLang=labels;
    labels();
})();

;
/* === brigades.js === */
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

;
/* === admin-onboard.js === */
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

;
/* === staff-notifications-v28.js === */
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

;
/* === v31-tap-motion.js === */
/* BINO SIGNAL v31 – decorative one-off click feedback. No dependencies, no network calls. */
(() => {
    'use strict';
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    let active = 0;
    document.addEventListener('pointerdown', event => {
        if (event.button !== 0 || (reduced && reduced.matches) || active >= 8) return;
        // The ring is visual only; never change native click, focus, typing or submission.
        const ring = document.createElement('span');
        ring.className = 'bs31-tap-wave';
        ring.setAttribute('aria-hidden', 'true');
        ring.style.left = `${event.clientX}px`;
        ring.style.top = `${event.clientY}px`;
        document.body.appendChild(ring);
        active++;
        let removed = false;
        const clean = () => {if (removed) return;removed = true;ring.remove();active--;};
        ring.addEventListener('animationend', clean, {once:true});
        setTimeout(clean, 900); // animation disabled or navigation interrupted
    }, {passive:true});
})();

;
/* === sidebar-collapse-v49.js === */
/* BINO SIGNAL v49: collapse menu items without changing their existing event handlers. */
(() => {
    'use strict';
    const button = document.getElementById('sidebar-section-toggle');
    const menu = document.getElementById('worker-tabs');
    if (!button || !menu) return;

    const setOpen = (open) => {
        menu.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
    };
    // Hide the whole menu on every fresh page load, as requested.
    setOpen(false);
    button.addEventListener('click', () => setOpen(menu.hidden));

    // On narrow screens, close again after selecting an item to save screen space.
    menu.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element) || !target.closest('button.sidebar-tab')) return;
        if (window.matchMedia('(max-width: 730px)').matches) setOpen(false);
    });
})();

;
/* === worker-pro-v53.js === */
/* BINO SIGNAL v53 · Worker Pro. Uses the existing staff session; no new login. */
(() => {
  'use strict';
  const root = document.getElementById('wp53');
  if (!root) return;
  const el = (id) => document.getElementById(id);
  const isRu=()=>{try{return (localStorage.getItem('bino_lang') || localStorage.getItem('bino_language')) === 'ru';}catch{return false;}};
  const state = { staff: null, summary: null, detail: null, issueId: null, photos: [], busy: false, summarySeq: 0 };
  const labels = {ASSIGNED:'Biriktirilgan', ON_ROUTE:'Yo‘lda', ON_SITE:'Manzilda'};
  const closed = new Set(['RESOLVED','REJECTED']);
  const esc = (v) => String(v == null ? '' : v);
  const node = (tag, cls, text) => { const x=document.createElement(tag); if(cls)x.className=cls; if(text!=null)x.textContent=esc(text); return x; };
  const clear = (x) => x.replaceChildren();
  function flash(msg, bad=false) { const x=el('wp53-flash'); x.textContent=msg; x.classList.toggle('wp53-error',bad); }
  async function call(path,opts={}) {
    const token = sessionStorage.getItem('bino_staff');
    if (!token) throw Error('Sessiya topilmadi. Chiqib, qayta kiring.');
    const headers = {'X-Bino-Staff-Token':token};
    if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type']='application/json';
    // Pending requests must never leave the dashboard displaying "Yuklanmoqda" forever.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/api/staff/worker-pro'+path,{
        ...opts,headers,cache:'no-store',signal:controller.signal
      });
      if (!response.ok) {
        let detail = '';
        try { const body = await response.json(); if (typeof body.detail === 'string') detail = body.detail; }
        catch { /* errors may not be JSON */ }
        if (response.status === 401 || response.status === 403)
          throw Error('Sessiya yoki ruxsat xatosi (HTTP '+response.status+'). Chiqib, qayta kiring. '+detail);
        if (response.status === 404)
          throw Error('Worker API topilmadi (HTTP 404). Server eski versiyada ishlayotgan bo‘lishi mumkin.');
        if (response.status >= 500)
          throw Error('Server ichki xatosi (HTTP '+response.status+'). CMD oynasidagi xatoni tekshiring.');
        throw Error(detail || 'So‘rov bajarilmadi (HTTP '+response.status+')');
      }
      return await response.json();
    } catch (error) {
      if (error?.name === 'AbortError') throw Error('Server 12 soniyada javob bermadi. Aloqani tekshirib, qayta urinib ko‘ring.');
      if (error instanceof TypeError) throw Error('Serverga ulanib bo‘lmadi. Server ishlayotganini tekshiring.');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  function showSummaryError(message) {
    // A failed API call is an error, not an endless loading animation.
    const picker = el('wp53-task-select');
    clear(picker);
    picker.appendChild(new Option('Vazifalarni yuklab bo‘lmadi', ''));
    picker.disabled = true;
    const box = el('wp53-week');
    clear(box);
    box.append(node('p','wp53-summary-error','⚠ '+message));
    const retry = node('button','wp53-text-btn','↻ Qayta yuklash');
    retry.type = 'button';
    retry.addEventListener('click',loadSummary);
    box.append(retry);
    el('wp53-task-data').textContent = 'Vazifalar yuklanmadi. Xatoni tuzatib qayta urinib ko‘ring.';
    ['wp53-open','wp53-today','wp53-done','wp53-rating'].forEach(id => { el(id).textContent = '—'; });
    state.detail = null;
    disableControls();
    flash(message,true);
  }
  function disableControls() {
    const d=state.detail;
    const can=Boolean(d?.can_edit) && !closed.has(d?.task.status) && d?.task.status!=='PENDING_REVIEW';
    for(const id of ['wp53-stage','wp53-plan','wp53-save-stage','wp53-save-plan','wp53-photo-phase','wp53-photo-file']) el(id).disabled=!can;
    el('wp53-photo-form').querySelector('button').disabled=!can;
    const help=el('wp53-help-form');
    help.querySelectorAll('input,select,textarea,button').forEach(x=>x.disabled=!can || state.staff?.role !== 'worker');
    el('wp53-chat-form').querySelectorAll('input,button').forEach(x=>x.disabled=!d || state.staff?.role!=='worker' || closed.has(d.task.status));
  }
  function renderSummary(d) {
    if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.week))
      throw Error('Server noto‘g‘ri ma’lumot qaytardi. Backend versiyasini tekshiring.');
    el('wp53-task-select').disabled = false;
    el('wp53-open').textContent=d.open;
    el('wp53-today').textContent=d.today;
    el('wp53-done').textContent=d.done;
    el('wp53-rating').textContent=d.rating == null?'—':d.rating.toFixed(1)+' ★';
    el('wp53-rating-note').textContent=d.rating_count ? d.rating_count+' ta baho asosida':'Hali baho yo‘q';
    el('wp53-shift').textContent = d.shift
      ? ((d.shift.available?'● Ishga tayyor':'● Hozir band') +
        (d.shift.zone?'  ·  '+d.shift.zone:'') +
        (d.shift.work_hours?'  ·  '+d.shift.work_hours:''))
      : '';
    const select=el('wp53-task-select'), previous=state.issueId;
    clear(select);
    select.appendChild(new Option('— Vazifani tanlang —',''));
    for (const task of d.tasks) {
      const active = !closed.has(task.status);
      const late = active && task.due_at && Date.parse(task.due_at) <= Date.now();
      const today = active && task.planned_on && task.planned_on === d.today_date;
      const prefix = late ? (isRu()?'⚠ Просрочено · ':'⚠ Muddati o‘tgan · ') :
        today ? (isRu()?'Сегодня · ':'Bugun · ') : '';
      select.appendChild(new Option(prefix+window.BinoIssueLocation.label(task)+' · '+task.title,task.issue_id));
    }
    const chosen=d.tasks.find(t=>t.issue_id===previous) || d.tasks.find(t=>!closed.has(t.status)) || d.tasks[0];
    state.issueId=chosen?.issue_id||null;
    if(chosen)select.value=String(chosen.issue_id);
    renderWeek(d.week,d.today_date);
    if(!chosen) {state.detail=null;el('wp53-task-data').textContent='Hozircha biriktirilgan vazifa yo‘q.';disableControls();return;}
    loadDetail(chosen.issue_id);
  }
  function renderWeek(plans,todayDate) {
    const box=el('wp53-week');clear(box);
    const today = todayDate ? new Date(todayDate+'T12:00:00') : new Date();
    const formatter=new Intl.DateTimeFormat(isRu()?'ru-RU':'uz-UZ',{weekday:'short',day:'numeric',month:'short'});
    for(let i=0;i<7;i++){
      const day=new Date(today);day.setDate(today.getDate()+i);
      const dayId=day.getFullYear()+'-'+String(day.getMonth()+1).padStart(2,'0')+'-'+String(day.getDate()).padStart(2,'0');
      const row=node('div','wp53-day');
      const date=node('div','wp53-day-name',i===0?(isRu()?'СЕГОДНЯ · ':'BUGUN · ')+formatter.format(day):formatter.format(day)); row.append(date);
      const items=plans.filter(x=>x.planned_on===dayId);
      if(!items.length) row.append(node('span','wp53-empty','Reja belgilanmagan'));
      items.forEach(x=>{
        const b=node('button','wp53-plan-chip',window.BinoIssueLocation.label(x)+' · '+x.title);
        b.type='button';b.addEventListener('click',()=>{el('wp53-task-select').value=String(x.issue_id);loadDetail(x.issue_id);root.scrollIntoView({behavior:'smooth',block:'start'});});row.append(b);
      });box.append(row);
    }
  }
  function renderHelp(rows) {
    const box=el('wp53-helps');clear(box);
    if(!rows.length){box.append(node('p','wp53-foot','Hozircha yordam so‘rovi yo‘q.'));return;}
    rows.forEach(x=>{const row=node('p','wp53-help-row');const status=node('strong',x.status==='OPEN'?'wp53-help-pending':'wp53-help-done',x.status==='OPEN'?'Kutilmoqda':'Ko‘rib chiqilgan');row.append(status,document.createTextNode(' · '+x.message));box.append(row);});
  }
  function renderChat(rows) {
    const box=el('wp53-chat');clear(box);
    if(!rows.length) {box.append(node('p','wp53-foot','Hali xabar yo‘q. Birinchi xabarni yuboring.'));return;}
    rows.forEach(x=>{const item=node('div','wp53-bubble'+(x.mine?' mine':''));item.append(node('small','',x.by),node('p','',x.message));box.append(item);});
    box.scrollTop=box.scrollHeight;
  }
  function revokePhotos(){state.photos.forEach(url=>URL.revokeObjectURL(url));state.photos=[];}
  async function renderPhotos(records, id){
    const box=el('wp53-photos');clear(box);revokePhotos();
    if(!records.length){box.append(node('p','wp53-foot','Hali rasm biriktirilmagan.'));return;}
    for(const photo of records.slice(0,12)){
      const card=node('div','wp53-photo');card.append(node('strong','',photo.phase==='before'?'OLDIN':'KEYIN'));
      const img=node('img');img.alt=photo.phase==='before'?'Muammo oldidan foto':'Ishdan keyingi foto';img.loading='lazy';card.append(img);box.append(card);
      try {
        const path = photo.legacy ? '/api/staff/proofs/' : '/api/staff/worker-pro/photos/';
        const res=await fetch(path+photo.id,{headers:{'X-Bino-Staff-Token':sessionStorage.getItem('bino_staff')},cache:'no-store'});
        if(!res.ok)throw Error('Foto yuklanmadi');
        const blob=await res.blob();if(!blob.type.startsWith('image/'))throw Error('Foto turi xato');
        if(!state.staff||state.issueId!==id||!el('wp70-photo-details').open)break;
        const url=URL.createObjectURL(blob);state.photos.push(url);img.src=url;
      } catch { card.append(node('small','','Rasm ochilmadi')); }
    }
  }
  async function loadDetail(id){
    if(!id || !state.staff)return;
    state.issueId=Number(id);el('wp53-task-select').value=String(id);
    el('wp53-task-data').textContent='Yuklanmoqda…';
    try {
      const detail=await call('/issues/'+id);
      if(!state.staff||state.issueId!==Number(id))return;
      state.detail=detail;
      const box=el('wp53-task-data');clear(box);
      box.append(node('strong','',window.BinoIssueLocation.label(detail.task)+' · '+detail.task.title),node('small','',detail.task.address||'Manzil kiritilmagan'));
      const line=node('div','wp53-status-line');line.append(node('span','',detail.task.status),node('span','',labels[detail.task.stage]||detail.task.stage));box.append(line);
      el('wp53-stage').value=detail.task.stage;
      el('wp53-plan').value=detail.task.planned_on||'';
      if (state.staff?.role === 'worker') {
        renderHelp(detail.help);renderChat(detail.chat);
        const count=Array.isArray(detail.photos) ? detail.photos.length : 0;
        const ru = isRu();
        el('wp70-photo-subtitle').textContent = count ? (ru ? `ДО / ПОСЛЕ · ${count} фото` : `OLDIN / KEYIN · ${count} ta rasm`) : (ru ? 'Загрузить и посмотреть фото ДО / ПОСЛЕ' : 'OLDIN / KEYIN rasmlarni yuklash va ko‘rish');
        el('wp70-chat-task').textContent = window.BinoIssueLocation.label(detail.task)+' · '+detail.task.title;
        if (el('wp70-photo-details').open) renderPhotos(detail.photos,Number(id));
        else { revokePhotos(); clear(el('wp53-photos')); }
      }
      disableControls();
    } catch(e){ el('wp53-task-data').textContent=e.message;flash(e.message,true);}
  }
  async function loadSummary() {
    if (!state.staff) return;
    // Ignore older overlapping refresh responses after a newer request starts.
    const seq = ++state.summarySeq;
    const reload = el('wp53-reload');
    reload.disabled = true;
    try {
      const data = await call('/summary');
      if (!state.staff || seq !== state.summarySeq) return;
      state.summary = data;
      renderSummary(data);
      // Notify worker-only widgets after a successful, current summary response.
      document.dispatchEvent(new CustomEvent('bino:worker-summary', {
        detail: {role:state.staff.role, tasks:data.tasks}
      }));
      flash('');
    } catch (e) {
      if (!state.staff || seq !== state.summarySeq) return;
      showSummaryError(e?.message || 'Noma’lum xato');
      document.dispatchEvent(new CustomEvent('bino:worker-summary-error'));
    } finally {
      if (seq === state.summarySeq) reload.disabled = false;
    }
    // Adminning yordam so‘rovlari va suhbatlari alohida Ijro nazorati panelida.
    // Worker uchun mo‘ljallangan UI va takroriy inbox yuklanmaydi.
  }
  async function save(url, method, data, success) {
    if(!state.issueId||state.busy)return false;
    state.busy=true;flash('Saqlanmoqda…');
    const statusId=url==='/photo'?'wp70-photo-status':((url==='/chat'||url==='/help')?'wp70-chat-status':null);
    try {await call('/issues/'+state.issueId+url,{method,body:data instanceof FormData?data:JSON.stringify(data)});
      await loadSummary();flash(success);
      if(statusId)el(statusId).textContent=success;
      return true;
    } catch(e){flash(e.message,true);if(statusId)el(statusId).textContent=e.message;} finally{state.busy=false;}
  }
  async function nearest(){
    if(!state.summary?.tasks.length){flash('Hozircha vazifalar yo‘q.',true);return;}
    if(!navigator.geolocation){flash('GPS ushbu brauzerda mavjud emas.',true);return;}
    flash('Joylashuvni aniqlash uchun ruxsat bering…');
    navigator.geolocation.getCurrentPosition((pos)=>{
      const lat=pos.coords.latitude,lon=pos.coords.longitude;
      const rad=(v)=>v*Math.PI/180;
      const distance=(a,b)=>{const dLat=rad(a-lat),dLon=rad(b-lon);const h=Math.sin(dLat/2)**2+Math.cos(rad(lat))*Math.cos(rad(a))*Math.sin(dLon/2)**2;return 6371*2*Math.asin(Math.sqrt(h));};
      const candidates=state.summary.tasks.filter(x=>!closed.has(x.status) && Number.isFinite(x.latitude) && Number.isFinite(x.longitude));
      if(!candidates.length){flash('Koordinatasi bor faol vazifa topilmadi.',true);return;}
      const sorted=candidates.map(x=>({...x,km:distance(x.latitude,x.longitude)})).sort((a,b)=>a.km-b.km);
      el('wp53-task-select').value=String(sorted[0].issue_id);loadDetail(sorted[0].issue_id);
      flash('Taxminiy eng yaqin: '+window.BinoIssueLocation.label(sorted[0])+' · '+sorted[0].km.toFixed(1)+' km (to‘g‘ri chiziq bo‘yicha).');
    },err=>flash('GPS ishlamadi: '+err.message,true),{enableHighAccuracy:true,timeout:12000,maximumAge:30000});
  }
  function openMap(){
    const task=state.detail?.task;
    if(!task){flash('Avval vazifani tanlang.',true);return;}
    if(!Number.isFinite(task.latitude)||!Number.isFinite(task.longitude)){flash('Bu murojaat koordinatasiz kiritilgan. Manzil: '+(task.address||'ko‘rsatilmagan'),true);return;}
    const lat=task.latitude,lon=task.longitude;
    window.open('https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+'&mlon='+encodeURIComponent(lon)+'#map=17/'+encodeURIComponent(lat)+'/'+encodeURIComponent(lon),'_blank','noopener,noreferrer');
  }
  function initEvents(){
    el('wp53-task-select').addEventListener('change',e=>loadDetail(e.target.value));
    el('wp53-reload').addEventListener('click',loadSummary);
    el('wp53-jump').addEventListener('click',()=>{
      if (state.staff?.role === 'admin') document.querySelector('[data-worker-tab=current]')?.click();
      el('staff-issues').scrollIntoView({behavior:'smooth'});
    });
    el('wp53-save-stage').addEventListener('click',()=>save('/stage','PATCH',{stage:el('wp53-stage').value},'Bosqich saqlandi.'));
    el('wp53-save-plan').addEventListener('click',()=>save('/plan','PUT',{planned_on:el('wp53-plan').value||null},'Reja yangilandi.'));
    el('wp53-map').addEventListener('click',openMap);
    el('wp53-navigation').addEventListener('click',()=>{
      const task=state.detail?.task;
      if(!task || !Number.isFinite(task.latitude) || !Number.isFinite(task.longitude)){
        flash('Vazifa koordinatalari topilmadi.',true);return;
      }
      // The map service can use the device's own position; we never send
      // the worker's GPS coordinates to our backend or store a travel trace.
      const target=encodeURIComponent(task.latitude+','+task.longitude);
      window.open('https://www.google.com/maps/dir/?api=1&destination='+target,'_blank','noopener,noreferrer');
    });
    el('wp53-nearest').addEventListener('click',nearest);
    el('wp53-chat-refresh').addEventListener('click',()=>{if(state.issueId)loadDetail(state.issueId);});
    const photoDetails=el('wp70-photo-details');
    const chatDialog=el('wp70-chat-dialog');
    const chatOpen=el('wp70-open-chat');
    const chatClose=el('wp70-chat-close');
    const closeChat=()=>{if(chatDialog.open)chatDialog.close();};
    chatOpen.addEventListener('click',()=>{
      if(state.staff?.role!=='worker')return;
      if(!chatDialog.open)chatDialog.showModal();
      if(state.issueId)loadDetail(state.issueId);
      else el('wp70-chat-task').textContent='Avval murojaatni tanlang';
      chatClose.focus();
    });
    chatClose.addEventListener('click',closeChat);
    chatDialog.addEventListener('click',(e)=>{if(e.target===chatDialog)closeChat();});
    chatDialog.addEventListener('close',()=>{if(state.staff?.role==='worker' && !root.hidden)chatOpen.focus({preventScroll:true});});
    photoDetails.addEventListener('toggle',()=>{
      if (photoDetails.open && state.staff?.role==='worker' && state.detail?.task) {
        renderPhotos(state.detail.photos||[],state.issueId);
      } else if(!photoDetails.open){revokePhotos();clear(el('wp53-photos'));}
    });
    el('wp53-help-form').addEventListener('submit',async e=>{
      e.preventDefault();const fd=new FormData(e.currentTarget);
      await save('/help','POST',{kind:fd.get('kind'),message:fd.get('message')},'Yordam so‘rovi yuborildi.');
      if(!el('wp53-flash').classList.contains('wp53-error'))e.currentTarget.reset();
    });
    el('wp53-chat-form').addEventListener('submit',async e=>{
      e.preventDefault();const input=el('wp53-chat-input'),message=input.value.trim();if(!message)return;
      await save('/chat','POST',{message},'Xabar yuborildi.');
      if(!el('wp53-flash').classList.contains('wp53-error'))input.value='';
    });
    el('wp53-photo-form').addEventListener('submit',async e=>{
      e.preventDefault();const fd=new FormData(e.currentTarget),photo=fd.get('photo');
      if(!(photo instanceof File)||!photo.size){flash('Rasm tanlang.',true);return;}
      const form = e.currentTarget, submit = form.querySelector('button');
      const issueId = state.issueId, staff = state.staff;
      submit.disabled = true;
      try {
        fd.set('photo',await compressReportPhoto(photo));
        if (issueId !== state.issueId || staff !== state.staff || !form.isConnected) return;
        const saved = await save('/photo','POST',fd,'Rasm yuklandi.');
        if (saved && issueId === state.issueId && staff === state.staff) form.reset();
      } catch {
        flash(isRu()?'Выберите фото до 32 МБ':'32 MB gacha rasm tanlang.',true);
      } finally {
        if (issueId === state.issueId && staff === state.staff) disableControls();
      }
    });
  }
  function applyLanguage() {
    const ru = isRu();
    const translate = (selector, uz, russian) => {
      const x = root.querySelector(selector);
      if (x) x.textContent = ru ? russian : uz;
    };
    const all = [
      ['.wp53-hero p','Bugungi reja, jamoa bilan aloqa va ish natijalari — hammasi bir joyda.','План на сегодня, связь с командой и результаты — всё в одном месте.'],
      ['#wp53-jump','Vazifalarimni ko‘rish ↗','Мои задачи ↗'],
      ['#wp53-reload','↻ Yangilash','↻ Обновить'],
      ['.wp53-metrics article:nth-child(1) small','Faol vazifalar','Активные задачи'],
      ['.wp53-metrics article:nth-child(2) small','Bugungi reja','План на сегодня'],
      ['.wp53-metrics article:nth-child(3) small','Yakunlangan','Завершено'],
      ['.wp53-metrics article:nth-child(4) small','Fuqarolar bahosi','Оценка жителей'],
      ['.wp53-metrics article:nth-child(1) em','Bajarilishi kutilmoqda','Ожидают выполнения'],
      ['.wp53-metrics article:nth-child(2) em','Rejalashtirilganlar','Назначенные работы'],
      ['.wp53-metrics article:nth-child(3) em','Jami bajarilgan ish','Всего выполнено'],
      ['.wp53-primary h3','Vazifa boshqaruvi','Управление задачей'],
      ['.wp53-week h3','Haftalik rejam','План на неделю'],
      ['.wp53-primary .wp53-card-head p','Vazifani tanlang, reja va ijro bosqichlarini yangilang.','Выберите задачу, обновите план и этап работы.'],
      ['.wp53-week .wp53-card-head p','Bugundan boshlab 7 kunlik reja.','План на следующие семь дней.'],
      ['#wp53-save-stage','Bosqichni saqlash','Сохранить этап'],
      ['#wp53-save-plan','Rejani saqlash','Сохранить план'],
      ['#wp53-map','⌖ Xarita va manzil','⌖ Карта и адрес'],
      ['#wp53-navigation','➤ Navigatsiya','➤ Навигация'],
      ['#wp53-nearest','◎ Eng yaqin vazifam','◎ Ближайшая задача'],
      ['#wp70-photo-title','Foto-hisobot','Фотоотчёт'],
      ['#wp70-chat-launch-title','Yordam va suhbat','Помощь и переписка'],
      ['#wp70-photo-hint','Avval vazifani tanlang. Rasmlar mas’ul xodim va adminga ko‘rinadi.','Сначала выберите задачу. Фото видны только исполнителю и администратору.'],
      ['#wp70-chat-launch-subtitle','Admin bilan yozishing yoki yordam so‘rash','Связаться с администратором или запросить помощь'],
      ['#wp53-photo-form button','Rasmni yuklash ↗','Загрузить фото ↗'],
      ['#wp53-help-form button','Yordam so‘rash ↗','Запросить помощь ↗'],
      ['#wp70-help-title','Admindan yordam so‘rash','Запросить помощь администратора'],
      ['#wp70-photo-subtitle','OLDIN / KEYIN rasmlarni yuklash va ko‘rish','Загрузить и посмотреть фото ДО / ПОСЛЕ'],
      ['#wp70-chat-title','Vazifa suhbati','Чат по задаче'],
      ['#wp53-chat-refresh','↻ Yangilash','↻ Обновить'],
    ];
    all.forEach(row => translate(...row));

    const label = (id, uz, russian) => {
      const ctrl = el(id), parent=ctrl?.closest('label');
      if(parent && parent.firstChild?.nodeType===Node.TEXT_NODE)parent.firstChild.nodeValue=ru?russian:uz;
    };
    label('wp53-task-select','Murojaatni tanlash','Выбрать обращение');
    label('wp53-stage','Ijro bosqichi','Этап выполнения');
    label('wp53-plan','Reja sanasi','Дата работ');
    label('wp53-photo-phase','Rasm turi','Тип фото');
    label('wp53-photo-file','Rasm (JPEG/PNG/WebP, 32 MB gacha)','Фото (JPEG/PNG/WebP, до 32 МБ)');
    const kind = el('wp53-chat-input');
    kind.placeholder = ru ? 'Напишите сообщение…' : 'Xabar yozing…';
    el('wp53-stage').options[0].textContent = ru ? '01 — Назначено' : '01 — Biriktirilgan';
    el('wp53-stage').options[1].textContent = ru ? '02 — В пути' : '02 — Yo‘lda';
    el('wp53-stage').options[2].textContent = ru ? '03 — На месте' : '03 — Manzilda';
    if(state.staff?.role === 'worker' && state.detail?.photos?.length) {
      const c=state.detail.photos.length;el('wp70-photo-subtitle').textContent=ru ? `ДО / ПОСЛЕ · ${c} фото` : `OLDIN / KEYIN · ${c} ta rasm`;
    }
    const adminMode = state.staff?.role === 'admin';
    const opsName = el('wp53-ops-label');
    if (opsName) opsName.textContent = adminMode ? (ru ? 'ЦЕНТР УПРАВЛЕНИЯ' : 'ADMIN COMMAND') : 'FIELD OPERATIONS 53';
    const heroDesc = root.querySelector('.wp53-hero p');
    if (adminMode && heroDesc) heroDesc.textContent = ru
      ? 'Выберите задачу и обновите план или этап работы.'
      : 'Vazifani tanlang, ish sanasi yoki bosqichini yangilang.';
    const sideLabel = root.querySelector('.wp53-hero-deco small');
    if (sideLabel) sideLabel.textContent = adminMode ? (ru ? 'ЦЕНТР КОНТРОЛЯ' : 'COMMAND CENTER') : 'FIELD CONTROL';
    el('wp53-title').innerHTML = (state.staff?.role==='admin'
      ? (ru?'Мои задачи':'Mening vazifalarim')
      : (ru?'Мой рабочий день':'Mening ish kunim')) + '<span>.</span>';
    // v73: shorter worker-only wording, preserving the admin console's original labels.
    if (state.staff?.role === 'worker') {
      el('wp53-title').innerHTML = (ru ? 'Рабочий кабинет' : 'Ish kabinetim') + '<span>.</span>';
      translate('.wp53-primary h3', 'Tanlangan vazifa', 'Текущая задача');
      translate('.wp53-primary .wp53-card-head p',
        'Shu yerdan ishni boshlang va bosqichini belgilang.',
        'Выберите задачу и отметьте этап выполнения.');
      translate('.wp53-hero p',
        'Vazifani tanlang, bajarish bosqichini yangilang va hisobot yuboring.',
        'Выберите задачу, обновите этап и отправьте отчёт.');
    }
  }
  window.wp53ApplyLang=applyLanguage;
  initEvents();
  window.wp53Mount=(staff)=>{
    document.dispatchEvent(new CustomEvent('bino:worker-summary-clear'));
    // Role/account switches must not expose another worker's chat or photos even briefly.
    state.summarySeq++;state.staff=staff;state.summary=null;state.detail=null;state.issueId=null;revokePhotos();
    ['wp53-photos','wp53-chat','wp53-helps'].forEach(id=>clear(el(id)));
    el('wp70-chat-task').textContent='Murojaat tanlanmagan';
    el('wp70-chat-status').textContent='Admin bilan xizmat suhbati';
    el('wp70-photo-status').textContent='';
    root.hidden=false;root.classList.toggle('wp53-admin-mode',staff.role==='admin');
    // Admin sees its own operations review, not the worker-only photo/chat/help tools.
    el('wp70-worker-tools').hidden=staff.role!=='worker';
    el('wp70-photo-details').open=false;
    if(el('wp70-chat-dialog').open)el('wp70-chat-dialog').close();
    try { applyLanguage(); } catch (e) { flash('Interfeys tarjimasida xato; vazifalar yuklanmoqda.',true); }
    loadSummary();};
  window.wp53FocusTask=id=>{if(!state.staff||!id)return;loadDetail(id);};
  window.wp53Sync=()=>{if(state.staff)loadSummary();};
  window.wp53Clear=()=>{document.dispatchEvent(new CustomEvent('bino:worker-summary-clear'));if(el('wp70-chat-dialog').open)el('wp70-chat-dialog').close();el('wp70-photo-details').open=false;el('wp70-worker-tools').hidden=true;state.summarySeq++;state.staff=null;state.summary=null;state.issueId=null;state.detail=null;root.hidden=true;root.classList.remove('wp53-admin-mode');revokePhotos();['wp53-chat','wp53-helps','wp53-photos'].forEach(id=>clear(el(id)));};
})();

;
/* === v56-operations.js === */
/* BINO SIGNAL v56 — live operations. Admin sees no private citizen fields. */
(()=>{
  'use strict';
  const root=document.getElementById('bs57-operations');
  if(!root) return;
  const $=id=>document.getElementById(id);
  let busy=false;
  const photoDialog=$('bs57-photo-dialog');
  const objectUrls=[];
  function clearPhotos(){for(const url of objectUrls)URL.revokeObjectURL(url);objectUrls.length=0;$('bs57-photo-gallery').replaceChildren();}
  photoDialog.addEventListener('close',clearPhotos);
  $('bs57-photo-close').addEventListener('click',()=>photoDialog.close());
  let galleryRevision = 0;
  photoDialog.addEventListener('close', () => galleryRevision++);
  $('staff-logout').addEventListener('click', () => photoDialog.close());
  async function showPhotos(issueId,selection){
    const revision = ++galleryRevision;
    clearPhotos();photoDialog.showModal();$('bs57-photo-message').textContent='Hisobot rasmlari yuklanmoqda…';
    try{
      const task=await api('/issues/'+issueId);
      if(!task.photos?.length){$('bs57-photo-message').textContent='Bu murojaat uchun foto-hisobot hali yo‘q.';return;}
      let count=0;
      for(const item of task.photos.slice(0,8)){
        if(!photoDialog.open || revision !== galleryRevision)return;
        const token=sessionStorage.getItem('bino_staff');
        const photoPath=item.legacy?'/api/staff/proofs/':'/api/staff/worker-pro/photos/';
        const response=await fetch(photoPath+item.id,{headers:{'X-Bino-Staff-Token':token||''},cache:'no-store'});
        if(!response.ok)continue;
        const blob=await response.blob();
        if(!photoDialog.open || revision !== galleryRevision)return;
        if(blob.type!=='image/jpeg'||blob.size>8_000_000)continue;
        const url=URL.createObjectURL(blob);objectUrls.push(url);
        const box=elem('figure');const im=elem('img');im.src=url;im.alt=item.phase==='after'?'Bajarilgan ish rasmi':'Avvalgi holat rasmi';im.loading='lazy';
        box.append(im,elem('figcaption',(item.phase==='after'?'KEYIN':'OLDIN')+' · '+new Date(item.created_at).toLocaleDateString('uz-UZ')));
        if (item.phase==='after' && window.crypto?.subtle) {
          const bytes = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
          if (!photoDialog.open || revision !== galleryRevision) return;
          const digest = [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
          const share = elem('input');
          share.type = 'checkbox';
          share.checked = selection.value?.digest === digest;
          const label = elem('label');
          label.append(share,document.createTextNode(' Shaxsiy ma’lumot yo‘qligini tekshirdim. Tasdiqlaganimda faqat muallifga ko‘rsatilsin.'));
          share.addEventListener('change',()=>{
            for (const other of $('bs57-photo-gallery').querySelectorAll('input')) {
              if (other !== share) other.checked=false;
            }
            selection.value = share.checked ? {photo_id:item.id,legacy:item.legacy,digest} : null;
            selection.note.textContent = share.checked ? 'Tanlangan rasm murojaat muallifiga ham ko‘rinadi.' : '';
          });
          box.append(label);
        }
        $('bs57-photo-gallery').append(box);count++;
      }
      $('bs57-photo-message').textContent=count?'Ko‘rib chiqing, so‘ng qaror qabul qiling.':'Rasmni ko‘rsatish imkoni bo‘lmadi.';
    }catch(error){$('bs57-photo-message').textContent=error.message;}
  }

  const note=(message,error=false)=>{$('bs57-ops-status').textContent=message;$('bs57-ops-status').classList.toggle('bs57-error',error)};
  const elem=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e};
  async function api(endpoint,options={}){
    const token=sessionStorage.getItem('bino_staff');
    if(!token) throw Error('Admin hisobiga kiring.');
    const headers={'X-Bino-Staff-Token':token,...(options.headers||{})};
    if(options.body) headers['Content-Type']='application/json';
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),14000);
    try{const response=await fetch('/api/staff/worker-pro'+endpoint,{...options,headers,signal:controller.signal,cache:'no-store'});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(typeof body.detail==='string'?body.detail:'Xato: '+response.status);
      return body;
    }finally{clearTimeout(timer)}
  }
  function empty(target,msg){const n=$(target);n.replaceChildren(elem('p',msg,'bs57-empty'))}
  function card(title,detail){const row=elem('article',undefined,'bs57-ops-item');row.append(elem('strong',title),elem('p',detail));return row}
  function button(label,handler,kind=''){const b=elem('button',label,'bs57-action '+kind);b.type='button';b.addEventListener('click',handler);return b}
  async function refresh(){
    if(busy)return;busy=true;$('bs57-ops-refresh').disabled=true;
    try{
      const token = sessionStorage.getItem('bino_staff');
      const feed=await api('/operations');
      if (!token || token !== sessionStorage.getItem('bino_staff')) return;
      const p=$('bs57-ops-pending'),h=$('bs57-ops-help'),c=$('bs57-ops-chat');
      p.replaceChildren();h.replaceChildren();c.replaceChildren();
      $('bs57-pending-count').textContent=feed.pending.length;
      $('bs57-help-count').textContent=feed.helps.length;
      if(!feed.pending.length)empty('bs57-ops-pending','Tekshiruvdagi ishlar yo‘q.');
      feed.pending.forEach(item=>{
        const row=card(window.BinoIssueLocation.label(item)+' · '+item.title,item.address||'Manzil ko‘rsatilmagan');
        const area=elem('div',undefined,'bs57-review');
        row.append(elem('div',item.has_proof?'📸 Hisobot rasmi bor':'⚠️ KEYIN rasmi topilmadi','bs57-proof-badge'));
        const selection = {value:null,note:elem('p','','photo-share-note')};
        row.append(button('◎ Foto-hisobot',()=>showPhotos(item.issue_id,selection)),selection.note);

        const input=elem('textarea');input.placeholder='Admin izohi (kamida 5 belgi)';input.setAttribute('aria-label',item.code+' bo‘yicha izoh');input.maxLength=600;input.rows=2;
        const actions=elem('div',undefined,'bs57-review-buttons');
        async function decide(decision){const msg=input.value.trim();if(msg.length<5){note('Iltimos, kamida 5 belgili izoh yozing.',true);input.focus();return;}
          actions.querySelectorAll('button').forEach(x=>x.disabled=true);
          try{await api('/issues/'+item.issue_id+'/review',{method:'POST',body:JSON.stringify({decision,note:msg,owner_photo:decision==='approve'?selection.value:null})});note('Vazifa holati yangilandi.');setTimeout(refresh,0);}
          catch(err){note(err.message,true);actions.querySelectorAll('button').forEach(x=>x.disabled=false)}
        }
        const approve=button('✓ Tasdiqlash',()=>decide('approve'),'bs57-approve');
        if(!item.has_proof){approve.disabled=true;approve.title='Avval xodim KEYIN rasmini yuborishi kerak.';}
        actions.append(approve,button('↩ Qaytarish',()=>decide('return_to_work')));
        area.append(input,actions);row.append(area);p.append(row);
      });
      if(!feed.helps.length)empty('bs57-ops-help','Ochiq yordam so‘rovlari yo‘q.');
      feed.helps.forEach(item=>{const row=card(window.BinoIssueLocation.label(item)+' · '+item.worker,item.message);
        row.append(button('Ko‘rib chiqildi',async()=>{try{await api('/help/'+item.id+'/ack',{method:'POST'});note('Xodimga bildirishnoma saqlandi.');setTimeout(refresh,0);}catch(err){note(err.message,true)}}));h.append(row)});
      if(!feed.messages.length)empty('bs57-ops-chat','Hozircha yozishma yo‘q.');
      feed.messages.slice(0,10).forEach(item=>{const row=card(window.BinoIssueLocation.label(item)+' · '+item.sender,item.message);
        row.append(button('Vazifani ochish ↗',()=>{
          $('admin-personal-tab')?.click();
          const wp=$('wp53');if(wp){wp.scrollIntoView({behavior:'smooth',block:'start'});window.wp53FocusTask?.(item.issue_id)}
        }));c.append(row)});
      note('Oxirgi ma’lumotlar yangilandi.');
    }catch(err){note(err.message,true)}
    finally{busy=false;$('bs57-ops-refresh').disabled=false}
  }
  $('bs57-ops-refresh').addEventListener('click',refresh);
  document.getElementById('admin-command-tab')?.addEventListener('click',refresh);
  // Never fetch on login or as a worker. The admin tab is our explicit entry.
  window.bino57OpsRefresh=refresh;
  // Refresh only while the admin operations panel is actually visible.
  setInterval(()=>{if(!document.hidden&&root.getClientRects().length&&!photoDialog.open&&
    !root.querySelector('.photo-share-note:not(:empty)') && ![...root.querySelectorAll('textarea')].some(field=>field.value.trim()))refresh();},45000);

})();

;
/* === smart-city-v64.js === */
/* v64 Admin Smart City: additive feature, existing tabs and permissions untouched. */
(() => {
'use strict';
const panel=document.getElementById('smart63'); const tab=document.getElementById('smart-city-tab');
if(!panel||!tab)return;
const $=id=>document.getElementById(id);
const text=(v)=>String(v==null?'':v);
const line=(value,tag='div',cls='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text(value);return e;};
let role=null,loaded=false,rows=[];
async function api(path,options={}){
  const token=sessionStorage.getItem('bino_staff');if(!token)throw Error('Avval kiring');
  const r=await fetch('/api/staff/smart'+path,{...options,headers:{'X-Bino-Staff-Token':token,...(options.body?{'Content-Type':'application/json'}:{})},cache:'no-store'});
  if(!r.ok){let d={};try{d=await r.json();}catch{}throw Error(typeof d.detail==='string'?d.detail:`Xato: HTTP ${r.status}`);}return r.json();
}
function isHidden(el){return el.classList.contains('hidden')||el.hidden;}
function activate(){
  if(role!=='admin')return;
  document.querySelector('.staff-content')?.classList.add('smart63-active');
  panel.classList.remove('hidden');panel.hidden=false;
  document.querySelectorAll('.sidebar-tab').forEach(x=>{x.classList.toggle('is-active',x===tab);x.setAttribute('aria-pressed',String(x===tab));});
  const h=$('page-heading');if(h)h.textContent='Aqlli boshqaruv';
  reload();
}
function showMetric(d){const values=[d.total_open_displayed,d.overdue,d.warnings];$('smart63-metrics').querySelectorAll('strong').forEach((x,i)=>x.textContent=values[i]);}
function createItem(host,title,note){const block=line(title,'div','smart63-item');if(note)block.append(line(note,'small'));host.append(block);return block;}
function renderIssues(d){rows=d.issues||[];showMetric(d);
  const select=$('smart63-issue'), previous=select.value;select.replaceChildren(new Option('— Murojaat tanlang —',''));
  rows.forEach(i=>select.append(new Option(`${window.BinoIssueLocation.label(i)} · ${i.title.slice(0,75)}`,i.id)));
  if(rows.some(i=>String(i.id)===previous))select.value=previous;
  const list=$('smart63-queue');list.replaceChildren();
  rows.slice(0,35).forEach(i=>{
    createItem(list,`${window.BinoIssueLocation.label(i)} · ${i.title}`,`${i.priority} | ${i.sla_state} | ${i.due_at?new Date(i.due_at).toLocaleString('uz-UZ'):'Muddat berilmagan'}`);
  });
  if(!rows.length)createItem(list,'Hozircha ochiq murojaat yo‘q');
  if(select.value)loadCandidates();
}
async function loadCandidates(){
 const id=Number($('smart63-issue').value);const box=$('smart63-recommendations');box.replaceChildren();if(!id)return;
 try{
  const d=await api('/dispatch/'+id);$('smart63-priority').value=d.sla.policy;
  if(!d.assignable){createItem(box,'Vazifa allaqachon biriktirilgan yoki yopilgan');return;}
  if(!d.candidates.length){createItem(box,'Mos xodim yo‘q — yo‘nalish / hudud / sig‘imni tekshiring');return;}
  d.candidates.slice(0,5).forEach(w=>{
    const item=createItem(box,`${w.name} · moslik: ${w.score}` ,w.reasons.join(' · '));
    const button=line('Tasdiqlab biriktirish ↗','button','smart63-button');button.type='button';
    button.addEventListener('click',async()=>{
      if(!confirm(`${w.name} — ${d.issue_id} vazifasiga tayinlaysizmi?`))return;
      button.disabled=true;
      try{
        const r=await fetch('/api/staff/dispatch/assign',{method:'POST',headers:{'Content-Type':'application/json','X-Bino-Staff-Token':sessionStorage.getItem('bino_staff')},body:JSON.stringify({issue_id:d.issue_id,worker_id:w.id})});
        if(!r.ok){const e=await r.json();throw Error(typeof e.detail==='string'?e.detail:'Tayinlash amalga oshmadi');}
        $('smart63-status').textContent='✅ Ijrochi tayinlandi';await reload();
      }catch(e){$('smart63-status').textContent=e.message;}finally{button.disabled=false;}
    });item.append(button);
  });
 }catch(e){createItem(box,e.message);}
}
function heatmap(data){
 const host=$('smart63-heatmap');host.replaceChildren();const cells=data.cells||[];
 $('smart63-heatmap-summary').textContent=`Jami ${data.total} ta xaritada belgilangan murojaat · ${data.cell_m} metrlik kataklar · koordinatalar taxminiy`;
 if(!cells.length){host.append(line('Geolokatsiyali murojaatlar topilmadi'));return;}
 let minA=Math.min(...cells.map(i=>i.lat)),maxA=Math.max(...cells.map(i=>i.lat));
 let minB=Math.min(...cells.map(i=>i.lng)),maxB=Math.max(...cells.map(i=>i.lng));
 const maxN=Math.max(...cells.map(i=>i.count));
 cells.slice(0,200).forEach(c=>{
  const dot=line(c.count,'span','smart63-dot');dot.title=`${c.count} ta murojaat (taxminiy nuqta)`;
  dot.style.left=(8+84*(c.lng-minB)/Math.max(maxB-minB,.01))+'%';
  dot.style.top=(8+84*(maxA-c.lat)/Math.max(maxA-minA,.01))+'%';
  dot.style.width=(14+Math.round(c.count/Math.max(1,maxN)*25))+'px';dot.style.height=dot.style.width;
  host.append(dot);
 });
 // Coordinates are proportionally positioned but NOT a street-level map. Mark it honestly.
 host.append(line('Sxematik zichlik diagrammasi · haqiqiy xarita emas','span','smart63-small'));
}
async function loadBuildings(){const box=$('smart63-buildings');box.replaceChildren();
 try{
  const data=await api('/city/buildings');(data.buildings||[]).slice(0,30).forEach(b=>{
    const el=createItem(box,`${b.name} ${b.number||''} · ${b.street||''}`,`${b.total} ta murojaat · ${b.resolved} hal qilingan`);
    const button=line('Tarixni ko‘rish','button','smart63-button');button.type='button';
    button.addEventListener('click',async()=>{
      try{const d=await api('/city/buildings/'+b.id);
        const ul=document.createElement('ul');for(const i of d.issues){const li=line(`${window.BinoIssueLocation.label(i)} · ${i.category} · ${i.status}`,'li');ul.append(li);}el.querySelector('ul')?.remove();el.append(ul);
      }catch(e){$('smart63-status').textContent=e.message;}
    });el.append(button);
  });if(!box.children.length)createItem(box,'Hozircha binolarga bog‘langan murojaatlar yo‘q');
 }catch(e){createItem(box,e.message);}
}
async function reload(){
 if(role!=='admin'||isHidden(panel))return;
 $('smart63-status').textContent='Yuklanmoqda…';
 const results=await Promise.allSettled([api('/overview'),api('/city/heatmap'),loadBuildings()]);
 if(results[0].status==='fulfilled')renderIssues(results[0].value);
 if(results[1].status==='fulfilled')heatmap(results[1].value);
 $('smart63-status').textContent=results.filter(x=>x.status==='rejected').map(x=>x.reason.message).join(' | ');
}
window.binoSmartBoot=staff=>{role=staff?.role||null;tab.hidden=role!=='admin';
 if(role!=='admin'){panel.classList.add('hidden');return;}
 if(!loaded){loaded=true;
   tab.addEventListener('click',activate);$('smart63-refresh').addEventListener('click',reload);
   $('smart63-issue').addEventListener('change',loadCandidates);
   $('smart63-policy').addEventListener('submit',async e=>{
    e.preventDefault();const id=Number($('smart63-issue').value);if(!id)return;
    const val=$('smart63-hours').value,clear=$('smart63-clear-deadline').checked;
    const body={priority:$('smart63-priority').value,clear_deadline:clear,due_hours:val&&!clear?Number(val):null};
    try{await api('/issues/'+id+'/policy',{method:'PUT',body:JSON.stringify(body)});$('smart63-status').textContent='✅ Saqlandi';await reload();}
    catch(e){$('smart63-status').textContent=e.message;}
   });
   // Other navigation tabs should close the add-on page.
   document.querySelectorAll('.sidebar-tab:not(#smart-city-tab)').forEach(b=>b.addEventListener('click',()=>{
     panel.classList.add('hidden');
     document.querySelector('.staff-content')?.classList.remove('smart63-active');
   }));
 }
};
})();

;
/* === offline-sync-v62.js === */
/* Workers cache only task codes. Never store phone, private address or auth token. */
(()=>{'use strict';
const link=document.getElementById('worker-offline-link');if(!link)return;
function openDB(){return new Promise((resolve,reject)=>{
  const r=indexedDB.open('bino-offline-v62',1);
  r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('tasks'))db.createObjectStore('tasks',{keyPath:'key'});if(!db.objectStoreNames.contains('notes'))db.createObjectStore('notes',{keyPath:'id'});};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});}
async function cacheTasks(staff){
  const token=sessionStorage.getItem('bino_staff');if(!token||staff?.role!=='worker')return;
  try{const r=await fetch('/api/staff/smart/offline/tasks',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'});
   if(!r.ok)return;const data=await r.json();const db=await openDB();
   const transaction=db.transaction('tasks','readwrite');const store=transaction.objectStore('tasks');
   for(const task of data.tasks||[])store.put({key:data.staff_id+':'+task.id,staff_id:data.staff_id,id:task.id,code:task.code});
   db.close();
  }catch{/* No network should never block normal work. */}
}
let workerId = null;
const notice = document.createElement('a');
notice.className = 'worker-sync-state';
notice.href = link.href;
notice.hidden = true;
document.getElementById('wp74-console').prepend(notice);

async function syncState() {
  const active = workerId;
  notice.hidden = true;
  if (!active) return;
  let count = 0;
  try {
    const db = await openDB();
    const query = db.transaction('notes').objectStore('notes').getAll();
    db.close();
    const notes = await new Promise((resolve,reject) => {
      query.onsuccess = () => resolve(query.result);
      query.onerror = reject;
    });
    count = notes.filter(note => note.staff_id === active).length;
  } catch { /* Offline storage is optional. */ }
  if (active !== workerId) return;
  const ru = document.documentElement.lang === 'ru';
  notice.hidden = navigator.onLine && !count;
  notice.textContent = (navigator.onLine ? '' : (ru?'Нет интернета. ':'Internet yo‘q. ')) +
    (count ? (ru?'Не отправлено: ':'Yuborilmagan qaydlar: ') + count : (ru?'Офлайн-записи':'Oflayn qaydlar'));
}
for (const event of ['online','offline','focus','pageshow']) window.addEventListener(event,syncState);
window.binoSmartOfflineBoot=staff=>{
  workerId = staff?.role === 'worker' ? staff.id : null;
  syncState();
link.hidden=staff?.role!=='worker';if(staff?.role==='worker'){sessionStorage.setItem('bino_offline_staff_id',String(staff.id));cacheTasks(staff);}else{sessionStorage.removeItem('bino_offline_staff_id');}};
})();

;
/* === smart-push-v60.js === */
/* Optional background Web Push subscription. Never asks permission automatically. */
(()=>{'use strict';const button=document.getElementById('smart64-push');if(!button)return;
const tr=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
function fromBase64Url(base64){const pad='='.repeat((4-base64.length%4)%4);const raw=atob((base64+pad).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
async function call(path,body){const token=sessionStorage.getItem('bino_staff');if(!token)throw Error(tr('Avval xodim kabinetiga kiring','Сначала войдите в кабинет сотрудника'));
 const r=await fetch('/api/staff/smart/push/'+path,{method:body?'POST':'GET',cache:'no-store',headers:{'X-Bino-Staff-Token':token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.detail||`HTTP ${r.status}`);}return r.json();}
button.addEventListener('click',async()=>{
 try{
 if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window))throw Error(tr('Bu brauzer Web Pushni qo‘llamaydi','Этот браузер не поддерживает Web Push'));
 if(!window.isSecureContext)throw Error(tr('Push uchun HTTPS yoki localhost kerak','Для Push требуется HTTPS или localhost'));
 const cfg=await call('config');if(!cfg.available)throw Error(tr('Push server hali sozlanmagan: VAPID kalitlarini kiriting','Сервер Push пока не настроен: укажите VAPID-ключи'));
 const permission=await Notification.requestPermission();if(permission!=='granted')throw Error(tr('Bildirishnoma ruxsati berilmadi','Разрешение на уведомления не выдано'));
 const sw=await Promise.race([
   navigator.serviceWorker.ready,
   new Promise((_,reject)=>setTimeout(()=>reject(Error(tr('Brauzer xizmati tayyor emas. Sahifani yangilang.','Служба браузера не готова. Обновите страницу.'))),10000))
 ]);
 let sub=await sw.pushManager.getSubscription();
 if(!sub)sub=await sw.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromBase64Url(cfg.public_key)});
 const json=sub.toJSON();await call('subscribe',{endpoint:json.endpoint,p256dh:json.keys.p256dh,auth:json.keys.auth});
 alert(tr('✅ Push xabarlari shu qurilmada yoqildi','✅ Push-уведомления включены на этом устройстве'));
 }catch(e){alert(e.message||tr('Push sozlanmadi','Не удалось настроить Push'));}
});
})();

;
/* === v72-easy-ui.js === */
/* v72: usability improvements only. Existing auth, actions and data remain unchanged. */
(()=>{
  'use strict';
  if(!document.body.classList.contains('staff-page'))return;
  const el=id=>document.getElementById(id);
  const ru=()=>document.documentElement.lang==='ru';
  const tr=(uz,r)=>ru()?r:uz;
  const loc=i=>window.BinoIssueLocation?.label(i)||i?.address||tr('Manzil ko‘rsatilmagan','Адрес не указан');
  window.binoPlaceLabel=loc;
  const nav=el('worker-tabs');const toggle=el('sidebar-section-toggle');
  if(!nav||!toggle)return;
  const holder=document.createElement('div');holder.className='bs72-nav-finder';
  const input=document.createElement('input');input.type='search';input.id='bs72-menu-search';
  holder.append(input);nav.before(holder);
  function showSearch(){holder.hidden=nav.hidden;}
  toggle.addEventListener('click',()=>setTimeout(showSearch,0));showSearch();
  nav.addEventListener('click',()=>{setTimeout(showSearch,0);});
  const visibleButtons=()=>Array.from(nav.querySelectorAll('button.sidebar-tab, a.sidebar-tab'))
    .filter(b=>!b.hidden&&!b.classList.contains('hidden'));
  function filter(){
    const term=input.value.trim().toLocaleLowerCase();
    for(const b of nav.querySelectorAll('.sidebar-tab')){
      const ok=!term||b.textContent.toLocaleLowerCase().includes(term);
      b.classList.toggle('bs72-filter-hidden',!ok);
    }
    el('bs72-menu-empty').hidden=visibleButtons().some(b=>!b.classList.contains('bs72-filter-hidden'));
  }
  const empty=document.createElement('p');empty.id='bs72-menu-empty';empty.className='bs72-empty';empty.hidden=true;nav.append(empty);
  input.addEventListener('input',filter);

  const quick=document.createElement('nav');quick.className='bs72-quick';
  const label=document.createElement('strong');quick.append(label);
  const items=[
    ['admin-command-tab','🏠 Boshqaruv','🏠 Управление','admin'],
    ['admin-map-tab','🗺️ Shahar xaritasi','🗺️ Карта города','admin'],
    ['admin-employees-tab','👥 Xodimlar','👥 Сотрудники','admin'],
    ['dispatch-tab','📋 Taqsimlash','📋 Распределение','admin'],
    ['smart-city-tab','🧠 Aqlli boshqaruv','🧠 Умное управление','admin'],
    ['','📋 Vazifalar','📋 Задачи','worker'],
    ['','🕒 Tarix','🕒 История','worker']
  ];
  const buttons=[];
  items.forEach(([id,uz,r,role],idx)=>{
    const b=document.createElement('button');b.type='button';b.textContent=uz;
    b.dataset.role=role;b.dataset.uz=uz;b.dataset.ru=r;b.className='bs72-quick-btn';
    b.addEventListener('click',()=>{
      if(role==='worker')document.querySelectorAll('[data-worker-tab]')[idx===5?0:1]?.click();
      else el(id)?.click();
    });quick.append(b);buttons.push(b);
  });
  const content=document.querySelector('.staff-content');if(content)content.prepend(quick);
  function translate(){
    input.placeholder=tr('🔎 Bo‘lim nomini qidiring','🔎 Поиск раздела');
    input.setAttribute('aria-label',tr('Menyudan bo‘lim qidirish','Поиск раздела в меню'));
    empty.textContent=tr('Mos bo‘lim topilmadi','Раздел не найден');
    quick.setAttribute('aria-label',tr('Tezkor harakatlar','Быстрые действия'));
    label.textContent=tr('Tezkor o‘tish','Быстрый переход');
    buttons.forEach(b=>{b.textContent=ru()?b.dataset.ru:b.dataset.uz;});
  }
  function update(){
    const admin=typeof S!=='undefined'&&S.staff?.role==='admin';
    quick.hidden=!(typeof S!=='undefined'&&S.staff);
    buttons.forEach(b=>{b.hidden=b.dataset.role!==(admin?'admin':'worker');});
    if(!input.value)filter();
  }
  const target=el('workspace')||el('login-view');
  const obs=new MutationObserver(update);if(target)obs.observe(target,{attributes:true,attributeFilter:['class']});
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  translate();update();
})();

;
/* === worker-compact-v73.js === */
/* v73: worker-only compact navigation. All existing task, history, report, chat, and upload handlers remain intact. */
(() => {
    'use strict';
    const byId = id => document.getElementById(id);
    const workspace = byId('workspace');
    const sidebar = byId('worker-tabs');
    const sectionButton = byId('sidebar-section-toggle');
    const legacy = byId('wp73-legacy-wrap');
    const plan = byId('wp73-week-toggle');
    const jump = byId('wp53-jump');
    const staffIssues = byId('staff-issues');
    const board = legacy.querySelector('.staff-board');
    const workerPanel = byId('wp53');
    if (!workspace || !sidebar || !legacy || !jump || !plan || !board || !workerPanel) return;

    const isWorker = () => document.body.classList.contains('wp53-worker-mode');
    let wasWorker = false;
    function isRu() { return document.documentElement.lang === 'ru'; }
    function updateTexts() {
        const ru = isRu();
        const summary = byId('wp73-legacy-trigger');
        const weekSummary = plan.querySelector('summary');
        const title = summary?.querySelector('strong');
        const subtitle = summary?.querySelector('small');
        const weekTitle = weekSummary?.querySelector('strong');
        const weekSub = weekSummary?.querySelector('small');
        if (title) title.textContent = ru ? 'Детали задачи и итоговый отчёт' : 'Vazifa tafsilotlari va yakuniy hisobot';
        if (subtitle) subtitle.textContent = ru ? 'Список, отчёт и отправка на проверку' : 'Ro‘yxat, izoh va admin tasdig‘iga yuborish';
        if (weekTitle) weekTitle.textContent = ru ? 'План на неделю' : 'Haftalik reja';
        if (weekSub) weekSub.textContent = ru ? 'Работы на ближайшие 7 дней' : 'Kelgusi 7 kun uchun ishlar ro‘yxati';
        const moreLabel = byId('wp73-sidebar-more-label');
        if (moreLabel) moreLabel.textContent = ru ? 'Дополнительно' : 'Qo‘shimcha';
        const navLabel = byId('sidebar-section-toggle')?.querySelector('[data-t="navigation"]');
        if (isWorker() && navLabel) navLabel.textContent = ru ? 'РАЗДЕЛЫ' : 'BO‘LIMLAR';
        if (isWorker() && jump.firstChild) { jump.firstChild.textContent = ru ? 'Итоговый отчёт ' : 'Yakuniy hisobot '; }
    }
    function syncBoardVisibility() {
        const onTasksScreen = !board.classList.contains('hidden');
        // The old staff-directory router hides the board for profile/admin views.
        // Hide our disclosure along with it, never leave an empty summary behind.
        legacy.hidden = !onTasksScreen;
        workerPanel.classList.toggle('wp73-view-hidden', isWorker() && !onTasksScreen);
    }
    function applyRole() {
        const worker = isWorker() && !workspace.classList.contains('hidden');
        if (worker && !wasWorker) {
            // One task at a time, optional views stay closed until requested.
            legacy.open = false;
            plan.open = false;
        } else if (!worker) {
            // Admin retains the full, always-visible management board.
            legacy.open = true;
        }
        wasWorker = worker;
        if (worker) {
            // Do not rely on CSS overriding the HTML hidden state.
            sidebar.hidden = false;
            sectionButton?.setAttribute('aria-expanded', 'true');
        }
        updateTexts();
        syncBoardVisibility();
    }
    // The v53 jump uses #staff-issues.scrollIntoView. Reveal the element first.
    jump.addEventListener('click', () => {
        if (!isWorker()) return;
        legacy.open = true;
        requestAnimationFrame(() => {
            (staffIssues || legacy).scrollIntoView({block:'start',behavior:'smooth'});
        });
    });
    // History and task navigation open the same proven legacy panel; no duplicate API calls.
    sidebar.addEventListener('click', ev => {
        if (!isWorker()) return;
        const target = ev.target;
        if (!(target instanceof Element)) return;
        if (target.closest('[data-worker-tab]')) {
            legacy.open = true;
            requestAnimationFrame(() => legacy.scrollIntoView({block:'start',behavior:'smooth'}));
            // Old v49 script closes the sidebar on mobile. Keep worker's 2 main items visible.
            setTimeout(() => {
                if (!isWorker()) return;
                sidebar.hidden = false;
                sectionButton?.setAttribute('aria-expanded', 'true');
            }, 0);
        }
    });
    // Refresh role after login/logout, without reading tokens or storing extra data.
    const observer = new MutationObserver(() => applyRole());
    observer.observe(document.body, {attributes:true,attributeFilter:['class']});
    observer.observe(workspace, {attributes:true,attributeFilter:['class']});
    observer.observe(document.documentElement, {attributes:true,attributeFilter:['lang']});
    observer.observe(board, {attributes:true,attributeFilter:['class']});
    applyRole();
})();

;
/* === worker-easy-v74.js === */
/* BINO SIGNAL v74 · Quick worker UI. Navigation layer only: reuses v53/v70 API handlers.
 * Admin screens, stored accounts, and database schemas are untouched.
 */
(() => {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const consoleBox = $('wp74-console');
    const select = $('wp53-task-select');
    const workerRoot = $('wp53');
    const legacy = $('wp73-legacy-wrap');
    const planner = $('wp73-week-toggle');
    const tabs = $('worker-tabs');
    const finder = $('wp74-search');
    const results = $('wp74-results');
    if (!consoleBox || !select || !workerRoot || !legacy || !planner || !tabs || !finder || !results) return;

    const worker = () => document.body.classList.contains('wp53-worker-mode') && !workerRoot.hidden;
    const ru = () => document.documentElement.lang.toLowerCase().startsWith('ru');
    const t = (uz, russian) => ru() ? russian : uz;
    const taskOptions = () => Array.from(select.options).filter((o) => o.value);
    const hasTask = () => Boolean(select.value) && !select.disabled && taskOptions().some(o => o.value === select.value);
    let initializedWorker = false;
    let lastCount = -1;

    const message = (uz, russian) => { $('wp74-feedback').textContent = t(uz, russian); };
    const go = (node) => {
        if (!node) return;
        node.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth', block:'start'});
    };
    function clearResults() { results.replaceChildren(); results.hidden = true; }
    function syncSelection() {
        const count = taskOptions().length;
        $('wp74-task-count').textContent = select.disabled
            ? t('Vazifalar yuklanmadi', 'Не удалось загрузить')
            : (count === 0 ? t('Hozircha vazifa yo‘q', 'Пока нет задач') : t(`${count} ta vazifa`, `${count} задач`));
        const available = hasTask();
        $('wp74-selected').textContent = available
            ? (t('Tanlandi: ', 'Выбрано: ') + select.selectedOptions[0].textContent)
            : (select.disabled ? t('Yuklash xatosi. «Yangilash»ni bosing.', 'Ошибка загрузки. Нажмите «Обновить».')
               : t('Vazifa hali tanlanmadi. Qidiruv yoki ro‘yxatdan tanlang.', 'Задача не выбрана. Выберите из поиска или списка.'));
        for(const id of ['wp74-go-photo','wp74-go-chat','wp74-go-report']) $(id).disabled = !available;
        // Search suggestions are intentionally generated from rendered task options:
        // no new API, token handling, or extra data copies.
        if (lastCount !== count && !finder.value.trim()) clearResults();
        lastCount = count;
    }
    function renderMatches() {
        const query = finder.value.trim().toLocaleLowerCase();
        clearResults();
        if (!query) return;
        const matches = taskOptions().filter(o => o.textContent.toLocaleLowerCase().includes(query)).slice(0,7);
        if (!matches.length) {
            const msg = document.createElement('p');
            msg.className = 'wp74-no-match';
            msg.textContent = t('Mos vazifa topilmadi. Manzil yoki muammo nomini boshqacha yozing.', 'Задачи не найдены. Уточните адрес или название проблемы.');
            results.append(msg);
        }
        for (const o of matches) {
            const btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'wp74-result';
            btn.textContent = o.textContent;
            btn.addEventListener('click', () => {
                select.value = o.value;
                select.dispatchEvent(new Event('change', {bubbles:true}));
                finder.value = '';
                clearResults();
                syncSelection();
                go($('wp53-task-data'));
                message('Vazifa tanlandi. Endi ish bosqichini belgilang.', 'Задача выбрана. Укажите этап работы.');
            });
            results.append(btn);
        }
        results.hidden = false;
    }
    function openTaskEditor() {
        const current = tabs.querySelector('[data-worker-tab="current"]');
        // The directory router can hide the worker controls. Restore the task screen.
        if (current) current.click();
        return current;
    }
    function openReport() {
        if (!hasTask()) { message('Avval vazifani tanlang.', 'Сначала выберите задачу.'); return; }
        openTaskEditor();
        legacy.open = true;
        requestAnimationFrame(() => {
            const issueId = Number(select.value);
            const taskCard = Array.from(document.querySelectorAll('#staff-issues .task'))
                .find(node => Number(node.dataset.issueId) === issueId);
            if (taskCard) taskCard.click(); // Reuse the existing, permission-checked final report form.
            go(taskCard ? $('staff-detail') : legacy);
            if (taskCard) $('staff-detail')?.setAttribute('tabindex', '-1');
            if (taskCard) $('staff-detail')?.focus({preventScroll:true});
        });
        message('Hisobot oynasida bajarilgan ishni yozing va tekshiruvga yuboring.', 'Опишите выполненную работу и отправьте на проверку.');
    }
    function openPhoto() {
        if (!hasTask()) return;
        $('wp70-photo-details').open = true;
        go($('wp70-photo-details'));
    }
    function openChat() {
        if (!hasTask()) return;
        $('wp70-open-chat').click();
    }
    function openTask() {
        openTaskEditor();
        go($('wp53-task-select'));
        select.focus({preventScroll:true});
    }
    function openPlan() {planner.open = true;go(planner);}
    function setTranslations() {
        const rows = [
            ['wp74-step-label','1-QADAM / VAZIFANI TOPISH','ШАГ 1 / НАЙТИ ЗАДАЧУ'],
            ['wp74-title','Qaysi vazifani bajarasiz?','Какую задачу вы выполняете?'],
            ['wp74-help-line','Manzil yoki muammo nomini yozing. Kerakli vazifani bir bosishda oching.','Введите адрес или проблему, чтобы быстро открыть нужную задачу.'],
            ['wp74-search-label','Vazifani qidirish','Поиск задачи'],
            ['wp74-date-title','Ish sanasini rejalash','Запланировать дату'],
            ['wp74-map-title','Manzil va yo‘nalish','Адрес и маршрут'],
            ['wp74-profile-link-label','Mening profilim','Мой профиль'],
            ['wp74-go-plan','▦ Haftalik reja','▦ План недели'],
            ['wp74-refresh','↻ Yangilash','↻ Обновить'],
        ];
        for (const [id, uz, russian] of rows) if($(id)) $(id).textContent = t(uz,russian);
        const shortcuts = [
            ['wp74-go-task','Vazifani bajarish','Bosqichni belgilang','Выполнить задачу','Указать этап'],
            ['wp74-go-photo','Foto-hisobot','Oldin va keyin','Фотоотчёт','До и после'],
            ['wp74-go-chat','Admin bilan aloqa','Xabar / yordam','Связь с админом','Сообщение / помощь'],
            ['wp74-go-report','Yakuniy hisobot','Tasdiqqa yuborish','Итоговый отчёт','На проверку'],
        ];
        for (const [id, titleUz, subUz, titleRu, subRu] of shortcuts) {
            $(id).querySelector('strong').textContent = t(titleUz,titleRu);
            $(id).querySelector('small').textContent = t(subUz,subRu);
        }
        finder.placeholder = t('Masalan: 4-mikrorayon, 12-uy yoki suv', 'Например: 4-й микрорайон, дом 12 или вода');
        $('wp74-steps').textContent = ''; // regenerated as simple text, no duplicate translated nodes
        const steps = ru() ? ['① Выберите задачу','② Выполните работу','③ Отправьте отчёт'] : ['① Vazifani tanlang','② Ishni bajaring','③ Hisobot yuboring'];
        steps.forEach((value,index) => {
            if(index){const arrow=document.createElement('span'); arrow.textContent='→';arrow.setAttribute('aria-hidden','true');$('wp74-steps').append(arrow);}
            const node=document.createElement('span');node.textContent=value;$('wp74-steps').append(node);
        });
        const current = tabs.querySelector('[data-worker-tab="current"] [data-t="current_tasks"]');
        const history = tabs.querySelector('[data-worker-tab="history"] [data-t="work_history"]');
        if (worker() && current) current.textContent=t('Vazifalarim','Мои задачи');
        if (worker() && history) history.textContent=t('Ish tarixi','История работ');
        const more = $('wp73-sidebar-more-label');
        if (worker() && more) more.textContent=t('Yana','Ещё');
        const subtitle = workerRoot.querySelector('.wp53-hero p');
        if (worker() && subtitle) subtitle.textContent=t('Vazifani toping va ishni bir oynadan boshqaring.','Находите и выполняйте задачи в одном месте.');
        syncSelection();
    }
    function applyRole() {
        const active = worker();
        consoleBox.hidden = !active;
        if (!active) {
            // Admin keeps access to the original planning and map fields.
            $('wp74-date-option').open = true;
            $('wp74-map-option').open = true;
            initializedWorker = false;
            finder.value = '';
            clearResults();
            return;
        }
        if (!initializedWorker) {
            initializedWorker = true;
            finder.value = '';
            clearResults();
            $('wp74-date-option').open = false;
            $('wp74-map-option').open = false;
            $('wp73-sidebar-more').open = false;
        }
        setTranslations();
    }
    finder.addEventListener('input', renderMatches);
    finder.addEventListener('keydown', e => {
        if (e.key === 'Escape') {finder.value='';clearResults();}
        if (e.key === 'Enter' && !results.hidden) {e.preventDefault(); results.querySelector('button')?.click();}
    });
    $('wp74-search-clear').addEventListener('click', () => {finder.value='';clearResults();finder.focus();});
    select.addEventListener('change', () => {syncSelection();clearResults();});
    $('wp74-go-task').addEventListener('click', openTask);
    $('wp74-go-photo').addEventListener('click',openPhoto);
    $('wp74-go-chat').addEventListener('click',openChat);
    $('wp74-go-report').addEventListener('click',openReport);
    $('wp74-profile-link').addEventListener('click',()=>{$('my-directory-tab').click();$('wp73-sidebar-more').open=false;});
    $('wp74-go-plan').addEventListener('click',openPlan);
    $('wp74-refresh').addEventListener('click',()=>{$('wp53-reload').click(); message('Vazifalar yangilanmoqda…','Обновление задач…');});
    // Existing summary renderer populates <option> asynchronously.
    const selectObserver = new MutationObserver(() => {
        if(worker()) { syncSelection(); if(finder.value.trim()) renderMatches(); }
    });
    selectObserver.observe(select,{childList:true});
    const roleObserver = new MutationObserver(applyRole);
    roleObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
    roleObserver.observe(workerRoot,{attributes:true,attributeFilter:['hidden']});
    roleObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    applyRole();
})();

;
/* === worker-next-v75.js === */
/* BINO SIGNAL v75 — Next Task. Only the logged-in worker's own authorized tasks. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const root = $('wp75-next');
    if (!root) return;
    const select = $('wp53-task-select');
    const finder = $('wp74-search');
    let recommended = null;
    const closed = new Set(['RESOLVED','REJECTED','PENDING_REVIEW']);
    const rank = {CRITICAL:4,HIGH:3,NORMAL:2,MEDIUM:2,LOW:1};
    const isWorker = () => document.body.classList.contains('wp53-worker-mode') && !$('wp53').hidden;
    const isRu = () => document.documentElement.lang.toLowerCase().startsWith('ru');
    const t = (uz, ru) => isRu() ? ru : uz;
    const safeDate = value => {
        if (typeof value !== 'string' || !value) return null;
        const time = Date.parse(value);
        return Number.isFinite(time) ? time : null;
    };
    const safePlan = value => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
        const time=Date.parse(value+'T12:00:00Z');
        return Number.isFinite(time) ? time : null;
    };
    const issueLabel = issue => {
        try { return window.BinoIssueLocation?.label(issue) || issue.address || ''; }
        catch { return issue.address || ''; }
    };
    const timeLabel = raw => {
        const ms=safeDate(raw);
        if(ms===null) return t('Muddat belgilanmagan','Срок не указан');
        try { return new Intl.DateTimeFormat(isRu()?'ru-RU':'uz-UZ',{
            day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',
            timeZone:'Asia/Tashkent'
        }).format(ms); }
        catch { return new Date(ms).toLocaleString(); }
    };
    function nextTask(tasks) {
        const candidates = (Array.isArray(tasks) ? tasks : []).filter(task =>
            task && Number.isInteger(Number(task.issue_id)) && Number(task.issue_id)>0 &&
            !closed.has(task.status)
        );
        // Priority comes from the actual admin SLA policy / existing vote logic.
        // Among equal priority, overdue and nearest deadlines precede planned dates.
        candidates.sort((a,b) => {
            const ar=rank[a.priority]||0, br=rank[b.priority]||0;
            if(ar!==br) return br-ar;
            const ad=safeDate(a.due_at)??Infinity, bd=safeDate(b.due_at)??Infinity;
            if(ad!==bd) return ad-bd;
            const ap=safePlan(a.planned_on)??Infinity,bp=safePlan(b.planned_on)??Infinity;
            if(ap!==bp) return ap-bp;
            const astage=a.stage==='ON_SITE'?0:a.stage==='ON_ROUTE'?1:2;
            const bstage=b.stage==='ON_SITE'?0:b.stage==='ON_ROUTE'?1:2;
            if(astage!==bstage) return astage-bstage;
            return Number(a.issue_id)-Number(b.issue_id);
        });
        return candidates[0] || null;
    }
    const chip = text => {
        const tag=document.createElement('span');tag.className='wp75-chip';tag.textContent=text;return tag;
    };
    function reset() {
        recommended=null;
        root.hidden=true;
        $('wp75-start').disabled=true;
        $('wp75-address').disabled=true;
        $('wp75-chips').replaceChildren();
        $('wp75-hint').textContent='';
    }
    function render(tasks, failure=false) {
        if (!isWorker()) {reset();return;}
        root.hidden=false;
        const title=$('wp75-next-heading');
        const badge=$('wp75-badge');
        const place=$('wp75-location');
        const chips=$('wp75-chips');
        chips.replaceChildren();
        $('wp75-eyebrow').textContent=t('MENING NAVBATDAGI VAZIFAM','МОЯ СЛЕДУЮЩАЯ ЗАДАЧА');
        $('wp75-start').textContent=t('Ishni boshlash ↗','Начать работу ↗');
        $('wp75-address').textContent=t('⌖ Xaritada ko‘rish','⌖ На карте');
        $('wp75-other').textContent=t('Barcha vazifalar ↓','Все задачи ↓');
        recommended=failure?null:nextTask(tasks);
        if (!recommended) {
            badge.textContent='';badge.hidden=true;
            title.textContent=failure?t('Vazifalarni yuklab bo‘lmadi','Задачи не загрузились'):
                t('Hozir bajariladigan vazifa yo‘q','Сейчас нет активных задач');
            place.textContent=failure?t('Yangilash tugmasini bosib qayta urinib ko‘ring.','Попробуйте обновить.'):
                t('Yangi vazifa biriktirilganda shu yerda paydo bo‘ladi.','Новая задача появится здесь.');
            $('wp75-start').disabled=true;$('wp75-address').disabled=true;
            $('wp75-hint').textContent='';return;
        }
        const priority=String(recommended.priority||'').toUpperCase();
        const priorities={CRITICAL:['Kritik','Критично'],HIGH:['Yuqori','Высокий'],
            NORMAL:['Oddiy','Обычный'],MEDIUM:['O‘rtacha','Средний'],LOW:['Past','Низкий']};
        badge.hidden=false;
        badge.textContent=priorities[priority]?t(...priorities[priority]):t('Vazifa','Задача');
        badge.dataset.priority=priority;
        title.textContent=String(recommended.title||t('Nomsiz vazifa','Без названия'));
        place.textContent='⌖ '+(issueLabel(recommended)||t('Manzil belgilanmagan','Адрес не указан'));
        const due = safeDate(recommended.due_at);
        const overdue = due !== null && due <= Date.now();
        const soon = due !== null && !overdue && due - Date.now() <= 7200000;
        const warning = overdue ? t('Muddati o‘tgan','Просрочено') : t('2 soatdan kam qoldi','Осталось до 2 часов');
        const deadline = chip((overdue || soon ? '⚠ '+warning+' · ' : '◷ ')+timeLabel(recommended.due_at));
        if (overdue) deadline.classList.add('deadline-alert');
        chips.append(deadline);
        if(recommended.planned_on) chips.append(chip(t('Reja: ','План: ')+recommended.planned_on.split('-').reverse().join('.')));
        const stages={ASSIGNED:['Biriktirilgan','Назначено'],ON_ROUTE:['Yo‘lda','В пути'],ON_SITE:['Manzilda','На месте']};
        if(stages[recommended.stage]) chips.append(chip(t(...stages[recommended.stage])));
        const lat=Number(recommended.latitude),lon=Number(recommended.longitude);
        const coords=recommended.latitude != null && recommended.longitude != null &&
            Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180;
        $('wp75-start').disabled=false;
        $('wp75-address').disabled=!coords;
        $('wp75-hint').textContent=t('Tavsiya: ustuvorlik, muddat va reja bo‘yicha. Bosqichni o‘zingiz tasdiqlaysiz.',
            'Рекомендация по приоритету, сроку и плану. Этап работы подтверждается вручную.');
    }
    $('wp75-start').addEventListener('click', () => {
        if(!isWorker() || !recommended || !Array.from(select.options).some(o=>o.value===String(recommended.issue_id)))return;
        $('worker-tabs').querySelector('[data-worker-tab="current"]')?.click();
        select.value=String(recommended.issue_id);
        select.dispatchEvent(new Event('change',{bubbles:true}));
        $('wp74-selected').textContent=t('Vazifa tanlandi. Bosqichni belgilang va «Saqlash»ni bosing.',
            'Задача выбрана. Укажите этап и нажмите «Сохранить».');
        const dest=$('wp53-task-data');dest.scrollIntoView({behavior:'smooth',block:'center'});
        $('wp53-stage').focus({preventScroll:true});
    });
    $('wp75-address').addEventListener('click', () => {
        if(!isWorker() || !recommended || $('wp75-address').disabled)return;
        const lat=Number(recommended.latitude),lon=Number(recommended.longitude);
        if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
        const url='https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+
            '&mlon='+encodeURIComponent(lon)+'#map=17/'+encodeURIComponent(lat)+'/'+encodeURIComponent(lon);
        window.open(url,'_blank','noopener,noreferrer');
    });
    $('wp75-other').addEventListener('click', () => {
        if(!isWorker())return;
        finder.scrollIntoView({behavior:'smooth',block:'center'});
        finder.focus({preventScroll:true});
    });
    document.addEventListener('bino:worker-summary',e => {
        if(e.detail?.role==='worker') render(e.detail.tasks);
        else reset();
    });
    document.addEventListener('bino:worker-summary-error',()=>render([],true));
    document.addEventListener('bino:worker-summary-clear',reset);
    new MutationObserver(() => {
        if (!isWorker()) reset();
    }).observe(document.body,{attributes:true,attributeFilter:['class']});
    new MutationObserver(() => {
        if(isWorker() && !root.hidden && recommended) {
            // Re-localize displayed content when the existing language switch changes.
            const current = recommended;
            render([current]);
        }
    }).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
})();

;
/* === v76-simplified.js === */
/* v76: presentation/navigation improvements, retaining existing routing, API and role checks. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const ru = () => (document.documentElement.lang || 'uz').toLowerCase().startsWith('ru');
    const translate = () => {
        const key = ru() ? 'ru' : 'uz';
        document.querySelectorAll('[data-uz][data-ru]').forEach(el => {
            const text = el.getAttribute(`data-${key}`);
            if (text != null && el.textContent !== text) el.textContent = text;
        });
    };
    const admin = () => typeof S !== 'undefined' && S.staff?.role === 'admin' && !$('workspace')?.classList.contains('hidden');

    if (document.body.classList.contains('staff-page')) {
        const nav = $('worker-tabs');
        const sidebarToggle = $('sidebar-section-toggle');
        if (!nav || !sidebarToggle) return;
        const search = $('bs72-menu-search');
        const more = $('admin-more');
        const syncSearch = () => {
            const searching = Boolean(search?.value.trim());
            const matches = more.querySelector('.sidebar-tab:not(.bs72-filter-hidden):not(.hidden):not([hidden])');
            more.classList.toggle('bs76-search-empty', searching && !matches);
            if (searching && matches) more.open = true;
        };
        search?.addEventListener('input', syncSearch);
        const roleSync = () => {
            const active = admin();
            document.body.classList.toggle('bs76-admin-active', active);
            if (!active) {
                more.open = false;
                return;
            }
            nav.hidden = false;
            sidebarToggle.setAttribute('aria-expanded', 'true');
            document.querySelector('.bs72-nav-finder').hidden = false;
            syncSearch();
        };
        new MutationObserver(roleSync).observe($('workspace'), {attributes:true, attributeFilter:['class']});
        // Sidebar labels are translated by the original app: keep our group labels in sync.
        const langObserver=new MutationObserver(translate);
        langObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
        translate();roleSync();
    } else {
        const go = page => {
            const origin=document.querySelector(`.topnav [data-page="${page}"]`);
            if(origin) {origin.click();}
        };
        document.querySelectorAll('[data-bs76-page]').forEach(button=>{
            button.addEventListener('click',()=>{
                go(button.dataset.bs76Page);
                // Native page navigation is triggered by the existing app.js handler.
                if(window.matchMedia('(max-width:760px)').matches)window.scrollTo({top:0,behavior:'auto'});
            });
        });
        const syncActive=()=>{
            const selected=document.querySelector('.topnav [data-page].selected')?.dataset.page;
            for(const button of document.querySelectorAll('.bs76-mobile-citizen [data-bs76-page]')){
                if(selected===button.dataset.bs76Page)button.setAttribute('aria-current','page');
                else button.removeAttribute('aria-current');
            }
        };
        document.querySelector('.topnav')?.addEventListener('click',()=>setTimeout(syncActive,0));
        const langObserver=new MutationObserver(translate);
        langObserver.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
        translate();syncActive();
    }
})();

;
/* === worker-task-alert-v81.js === */
/* BINO SIGNAL v81 — worker-only unread assignment menu.
 * Persisted server-side; no duplicate worker tasks in localStorage.
 */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const root = $('v81-task-alert');
    const button = $('v81-task-toggle');
    const list = $('v81-task-list');
    if (!root || !button || !list) return;
    const isWorker = () => document.body.classList.contains('wp53-worker-mode') &&
        !$('workspace').classList.contains('hidden');
    const isRu = () => document.documentElement.lang.toLowerCase().startsWith('ru');
    const t = (uz,ru) => isRu() ? ru : uz;
    let items = [], count = 0, busy = false, session = '', active = false;
    const token = () => sessionStorage.getItem('bino_staff') || '';
    const reset = () => {
        session = '';
        active = false;
        items = [];
        count = 0;
        root.hidden = true;
        root.classList.add('hidden');
        root.classList.remove('v81-has-new');
        list.hidden = true;
        button.setAttribute('aria-expanded','false');
        list.replaceChildren();
        $('v81-nav-count').hidden = true;
        $('v81-task-count').textContent = '0';
    };
    async function request(url, options={}) {
        const current = token();
        if (!current) throw Error('Sessiya topilmadi');
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
            const resp = await fetch(url, {
                method: options.method || 'GET', cache:'no-store', signal: controller.signal,
                headers:{'X-Bino-Staff-Token':current}
            });
            if (!resp.ok) throw Error(resp.status === 401 || resp.status === 403
                ? t('Sessiya yoki ruxsatni tekshiring','Проверьте доступ')
                : t('Vazifalar serverdan olinmadi','Не удалось загрузить задания') + ` (HTTP ${resp.status})`);
            return await resp.json();
        } finally { clearTimeout(timeout); }
    }
    const line = (text, cls='v81-task-empty') => {
        const p = document.createElement('p');
        p.className = cls;
        p.textContent = text;
        return p;
    };
    function render() {
        if (!isWorker()) { reset(); return; }
        root.hidden=false;
        root.classList.remove('hidden');
        root.classList.toggle('v81-has-new', count > 0);
        $('v81-task-heading').textContent=t('Yangi vazifalar','Новые задания');
        $('v81-task-subtitle').textContent=count
            ? t('Sizga yangi ish biriktirildi','Вам назначено новое задание')
            : t('Yangi vazifa yo‘q','Новых заданий нет');
        $('v81-task-count').textContent=count > 99 ? '99+' : String(count);
        const navBadge = $('v81-nav-count');
        navBadge.hidden = count === 0;
        navBadge.textContent = count > 99 ? '99+' : String(count);
        list.replaceChildren();
        if(!count) {list.append(line(t('Hozir yangi vazifa yo‘q.','Новых заданий пока нет.'))); return;}
        for (const item of items) {
            const box=document.createElement('article'); box.className='v81-task-entry';
            const title=document.createElement('strong');title.textContent=String(item.title || t('Yangi ish','Новое задание'));
            const address=document.createElement('small');address.textContent='⌖ '+String(item.address || t('Manzil belgilanmagan','Адрес не указан'));
            const open=document.createElement('button');open.type='button';open.className='v81-task-open';
            open.textContent=t('Vazifani ko‘rish ↗','Открыть задание ↗');
            open.addEventListener('click',()=>openTask(item,open));
            box.append(title,address,open);list.append(box);
        }
        if (count>items.length) list.append(line(t(`Yana ${count-items.length} ta vazifa.`, `Ещё ${count-items.length} заданий.`)));
    }
    async function refresh() {
        if (!isWorker() || busy || document.hidden) return;
        const requestedToken=token();
        if (!requestedToken) {reset();return;}
        busy=true;
        try {
            const data=await request('/api/staff/new-tasks');
            // Worker may have logged out or switched accounts while request was pending.
            if (requestedToken !== token() || !isWorker()) return;
            session=requestedToken;
            count=Math.max(0,Number(data.count)||0);
            items=Array.isArray(data.items) ? data.items : [];
            render();
        } catch (error) {
            if (isWorker() && requestedToken === token()) {
                root.hidden=false;root.classList.remove('hidden');
                list.replaceChildren(line(t('Vazifalarni tekshirib bo‘lmadi. Qayta urinib ko‘ring.','Не удалось проверить задания. Повторите.'),'v81-task-error'));
                $('v81-task-subtitle').textContent=t('Server bilan aloqa yo‘q','Нет связи с сервером');
            }
        } finally {busy=false;}
    }
    async function ensureTaskLoaded(issueId) {
        const selector=$('wp53-task-select');
        const has=()=>Array.from(selector?.options||[]).some(o=>o.value===String(issueId));
        if (has()) return true;
        // Attach the listener before requesting a refresh (avoid missing instant responses).
        return await new Promise(resolve=>{
            let timer;
            const finish=()=>{clearTimeout(timer);document.removeEventListener('bino:worker-summary',listener);resolve(has());};
            const listener=e=>{if(e.detail?.role==='worker')finish();};
            document.addEventListener('bino:worker-summary',listener);
            timer=setTimeout(finish,9000);
            try {
                if(typeof window.wp53Sync === 'function') window.wp53Sync();
                else finish();
            } catch { finish(); }
        });
    }
    async function openTask(item,openButton) {
        if (!isWorker())return;
        const userToken=token();
        openButton.disabled=true;
        try {
            // Open the worker's task view first. Never acknowledge tasks silently.
            $('worker-tabs').querySelector('[data-worker-tab="current"]')?.click();
            const loaded=await ensureTaskLoaded(item.issue_id);
            if(!loaded || !isWorker() || token()!==userToken) throw Error(t('Vazifa yuklanmadi; yangilang.','Задание не загрузилось.'));
            const picker=$('wp53-task-select');
            picker.value=String(item.issue_id);
            picker.dispatchEvent(new Event('change',{bubbles:true}));
            $('wp53-task-data').scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
            await request('/api/staff/new-tasks/'+encodeURIComponent(item.notification_id)+'/read',{method:'POST'});
            if(isWorker() && userToken===token()){
                list.hidden=true;button.setAttribute('aria-expanded','false');
                await refresh();
            }
        } catch(err) {
            if(!isWorker() || userToken!==token())return;
            list.hidden=false;
            const message=line(err.message||t('Xatolik yuz berdi','Произошла ошибка'),'v81-task-error');
            list.prepend(message);
        } finally {openButton.disabled=false;}
    }
    button.addEventListener('click',()=>{
        if(!isWorker())return;
        list.hidden=!list.hidden;
        button.setAttribute('aria-expanded',String(!list.hidden));
        if(!list.hidden) refresh();
    });
    // Poll only while the worker is logged in, without push permission or new dependencies.
    const syncRole = () => {
        if (!isWorker()) {reset();return;}
        if(!active || session!==token()) {active=true;session=token();refresh();}
    };
    new MutationObserver(syncRole).observe(document.body,{attributes:true,attributeFilter:['class']});
    new MutationObserver(syncRole).observe($('workspace'),{attributes:true,attributeFilter:['class']});
    new MutationObserver(()=>{if(isWorker())render();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    window.addEventListener('focus',refresh);
    setInterval(refresh,30000);
    syncRole();
})();

;
/* === analytics-v86.js === */
/* v86 Analytics Pro; role-gated by server, safe DOM rendering (no innerHTML). */
'use strict';
(() => {
    const $=id=>document.getElementById(id);
    const nav=$('admin-analytics-tab'), shell=$('v86-shell');
    if(!nav||!shell)return;
    let active=0, current=null, timer=null;
    const fmt=v=>v===null||v===undefined?'—':String(v);
    const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=fmt(text);return n;};
    function clear(id){const n=$(id);n.replaceChildren();return n;}
    function cellRow(tbody,values){const tr=document.createElement('tr');for(const v of values)tr.append(node('td','',v));tbody.append(tr);}
    function empty(tbody,columns){const tr=document.createElement('tr'),td=node('td','','Hozircha ma’lumot yo‘q');td.colSpan=columns;tr.append(td);tbody.append(tr);}
    function filterQuery(){const days=$('v86-days').value;const p=new URLSearchParams();
        if(days==='custom') {p.set('start',$('v86-start').value);p.set('end',$('v86-end').value);}else p.set('days',days);
        if($('v86-category').value)p.set('category',$('v86-category').value);
        return p;
    }
    function meter(host,label,count,max){const row=node('div','v86-meter');row.append(node('span','',label));
        const track=node('span','v86-meter-track'),fill=node('i');fill.style.width=`${max?Math.min(100,100*count/max):0}%`;
        track.append(fill);row.append(track,node('b','',count));host.append(row);}
    function populateCategories(data){const select=$('v86-category'),old=select.value;
        select.replaceChildren(new Option('Barchasi',''));
        for(const cat of data.available_categories)select.append(new Option(cat.label,cat.category));
        select.value=old;
    }
    function render(data){current=data;const s=data.summary;
        if(!$('v86-start').value)$('v86-start').value=data.period.start;
        if(!$('v86-end').value)$('v86-end').value=data.period.end;
        const cards=[['Jami murojaatlar',s.total,'Davrda kelgan'],['Hal qilingan',s.resolved,s.resolution_rate+'%'],
            ['Ochiq ishlari',s.active,'Hozirgi holati'],['Kechikkan',s.overdue,'Faqat muddatli vazifalar'],
            ['O‘rtacha bajarish',s.mean_resolution_hours===null?'—':s.mean_resolution_hours+' soat',s.measured_resolutions+' ta hisoblangan'],
            ['Fuqarolar bahosi',s.average_stars===null?'—':s.average_stars+' / 5',s.ratings_count+' ta baho'],
            ['Muddatda yakunlangan',s.sla_on_time_percent===null?'—':s.sla_on_time_percent+'%',s.sla_measured+' ta o‘lchangan'],
            ['Rad etilgan',s.rejected,'Joriy holat']];
        const k=clear('v86-kpis');for(const [label,value,caption] of cards){const box=node('div','v86-kpi');box.append(node('small','',label),node('strong','',value),node('em','',caption));k.append(box);}
        const trend=clear('v86-trend'),high=Math.max(1,...data.daily.flatMap(x=>[x.created,x.resolved]));
        const stride=Math.max(1,Math.ceil(data.daily.length/90));
        for(let i=0;i<data.daily.length;i+=stride){const group=data.daily.slice(i,i+stride),x=group.reduce((a,n)=>a+n.created,0),y=group.reduce((a,n)=>a+n.resolved,0);
            const day=node('div','v86-trend-day');day.title=`${group[0].date}: kelgan ${x}, yakunlangan ${y}`;
            const b=node('div','v86-trend-bar');b.style.height=`${Math.round(100*x/(high*stride))}%`;
            const r=node('div','v86-trend-bar resolved');r.style.height=`${Math.round(100*y/(high*stride))}%`;day.append(b,r);trend.append(day);}
        const cats=clear('v86-categories');for(const v of data.categories.slice(0,12))meter(cats,v.label,v.count,s.total);if(!data.categories.length)cats.append(node('p','','Ma’lumot yo‘q'));
        const areas=clear('v86-areas');for(const v of data.areas)cellRow(areas,[v.name,v.total,v.resolved,v.overdue]);if(!data.areas.length)empty(areas,4);
        const ratings=clear('v86-ratings');for(let x=5;x>=1;x--)meter(ratings,'★'.repeat(x),data.ratings_distribution[x],s.ratings_count);
        $('v86-rating-note').textContent=s.ratings_count?`${s.ratings_count} ta baho (faqat yakunlangan murojaatlar)`:'Baholangan murojaat yo‘q';
        const workers=clear('v86-workers'),search=$('v86-worker-search').value.trim().toLocaleLowerCase();
        const selected=data.workers.filter(w=>w.name.toLocaleLowerCase().includes(search));
        for(const w of selected)cellRow(workers,[w.name+(w.active?'':' (arxiv)'),w.assigned,w.resolved,w.open,w.overdue,
          w.mean_hours===null?'—':w.mean_hours+' soat',w.rating_count?w.average_stars+' ('+w.rating_count+')':'—']);
        if(!selected.length)empty(workers,7);
        const late=clear('v86-overdue');for(const i of data.overdue.slice(0,100))cellRow(late,[i.address||'Manzil yo‘q',i.category,i.status,i.overdue_hours+' soat']);if(!data.overdue.length)empty(late,4);
        $('v86-method').textContent=data.methodology+(data.sample_limited?' ⚠ 20 000 ta yozuv limiti qo‘llangan.':'');
        $('v86-feedback').textContent=`${data.period.start} — ${data.period.end}: ${s.total} ta murojaat asosida hisoblandi.`;
        populateCategories(data);
    }
    async function refresh(){if(S.staff?.role!=='admin'||$('admin-analytics-workspace').classList.contains('hidden'))return;
        const seq=++active;const btn=$('v86-reload');btn.disabled=true;$('v86-feedback').textContent='Statistika yuklanmoqda…';
        try{const data=await req('/staff/admin/analytics-pro?'+filterQuery(),{staff:true});if(seq===active)render(data);}
        catch(err){if(seq===active)$('v86-feedback').textContent='Xatolik: '+(err.message||'Ma’lumot olinmadi');}
        finally{if(seq===active)btn.disabled=false;}
    }
    async function download(fmt){if(S.staff?.role!=='admin')return;const button=$('v86-'+fmt);button.disabled=true;
        try{const url='/api/staff/admin/analytics-pro/export?'+filterQuery()+'&fmt='+fmt;
            const r=await fetch(url,{headers:{'X-Bino-Staff-Token':S.token},credentials:'same-origin'});
            if(!r.ok){let detail='Eksport xatosi: '+r.status;try{detail=(await r.json()).detail||detail;}catch{}throw Error(detail);}
            const blob=await r.blob(),link=document.createElement('a'),obj=URL.createObjectURL(blob);
            link.href=obj;link.download=`bino_analytics_${new Date().toISOString().slice(0,10)}.${fmt}`;
            document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(obj),2000);
            $('v86-feedback').textContent=fmt.toUpperCase()+' hisoboti tayyorlandi.';
        }catch(e){$('v86-feedback').textContent=e.message||'Hisobotni olishda xato';}finally{button.disabled=false;}
    }
    nav.addEventListener('click',()=>setTimeout(refresh,80));
    $('v86-reload').addEventListener('click',refresh);
    $('v86-pdf').addEventListener('click',()=>download('pdf'));$('v86-xlsx').addEventListener('click',()=>download('xlsx'));
    $('v86-days').addEventListener('change',()=>{const custom=$('v86-days').value==='custom';$('v86-start').disabled=!custom;$('v86-end').disabled=!custom;if(!custom)refresh();});
    for(const id of ['v86-start','v86-end'])$(id).addEventListener('change',()=>{if($('v86-start').value&&$('v86-end').value)refresh();});
    $('v86-worker-search').addEventListener('input',()=>{if(current)render(current);});
    $('v86-category').addEventListener('change',refresh);
})();

;
/* === bs90-concept.js === */
/* BINO SIGNAL v90 - presentation layer only; no mock data and no authentication changes. */
(()=>{
  'use strict';
  if(document.body?.classList.contains('bs90-public')){
    const home=document.getElementById('page-home');
    if(!home) return;
    const bar=document.createElement('nav');
    bar.className='bs90-citizen-shortcuts';bar.setAttribute('aria-label','Tezkor xizmatlar');
    const choices=[['▤','Murojaatlarim','track'],['⌖','Xaritada ko‘rish','issues'],['▥','Statistika','stats'],['ⓘ','Qo‘llanma','guide']];
    for(const [ico,label,route] of choices){
      const b=document.createElement('button');b.className='bs90-shortcut';b.type='button';
      const mark=document.createElement('b');mark.setAttribute('aria-hidden','true');mark.textContent=ico;
      const text=document.createElement('span');text.textContent=label;b.append(mark,text);
      b.addEventListener('click',()=>{
        if(route==='guide'||route==='stats'){
          const list=route==='guide'?home.querySelector('.steps'):document.getElementById('public-stats');
          list?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
        }else{
          const trigger=document.querySelector(`.topnav [data-page="${route}"]`);
          trigger?.click();
        }
      });bar.appendChild(b);
    }
    const recent=document.createElement('section');recent.className='bs90-recent';recent.setAttribute('aria-label','So‘nggi murojaatlar');
    const header=document.createElement('div');header.className='bs90-recent-head';
    const title=document.createElement('h2');title.textContent='So‘nggi murojaatlar';
    const all=document.createElement('button');all.className='bs90-recent-more';all.type='button';all.textContent='Barchasi →';
    all.addEventListener('click',()=>document.querySelector('.topnav [data-page="issues"]')?.click());
    header.append(title,all);recent.append(header);
    const list=document.createElement('div');list.className='bs90-recent-cards';list.textContent='Murojaatlar yuklanmoqda…';recent.append(list);
    home.append(bar,recent);
    const statuses={NEW:'Yangi',PENDING_REVIEW:'Ko‘rib chiqilmoqda',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Yo‘naltirilgan',IN_PROGRESS:'Jarayonda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
    let busy=false;
    async function update(){
      if(busy)return;busy=true;
      try{
        const response=await fetch('/api/issues',{credentials:'same-origin',headers:{'Accept':'application/json'}});
        if(!response.ok)throw new Error('Murojaatlarni yuklab bo‘lmadi');
        const json=await response.json();
        const issues=Array.isArray(json)?json:Array.isArray(json.items)?json.items:[];
        list.replaceChildren();
        if(!issues.length){const e=document.createElement('p');e.textContent='Hozircha murojaatlar yo‘q.';list.append(e);return;}
        for(const i of issues.slice(0,3)){
          const card=document.createElement('article');card.className='bs90-recent-card';
          const state=document.createElement('span');state.className='bs90-state';state.dataset.status=String(i.status||'');state.textContent=statuses[i.status]||'Ko‘rilmoqda';
          const heading=document.createElement('h3');heading.textContent=String(i.title||'Murojaat').slice(0,160);
          const address=document.createElement('p');address.textContent='⌖ '+String(i.address||'Manzil belgilanmagan').slice(0,150);
          card.append(state,heading,address);list.append(card);
        }
      }catch(e){list.replaceChildren();const p=document.createElement('p');p.textContent='Ma’lumotlarni olishda muammo. Sahifani yangilang.';list.append(p);}
      finally{busy=false;}
    }
    update();
    // Refresh only while visible; no extra personal information is exposed.
    let tick;
    function visibility(){if(document.visibilityState==='visible'){update();if(!tick)tick=setInterval(update,60000);}else{clearInterval(tick);tick=null;}}
    document.addEventListener('visibilitychange',visibility);visibility();
  }
})();

;
/* === bs92-oltin-shahar.js === */
/* BINO SIGNAL v92 A — visual enhancement; task rows only from already-authorized select options. */
(()=>{
  'use strict';
  const body=document.body;
  if(!body.classList.contains('bs92-gold-city'))return;
  function initializeWorker(){
  if(!body.classList.contains('wp53-worker-mode'))return false;
  const $=id=>document.getElementById(id);
  const root=$('wp53'),select=$('wp53-task-select'),metrics=root?.querySelector('.wp53-metrics'),consoleBox=$('wp74-console');
  if(!root||!select||!metrics||!consoleBox)return false;
  // v91: task finder precedes stats. Option A: hero > stats > readable task list > full work tools.
  root.insertBefore(metrics,consoleBox);
  // Visible worker shortcuts from mockup A. Every shortcut forwards to a REAL existing control.
  const quickNav=[];
  const nav=$('worker-tabs');
  if(nav){
    const existing=nav.querySelector('.wp73-sidebar-more');
    const routes=[
      {icon:'⌂',uz:'Bosh sahifa',ru:'Главная',target:null},
      {icon:'✉',uz:'Xabarlar',ru:'Сообщения',target:'wp74-go-chat'},
      {icon:'▧',uz:'Hisobotlar',ru:'Отчёты',target:'wp74-go-report'},
      {icon:'♙',uz:'Profil',ru:'Профиль',target:'wp74-profile-link'}
    ];
    for(const route of routes){
      const b=document.createElement('button');b.type='button';b.className='sidebar-tab bs92-nav-extra';
      const glyph=document.createElement('span');glyph.className='sidebar-ico';glyph.textContent=route.icon;glyph.setAttribute('aria-hidden','true');
      const label=document.createElement('span');label.textContent=route.uz;
      b.append(glyph,label);
      b.addEventListener('click',()=>{
        if(route.target){const real=$(route.target);if(real)real.click();else console.warn('BINO SIGNAL v92: shortcut target missing:',route.target);}
        else root.querySelector('.wp53-hero')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});
      });
      if(existing)nav.insertBefore(b,existing);else nav.append(b);
      quickNav.push({label,route});
    }
  }
  const dashboard=document.createElement('section');dashboard.className='bs92-dashboard';dashboard.setAttribute('aria-label','Vazifalar va xizmat hududi');
  const tasks=document.createElement('div');tasks.className='bs92-tasks';
  const head=document.createElement('div');head.className='bs92-panel-title';
  const heading=document.createElement('h3');heading.textContent='Mening vazifalarim';
  const all=document.createElement('button');all.type='button';all.className='bs92-open-all';all.textContent='Barchasini ko‘rish →';
  head.append(heading,all);
  const list=document.createElement('div');list.className='bs92-task-list';list.setAttribute('aria-live','polite');
  tasks.append(head,list);
  const area=document.createElement('div');area.className='bs92-area';
  const areaHead=document.createElement('div');areaHead.className='bs92-panel-title';
  const areaH=document.createElement('h3');areaH.textContent='Xizmat hududim';areaHead.append(areaH);
  const visual=document.createElement('div');visual.className='bs92-city-visual';
  const mark=document.createElement('span');mark.className='bs92-city-marker';mark.textContent='⌖';mark.setAttribute('aria-hidden','true');
  const city=document.createElement('strong');city.textContent='Zarafshon shahri';
  const cityText=document.createElement('small');cityText.textContent='Navoiy viloyati';
  visual.append(mark,city,cityText);
  const mapButton=document.createElement('button');mapButton.type='button';mapButton.className='bs92-area-btn';mapButton.textContent='Tanlangan vazifa xaritasi ↗';
  mapButton.addEventListener('click',()=>{const original=$('wp53-map');if(original&&!original.disabled)original.click();});
  const credit=document.createElement('small');credit.className='bs92-credit';
  credit.append('Shahar surati: Upirimqulov · ');
  const link=document.createElement('a');link.href='https://commons.wikimedia.org/wiki/File:%D0%97%D0%B0%D1%80%D0%B0%D1%84%D1%88%D0%B0%D0%BD_25_%D0%BC%D0%B0%D1%8F_2020_%D0%B3%D0%BE%D0%B4%D0%B0_(%D0%A3%D0%B7%D0%B1%D0%B5%D0%BA%D0%B8%D1%81%D1%82%D0%B0%D0%BD,_%D0%9D%D0%B0%D0%B2%D0%BE%D0%B8).jpg';
  link.target='_blank';link.rel='noopener noreferrer';link.textContent='CC BY-SA 4.0';credit.append(link);
  area.append(areaHead,visual,mapButton,credit);dashboard.append(tasks,area);
  root.insertBefore(dashboard,consoleBox);
  const ru=()=>document.documentElement.lang==='ru';
  function tr(){const r=ru();quickNav.forEach(({label,route})=>label.textContent=r?route.ru:route.uz);heading.textContent=r?'Мои задачи':'Mening vazifalarim';all.textContent=r?'Все задачи →':'Barchasini ko‘rish →';areaH.textContent=r?'Моя зона обслуживания':'Xizmat hududim';city.textContent=r?'Зарафшан':'Zarafshon shahri';cityText.textContent=r?'Навоийская область':'Navoiy viloyati';mapButton.textContent=r?'Карта выбранной задачи ↗':'Tanlangan vazifa xaritasi ↗';}
  function openTools(){
    consoleBox.hidden=false;
    if(consoleBox.classList.contains('hidden'))consoleBox.classList.remove('hidden');
    consoleBox.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});
  }
  all.addEventListener('click',openTools);
  function icon(label){const s=label.toLowerCase();if(/suv|вод|quvur|truba/.test(s))return '💧';if(/chiroq|yoritg|свет|elektr/.test(s))return '✦';if(/yo.l|дорог|asfalt|ko.cha/.test(s))return '▱';if(/chiqindi|мусор/.test(s))return '▤';return '▣';}
  function paint(){
    tr();list.replaceChildren();
    const options=[...select.options].filter(x=>x.value&&x.textContent.trim()).slice(0,5);
    mapButton.disabled=!select.value||select.disabled;
    if(select.disabled){const e=document.createElement('p');e.className='bs92-no-task';e.textContent=ru()?'Не удалось загрузить задачи. Проверьте соединение и обновите страницу.':'Vazifalarni yuklab bo‘lmadi. Aloqani tekshiring va yangilang.';list.append(e);return;}
    if(!options.length){const e=document.createElement('p');e.className='bs92-no-task';e.textContent=ru()?'Новых задач пока нет. Назначенные задачи появятся здесь.':'Hozircha biriktirilgan vazifa yo‘q. Yangi vazifalar shu yerda ko‘rinadi.';list.append(e);return;}
    options.forEach(opt=>{
      const row=document.createElement('button');row.type='button';row.className='bs92-task-row';row.setAttribute('aria-current',select.value===opt.value?'true':'false');
      const ico=document.createElement('span');ico.className='bs92-task-icon';ico.textContent=icon(opt.textContent);ico.setAttribute('aria-hidden','true');
      const copy=document.createElement('span');copy.className='bs92-task-copy';
      const title=document.createElement('strong');title.textContent=opt.textContent;
      const sub=document.createElement('small');sub.textContent=ru()?'Открыть задачу':'Vazifani ochish';copy.append(title,sub);
      const arrow=document.createElement('span');arrow.className='bs92-task-chevron';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');
      row.append(ico,copy,arrow);
      row.addEventListener('click',()=>{
        select.value=opt.value;select.dispatchEvent(new Event('change',{bubbles:true}));paint();
        // original worker-pro summary/editor retains all permissions and state validations
        const editor=root.querySelector('.wp53-primary');if(editor){editor.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});}
      });list.append(row);
    });
  }
  let queued=false;
  function refresh(){if(queued)return;queued=true;queueMicrotask(()=>{queued=false;paint()});}
  const observer=new MutationObserver(refresh);
  observer.observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
  select.addEventListener('change',refresh);
  new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)paint()});
  paint();
  return true;
  }
  if(!initializeWorker()){
    const gate=new MutationObserver(()=>{if(initializeWorker())gate.disconnect()});
    gate.observe(body,{attributes:true,attributeFilter:['class']});
  }
})();

;
/* === navigation-fix-v105.js === */
/* BINO SIGNAL v105 · Navigation repair. No new routes, roles, API endpoints or credentials.
 * Preserve the original handlers, supplementing only shortcuts that had no visible result.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const languageIsRu = () => document.documentElement.lang.toLowerCase().startsWith('ru');
  const words = (uz, ru) => languageIsRu() ? ru : uz;
  const worker = () => document.body.classList.contains('wp53-worker-mode') &&
    !$('workspace')?.classList.contains('hidden');
  const admin = () => typeof S !== 'undefined' && S.staff?.role === 'admin' &&
    !$('workspace')?.classList.contains('hidden');
  const notice = (uz, ru) => {
    const msg = words(uz, ru);
    if (window.BinoShared?.toast) window.BinoShared.toast(msg);
    else { const p=$('wp74-feedback'); if (p) p.textContent=msg; }
  };
  const scroll = node => {
    if (!node || node.closest('.hidden,[hidden]')) return;
    node.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  };
  function initStaff() {
    const nav=$('worker-tabs');
    if (!nav) return;
    const mainTask=nav.querySelector('[data-worker-tab="current"]');
    const history=nav.querySelector('[data-worker-tab="history"]');
    const details=$('wp73-legacy-wrap');
    const main=$('wp53');

    // bs92 adds these AFTER login. The previous shortcuts silently clicked disabled
    // buttons, so "Xabarlar" and "Hisobotlar" appeared broken without a selected task.
    // Capture only these four shortcuts; do not intercept admin/native navigation.
    nav.addEventListener('click', event => {
      if (!worker() || !(event.target instanceof Element)) return;
      const link=event.target.closest('.bs92-nav-extra');
      if (!link || !nav.contains(link)) return;
      const list=[...nav.querySelectorAll('.bs92-nav-extra')];
      const index=list.indexOf(link);
      if (index<0 || index>3) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (index===0) { // Home: return to the REAL current-task screen.
        mainTask?.click();
        setTimeout(()=>scroll(main),40);
      } else if (index===1) { // Messages: modal works even with no chosen task.
        const trigger=$('wp70-open-chat');
        if (trigger) {
          trigger.click();
          if (!$('wp70-chat-dialog')?.open) notice('Xabarlar oynasini ochib bo‘lmadi.','Не удалось открыть сообщения.');
        } else notice('Xabarlar bo‘limi topilmadi.','Раздел сообщений не найден.');
      } else if (index===2) { // Reports: task-related, guide instead of a dead click.
        const select=$('wp53-task-select');
        const action=$('wp74-go-report');
        if (select?.value && action && !action.disabled) {
          action.click();
        } else {
          if (details) { details.hidden=false; details.open=true; }
          const box=$('wp74-console'); if (box) box.hidden=false;
          scroll(select || details || main);
          notice('Hisobot uchun avval vazifani tanlang.',
                 'Чтобы отправить отчёт, сначала выберите задачу.');
        }
      } else if (index===3) { // Profile: open authorized directory.
        const profile=$('my-directory-tab');
        if (profile && !profile.classList.contains('hidden')) profile.click();
        else $('staff-profile-open')?.click();
        setTimeout(()=>scroll($('directory-workspace')),30);
      }
    }, true);

    // Original task/history filtering must run first; then reveal where the data is.
    nav.addEventListener('click', event => {
      if (!worker() || !(event.target instanceof Element)) return;
      const tab=event.target.closest('[data-worker-tab]');
      if (!tab) return;
      if (details) { details.hidden=false; details.open=true; }
      setTimeout(() => {
        const goal= tab.dataset.workerTab==='history' ? $('staff-issues') || details
                         : $('wp53') || details;
        scroll(goal);
      },45);
    });

    // Existing admin actions already have dedicated controllers; fallback only
    // when their target remains hidden after the normal click has completed.
    const adminRoutes={
      'admin-command-tab':['command','admin-command-workspace'],
      'admin-map-tab':['map','admin-map-workspace'],
      'admin-control-tab':['control','admin-control-workspace'],
      'admin-settings-tab':['settings','admin-settings-workspace'],
      'admin-employees-tab':['employees','admin-employees-workspace'],
      'admin-analytics-tab':['analytics','admin-analytics-workspace'],
      'dispatch-tab':['dispatch','dispatch-workspace'],
      'directory-approval-tab':['review','directory-review-workspace'],
      'staff-add-tab':['create','admin-onboard-workspace'],
    };
    nav.addEventListener('click', event => {
      if (!admin() || !(event.target instanceof Element)) return;
      const link=event.target.closest('button.sidebar-tab');
      const route=link && adminRoutes[link.id];
      if (!route) return;
      setTimeout(() => {
        if (!admin()) return;
        const pane=$(route[1]);
        if (pane?.classList.contains('hidden') &&
            typeof window.binoDirectoryMode === 'function') {
          window.binoDirectoryMode(route[0]);
        }
        if (pane && !pane.classList.contains('hidden')) scroll(pane);
      }, 30);
    });
  }
  if (document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',initStaff,{once:true});
  else initStaff();
})();

;
/* === staff-reset-v21.js === */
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

;
/* === v39-admin.js === */
/* BINO SIGNAL v38 admin analytics. Data is obtained from admin-only API, no contact/PII. */
'use strict';
(() => {
    const $=id=>document.getElementById(id);
    const nav=$('admin-analytics-tab');if(!nav)return;
    const tr=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    const box=$('admin-analytics-workspace');
    const caption={NEW:'Yangi',REVIEWING:'Ko‘rib chiqilmoqda',FORWARDED:'Biriktirilgan',IN_PROGRESS:'Jarayonda',PENDING_REVIEW:'Tekshiruvda',RESOLVED:'Hal qilindi',REJECTED:'Rad etildi'};
    const cats={roads:'Yo‘llar',lights:'Yoritish',waste:'Chiqindi',pipes:'Ko‘cha quvurlari',parks:'Obodonlashtirish',traffic:'Yo‘l belgilari',cold_water:'Sovuq suv',hot_water:'Issiq suv',electricity:'Elektr',internet:'Internet',heating:'Isitish',lift:'Lift',building:'Bino',other:'Boshqa'};
    function el(tag,className,text){let n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=String(text);return n;}
    function meter(host, label, count, max){
        const row=el('div','v39-meter-row');const head=el('div','v39-meter-head');head.append(el('span','',label),el('strong','',count));
        const track=el('div','v39-meter-track');const fill=el('i');fill.style.width=`${max?Math.round(100*count/max):0}%`;track.append(fill);
        row.append(head,track);host.append(row);
    }
    async function refresh(){
        if(S.staff?.role!=='admin'||box.classList.contains('hidden'))return;
        const btn=$('v39-analytics-refresh');btn.disabled=true;
        try{
            const days=Number($('v39-analytics-days').value);
            const data=await req(`/staff/admin/analytics?days=${days}`,{staff:true});
            const cards=[['📋',tr('Jami','Всего'),data.total],['🟡',tr('Ochiq','Открыто'),data.open],['🟢',tr('Hal qilindi','Решено'),data.resolved],['🔴',tr('Rad etildi','Отклонено'),data.rejected],['⏳',tr('O‘rtacha yakun vaqti','Среднее время'),data.mean_resolution_hours===null?'—':`${data.mean_resolution_hours} soat`]];
            const metrics=$('v39-analytics-metrics');metrics.replaceChildren();
            for(const [icon,label,value] of cards){const card=el('div','v39-analytic-stat');card.append(el('small','',icon+' '+label),el('strong','',value));metrics.append(card);}
            const trend=$('v39-trend');trend.replaceChildren();
            const max=Math.max(1,...data.series.map(d=>Math.max(d.created,d.closed)));
            for(const day of data.series){const col=el('div','v39-trend-day');const bars=el('div','v39-trend-bars');
                const received=el('i','v39-bar-created');received.style.height=`${Math.max(1,100*day.created/max)}%`;
                const finished=el('i','v39-bar-closed');finished.style.height=`${Math.max(1,100*day.closed/max)}%`;
                bars.append(received,finished);col.append(bars);col.title=`${day.date}: +${day.created}, ✓ ${day.closed}`;
                col.setAttribute('aria-label',col.title);trend.append(col);}
            const statuses=$('v39-statuses');statuses.replaceChildren();
            for(const [key,count] of Object.entries(data.status))meter(statuses,caption[key]||key,count,Math.max(1,data.total));
            const categories=$('v39-categories');categories.replaceChildren();
            for(const row of data.categories)meter(categories,cats[row.id]||row.id,row.count,Math.max(1,data.total));
            if(!data.categories.length)categories.append(el('p','v39-empty','Hali ma’lumot yo‘q'));
            const workers=$('v39-workers');workers.replaceChildren();
            for(const item of data.workers){const row=el('div','v39-worker-line');const person=el('div');
                person.append(el('strong','',item.name),el('small','',item.active?'🟢 Faol':'🗄️ Arxiv'));
                row.append(person,el('span','',`📋 ${item.assigned} · ✅ ${item.resolved} · 🟡 ${item.in_progress}`));workers.append(row);}
            if(!data.workers.length)workers.append(el('p','v39-empty','Xodimlar yo‘q'));
            $('v39-method').textContent=data.metric_note+(data.sample_limited?' (Barcha murojaatlar kiritilmagan: 25 000 limit)':'');
        }catch(e){$('v39-analytics-metrics').textContent=e.message||'Statistika yuklanmadi';}
        finally{btn.disabled=false;}
    }
    nav.addEventListener('click',()=>{if(S.staff?.role!=='admin')return;window.binoDirectoryMode('analytics');if(!$('v86-shell'))refresh();});
    $('v39-analytics-refresh').addEventListener('click',refresh);
    $('v39-analytics-days').addEventListener('change',refresh);
    const original=window.binoDirectoryReady;
    window.binoDirectoryReady=function(role){original?.(role);nav.classList.toggle('hidden',role!=='admin');};
})();

;
/* === admin-command-v41.js === */
/* BINO SIGNAL v41 · GOLD COMMAND CENTER (admin-only UI; server enforces roles). */
'use strict';
(() => {
    const E = id => document.getElementById(id);
    const lang = (uz, ru) => document.documentElement.lang === 'ru' ? ru : uz;
    const isAdmin = () => typeof S !== 'undefined' && S.staff?.role === 'admin';
    const statusLabels = {
        NEW:['Yangi','Новое'], REVIEWING:['Ko‘rib chiqilmoqda','Рассматривается'],
        FORWARDED:['Biriktirilgan','Назначено'],IN_PROGRESS:['Jarayonda','В работе'],
        PENDING_REVIEW:['Tekshiruvda','На проверке'],RESOLVED:['Hal qilindi','Решено'],
        REJECTED:['Rad etildi','Отклонено']
    };
    const status = name => lang(...(statusLabels[name] || [name, name]));
    const textEl = (tag, className, text) => {const n=document.createElement(tag); if(className)n.className=className; n.textContent=String(text ?? '');return n;};
    const button = (className, title, handler) => {const b=textEl('button',className,title);b.type='button';b.addEventListener('click',handler);return b;};
    const isClosed = status => ['RESOLVED','REJECTED'].includes(status);
    const ageHours = timestamp => timestamp ? Math.max(0, Math.floor((Date.now() - Date.parse(timestamp)) / 3600000)) : 0;
    const prettyAge = time => {const hours=ageHours(time);return hours<24?`${hours} ${lang('soat','час')}`:`${Math.floor(hours/24)} ${lang('kun','дн.')}`;};
    const locationLabel = issue => window.BinoIssueLocation.label(issue);
    const time = date => date ? new Date(date).toLocaleString(document.documentElement.lang === 'ru' ? 'ru-RU' : 'uz-UZ',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : '—';
    const safeWarning = () => {try{const v=Number(localStorage.getItem('bino_admin_warning_v41'));return [12,24,48,72,168].includes(v)?v:48;}catch{return 48;}};
    const saveWarning = number => {try{localStorage.setItem('bino_admin_warning_v41',String(number));}catch{}};
    let dashboard=null, mapData=null, selected=null, leaflet=null, markerLayer=null, markers=new Map(), mapPage=1, fetchId=0;
    let mapLoader=null, mapFetchBusy=false, pendingMapLoad=false, assignedBusy=false;
    const activeView = id => !E(id).classList.contains('hidden');
    const goto = name => {
        if(!isAdmin())return;
        if(name==='tasks'){
            window.binoDirectoryMode('tasks');
            document.querySelector('[data-worker-tab="current"]')?.click();
        } else if(name==='brigades') {
            window.binoDirectoryMode('dispatch');
            document.getElementById('brigade-zone')?.scrollIntoView({block:'start',behavior:'smooth'});
        } else if(name==='review'){
            E('directory-approval-tab').click();
        } else if(name==='archive'){
            E('admin-archived-tab').click();
        } else if(['analytics','employees','dispatch'].includes(name)){
            E(({analytics:'admin-analytics-tab',employees:'admin-employees-tab',dispatch:'dispatch-tab'})[name]).click();
        } else {
            window.binoDirectoryMode(name);
            if(name==='command')loadDashboard();
            if(name==='control')loadDashboard();
            if(name==='map')loadMap();
            if(name==='settings')loadSettings();
        }
    };
    const queue = E('admin-queue');
    const rows = E('queue-rows');
    const more = E('queue-next');
    let queueRequest;
    queue.addEventListener('close', () => {
        queueRequest?.abort();
        rows.replaceChildren();
    });
    E('staff-logout').addEventListener('click', () => queue.close());

    async function showQueue(kind, label, page = 1) {
        if (!isAdmin()) return;
        if (kind === 'citizens') return E('admin-citizens-tab').click();
        if (kind === 'workers') return E('admin-employees-tab').click();
        queueRequest?.abort();
        const request = queueRequest = new AbortController();
        E('queue-title').textContent = label;
        if (page === 1) {
            rows.replaceChildren();
            queue.showModal();
        }
        more.hidden = true;
        const note = textEl('p', '', lang('Yuklanmoqda…','Загрузка…'));
        rows.append(note);
        try {
            const params = new URLSearchParams({kind, page, warning_hours:safeWarning()});
            const data = await req('/staff/admin/queue?' + params, {staff:true, signal:request.signal});
            if (request.signal.aborted || !isAdmin()) return;
            note.remove();
            for (const item of data.items) rows.append(issueEntry(item));
            if (!rows.childElementCount) rows.textContent = lang('Murojaatlar yo‘q','Нет обращений');
            more.hidden = !data.has_more;
            more.onclick = () => showQueue(kind, label, page+1);
        } catch (error) {
            if (!request.signal.aborted) note.textContent = error.message;
        }
    }

    async function openIssue(id) {
        const token = S.token;
        try {
            const [item] = await req('/staff/issues?issue_id='+Number(id), {staff:true});
            if (!isAdmin() || token !== S.token) return;
            if (!item) throw Error(lang('Murojaat topilmadi','Обращение не найдено'));
            queue.close();
            S.staffIssues = [item, ...S.staffIssues.filter(row => row.id !== item.id)];
            E('staff-search').value = item.code;
            E('staff-priority-filter').value = 'all';
            goto('tasks');
            selectStaffIssue(item.id);
            E('staff-detail').scrollIntoView({block:'start'});
        } catch (error) { toast(error.message); }
    }

    const metrics = (container, values) => {
        container.replaceChildren();
        for(const [icon,label,num,tone,kind] of values){
            const card = kind ? button('bs41-metric', '', () => showQueue(kind,label)) : textEl('div','bs41-metric');
            if(tone)card.dataset.tone=tone;
            card.append(textEl('span','bs41-metric-icon',icon),textEl('strong','',num),textEl('small','',label));
            container.append(card);
        }
    };
    function issueEntry(issue, includeAge=false){
        const row=button('bs41-entry','',()=>openIssue(issue.id));
        const copy=textEl('div','bs41-entry-copy');
        const main=textEl('strong','',issue.title || issue.code);
        const sub=textEl('small','',`${issue.address ? locationLabel(issue) : issue.code} · ${includeAge?prettyAge(issue.created_at):time(issue.created_at)}`);
        copy.append(main,sub);
        const badge=textEl('span','bs41-status',status(issue.status));badge.dataset.status=issue.status;
        row.append(copy,badge);
        return row;
    }
    function fillFeed(container, items, emptyText, aged=false){
        container.replaceChildren();
        if(!items.length){container.append(textEl('p','bs41-empty',emptyText));return;}
        for(const issue of items)container.append(issueEntry(issue,aged));
    }
    async function loadDashboard(){
        if(!isAdmin() || (!activeView('admin-command-workspace') && !activeView('admin-control-workspace')))return;
        const hours=safeWarning();
        E('bs41-warning-hours').value=String(hours);
        try{
            const token = S.token;
            const data=await req(`/staff/admin/command-center?warning_hours=${hours}`,{staff:true});
            if (token !== S.token || !isAdmin()) return;
            dashboard=data;
            const m=data.metrics;
            metrics(E('bs41-home-metrics'),[
                ['◎',lang('Bugun tushgan','За сегодня'),m.today,null,'today'],
                ['⌁',lang('Biriktirilmagan','Без исполнителя'),m.unassigned,null,'unassigned'],
                ['↗',lang('Jarayonda','В работе'),m.in_progress,'progress','in_progress'],
                ['!',lang('Muddati o‘tgan','Просрочено'),m.overdue,'attention','overdue']
            ]);
            metrics(E('bs41-more-metrics'),[
                ['◈',lang('Jami murojaatlar','Всего обращений'),m.total,null,'total'],
                ['◎',lang('Ochiq','Открыто'),m.open,null,'open'],
                ['✓',lang('Hal qilingan','Решено'),m.resolved,'resolved','resolved'],
                ['✕',lang('Rad etilgan','Отклонено'),m.rejected,'rejected','rejected'],
                ['♛',lang('Faol xodimlar','Сотрудники'),m.workers,null,'workers'],
                ['♙',lang('Fuqarolar','Граждане'),m.citizens,null,'citizens'],
                ['+',lang('Bugun ro‘yxatdan o‘tganlar','Новые граждане за сегодня'),m.joined_today],
                ['★',lang('O‘rtacha baho','Средняя оценка'),m.rating ?? '—',null,'rated']
            ]);
            fillFeed(E('bs41-home-aging'),data.aging_items,lang('Hozircha kechikish belgisi yo‘q.','Нет обращений, требующих внимания.'),true);
            fillFeed(E('bs41-home-recent'),data.recent_items,lang('Murojaatlar yo‘q.','Обращений пока нет.'));
            metrics(E('bs41-control-metrics'),[
                ['!',lang(`${hours} soatdan oshgan`,`Старше ${hours} ч`),m.aging,'attention'],
                ['⌁',lang('Biriktirilmagan','Без исполнителя'),m.unassigned],
                ['↑',lang('10+ tasdiqli','10+ подтверждений'),m.high_priority,'attention'],
                ['◷',lang('Bugun tushgan','За сегодня'),m.today],
                ['☑',lang('Profil tekshiruvlari','Проверка профилей'),m.profile_reviews]
            ]);
            fillFeed(E('bs41-control-list'),data.aging_items,lang('Ushbu mezon bo‘yicha murojaat yo‘q.','По этому условию обращений нет.'),true);
            E('bs41-home-note').textContent=lang(`Yangilangan: ${time(data.generated_at)}. Ogohlantirish — murojaat ${hours} soatdan oshgan, bu rasmiy ijro muddati emas.`,`Обновлено: ${time(data.generated_at)}. Сигнал — с момента подачи прошло ${hours} ч; это не официальный срок.`);
        }catch(error){
            for(const id of ['bs41-home-metrics','bs41-more-metrics','bs41-control-metrics']) E(id).textContent=error.message;
        }
    }
    function loadSettings(){E('bs41-settings-warning').value=String(safeWarning());}
    function urlWithFilter(){
        const params=new URLSearchParams({status:E('bs41-map-status').value,category:E('bs41-map-category').value,search:E('bs41-map-search').value.trim(),page:String(mapPage),per_page:'250'});
        return '/staff/admin/city-map?'+params;
    }
    function leafletLib(){
        if(window.L)return Promise.resolve(true);
        if(mapLoader)return mapLoader;
        mapLoader=new Promise(resolve=>{
            const link=document.createElement('link');link.rel='stylesheet';link.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
            link.integrity='sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';link.crossOrigin='anonymous';document.head.append(link);
            const script=document.createElement('script');script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';script.crossOrigin='anonymous';
            const timer=setTimeout(()=>{mapLoader=null;resolve(false);},10000);script.onload=()=>{clearTimeout(timer);resolve(Boolean(window.L));};script.onerror=()=>{clearTimeout(timer);mapLoader=null;resolve(false);};document.head.append(script);
        });return mapLoader;
    }
    async function makeMap(){
        if(leaflet)return;
        const loaded=await leafletLib();
        if(!loaded){E('bs41-map-help').textContent=lang('Xarita kutubxonasi yuklanmadi. Ro‘yxatdan foydalanishingiz mumkin.','Карта не загрузилась. Используйте список.');return;}
        if(!activeView('admin-map-workspace'))return;
        leaflet=L.map('bs41-city-map',{center:[41.5716,64.2053],zoom:13,preferCanvas:true,scrollWheelZoom:false});
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(leaflet);
        markerLayer=L.layerGroup().addTo(leaflet);
        setTimeout(()=>leaflet?.invalidateSize(),100);
    }
    const colors={RESOLVED:'#39c58f',REJECTED:'#f47d85',IN_PROGRESS:'#e99a6e',PENDING_REVIEW:'#b58bfa',FORWARDED:'#eaba72',REVIEWING:'#84b0f7',NEW:'#68a2ea'};
    function shownItems(){
        return mapData?.items || [];
    }
    function renderMapItems(){
        const items=shownItems();
        const list=E('bs41-map-list');list.replaceChildren();
        if(markerLayer)markerLayer.clearLayers();markers.clear();
        if(!items.length)list.append(textEl('p','bs41-empty',lang('Murojaat topilmadi. Filtrlarni o‘zgartiring.','Обращения не найдены. Измените фильтры.')));
        const bounds=[];
        for(const issue of items){
            const row=button('bs41-map-row'+(selected?.id===issue.id?' is-selected':''),'',()=>pickIssue(issue));
            const badge=textEl('i','bs41-map-dot');badge.style.background=colors[issue.status]||'#cfb879';
            const copy=textEl('span','bs41-map-row-text');copy.append(textEl('b','',issue.title),textEl('small','',`${locationLabel(issue)} · ${issue.has_location?'📍 Xaritada':'⚠ Koordinatasi yo‘q'}`));
            if(!issue.has_location){badge.style.background='#79889b';row.title=lang('Joylashuv nuqtasi yo‘q','Точка на карте отсутствует');}
            row.append(badge,copy);list.append(row);
            if(leaflet && issue.has_location && Number.isFinite(issue.lat) && Number.isFinite(issue.lng)){
                const marker=L.circleMarker([issue.lat,issue.lng],{radius:8,color:'#061713',weight:2,fillColor:colors[issue.status]||'#e2c278',fillOpacity:.92});
                const tooltip=textEl('span','',`${locationLabel(issue)}: ${issue.title}`);marker.bindTooltip(tooltip);
                marker.on('click',()=>pickIssue(issue));marker.addTo(markerLayer);markers.set(issue.id,marker);
                bounds.push([issue.lat,issue.lng]);
            }
        }
        if(leaflet){
            leaflet.invalidateSize();
            if(bounds.length>0 && !selected)leaflet.fitBounds(bounds,{padding:[22,22],maxZoom:15});
            else if (!bounds.length && !selected)leaflet.setView([41.5716,64.2053],13);
        }
    }
    async function pickIssue(issue){
        selected=issue;
        renderMapItems();
        markers.get(issue.id)?.openTooltip();
        if(leaflet && markers.has(issue.id))leaflet.panTo([issue.lat,issue.lng],{animate:true});
        const host=E('bs41-selected');host.replaceChildren();
        host.append(textEl('span','bs41-eyebrow',locationLabel(issue)),textEl('h3','',issue.title),textEl('p','',`📍 ${issue.address||lang('Manzil yozilmagan','Адрес не указан')}`));
        if(!issue.has_location)host.append(textEl('p','bs72-location-warning',lang('⚠ Koordinata yo‘q yoki pilot hududidan tashqarida. Xaritada taxminiy nuqta qo‘yilmadi.','⚠ Нет координат или они вне пилотной зоны. Приблизительная точка не создана.')));
        const info=textEl('div','bs41-detail-info');
        const state=textEl('span','bs41-status',status(issue.status));state.dataset.status=issue.status;
        info.append(state,textEl('span','',`👥 ${issue.votes}`),textEl('span','',`◷ ${time(issue.created_at)}`));
        host.append(info);
        // The map cannot infer a correct building from a code. Offer an explicit audited fix.
        const correct=button('bs41-button',lang('📍 Noto‘g‘ri manzilni tuzatish','📍 Исправить местоположение'),()=>{
            if(host.querySelector('.bs72-map-edit'))return;
            const form=document.createElement('form');form.className='bs72-map-edit';
            const guide=textEl('p','',lang('1. Xaritadan joyni bosing. 2. To‘g‘ri manzilni yozing. 3. Sababini kiriting. 4. Tasdiqlang.','1. Выберите место на карте. 2. Введите адрес. 3. Укажите причину. 4. Подтвердите.'));
            form.append(guide);
            const latInput=document.createElement('input');latInput.type='number';latInput.step='any';latInput.required=true;latInput.min='41.535';latInput.max='41.625';latInput.placeholder='Latitude';latInput.value=issue.has_location?String(issue.lat):'';
            const lngInput=document.createElement('input');lngInput.type='number';lngInput.step='any';lngInput.required=true;lngInput.min='64.145';lngInput.max='64.270';lngInput.placeholder='Longitude';lngInput.value=issue.has_location?String(issue.lng):'';
            const address=document.createElement('input');address.required=true;address.minLength=3;address.maxLength=260;address.value=issue.address||'';address.placeholder=lang('Masalan: 3-mikrorayon, 5-uy','Например: 3-микрорайон, дом 5');
            const reason=document.createElement('textarea');reason.required=true;reason.minLength=10;reason.maxLength=300;reason.rows=2;reason.placeholder=lang('Nega manzil o‘zgartirilyapti? (10+ belgi)','Причина изменения (10+ символов)');
            const field=(name,control)=>{const label=document.createElement('label');label.textContent=name;label.append(control);form.append(label);};
            const pair=document.createElement('div');pair.className='bs72-coord-pair';pair.append(latInput,lngInput);form.append(pair);
            field(lang('Manzil','Адрес'),address);field(lang('Sabab','Причина'),reason);
            const pick=button('bs41-button',lang('✥ Xaritadan nuqta tanlash','✥ Выбрать на карте'),()=>{
                if(!leaflet){toast(lang('Xarita yuklanmagan','Карта не загружена'));return;}
                const message=textEl('p','bs72-pick-status',lang('Xaritada kerakli nuqtani bir marta bosing.','Кликните на нужную точку карты.'));
                form.querySelector('.bs72-pick-status')?.remove();form.append(message);
                leaflet.once('click',ev=>{if(!form.isConnected)return;latInput.value=ev.latlng.lat.toFixed(6);lngInput.value=ev.latlng.lng.toFixed(6);message.textContent=lang('✅ Nuqta tanlandi. Endi manzil va sababni tasdiqlang.','✅ Точка выбрана. Подтвердите адрес и причину.');});
            });form.append(pick);
            const save=button('bs41-button bs41-primary',lang('Tasdiqlab saqlash','Подтвердить и сохранить'),()=>{form.requestSubmit();});form.append(save);
            const cancel=button('bs41-button',lang('Bekor qilish','Отмена'),()=>form.remove());form.append(cancel);
            const report=textEl('p','bs72-pick-status','');form.append(report);
            form.addEventListener('submit',async event=>{
                event.preventDefault();if(!form.reportValidity())return;
                const lat=Number(latInput.value),lng=Number(lngInput.value);
                if(!Number.isFinite(lat)||!Number.isFinite(lng))return;
                const confirmed=confirm(lang(`${locationLabel(issue)} uchun manzil va koordinatalarni o‘zgartirishni tasdiqlaysizmi?`,`Изменить адрес и координаты для ${locationLabel(issue)}?`));
                if(!confirmed)return;
                save.disabled=true;report.textContent=lang('Saqlanmoqda…','Сохранение…');
                try{
                    await req(`/staff/admin/city-map/${issue.id}/location`,{staff:true,method:'POST',body:JSON.stringify({lat,lng,address:address.value.trim(),reason:reason.value.trim()})});
                    toast(lang('✅ Manzil yangilandi','✅ Адрес обновлён'));selected=null;await loadMap();
                }catch(error){report.textContent=error.message;save.disabled=false;}
            });
            host.append(form);address.focus();
        });
        host.append(correct);
        const assign=textEl('div','bs41-assign');host.append(assign);
        if(isClosed(issue.status)){assign.append(textEl('p','bs41-empty',lang('Yakunlangan murojaat.','Завершённое обращение.')));return;}
        assign.append(textEl('p','',lang('Mos ijrochini tekshirish…','Подбор исполнителя…')));
        try{
            const result=await req(`/staff/admin/city-map/${issue.id}/candidates`,{staff:true});
            if(selected?.id!==issue.id)return;
            assign.replaceChildren();
            if(!result.assignable){assign.append(textEl('p','bs41-empty',lang('Murojaat allaqachon biriktirilgan yoki jarayonda.','Обращение уже назначено или в работе.')));return;}
            if(!result.workers.length){assign.append(textEl('p','bs41-empty',lang('Mos bo‘sh xodim topilmadi. Taqsimlash markazini tekshiring.','Нет подходящего свободного сотрудника.')));}
            else{
                const select=document.createElement('select');select.id='bs41-assign-worker';
                select.append(new Option(lang('Ijrochini tanlang','Выберите исполнителя'),''));
                result.workers.forEach(w=>select.append(new Option(`${w.name} · ${w.open_tasks}/${w.capacity}`,String(w.id))));
                const submit=button('bs41-button bs41-primary',lang('Biriktirish →','Назначить →'),async()=>{
                    const workerId=Number(select.value);if(!workerId || assignedBusy)return;
                    const name=select.selectedOptions[0].textContent;
                    if(!confirm(lang(`${locationLabel(issue)} murojaatini ${name}ga biriktirasizmi?`,`Назначить ${locationLabel(issue)} сотруднику ${name}?`)))return;
                    assignedBusy=true;submit.disabled=true;
                    try{await req('/staff/dispatch/assign',{method:'POST',staff:true,body:JSON.stringify({issue_id:issue.id,worker_id:workerId})});
                        toast(lang('✅ Vazifa biriktirildi','✅ Задача назначена'));await loadMap();loadPanel();
                    }catch(error){toast(error.message);submit.disabled=false;}
                    finally{assignedBusy=false;}
                });
                assign.append(select,submit);
            }
            assign.append(button('bs41-button',lang('📍 Taqsimlash markazi','📍 Центр распределения'),()=>goto('dispatch')));
        }catch(error){if(selected?.id===issue.id)assign.textContent=error.message;}
    }
    async function loadMap(){
        if(!isAdmin() || !activeView('admin-map-workspace'))return;
        if(mapFetchBusy){pendingMapLoad=true;return;}
        mapFetchBusy=true;const id=++fetchId;
        E('bs41-map-list').textContent=lang('Yuklanmoqda…','Загрузка…');
        try{
            const result=await req(urlWithFilter(),{staff:true});
            if(id!==fetchId)return;
            mapData=result;selected=null;E('bs41-selected').textContent=lang('Xarita yoki ro‘yxatdan murojaatni tanlang.','Выберите обращение на карте или в списке.');
            const pages=Math.max(1,Math.ceil(result.total/result.per_page));
            E('bs41-map-page').textContent=String(result.page);E('bs41-map-pages').textContent=`${result.page} / ${pages}`;
            E('bs41-map-count').textContent=lang(`${result.total} murojaat · ${result.located} xaritada · ${result.without_location} manzil nuqtasisiz`,`${result.total} обращений · ${result.located} на карте · ${result.without_location} без точных координат`);
            E('bs41-map-help').textContent=lang('Xaritada ushbu sahifadagi mavjud koordinatalar. Pilot hududi taxminiy; rasmiy chegara emas.','На карте точки текущей страницы. Пилотная зона приблизительная.');
            E('bs41-map-prev').disabled=mapPage<=1;E('bs41-map-next').disabled=!result.has_next;
            renderMapItems();
            await makeMap();
            if(id===fetchId)renderMapItems();
        }catch(error){E('bs41-map-list').textContent=error.message;}
        finally{mapFetchBusy=false;if(pendingMapLoad){pendingMapLoad=false;loadMap();}}
    }
    function exportReport(){
        if(!isAdmin())return;
        E('export-btn')?.click();
    }
    // Menu is installed once and remains hidden for workers.
    const menu={ 'admin-command-tab':'command','admin-map-tab':'map','admin-control-tab':'control','admin-settings-tab':'settings' };
    for(const [id,destination] of Object.entries(menu))E(id)?.addEventListener('click',()=>goto(destination));
    E('admin-brigades-tab')?.addEventListener('click',()=>goto('brigades'));
    document.addEventListener('click',event=>{
        const target=event.target.closest('[data-bs41-go]');if(target && isAdmin())goto(target.dataset.bs41Go);
    });
    for(const id of ['bs41-home-refresh','bs41-control-refresh'])E(id).addEventListener('click',loadDashboard);
    E('bs41-warning-hours').addEventListener('change',event=>{
        saveWarning(Number(event.target.value));loadDashboard();
    });
    E('bs41-settings-save').addEventListener('click',()=>{
        saveWarning(Number(E('bs41-settings-warning').value));
        E('bs41-settings-feedback').textContent=lang('✅ Saqlandi','✅ Сохранено');
    });
    E('bs41-settings-export').addEventListener('click',exportReport);
    E('bs41-map-refresh').addEventListener('click',loadMap);
    for(const id of ['bs41-map-status','bs41-map-category'])E(id).addEventListener('change',()=>{mapPage=1;loadMap();});
    let searchTimer;E('bs41-map-search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{mapPage=1;loadMap();},320);});
    E('bs41-map-prev').addEventListener('click',()=>{if(mapPage>1){mapPage--;loadMap();}});
    E('bs41-map-next').addEventListener('click',()=>{if(mapData?.has_next){mapPage++;loadMap();}});
    const categories={roads:'🛣️ Yo‘llar',lights:'💡 Yoritish',waste:'🗑️ Chiqindi',pipes:'💧 Quvurlar',parks:'🌳 Obodonlashtirish',traffic:'🚦 Belgilar',cold_water:'🚰 Sovuq suv',hot_water:'♨️ Issiq suv',electricity:'⚡ Elektr',internet:'🌐 Internet',heating:'🔥 Isitish',lift:'🛗 Lift',building:'🏢 Bino',other:'➕ Boshqa'};
    for(const [value,label] of Object.entries(categories))E('bs41-map-category').append(new Option(label,value));
    const translatable = {
        'admin-command-tab':['Bosh sahifa','Главная'],
        'admin-map-tab':['Shahar xaritasi','Карта города'],
        'admin-control-tab':['Nazorat va kechikish','Контроль сроков'],
        'admin-brigades-tab':['Brigadalar','Бригады'],
        'admin-settings-tab':['Sozlamalar','Настройки']
    };
    window.binoAdminCenterOnLang=()=>{
        for(const [id,values] of Object.entries(translatable)){
            const target=E(id)?.querySelector('span');if(target)target.textContent=lang(...values);
        }
        const headings={
            'bs41-home-title':['Bugungi holat','Обзор'],
            'bs41-map-title':['🗺️ Shahar muammolari xaritasi','🗺️ Карта городских проблем'],
            'bs41-control-title':['⏰ Nazorat markazi','⏰ Центр контроля'],
            'bs41-settings-title':['⚙️ Administrator sozlamalari','⚙️ Настройки администратора']
        };
        for(const [id,values] of Object.entries(headings))E(id).textContent=lang(...values);
        const currentlyActive=['admin-command-workspace','admin-control-workspace'].some(activeView);
        if(currentlyActive && dashboard)loadDashboard();
        if(activeView('admin-map-workspace')&&mapData)renderMapItems();
    };
    window.setInterval(()=>{if(isAdmin() && (activeView('admin-command-workspace')||activeView('admin-control-workspace')))loadDashboard();},60000);
    window.binoAdminCenterStart=()=>{
        if(!isAdmin())return;
        window.binoAdminCenterOnLang();
        goto('command');
        window.bino57OpsRefresh?.();
    };
})();

;
/* === pwa-register-v28.js === */
/* Public offline resources only. Notification permission requires an explicit user action. */
if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', {scope:'/', updateViaCache:'none'})
        .catch(() => console.warn('Offline support is unavailable in this browser.'));
}

;
/* === staff-map-v41.js === */
/* v41 — Lazy map for administrators and staff; only currently authorized tasks.
   Reuses staff.js's S.staffIssues; never fetches private data anonymously. */
'use strict';
(() => {
    const box=document.getElementById('staff-v41-map-wrap');
    const host=document.getElementById('staff-v41-map');
    const counter=document.getElementById('staff-v41-counter');
    if(!box||!host)return;
    const center=[41.5716,64.2053];
    const pilot=[[41.535,64.145],[41.625,64.270]];
    const tr=(uz,ru)=>document.documentElement.lang==='ru'?ru:uz;
    let staffMap=null, pins=new Map(), firstFit=true, loading=null;
    function pilotContains(lat,lng){return Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=pilot[0][0]&&lat<=pilot[1][0]&&lng>=pilot[0][1]&&lng<=pilot[1][1];}
    function statusColor(state){return state==='RESOLVED'?'#8fc2d3':state==='REJECTED'?'#d86c78':['IN_PROGRESS','REVIEWING','PENDING_REVIEW','FORWARDED'].includes(state)?'#ec9583':'#7d9fcb';}
    function ensureLeaflet(){
        if(window.L)return Promise.resolve(true);
        if(loading)return loading;
        loading=new Promise(resolve=>{
            const script=document.createElement('script');
            script.src='https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
            script.async=true;
            const done=()=>{clearTimeout(timer);resolve(!!window.L)};
            const timer=setTimeout(done,9000);
            script.onload=done;script.onerror=done;
            document.head.append(script);
        });
        return loading;
    }
    async function draw(){
        if(!box.open||!S.staff||document.getElementById('workspace').classList.contains('hidden'))return;
        if(!window.L){
            host.textContent=tr('Xarita kutubxonasi yuklanmoqda…','Загрузка библиотеки карты…');
            const ok=await ensureLeaflet();
            if(!ok){host.textContent=tr('Xarita ochilmadi. Internetni tekshiring va bo‘limni qayta oching.','Карта не открылась. Проверьте интернет и откройте раздел снова.');loading=null;return;}
        }
        if(!box.open)return;
        if(!staffMap){
            host.textContent='';
            staffMap=L.map(host,{scrollWheelZoom:false,minZoom:12,maxBounds:L.latLngBounds(pilot).pad(.14)}).setView(center,13);
            L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
                maxZoom:19,attribution:'© OpenStreetMap contributors'
            }).addTo(staffMap);
        }
        pins.forEach(marker=>marker.remove());pins.clear();
        const valid=[];
        for(const issue of S.staffIssues){
            if(issue.lat==null||issue.lng==null)continue;
            const lat=Number(issue.lat),lng=Number(issue.lng);
            if(!pilotContains(lat,lng))continue;
            const marker=L.circleMarker([lat,lng],{radius:issue.id===S.selectedIssue?11:8,
                fillColor:statusColor(issue.status),fillOpacity:.92,color:issue.priority==='HIGH'?'#ffd0c2':'#1a2432',weight:3}).addTo(staffMap);
            const content=document.createElement('div');content.className='bino-v41-popup';
            const name=document.createElement('strong');name.textContent=issue.title;
            const address=document.createElement('p');address.textContent=window.BinoIssueLocation.label(issue);
            const action=document.createElement('button');action.className='btn btn-gold';action.type='button';action.textContent=tr('📋 Vazifani ochish','📋 Открыть задачу');
            action.addEventListener('click',()=>{
                selectStaffIssue(issue.id);
                document.getElementById('staff-detail')?.scrollIntoView({behavior:'smooth',block:'start'});
            });
            content.append(name,address,action);marker.bindPopup(content);
            marker.on('click',()=>selectStaffIssue(issue.id));
            pins.set(issue.id,marker);valid.push(marker);
        }
        counter.textContent=tr(valid.length+' ta nuqta / '+S.staffIssues.length+' ta vazifa', valid.length+' точек из '+S.staffIssues.length+' задач');
        if(firstFit){
            firstFit=false;
            if(valid.length>1)staffMap.fitBounds(L.latLngBounds(valid.map(x=>x.getLatLng())).pad(.15),{maxZoom:15});
            else if(valid.length===1)staffMap.setView(valid[0].getLatLng(),15);
        }
        requestAnimationFrame(()=>staffMap.invalidateSize({pan:false}));
    }
    box.addEventListener('toggle', () => {
        if (!box.open) return;
        draw();
        [150, 450, 900].forEach(delay => {
            setTimeout(() => {
                if (box.open && staffMap) {
                    staffMap.invalidateSize({pan:false});
                }
            }, delay);
        });
    });
    new MutationObserver(()=>{if(box.open)draw();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    window.binoStaffMapRefresh=()=>{if(box.open)draw();};
    window.binoStaffMapSelect=id=>{
        if(!box.open||!staffMap)return;
        pins.forEach((marker,key)=>marker.setRadius(Number(id)===Number(key)?11:8));
    };
})();

;
/* === bsa-motion.js === */
/* =============================================================================
   BINO SIGNAL — MOTION RUNTIME (bsa)
   -----------------------------------------------------------------------------
   Pure enhancement: no data, no network, no storage. It only adds classes that
   the stylesheet animates, and it removes them afterwards so the DOM stays
   clean. If it fails to load (or the user prefers reduced motion) the interface
   behaves exactly as before.
   ========================================================================== */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduceMotion.matches) return; // keep the UI completely still

  root.classList.add('bsa-js');

  /* ------------------------------------------------------------ helpers */
  const raf = window.requestAnimationFrame.bind(window);
  const isVisible = (el) => !el.classList.contains('hidden') &&
    el.getAttribute('aria-hidden') !== 'true' &&
    el.offsetParent !== null;

  /* ------------------------------------------- 1. page / view change entry */
  const VIEW_SELECTOR = '.page, #workspace > section, .staff-content > section, .bs41-view';

  function playEntry(el) {
    if (!el || el.dataset.bsaBusy === '1') return;
    el.dataset.bsaBusy = '1';
    el.classList.remove('bsa-enter');
    // restart the animation even on rapid switching
    void el.offsetWidth;
    el.classList.add('bsa-enter');
    el.addEventListener('animationend', () => {
      el.classList.remove('bsa-enter');
      delete el.dataset.bsaBusy;
    }, { once: true });
  }

  // Only a hidden -> visible transition should animate. Watching the class
  // attribute alone is not enough: adding our own `.bsa-enter` class also
  // mutates it, which used to restart the animation forever.
  const lastVisible = new WeakMap();

  const viewObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (!(el instanceof HTMLElement)) continue;
      if (!el.matches(VIEW_SELECTOR)) continue;
      const now = isVisible(el);
      const before = lastVisible.get(el) ?? false;
      lastVisible.set(el, now);
      if (now && !before) playEntry(el);
    }
  });

  function watchViews() {
    document.querySelectorAll(VIEW_SELECTOR).forEach((el) => {
      lastVisible.set(el, isVisible(el));
      viewObserver.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    });
  }

  /* -------------------------------------------------- 2. staggered reveal */
  const REVEAL_CONTAINERS = [
    '.stats', '.steps', '.issue-grid', '.bs76-citizen-cards', '.panel-list',
    '.bs41-feed', '.wp53-metrics', '.bs92-tasks', '.staff-board', '.employees-grid',
    '.v39-notification-list', '.my-issues', '.brigade-list'
  ].join(',');

  const revealObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('bsa-in');
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

  function markChildren(container) {
    const children = Array.from(container.children);
    let index = 0;
    for (const child of children) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.classList.contains('bsa-reveal')) { index++; continue; }
      if (child.offsetParent === null) continue;
      child.classList.add('bsa-reveal');
      child.style.setProperty('--bsa-i', String(Math.min(index, 8)));
      revealObserver.observe(child);
      index++;
    }
  }

  function revealAll() {
    document.querySelectorAll(REVEAL_CONTAINERS).forEach((container) => {
      markChildren(container);
      // content injected later (search results, new tasks) also gets the effect
      if (container.dataset.bsaWatch === '1') return;
      container.dataset.bsaWatch = '1';
      const observer = new MutationObserver(() => markChildren(container));
      observer.observe(container, { childList: true });
    });
  }

  /* ------------------------------------------------------ 3. number count-up */
  const NUMBER_TARGETS = '.stat strong, .v86-kpi strong, .dispatch-stat strong, .wp53-metrics article strong';
  const animatedValues = new WeakMap();

  function animateNumber(el) {
    const raw = (el.textContent || '').trim();
    if (!/^\d{1,9}$/.test(raw)) return;
    const target = Number(raw);
    const from = animatedValues.get(el);
    if (from === target) return;
    animatedValues.set(el, target);

    const start = typeof from === 'number' ? from : 0;
    if (start === target) return;

    const duration = 550;
    const started = performance.now();
    el.classList.add('bsa-count');

    const step = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      // easeOutCubic: fast start, soft landing
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(start + (target - start) * eased));
      if (progress < 1) raf(step);
      else el.textContent = String(target);
    };
    raf(step);
  }

  const numberObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (el instanceof HTMLElement && el.matches(NUMBER_TARGETS)) animateNumber(el);
    }
  });

  function watchNumbers() {
    document.querySelectorAll(NUMBER_TARGETS).forEach((el) => {
      numberObserver.observe(el, { childList: true, characterData: true, subtree: true });
      const initial = (el.textContent || '').trim();
      if (/^\d{1,9}$/.test(initial)) animatedValues.set(el, Number(initial));
    });
  }

  /* --------------------------------------------------------------- 4. toast */
  function watchToast() {
    const toast = document.getElementById('toast');
    if (!toast) return;
    const sync = () => {
      const visible = toast.style.display !== 'none' && toast.textContent.trim() !== '';
      toast.classList.toggle('bsa-show', visible);
    };
    new MutationObserver(sync).observe(toast, {
      attributes: true, attributeFilter: ['style', 'class'], childList: true, characterData: true, subtree: true,
    });
    sync();
  }

  /* ------------------------------------------------- 5. comfort: scroll to top */
  function smoothScrollTop() {
    if (window.scrollY < 240) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element
      ? event.target.closest('.navbtn, .sidebar-tab, [data-page], [data-bs76-page]')
      : null;
    if (!target) return;
    // let the SPA swap the view first, then glide to the top
    window.setTimeout(smoothScrollTop, 80);
  }, true);

  /* --------------------------------------- 6. keyboard: skip to main content */
  function addSkipLink() {
    const main = document.getElementById('main') || document.getElementById('workspace');
    if (!main || document.querySelector('.bsa-skip')) return;
    const link = document.createElement('a');
    link.className = 'bsa-skip';
    link.href = '#' + main.id;
    link.textContent = 'Asosiy mazmunga o‘tish';
    link.style.cssText = [
      'position:fixed', 'left:12px', 'top:-60px', 'z-index:9999',
      'padding:10px 16px', 'border-radius:10px', 'background:#111820', 'color:#fff',
      'font:600 13px/1.2 system-ui,sans-serif', 'text-decoration:none',
      'transition:top .18s ease', 'box-shadow:0 8px 24px rgba(0,0,0,.45)',
    ].join(';');
    link.addEventListener('focus', () => { link.style.top = '12px'; });
    link.addEventListener('blur', () => { link.style.top = '-60px'; });
    document.body.insertBefore(link, document.body.firstChild);
  }

  /* ------------------------------------------- 7. keyboard: "/" focuses search */
  function addSearchShortcut() {
    const SEARCH = '.staff-find-row input, input[type="search"], input[name="q"]';
    document.addEventListener('keydown', (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const active = document.activeElement;
      if (active && /^(input|textarea|select)$/i.test(active.tagName)) return;
      if (active && active.isContentEditable) return;
      const field = Array.from(document.querySelectorAll(SEARCH))
        .find((el) => el.offsetParent !== null && !el.disabled && !el.readOnly);
      if (!field) return;
      event.preventDefault();
      field.focus();
      field.select?.();
    });
  }

  /* --------------------------------------------------------------- boot-up */
  function start() {
    watchViews();
    revealAll();
    watchNumbers();
    watchToast();
    addSkipLink();
    addSearchShortcut();

    // SPA re-renders: re-scan containers and numbers a moment later
    let timer = 0;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        revealAll();
        watchNumbers();
      }, 350);
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();

;
/* === bsa-layout.js === */
/* =============================================================================
   BINO SIGNAL — LAYOUT RUNTIME (bsl)
   -----------------------------------------------------------------------------
   • scroll progress bar and back-to-top button
   • "compact" state for the sticky top bar
   • fold/unfold for the staff sidebar (remembered in localStorage)
   • ripple effect on buttons
   No data, no network. Everything degrades to the plain page if it fails.
   ========================================================================== */
(() => {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STAFF = document.body.classList.contains('staff-page');
  const STORE_KEY = 'bino_sidebar_collapsed';

  /* ---------------------------------------------------------- scroll widgets */
  function mountScrollWidgets() {
    const progress = document.createElement('div');
    progress.className = 'bsl-progress';
    progress.setAttribute('aria-hidden', 'true');
    document.body.appendChild(progress);

    const toTop = document.createElement('button');
    toTop.type = 'button';
    toTop.className = 'bsl-top';
    toTop.setAttribute('aria-label', 'Boshiga qaytish');
    toTop.textContent = '↑';
    document.body.appendChild(toTop);

    let scheduled = false;
    const update = () => {
      scheduled = false;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      progress.style.transform = `scaleX(${ratio.toFixed(4)})`;
      progress.classList.toggle('bsl-active', ratio > 0.002);

      const y = window.scrollY;
      document.body.classList.toggle('bsa-scrolled', y > 24);
      toTop.classList.toggle('bsl-show', y > 620);
    };

    window.addEventListener('scroll', () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(update);
    }, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();

    toTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ------------------------------------------------------------- fold button */
  function mountFoldButton() {
    if (!STAFF) return;                     // public site is a top bar now
    const bar = document.querySelector('.staff-topbar');
    const sidebar = document.querySelector('.staff-sidebar');
    if (!bar || !sidebar) return;

    if (localStorage.getItem(STORE_KEY) === '1') {
      document.body.classList.add('bsa-side-collapsed');
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bsl-fold';
    button.title = 'Yon panelni yig‘ish / ochish';
    button.setAttribute('aria-label', 'Yon panelni yig‘ish yoki ochish');
    button.innerHTML = '<span aria-hidden="true">☰</span>';

    const sync = () => {
      const folded = document.body.classList.contains('bsa-side-collapsed');
      button.setAttribute('aria-expanded', String(!folded));
    };

    button.addEventListener('click', () => {
      const folded = document.body.classList.toggle('bsa-side-collapsed');
      try { localStorage.setItem(STORE_KEY, folded ? '1' : '0'); } catch { /* private mode */ }
      sync();
    });

    bar.insertBefore(button, bar.firstChild);
    sync();
  }

  /* ------------------------------------------------------------------- ripple */
  const RIPPLE_SELECTOR = '.btn, .navbtn, .sidebar-tab, .bs41-button, .wp53-btn, .bsl-top, .bsl-fold';

  function mountRipple() {
    if (reduceMotion) return;
    document.addEventListener('pointerdown', (event) => {
      const target = event.target instanceof Element ? event.target.closest(RIPPLE_SELECTOR) : null;
      if (!target || target.disabled) return;
      const rect = target.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 18) return;

      target.classList.add('bsl-rippling');
      const dot = document.createElement('span');
      dot.className = 'bsl-ripple';
      dot.style.left = `${event.clientX - rect.left}px`;
      dot.style.top = `${event.clientY - rect.top}px`;
      target.appendChild(dot);
      dot.addEventListener('animationend', () => {
        dot.remove();
        if (!target.querySelector('.bsl-ripple')) target.classList.remove('bsl-rippling');
      }, { once: true });
    }, { passive: true });
  }

  /* --------------------------------------------------------------- boot-up */
  function start() {
    mountScrollWidgets();
    mountFoldButton();
    mountRipple();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();

;
/* === bsg-gold.js === */
/* =============================================================================
   BINO SIGNAL — "OLTIN SHAHAR" runtime
   -----------------------------------------------------------------------------
   Adds the engraved plate to the hero: a third arch ring, three stars and the
   gold caption line. Purely decorative, aria-hidden, removed on reduced motion.
   ========================================================================== */
(() => {
  'use strict';

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  function mountHeroPlate() {
    const hero = document.querySelector('.hero-right');
    if (!hero || hero.querySelector('.bsg-ring3')) return;

    const ring = document.createElement('i');
    ring.className = 'bsg-ring3';
    ring.setAttribute('aria-hidden', 'true');

    const stars = document.createElement('span');
    stars.className = 'bsg-stars';
    stars.setAttribute('aria-hidden', 'true');
    stars.textContent = '✦ ✦ ✦';

    const caption = document.createElement('span');
    caption.className = 'bsg-cap';
    caption.setAttribute('aria-hidden', 'true');
    caption.textContent = 'Oltin shahar · raqamli nazorat';

    hero.append(ring, stars, caption);
  }

  function start() {
    mountHeroPlate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();

;
/* === premium-black-gold-v101.js === */
/* BINO SIGNAL v101: decorative glints only. The old app and button handlers remain unchanged. */
(() => {
  'use strict';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const targets = '#page-home > .hero, .wp53-hero, .bs41-hero, .staff-intro, .banner, .auth-copy';
  const decorate = (element) => {
    if (element.querySelector(':scope > .pg101-motes')) return;
    const layer = document.createElement('span');
    layer.className = 'pg101-motes';
    layer.setAttribute('aria-hidden', 'true');
    for (let index=0; index<9; index++) {
      const mote = document.createElement('i');
      mote.style.setProperty('--x', `${16 + (index * 29) % 77}%`);
      mote.style.setProperty('--y', `${12 + (index * 19) % 69}%`);
      mote.style.setProperty('--delay', `-${(index * 0.71).toFixed(2)}s`);
      layer.appendChild(mote);
    }
    element.appendChild(layer);
  };
  function init() {
    document.querySelectorAll(targets).forEach(decorate);
    // Admin command center can be rendered after authentication.
    const workspace = document.querySelector('#workspace, .staff-content');
    if (!workspace || !('MutationObserver' in window)) return;
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(targets)) decorate(node);
          node.querySelectorAll(targets).forEach(decorate);
        }
      }
    });
    observer.observe(workspace, {subtree:true,childList:true});
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', init,{once:true});
  else init();
})();

;
/* === liquid-glass-v104.js === */
/* v104 visual-only script. No credentials, API calls, mutation of app logic. */
(() => {
  'use strict';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  function init() {
    if (!document.body.classList.contains('lg104') || motion.matches) return;
    const revealTargets = document.querySelectorAll(
      '#page-home .stat, #page-home .bs76-citizen-card, .staff-intro, .wp53-metrics article, .bs41-metric'
    );
    // Short, one-off decorative entry; no content is hidden while JS is unavailable.
    revealTargets.forEach((element, index) => {
      if (index > 17 || element.classList.contains('lg104-enter')) return;
      element.classList.add('lg104-enter');
      element.style.animationDelay = `${Math.min(index % 5, 4) * 65}ms`;
      element.addEventListener('animationend', () => {
        element.classList.remove('lg104-enter');
        element.style.removeProperty('animation-delay');
      }, {once: true});
    });
    if (!finePointer.matches) return;
    // One throttled pointer highlight, limited to already-visible glass cards.
    let pending = 0;
    let active = null;
    document.addEventListener('pointermove', (event) => {
      const target = event.target instanceof Element ? event.target.closest(
        '.stat, .bs76-citizen-card, .staff-board, .wp53-pane, .v86-card, .dispatch-card, .bs41-card'
      ) : null;
      if (active && active !== target) {
        active.style.removeProperty('--lg104-x');
        active.style.removeProperty('--lg104-y');
      }
      active = target;
      if (!target || pending) return;
      const x = event.clientX, y = event.clientY;
      pending = requestAnimationFrame(() => {
        pending = 0;
        if (!target.isConnected) return;
        const rect = target.getBoundingClientRect();
        target.style.setProperty('--lg104-x', `${Math.max(0, Math.min(100, (x-rect.left)/rect.width*100)).toFixed(0)}%`);
        target.style.setProperty('--lg104-y', `${Math.max(0, Math.min(100, (y-rect.top)/rect.height*100)).toFixed(0)}%`);
      });
    }, {passive: true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();

;
/* === staff-private-photos-v333.js === */

(() => {
  'use strict';

  const selector = 'img[data-bino-private-photo]';
  const photoUrls = new Map();

  function release(img) {
    const url = photoUrls.get(img);

    if (url) {
      URL.revokeObjectURL(url);
      photoUrls.delete(img);
    }
  }

  async function loadPhoto(img) {
    if (img.dataset.binoPhotoStarted === '1') return;

    img.dataset.binoPhotoStarted = '1';

    const issueId = img.dataset.binoPrivatePhoto;

    if (!/^[1-9]\d*$/.test(issueId || '')) return;

    let token;

    try {
      token = sessionStorage.getItem('bino_staff');
    } catch {
      return;
    }

    if (!token) return;

    try {
      const response = await fetch(
        '/api/staff/issues/' + issueId + '/photo',
        {
          method: 'GET',
          headers: {
            'X-Bino-Staff-Token': token
          },
          cache: 'no-store',
          credentials: 'same-origin'
        }
      );

      if (!response.ok) {
        throw new Error('Photo request failed');
      }

      const blob = await response.blob();

      if (blob.type !== 'image/jpeg') {
        throw new Error('Unexpected image type');
      }

      if (!img.isConnected) return;

      if (
        sessionStorage.getItem('bino_staff') !== token
      ) {
        return;
      }

      const url = URL.createObjectURL(blob);

      photoUrls.set(img, url);
      img.src = url;

    } catch {
      if (img.isConnected) {
        img.title = document.documentElement.lang === 'ru' ? 'Не удалось загрузить фото' : 'Rasmni yuklab bo‘lmadi';
      }
    }
  }

  function scan(root) {
    if (!(root instanceof Element)) return;

    if (root.matches(selector)) {
      loadPhoto(root);
    }

    root.querySelectorAll(selector).forEach(loadPhoto);
  }

  function releaseRemoved(root) {
    if (!(root instanceof Element)) return;

    if (root.matches(selector)) {
      release(root);
    }

    root.querySelectorAll(selector).forEach(release);
  }

  function init() {
    if (!document.body) return;

    const observer = new MutationObserver(records => {
      for (const record of records) {
        record.removedNodes.forEach(releaseRemoved);
        record.addedNodes.forEach(scan);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    scan(document.body);

    window.addEventListener('pagehide', () => {
      observer.disconnect();

      for (const url of photoUrls.values()) {
        URL.revokeObjectURL(url);
      }

      photoUrls.clear();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      init,
      { once: true }
    );
  } else {
    init();
  }
})();

;
/* === moderation-v335.js === */
/* BINO SIGNAL — Admin Moderation v335.2 */
(() => {
  'use strict';

  function init() {
    const menu = document.getElementById('admin-tools');

    if (!menu || document.getElementById('bs-moderation-button')) {
      return;
    }

    const btn = document.createElement('button');

    btn.id = 'bs-moderation-button';
    btn.type = 'button';
    btn.className = 'sidebar-tab admin-only';
    btn.textContent = '🛡️ Moderatsiya';
    btn.hidden = true;

    menu.append(btn);

    const dialog = document.createElement('dialog');
    dialog.id = 'bs-moderation-dialog';
    dialog.className = 'bs-moderation-dialog';

    const top = document.createElement('div');
    top.className = 'bs-mod-top';

    const heading = document.createElement('h2');
    heading.textContent = 'Murojaatlar moderatsiyasi';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Yopish';
    closeBtn.type = 'button';

    top.append(heading, closeBtn);

    const note = document.createElement('p');

    note.textContent =
      'Administrator matn va surat loyihalarini tayyorlashi mumkin. ' +
      'Ommaviy nashr yakuniy xavfsizlik tekshiruvigacha bloklangan.';

    const msg = document.createElement('p');
    msg.setAttribute('role', 'status');

    const main = document.createElement('div');
    main.className = 'bs-mod-grid';

    const list = document.createElement('div');
    list.className = 'bs-mod-list';

    const detail = document.createElement('div');
    detail.className = 'bs-mod-detail';

    main.append(list, detail);
    dialog.append(top, note, msg, main);

    document.body.append(dialog);

    let recognizedToken = null;
    let isAdmin = false;
    let photoUrl = null;
    let controller = null;
    let nonce = 0;
    const moderationPhotoUrls = new Set();
    const moderationPhotoRequests = new Set();

    function token() {
      try {
        return sessionStorage.getItem('bino_staff') || '';
      } catch {
        return '';
      }
    }

    function cleanPhoto() {
      nonce++;

      if (controller) {
        controller.abort();
        controller = null;
      }

      if (photoUrl) {
        URL.revokeObjectURL(photoUrl);
        photoUrl = null;
      }

      for (const request of moderationPhotoRequests) {
        request.abort();
      }
      moderationPhotoRequests.clear();

      for (const url of moderationPhotoUrls) {
        URL.revokeObjectURL(url);
      }
      moderationPhotoUrls.clear();
    }

    function clear() {
      cleanPhoto();

      list.replaceChildren();
      detail.replaceChildren();

      if (dialog.open) {
        dialog.close();
      }
    }

    async function api(path, options = {}) {
      const t = token();

      if (!t) {
        throw Error('Xodim sessiyasi yo‘q');
      }

      const res = await fetch('/api' + path, {
        ...options,
        headers: {
          ...(options.headers || {}),
          'X-Bino-Staff-Token': t
        },
        credentials: 'same-origin',
        cache: 'no-store'
      });

      if (token() !== t) {
        clear();
        throw Error('Sessiya o‘zgardi');
      }

      if (res.status === 401 || res.status === 403) {
        isAdmin = false;
        btn.hidden = true;
        clear();
      }

      if (!res.ok) {
        throw Error('HTTP ' + res.status);
      }

      return res;
    }

    async function verify() {
      const t = token();

      if (!t) {
        isAdmin = false;
        btn.hidden = true;
        clear();
        return false;
      }

      try {
        const res = await api('/staff/me');
        const staff = await res.json();

        if (token() !== t) {
          return false;
        }

        isAdmin = staff.role === 'admin';
        btn.hidden = !isAdmin;

        if (!isAdmin) {
          clear();
        }

        return isAdmin;

      } catch {
        isAdmin = false;
        btn.hidden = true;
        clear();
        return false;
      }
    }

    async function review(issue) {
      cleanPhoto();
      detail.replaceChildren();

      const text = document.createElement('p');

      text.textContent =
        'ID: ' + issue.id +
        '\nModeratsiya: ' +
        (issue.moderation_status || 'PENDING') +
        '\nIsh holati: ' + (issue.status || '-') +
        '\nSarlavha: ' + (issue.title || '-') +
        '\nTavsif: ' + (issue.description || '-') +
        '\nManzil: ' + (issue.address || '-') +
        '\nKoordinata: ' +
        (issue.lat ?? '-') + ', ' +
        (issue.lng ?? '-');


      detail.append(text);

      // BINO_QA_QUICK_NAV_V2 — navigate long moderation review without losing context.
      const quickNav = document.createElement('nav');
      quickNav.className = 'bs-qa-quick-nav';
      quickNav.setAttribute('aria-label', 'Moderatsiya bo‘limlariga o‘tish');
      const navDraft = document.createElement('button');
      navDraft.type = 'button';
      navDraft.textContent = '🌍 Matn';
      const navPhoto = document.createElement('button');
      navPhoto.type = 'button';
      navPhoto.textContent = '📸 Surat';
      const navDecision = document.createElement('button');
      navDecision.type = 'button';
      navDecision.textContent = '✅ Tasdiq';
      const navPreflight = document.createElement('button');
      navPreflight.type = 'button';
      navPreflight.textContent = '🧪 Tayyorgarlik';
      quickNav.append(navDraft, navPhoto, navDecision, navPreflight);
      detail.prepend(quickNav);

      // BINO_MODERATION_ACTIONS_V3353
      const issueId = Number(issue.id);

      if (!Number.isSafeInteger(issueId) || issueId <= 0) {
        return;
      }

      const viewNonce = nonce;

      const actions = document.createElement('section');
      actions.className = 'bs-mod-actions';

      const heading = document.createElement('h3');
      heading.textContent = 'Moderatsiya boshqaruvi';

      const label = document.createElement('label');
      label.textContent = 'Sabab yoki izoh (ixtiyoriy)';

      const reason = document.createElement('textarea');
      reason.maxLength = 300;
      reason.rows = 2;
      reason.placeholder = 'O‘zgarish sababini yozing…';

      const buttons = document.createElement('div');
      buttons.className = 'bs-mod-action-buttons';

      const pendingBtn = document.createElement('button');
      pendingBtn.type = 'button';
      pendingBtn.textContent = '⏳ Tekshiruvga qaytarish';

      const hiddenBtn = document.createElement('button');
      hiddenBtn.type = 'button';
      hiddenBtn.textContent = '🚫 Yashirish';

      const message = document.createElement('p');
      message.setAttribute('role', 'status');

      label.append(reason);
      buttons.append(pendingBtn, hiddenBtn);

      actions.append(
        heading,
        label,
        buttons,
        message
      );

      detail.append(actions);

      let busy = false;

      function refreshControls() {
        const status = issue.moderation_status || 'PENDING';

        pendingBtn.disabled =
          busy || status === 'PENDING';

        hiddenBtn.disabled =
          busy || status === 'HIDDEN';
      }

      async function changeModeration(status) {
        if (busy || !dialog.open || !isAdmin) {
          return;
        }

        if (
          status === 'HIDDEN' &&
          !window.confirm(
            'Ushbu murojaatni ommadan yashirishni tasdiqlaysizmi?'
          )
        ) {
          return;
        }

        if (!await verify()) {
          return;
        }

        if (
          !dialog.open ||
          nonce !== viewNonce
        ) {
          return;
        }

        const expectedToken = token();

        busy = true;
        refreshControls();

        message.textContent = 'Saqlanmoqda…';

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/moderation',
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                status,
                reason: reason.value.trim().slice(0, 300)
              })
            }
          );

          const updated = await response.json();

          if (
            nonce !== viewNonce ||
            !dialog.open ||
            token() !== expectedToken
          ) {
            return;
          }

          if (updated.moderation_status !== status) {
            throw Error('Server kutilmagan javob qaytardi');
          }

          issue.moderation_status = status;

          text.textContent = text.textContent.replace(
            /\nModeratsiya: [^\n]+/,
            '\nModeratsiya: ' + status
          );

          for (
            const item of list.querySelectorAll(
              'button[data-issue-id]'
            )
          ) {
            if (
              item.dataset.issueId === String(issueId)
            ) {
              item.textContent =
                '#' + issueId +
                ' · ' + status +
                ' · ' + (issue.title || 'Sarlavhasiz');
            }
          }

          reason.value = '';
          message.textContent =
            '✅ Moderatsiya holati saqlandi';

        } catch (error) {
          if (
            nonce === viewNonce &&
            dialog.open
          ) {
            message.textContent =
              '❌ Saqlashda xatolik: ' + error.message;
          }

        } finally {
          busy = false;

          if (
            nonce === viewNonce &&
            dialog.open
          ) {
            refreshControls();
          }
        }
      }

      pendingBtn.addEventListener(
        'click',
        () => changeModeration('PENDING')
      );

      hiddenBtn.addEventListener(
        'click',
        () => changeModeration('HIDDEN')
      );

      refreshControls();


      // BINO_PUBLIC_DRAFT_EDITOR_V3366

      const draftSection = document.createElement('section');
      draftSection.className = 'bs-public-draft';

      const draftHeading = document.createElement('h3');
      draftHeading.textContent = '🌍 Ommaviy ma’lumotlar';

      const draftHelp = document.createElement('p');
      draftHelp.textContent =
        'Bu matnlar asl murojaatdan alohida saqlanadi. ' +
        'Telefon, xonadon raqami, aniq GPS va boshqa ' +
        'shaxsiy ma’lumotlarni kiritmang.';

      const draftForm = document.createElement('form');
      draftForm.className = 'bs-public-draft-form';

      function makeField(labelText, kind, min, max) {
        const label = document.createElement('label');
        label.textContent = labelText;

        const field = document.createElement(kind);
        field.required = true;
        field.minLength = min;
        field.maxLength = max;
        field.autocomplete = 'off';

        if (kind === 'textarea') {
          field.rows = 4;
        }

        label.append(field);

        draftForm.append(label);

        return field;
      }

      const publicTitle = makeField(
        'Ommaviy sarlavha',
        'input',
        5,
        150
      );

      const publicDescription = makeField(
        'Ommaviy tavsif',
        'textarea',
        10,
        1200
      );

      const publicArea = makeField(
        'Ommaviy hudud',
        'input',
        3,
        160
      );

      publicTitle.placeholder =
        'Masalan: 4-mikrorayonda suv ta’minoti muammosi';

      publicDescription.placeholder =
        'Muammoning umumiy mazmuni. Shaxsiy ma’lumotlarsiz.';

      publicArea.placeholder =
        'Masalan: Zarafshon shahri, 4-mikrorayon';

      const previewHeading = document.createElement('h4');
      previewHeading.textContent = 'Oldindan ko‘rish';

      const preview = document.createElement('div');
      preview.className = 'bs-public-draft-preview';

      function updatePreview() {
        preview.textContent =
          'SARLAVHA\n' +
          (publicTitle.value.trim() || '—') +
          '\n\nTAVSIF\n' +
          (publicDescription.value.trim() || '—') +
          '\n\nHUDUD\n' +
          (publicArea.value.trim() || '—');
      }

      const confirmation = document.createElement('label');
      confirmation.className = 'bs-public-draft-confirm';

      const confirmationCheck = document.createElement('input');
      confirmationCheck.type = 'checkbox';

      const confirmationText = document.createElement('span');
      confirmationText.textContent =
        'Matnni tekshirdim: unda telefon raqami, ' +
        'to‘liq uy manzili, xonadon, aniq GPS ' +
        'yoki boshqa shaxsiy ma’lumot yo‘q.';

      confirmation.append(
        confirmationCheck,
        confirmationText
      );

      const saveDraft = document.createElement('button');
      saveDraft.type = 'submit';
      saveDraft.className = 'btn btn-gold';
      saveDraft.textContent = '💾 Ommaviy matnni saqlash';
      saveDraft.disabled = true;

      const draftMessage = document.createElement('p');
      draftMessage.setAttribute('role', 'status');
      draftMessage.textContent = 'Ma’lumotlar yuklanmoqda…';

      draftForm.append(
        previewHeading,
        preview,
        confirmation,
        saveDraft,
        draftMessage
      );

      draftSection.append(
        draftHeading,
        draftHelp,
        draftForm
      );

      detail.append(draftSection);

      // BINO_PUBLIC_TEXT_REVIEW_UI_V3
      const textReviewBox = document.createElement('section');
      textReviewBox.className = 'bs-public-draft';
      const textReviewHeading = document.createElement('h3');
      textReviewHeading.textContent = '🛡️ Ommaviy matnni tekshirish';
      const textReviewHint = document.createElement('p');
      textReviewHint.textContent =
        'Matnni saqlang, keyin unda shaxsiy ma’lumot yo‘qligini tekshiring. ' +
        'Tasdiq matnning aynan shu versiyasiga biriktiriladi. Nashr qilish bloklangan.';
      const textApproveBtn = document.createElement('button');
      textApproveBtn.type = 'button';
      textApproveBtn.textContent = '✅ Matnni tasdiqlash';
      const textRevokeBtn = document.createElement('button');
      textRevokeBtn.type = 'button';
      textRevokeBtn.textContent = '🔒 Matn tasdiqini bekor qilish';
      const textReviewActions = document.createElement('div');
      textReviewActions.className = 'bs-mod-action-buttons';
      textReviewActions.append(textApproveBtn, textRevokeBtn);
      const textReviewMsg = document.createElement('p');
      textReviewMsg.setAttribute('role', 'status');
      textReviewMsg.textContent = 'Matn holati yuklanmoqda…';
      textReviewBox.append(textReviewHeading, textReviewHint, textReviewActions, textReviewMsg);
      detail.append(textReviewBox);
      let textApprovalState = null;
      let textApprovalDirty = false;
      let textApprovalBusy = false;

      const draftToken = token();

      let draftLoaded = false;
      let draftSaving = false;

      function draftIsCurrent() {
        return (
          isAdmin &&
          dialog.open &&
          nonce === viewNonce &&
          token() === draftToken &&
          draftSection.isConnected
        );
      }

      function updateSaveState() {
        saveDraft.disabled =
          !draftLoaded ||
          draftSaving ||
          !confirmationCheck.checked;
      }

      for (const field of [
        publicTitle,
        publicDescription,
        publicArea
      ]) {
        field.addEventListener('input', () => {
          confirmationCheck.checked = false;
          textApprovalDirty = true;
          updateTextReviewButtons();
          updatePreview();
          updateSaveState();
        });
      }

      confirmationCheck.addEventListener(
        'change',
        updateSaveState
      );

      updatePreview();

      async function loadPublicDraft() {
        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-draft'
          );

          const data = await response.json();

          if (!draftIsCurrent()) return;

          publicTitle.value = data.public_title || '';
          publicDescription.value =
            data.public_description || '';
          publicArea.value = data.public_area || '';

          draftLoaded = true;
          textApprovalDirty = false;
          textApprovalState = data;
          textReviewMsg.textContent = data.text_approved
            ? '✅ Matn tasdiqlangan. Nashr qilinmagan.'
            : 'Matn hali tasdiqlanmagan.';
          updateTextReviewButtons();

          draftMessage.textContent =
            'Ommaviy matnlarni tahrirlash mumkin. ' +
            'Saqlash murojaatni avtomatik nashr qilmaydi.';

          updatePreview();
          updateSaveState();

        } catch (error) {
          if (draftIsCurrent()) {
            draftMessage.textContent =
              '❌ Yuklashda xatolik: ' + error.message;
          }
        }
      }

      draftForm.addEventListener('submit', async event => {
        event.preventDefault();

        if (
          !draftIsCurrent() ||
          !draftLoaded ||
          draftSaving ||
          !confirmationCheck.checked
        ) {
          return;
        }

        const payload = {
          title: publicTitle.value.trim(),
          description: publicDescription.value.trim(),
          area: publicArea.value.trim()
        };

        publicTitle.value = payload.title;
        publicDescription.value = payload.description;
        publicArea.value = payload.area;

        if (!draftForm.reportValidity()) {
          return;
        }

        const confirmed = window.confirm(
          'Ommaviy matnlar shaxsiy ma’lumotlardan ' +
          'tozalanganini tasdiqlaysizmi?\n\n' +
          'Bu amal murojaatni nashr qilmaydi.'
        );

        if (!confirmed) return;

        if (!await verify()) return;

        if (!draftIsCurrent()) return;

        draftSaving = true;
        updateSaveState();

        draftMessage.textContent = 'Saqlanmoqda…';

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-draft',
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify(payload)
            }
          );

          const saved = await response.json();

          if (!draftIsCurrent()) return;

          if (
            saved.public_title !== payload.title ||
            saved.public_description !== payload.description ||
            saved.public_area !== payload.area
          ) {
            throw Error('Server javobi kutilgan qiymatlarga mos emas');
          }

          confirmationCheck.checked = false;

          draftMessage.textContent =
            '✅ Ommaviy matnlar saqlandi. ' +
            'Murojaat hali nashr qilinmagan.';
          textApprovalDirty = false;
          textApprovalState = null;
          updateTextReviewButtons();
          void reloadTextApproval();

        } catch (error) {
          if (draftIsCurrent()) {
            draftMessage.textContent =
              '❌ Saqlashda xatolik: ' + error.message;
          }

        } finally {
          draftSaving = false;

          if (draftIsCurrent()) {
            updateSaveState();
          }
        }
      });

      // Review state must match the *saved* draft, never unsaved form content.
      function updateTextReviewButtons() {
        const active = draftIsCurrent() && !textApprovalBusy &&
          draftLoaded && !draftSaving && !textApprovalDirty;
        textApproveBtn.disabled = !active ||
          !textApprovalState?.draft_sha256 || textApprovalState?.text_approved;
        textRevokeBtn.disabled = !active || !textApprovalState?.text_approved;
      }

      async function reloadTextApproval() {
        try {
          const res = await api('/staff/issues/' + issueId + '/public-draft');
          const data = await res.json();
          if (!draftIsCurrent()) return;
          // Inputs might have changed during this request. Never approve stale text.
          if (textApprovalDirty) return;
          if (data.public_title !== publicTitle.value.trim() ||
              data.public_description !== publicDescription.value.trim() ||
              data.public_area !== publicArea.value.trim()) {
            textApprovalDirty = true;
            textReviewMsg.textContent = '❌ Matn serverdagidan farq qiladi. Saqlang yoki qayta oching.';
          } else {
            textApprovalState = data;
            textReviewMsg.textContent = data.text_approved
              ? '✅ Matnning shu versiyasi tasdiqlangan. Nashr qilinmagan.'
              : 'Matn hali tasdiqlanmagan. Tasdiqlashdan oldin maxfiylikni tekshiring.';
          }
        } catch (error) {
          if (draftIsCurrent()) textReviewMsg.textContent = '❌ ' + error.message;
        } finally {
          if (draftIsCurrent()) updateTextReviewButtons();
        }
      }

      async function handleTextReview(action) {
        if (!draftIsCurrent() || textApprovalBusy || textApprovalDirty ||
            !textApprovalState) return;
        const approved = action === 'approve';
        if (approved && (!textApprovalState.draft_sha256 ||
                          textApprovalState.text_approved)) return;
        if (!approved && !textApprovalState.text_approved) return;
        if (!window.confirm(approved
          ? 'Ommaviy sarlavha, tavsif va hududni tekshirdingizmi? Shaxsiy ma’lumot yo‘qligini tasdiqlaysizmi?'
          : 'Ommaviy matnning tasdiqini bekor qilasizmi?')) return;
        if (!await verify() || !draftIsCurrent()) return;
        textApprovalBusy = true;
        updateTextReviewButtons();
        textReviewMsg.textContent = 'Amal bajarilmoqda…';
        try {
          const res = await api('/staff/issues/' + issueId + '/public-draft/' + action, {
            method: 'POST',
            ...(approved ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                draft_sha256: textApprovalState.draft_sha256,
                privacy_reviewed: true
              })
            } : {})
          });
          const result = await res.json();
          if (!draftIsCurrent()) return;
          textApprovalState = result;
          textReviewMsg.textContent = result.text_approved
            ? '✅ Tasdiq saqlandi. Murojaat nashr qilinmagan.'
            : '🔒 Matn tasdiqi bekor qilindi.';
        } catch (error) {
          if (draftIsCurrent()) textReviewMsg.textContent = '❌ ' + error.message;
        } finally {
          textApprovalBusy = false;
          if (draftIsCurrent()) updateTextReviewButtons();
        }
      }
      textApproveBtn.addEventListener('click', () => { void handleTextReview('approve'); });
      textRevokeBtn.addEventListener('click', () => { void handleTextReview('revoke'); });
      updateTextReviewButtons();

      // Load asynchronously without delaying private photo loading.
      void loadPublicDraft();

      // BINO_PUBLIC_PHOTO_EDITOR_V3374
      const photoEditor = document.createElement('section');
      photoEditor.className = 'bs-public-photo-editor';

      const photoHeading = document.createElement('h3');
      photoHeading.textContent = '📸 Ommaviy surat loyihasi';

      const photoHelp = document.createElement('p');
      photoHelp.textContent =
        'Faqat oldindan tahrirlangan suratni yuklang. ' +
        'Yuzlar, avtomobil raqamlari, hujjatlar va ' +
        'shaxsiy ma’lumotlar ko‘rinmasligi kerak. ' +
        'Bu amal suratni nashr qilmaydi.';

      const photoForm = document.createElement('form');
      photoForm.className = 'bs-public-photo-form';

      const photoLabel = document.createElement('label');
      photoLabel.textContent = 'Tahrirlangan suratni tanlang';

      const photoPicker = document.createElement('input');
      photoPicker.type = 'file';
      photoPicker.accept = 'image/jpeg,image/png,image/webp';
      photoPicker.required = true;

      photoLabel.append(photoPicker);

      const photoPreview = document.createElement('img');
      photoPreview.className = 'bs-public-photo-preview';
      photoPreview.alt = 'Ommaviy surat loyihasi';
      photoPreview.hidden = true;

      const photoConfirmation = document.createElement('label');
      photoConfirmation.className = 'bs-public-photo-confirm';

      const photoCheck = document.createElement('input');
      photoCheck.type = 'checkbox';

      const photoCheckText = document.createElement('span');
      photoCheckText.textContent =
        'Suratni ko‘rib chiqdim. Shaxsiy ma’lumotlar ' +
        'yashirilganini tasdiqlayman.';

      photoConfirmation.append(
        photoCheck,
        photoCheckText
      );

      const photoSave = document.createElement('button');
      photoSave.type = 'submit';
      photoSave.className = 'btn btn-gold';
      photoSave.textContent = '💾 Surat loyihasini saqlash';
      photoSave.disabled = true;

      const photoMessage = document.createElement('p');
      photoMessage.setAttribute('role', 'status');
      photoMessage.textContent = 'Surat loyihasi tekshirilmoqda…';

      photoForm.append(
        photoLabel,
        photoPreview,
        photoConfirmation,
        photoSave,
        photoMessage
      );

      photoEditor.append(
        photoHeading,
        photoHelp,
        photoForm
      );

      detail.append(photoEditor);

      let photoSaving = false;
      let photoPreviewUrl = null;
      let previewRequestVersion = 0;

      function validPhotoFile(file) {
        return Boolean(
          file &&
          file.size > 0 &&
          file.size <= 6 * 1024 * 1024 &&
          [
            'image/jpeg',
            'image/png',
            'image/webp'
          ].includes(file.type)
        );
      }

      function updatePhotoButton() {
        photoSave.disabled =
          photoSaving ||
          !draftIsCurrent() ||
          !validPhotoFile(photoPicker.files?.[0]) ||
          !photoCheck.checked;
      }

      function showPhotoPreview(blob, message) {
        if (!draftIsCurrent()) return;

        if (photoPreviewUrl) {
          URL.revokeObjectURL(photoPreviewUrl);
          moderationPhotoUrls.delete(photoPreviewUrl);
          photoPreviewUrl = null;
        }

        photoPreviewUrl = URL.createObjectURL(blob);
        moderationPhotoUrls.add(photoPreviewUrl);

        photoPreview.src = photoPreviewUrl;
        photoPreview.hidden = false;
        photoMessage.textContent = message;
      }

      async function loadSavedPhotoDraft() {
        const version = ++previewRequestVersion;
        const ctrl = new AbortController();
        moderationPhotoRequests.add(ctrl);

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-photo-draft',
            {
              signal: ctrl.signal
            }
          );

          const blob = await response.blob();

          if (
            blob.type !== 'image/jpeg' ||
            blob.size <= 0 ||
            blob.size > 8 * 1024 * 1024
          ) {
            throw Error('Surat formati noto‘g‘ri');
          }

          if (
            !draftIsCurrent() ||
            version !== previewRequestVersion ||
            photoPicker.files?.length
          ) {
            return;
          }

          showPhotoPreview(
            blob,
            '✅ Saqlangan surat loyihasi. Hali nashr qilinmagan.'
          );

        } catch (error) {
          if (
            !draftIsCurrent() ||
            version !== previewRequestVersion ||
            photoPicker.files?.length
          ) {
            return;
          }

          photoMessage.textContent =
            error.message === 'HTTP 404'
              ? 'Hali surat loyihasi yuklanmagan.'
              : 'Suratni yuklashda xatolik: ' + error.message;

        } finally {
          moderationPhotoRequests.delete(ctrl);
        }
      }

      photoPicker.addEventListener('change', () => {
        ++previewRequestVersion;
        photoCheck.checked = false;

        const file = photoPicker.files?.[0];

        if (!file) {
          photoMessage.textContent = 'Surat tanlanmagan.';
          updatePhotoButton();
          void loadSavedPhotoDraft();
          return;
        }

        if (!validPhotoFile(file)) {
          photoMessage.textContent =
            '❌ JPEG, PNG yoki WebP tanlang. Hajm 6 MB dan oshmasin.';
          photoPreview.hidden = true;
          updatePhotoButton();
          return;
        }

        showPhotoPreview(
          file,
          'Tanlangan surat. Hali serverga yuborilmagan.'
        );

        updatePhotoButton();
      });

      photoCheck.addEventListener(
        'change',
        updatePhotoButton
      );

      photoForm.addEventListener('submit', async event => {
        event.preventDefault();

        if (
          !draftIsCurrent() ||
          photoSaving ||
          !photoCheck.checked
        ) {
          return;
        }

        const file = photoPicker.files?.[0];

        if (!validPhotoFile(file)) {
          photoMessage.textContent = '❌ Faylni tekshiring.';
          return;
        }

        if (!window.confirm(
          'Suratda shaxsiy ma’lumotlar yashirilganmi?\n\n' +
          'Surat faqat yopiq loyiha sifatida saqlanadi.'
        )) {
          return;
        }

        if (!await verify() || !draftIsCurrent()) {
          return;
        }

        photoSaving = true;
        updatePhotoButton();
        photoMessage.textContent = 'Surat saqlanmoqda…';

        const form = new FormData();
        form.append('photo', file, file.name);

        const ctrl = new AbortController();
        moderationPhotoRequests.add(ctrl);

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-photo-draft',
            {
              method: 'POST',
              body: form,
              signal: ctrl.signal
            }
          );

          const result = await response.json();

          if (!draftIsCurrent()) return;

          if (
            result.draft_uploaded !== true ||
            result.approved !== false
          ) {
            throw Error('Server javobi kutilganidek emas');
          }

          photoPicker.value = '';
          photoCheck.checked = false;

          photoMessage.textContent =
            '✅ Surat loyihasi saqlandi. Nashr qilinmagan.';

          void loadSavedPhotoDraft();

        } catch (error) {
          if (draftIsCurrent()) {
            photoMessage.textContent =
              '❌ Saqlashda xatolik: ' + error.message;
          }

        } finally {
          moderationPhotoRequests.delete(ctrl);
          photoSaving = false;

          if (draftIsCurrent()) {
            updatePhotoButton();
          }
        }
      });

      void loadSavedPhotoDraft();

      // BINO_FINAL_REVIEW_CONTROLS_V1
      const approvalBox = document.createElement('section');
      approvalBox.className = 'bs-photo-approval';
      const approvalTitle = document.createElement('h3');
      approvalTitle.textContent = 'Suratni tasdiqlash / rad etish';
      const approvalInfo = document.createElement('p');
      approvalInfo.setAttribute('role', 'status');
      const approvalButtons = document.createElement('div');
      approvalButtons.className = 'bs-mod-action-buttons';
      const reloadReview = document.createElement('button');
      reloadReview.type = 'button';
      reloadReview.textContent = '🔄 Qayta tekshirish';
      const approve = document.createElement('button');
      approve.type = 'button';
      approve.textContent = '✅ Tasdiqlash';
      const reject = document.createElement('button');
      reject.type = 'button';
      reject.textContent = '❌ Rad etish';
      const revoke = document.createElement('button');
      revoke.type = 'button';
      revoke.textContent = '🔒 Tasdiqni bekor qilish';
      approvalButtons.append(reloadReview, approve, reject, revoke);
      approvalBox.append(approvalTitle, approvalInfo, approvalButtons);
      detail.append(approvalBox);
      // BINO_RELEASE_GATE_UI_V4 — read-only release checklist, no publish button.
      const preflightBox = document.createElement('section');
      preflightBox.className = 'bs-release-preflight';
      const preflightTitle = document.createElement('h3');
      preflightTitle.textContent = '🧪 Nashrga tayyorlik tekshiruvi';
      const preflightIntro = document.createElement('p');
      preflightIntro.textContent = 'Bu faqat diagnostika. Nashr qilish bloklangan.';
      const preflightResult = document.createElement('div');
      preflightResult.setAttribute('role', 'status');
      preflightResult.className = 'bs-release-preflight-result';
      const preflightReload = document.createElement('button');
      preflightReload.type = 'button';
      preflightReload.textContent = '🔄 Tayyorlikni tekshirish';
      preflightBox.append(preflightTitle, preflightIntro, preflightReload, preflightResult);
      detail.append(preflightBox);
      async function runPreflight() {
        if (!draftIsCurrent()) return;
        preflightReload.disabled = true;
        preflightResult.textContent = 'Tekshirilmoqda…';
        try {
          const response = await api('/staff/issues/' + issueId + '/publication-preflight');
          const state = await response.json();
          if (!draftIsCurrent()) return;
          const lines = [
            state.text_approved ? '✅ Matn: tasdiqlangan' : '❌ Matn: tasdiqlanmagan',
            state.original_photo_exists
              ? (state.approved_public_photo_exists ? '✅ Surat: nusxa mavjud' : '❌ Surat: xavfsiz nusxa yo‘q')
              : '➖ Asl surat yuklanmagan',
            '🔒 Nashr: bloklangan',
            ...((Array.isArray(state.blockers) ? state.blockers : []).map(item => '• ' + String(item)))
          ];
          preflightResult.textContent = lines.join('\n');
        } catch (error) {
          if (draftIsCurrent()) preflightResult.textContent = 'Xatolik: ' + error.message;
        } finally {
          if (draftIsCurrent()) preflightReload.disabled = false;
        }
      }
      preflightReload.addEventListener('click', () => { void runPreflight(); });
      void runPreflight();
      // Scroll only within the detailed review pane.
      for (const [control, section] of [
        [navDraft, draftSection],
        [navPhoto, photoEditor],
        [navDecision, approvalBox],
        [navPreflight, preflightBox]
      ]) {
        control.addEventListener('click', () => {
          if (!dialog.open || !section.isConnected) return;
          section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
      let approvalBusy = false;
      let reviewState = null;
      let reviewedHash = '';
      let reviewVersion = 0;

      function approvalCurrent() {
        return draftIsCurrent() && approvalBox.isConnected;
      }

      function refreshApprovalButtons() {
        const active = !approvalBusy && approvalCurrent();
        reloadReview.disabled = !active;
        approve.disabled = !active || !reviewedHash || !reviewState?.has_draft;
        reject.disabled = !active || !reviewedHash || !reviewState?.has_draft;
        revoke.disabled = !active || !reviewState?.has_approved_photo;
      }

      async function sha256Blob(blob) {
        const input = await blob.arrayBuffer();
        const hash = await crypto.subtle.digest('SHA-256', input);
        return Array.from(new Uint8Array(hash))
          .map(v => v.toString(16).padStart(2, '0')).join('');
      }

      async function refreshReview() {
        const version = ++reviewVersion;
        reviewState = null;
        reviewedHash = '';
        refreshApprovalButtons();
        if (!approvalCurrent()) return;
        approvalInfo.textContent = 'Surat holati tekshirilmoqda…';
        try {
          const res = await api('/staff/issues/' + issueId + '/public-photo-review');
          const state = await res.json();
          if (!approvalCurrent() || version !== reviewVersion) return;
          if (state.has_draft) {
            // Read the same bytes shown in the admin preview, then hash them.
            const imgRes = await api('/staff/issues/' + issueId + '/public-photo-draft');
            const blob = await imgRes.blob();
            if (!approvalCurrent() || version !== reviewVersion) return;
            if (blob.type !== 'image/jpeg' || !blob.size || blob.size > 8 * 1024 * 1024) {
              throw Error('Tasdiqlash uchun surat formati noto‘g‘ri');
            }
            const calculatedHash = await sha256Blob(blob);
            if (!approvalCurrent() || version !== reviewVersion) return;
            if (calculatedHash !== state.draft_sha256) {
              throw Error('Surat o‘zgargan. Qayta tekshiring.');
            }
            // Use this exact downloaded blob as the reviewed image.
            if (!photoPicker.files?.length) {
              showPhotoPreview(blob, 'Tasdiqlash uchun tekshirilgan surat.');
            } else {
              // Selected local file is not the server draft; disallow approval.
              throw Error('Avval tanlangan lokal faylni yuklang yoki tanlovni bekor qiling.');
            }
            reviewedHash = calculatedHash;
          }
          reviewState = state;
          approvalInfo.textContent = state.has_approved_photo
            ? '✅ Surat tasdiqlangan, ammo murojaat nashr qilinmagan.'
            : state.has_draft
              ? 'Suratni yuqoridagi previewda tekshiring, keyin tasdiqlang yoki rad eting.'
              : 'Hali surat loyihasi yo‘q.';
        } catch (error) {
          if (approvalCurrent() && version === reviewVersion) {
            approvalInfo.textContent = '❌ ' + error.message;
          }
        } finally {
          if (approvalCurrent() && version === reviewVersion) refreshApprovalButtons();
        }
      }

      async function decidePhoto(action) {
        if (!approvalCurrent() || approvalBusy) return;
        const state = reviewState;
        if (action !== 'revoke' && (!state?.has_draft || !reviewedHash)) return;
        if (action === 'revoke' && !state?.has_approved_photo) return;
        const labels = {
          approve: 'tasdiqlash', reject: 'rad etish', revoke: 'tasdiqni bekor qilish'
        };
        if (!window.confirm('Suratni ' + labels[action] + 'ni tasdiqlaysizmi?')) return;
        if (!await verify() || !approvalCurrent()) return;
        approvalBusy = true;
        refreshApprovalButtons();
        approvalInfo.textContent = 'Amal bajarilmoqda…';
        try {
          const payload = action === 'revoke' ? null : {
            draft_sha256: reviewedHash,
            ...(action === 'approve' ? { privacy_reviewed: true } : {})
          };
          const res = await api(
            '/staff/issues/' + issueId + '/public-photo/' + action,
            { method: 'POST', ...(payload ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            } : {}) }
          );
          await res.json();
          if (!approvalCurrent()) return;
          reviewedHash = '';
          reviewState = null;
          photoPicker.value = '';
          photoCheck.checked = false;
          updatePhotoButton();
          ++previewRequestVersion;
          if (photoPreviewUrl) {
            URL.revokeObjectURL(photoPreviewUrl);
            moderationPhotoUrls.delete(photoPreviewUrl);
            photoPreviewUrl = null;
          }
          photoPreview.removeAttribute('src');
          photoPreview.hidden = true;
          approvalInfo.textContent = '✅ Amal bajarildi. Murojaat nashr qilinmadi.';
        } catch (error) {
          if (approvalCurrent()) approvalInfo.textContent = '❌ ' + error.message;
        } finally {
          approvalBusy = false;
          if (approvalCurrent()) void refreshReview();
        }
      }

      reloadReview.addEventListener('click', () => { void refreshReview(); });
      approve.addEventListener('click', () => { void decidePhoto('approve'); });
      reject.addEventListener('click', () => { void decidePhoto('reject'); });
      revoke.addEventListener('click', () => { void decidePhoto('revoke'); });
      photoPicker.addEventListener('change', () => {
        reviewedHash = '';
        reviewState = null;
        ++reviewVersion;
        refreshApprovalButtons();
      });
      photoForm.addEventListener('submit', () => {
        reviewedHash = '';
        reviewState = null;
        refreshApprovalButtons();
      });
      // Follow successful upload and load the server-side draft, not the local file.
      const photoUploadObserver = new MutationObserver(() => {
        if (approvalCurrent() && photoMessage.textContent.includes('Surat loyihasi saqlandi')) {
          photoUploadObserver.disconnect();
          void refreshReview();
        }
      });
      photoUploadObserver.observe(photoMessage, { childList: true, characterData: true, subtree: true });
      void refreshReview();

      if (!issue.photo_url) {
        return;
      }

      const hint = document.createElement('p');
      hint.textContent = 'Surat yuklanmoqda…';

      const img = document.createElement('img');
      img.alt = 'Yopiq murojaat surati';

      detail.append(hint, img);

      const id = Number(issue.id);

      if (!Number.isSafeInteger(id) || id <= 0) {
        return;
      }

      const currentNonce = nonce;
      const ctrl = new AbortController();

      controller = ctrl;

      try {
        const t = token();

        const res = await fetch(
          '/api/staff/issues/' + id + '/photo',
          {
            headers: {
              'X-Bino-Staff-Token': t
            },
            credentials: 'same-origin',
            cache: 'no-store',
            signal: ctrl.signal
          }
        );

        if (token() !== t || !res.ok) {
          throw Error('Foto ochilmadi');
        }

        const blob = await res.blob();

        if (
          blob.type !== 'image/jpeg' ||
          blob.size > 8 * 1024 * 1024 ||
          !blob.size
        ) {
          throw Error('Foto noto‘g‘ri');
        }

        if (
          nonce !== currentNonce ||
          !img.isConnected
        ) {
          return;
        }

        photoUrl = URL.createObjectURL(blob);
        img.src = photoUrl;

        hint.remove();

      } catch {
        if (
          nonce === currentNonce &&
          hint.isConnected
        ) {
          hint.textContent =
            'Suratni ochib bo‘lmadi';
        }

      } finally {
        if (controller === ctrl) {
          controller = null;
        }
      }
    }

    btn.addEventListener('click', async () => {
      if (!await verify()) {
        return;
      }

      dialog.showModal();

      msg.textContent = 'Murojaatlar yuklanmoqda…';

      cleanPhoto();
      list.replaceChildren();
      detail.replaceChildren();

      try {
        const expectedToken = token();
        const res = await api('/staff/issues');
        const data = await res.json();

        if (
          token() !== expectedToken ||
          !dialog.open ||
          !isAdmin
        ) {
          return;
        }

        const issues = Array.isArray(data)
          ? data
          : data && Array.isArray(data.issues)
            ? data.issues
            : null;

        if (!issues) {
          throw Error('API javob shakli noma’lum');
        }

        msg.textContent =
          'Jami: ' + issues.length + ' murojaat. Nashr qilish hozircha bloklangan.';

        for (const issue of issues) {
          const b = document.createElement('button');

          b.type = 'button';
          b.dataset.issueId = String(issue.id);

          b.textContent =
            '#' + issue.id + ' · ' +
            (issue.moderation_status || 'PENDING') +
            ' · ' +
            (issue.title || 'Sarlavhasiz');

          b.addEventListener('click', () => {
            review(issue);
          });

          list.append(b);
        }

        if (!issues.length) {
          list.textContent = 'Murojaat topilmadi.';
        }

      } catch (e) {
        msg.textContent = 'Yuklanmadi: ' + e.message;
      }
    });

    closeBtn.addEventListener('click', () => {
      dialog.close();
    });

    dialog.addEventListener('close', () => { cleanPhoto(); list.replaceChildren(); detail.replaceChildren(); });

    let verifying = false;

    async function monitor() {
      const current = token();

      if (
        current === recognizedToken ||
        verifying
      ) {
        return;
      }

      recognizedToken = current;
      verifying = true;

      try {
        await verify();
      } finally {
        verifying = false;
      }
    }

    monitor();
    setInterval(() => {
    if (!document.hidden) {
        monitor();
    }
}, 1500);

document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
        monitor();
    }
});;

    window.addEventListener(
      'pagehide',
      cleanPhoto
    );
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      init,
      { once: true }
    );
  } else {
    init();
  }
})();

;
/* === internal-ops-link-v134.js === */
'use strict';
(() => {
  let old = null;
  let link = null;
  const label=()=>document.documentElement.lang==='ru'?'⚙ Внутренний мониторинг':'⚙ Ichki monitoring';
  function check() {
    const token = sessionStorage.getItem('bino_staff');
    if (token === old) return;
    old = token;
    if (link) { link.remove(); link=null; }
    if (!token) return;
    fetch('/api/staff/me', {headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(user=>{
        if(sessionStorage.getItem('bino_staff') !== token || !user || user.role!=='admin')return;
        link=document.createElement('a');link.href='/staff/ops';link.textContent=label();
        link.className='sidebar-tab';
        document.getElementById('admin-tools').append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  check();
  setInterval(check, 1500);
})();

;
/* === internal-teams-link-v135.js === */
'use strict';
(() => {
  let lastToken=null, link=null;
  const label=()=>document.documentElement.lang==='ru'?'👷 Команды · v135':'👷 Jamoalar · v135';
  function sync(){
    const token=sessionStorage.getItem('bino_staff');
    if(token===lastToken)return;
    lastToken=token;
    if(link){link.remove();link=null;}
    if(!token)return;
    fetch('/api/staff/me',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(user=>{
        if(sessionStorage.getItem('bino_staff')!==token || !user || !['admin','worker'].includes(user.role))return;
        const nav=document.getElementById('wp73-sidebar-more')||document.getElementById('worker-tabs');
        if(!nav)return;
        link=document.createElement('a');link.href='/staff/teams';link.className='sidebar-tab';
        link.textContent=label();
        nav.append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  sync();setInterval(sync,2000);
})();

;
/* === internal-dispatch-link-v136.js === */
'use strict';
(() => {
  let lastToken=null,link=null;
  const label=()=>document.documentElement.lang==='ru'?'📬 Диспетчерская · v136':'📬 Dispatch · v136';
  function sync(){
    const token=sessionStorage.getItem('bino_staff');
    if(token===lastToken)return;
    lastToken=token;
    if(link){link.remove();link=null;}
    if(!token)return;
    fetch('/api/staff/me',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(user=>{
        if(sessionStorage.getItem('bino_staff')!==token||!user||!['admin','worker'].includes(user.role))return;
        const nav=document.getElementById('wp73-sidebar-more')||document.getElementById('worker-tabs');
        if(!nav)return;
        link=document.createElement('a');link.href='/staff/dispatch-center';
        link.className='sidebar-tab';link.textContent=label();nav.append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  sync();setInterval(sync,2000);
})();

;
/* === internal-moderation-link-v137.js === */
'use strict';
(() => {
  let last=null, link=null;
  const label=()=>document.documentElement.lang==='ru'?'🖼 Модерация · v137':'🖼 Moderatsiya · v137';
  function sync(){
    const token=sessionStorage.getItem('bino_staff');
    if(token===last)return;
    last=token;
    if(link){link.remove();link=null;}
    if(!token)return;
    fetch('/api/staff/me',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(me=>{
        if(sessionStorage.getItem('bino_staff')!==token||!me||me.role!=='admin')return;
        const nav=document.getElementById('wp73-sidebar-more')||document.getElementById('worker-tabs');
        if(!nav)return;
        link=document.createElement('a');link.href='/staff/moderation-center';
        link.className='sidebar-tab';link.textContent=label();nav.append(link);
      }).catch(()=>{});
  }
  new MutationObserver(()=>{if(link)link.textContent=label();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  sync();setInterval(sync,2000);
})();

;
/* === ui-upgrade-v154.js === */
/* BINO SIGNAL V154 — Fixed Dark Theme */
(function () {
  try {
    localStorage.removeItem("bino_v154_theme");
  } catch (e) {}
  document.documentElement.removeAttribute("data-v154-theme");
  document.documentElement.dataset.theme = "dark";
})();
