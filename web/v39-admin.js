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
