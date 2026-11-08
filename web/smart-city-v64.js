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
