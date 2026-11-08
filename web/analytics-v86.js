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
