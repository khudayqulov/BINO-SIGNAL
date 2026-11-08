/* Public, admin-approved employee profiles only — no phone/login/private detail. */
'use strict';
(function(){
    const grid=document.getElementById('employees-grid');
    const search=document.getElementById('employees-search');
    const counter=document.getElementById('employees-counter');
    const safe=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const russian=()=>document.documentElement.lang==='ru';
    let members=[];
    function ratingCard(p){
        const count=Number(p.ratings_count)||0;
        const avg=p.average_stars==null?null:Number(p.average_stars);
        const title=russian()?'Оценки выполненных обращений':'Bajarilgan murojaatlar bahosi';
        const caption=russian()?`${count} оценок по обращениям`:`${count} ta murojaat bahosi`;
        const starLine=avg==null?'☆☆☆☆☆':`<span class="v25-stars-fill" style="width:${Math.min(100,Math.max(0,avg/5*100))}%">★★★★★</span><span class="v25-stars-back">★★★★★</span>`;
        const rows=[5,4,3,2,1].map(n=>{
            const c=Number((p.rating_breakdown||{})[String(n)])||0;
            const width=count?Math.round(c/count*100):0;
            return `<div class="v25-rating-row"><span>${n}★</span><span class="v25-rating-bar"><i style="width:${width}%"></i></span><span>${c}</span></div>`;
        }).join('');
        return `<div class="v25-rating-card" aria-label="${safe(title)}: ${avg==null?'—':avg.toFixed(2)+' / 5'}"><div class="v25-rating-head"><span><small>${safe(title)}</small><strong>${avg==null?'—':avg.toFixed(1)} <small>/5</small></strong></span><span class="v25-stars">${starLine}</span></div><small class="v25-rating-count">${safe(caption)}</small><div class="v25-rating-rows">${rows}</div><small class="v25-rating-footnote">${russian()?'Оценки относятся к заявкам, включая работу бригад.':'Baho xodimga shaxsan emas, u qatnashgan murojaatga berilgan.'}</small></div>`;
    }

    function render(){
        const q=search.value.trim().toLocaleLowerCase();
        const people=members.filter(p=>[p.name,p.position,p.organization,p.specialization,p.about,p.public_phone].some(s=>String(s||'').toLocaleLowerCase().includes(q)));
        counter.textContent=russian()?`${people.length} сотрудников`:`${people.length} nafar xodim`;
        if(!people.length){grid.innerHTML=`<div class="employees-empty">👷 ${members.length?(russian()?'По запросу ничего не найдено.':'Qidiruv bo‘yicha xodim topilmadi.'):(russian()?'Подтверждённые сотрудники скоро появятся здесь.':'Tasdiqlangan xodimlar shu yerda ko‘rinadi.')}</div>`;return;}
        grid.innerHTML=people.map(p=>`<details class="employee-card employee-disclosure"><summary class="employee-compact"><span class="employee-avatar">${p.photo_url?`<img loading="lazy" src="${safe(p.photo_url)}" alt="">`:'👷'}</span><span class="employee-compact-info"><strong>${safe(p.name)}</strong><small>${safe(p.direction_badge?.icon||'🛠️')} ${safe(p.specialization||p.position||'—')}</small></span><span class="employee-compact-score">${p.average_stars==null?'☆':`⭐ ${Number(p.average_stars).toFixed(1)}`}</span><span class="employee-compact-arrow" aria-hidden="true">⌄</span></summary><div class="employee-expanded"><div class="employee-verified">✓ ${russian()?'Профиль подтверждён':'Tasdiqlangan profil'}</div><p>${safe(p.position||'')}</p><div class="employee-org">🏢 ${safe(p.organization||'—')}</div><div class="employee-scorebar"><div><span>${russian()?'✅ Выполнено':'✅ Bajarilgan'}</span><strong>${Number(p.completed_tasks||0)}</strong></div><div><span>${russian()?'📋 Всего задач':'📋 Jami vazifa'}</span><strong>${Number(p.total_tasks||0)}</strong></div><div><span>⭐ ${russian()?'Оценка':'Baho'}</span><strong>${p.average_stars==null?'—':Number(p.average_stars).toFixed(2)+'/5'}</strong></div></div>${ratingCard(p)}${p.public_phone?`<a class="employee-phone" href="tel:${safe(String(p.public_phone).replace(/[^+0-9]/g,''))}"><span>☎</span><span><small>${russian()?'Рабочий телефон':'Ish telefoni'}</small><strong>${safe(p.public_phone)}</strong></span></a>`:''}${p.work_hours?`<p>🕒 ${safe(p.work_hours)}</p>`:''}${p.about?`<p class="user-content">${safe(p.about)}</p>`:''}</div></details>`).join('');
    }
    window.binoLoadEmployees=async function(){
        grid.innerHTML=`<div class="employees-empty">${russian()?'Загрузка…':'Yuklanmoqda…'}</div>`;
        try{const res=await fetch('/api/employees',{cache:'no-store'});if(!res.ok)throw Error('HTTP '+res.status);members=await res.json();render();}
        catch(_){grid.innerHTML=`<div class="employees-empty">${russian()?'Не удалось загрузить список сотрудников. Повторите позже.':'Xodimlar ro‘yxati yuklanmadi. Keyinroq urinib ko‘ring.'}</div>`;}
    };
    search.addEventListener('input',render);
    // Translation on each citizen quick-toggle without modifying i18n.js internals.
    const btn=document.getElementById('lang-trigger');btn?.addEventListener('click',()=>{if(!document.getElementById('page-employees').classList.contains('hidden'))render();});
})();
