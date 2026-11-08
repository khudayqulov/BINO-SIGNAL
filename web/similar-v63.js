/* Duplicate suggestions never prevent legitimate separate reports. */
(() => {
'use strict';const form=document.getElementById('report-form'),host=document.getElementById('smart63-similar');
if(!form||!host)return;
let timer,previous='',seq=0;
const fields=['category','title','address','building_id','lat','lng'];
async function update(){
 const f=new FormData(form),id=++seq;
 const category=String(f.get('category')||''),title=String(f.get('title')||''),address=String(f.get('address')||'');
 if(!category||title.length<5||(!address&& !f.get('lat')&&!f.get('building_id'))){host.hidden=true;return;}
 const params=new URLSearchParams({category,title,address});
 for(const key of ['building_id','lat','lng'])if(f.get(key))params.set(key,String(f.get(key)));
 const raw=params.toString();if(raw===previous)return;previous=raw;
 try{
  const r=await fetch('/api/similar-issues?'+params.toString(),{cache:'no-store'});
  if(!r.ok)throw Error('So‘rov bajarilmadi');const data=await r.json();if(id!==seq)return;
  const box=document.getElementById('smart63-similar-list');box.replaceChildren();
  for(const issue of data.similar||[]){
   const a=document.createElement('a');a.href='#issues';a.textContent=`${window.BinoIssueLocation.label(issue)} · ${issue.title} · ${issue.votes} ta tasdiq`;a.title=issue.code;
   a.addEventListener('click',e=>{e.preventDefault();document.querySelector('[data-page="issues"]')?.click();});box.append(a);
  }
  host.hidden=!box.childElementCount;
 }catch{host.hidden=true;}
}
function schedule(){clearTimeout(timer);timer=setTimeout(update,650);}
form.addEventListener('input',e=>{if(e.target.matches('[name="category"],[name="title"],[name="address"]'))schedule();});
form.addEventListener('change',schedule);
})();
