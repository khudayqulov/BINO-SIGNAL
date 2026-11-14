(()=>{'use strict';
let token=sessionStorage.getItem('bino_ads_v138_token')||'';
let loginCooldownUntil=Number(sessionStorage.getItem('bino_ads_v138_cooldown')||0);
function cooldownDisplay(){
 const left=Math.max(0,Math.ceil((loginCooldownUntil-Date.now())/1000));
 const button=$('login-form').querySelector('button');
 if(left>0){
   button.disabled=true;
   notice('Kirish vaqtincha cheklangan: '+left+' soniya qoldi.');
 }else if(button.disabled && $('workspace').hidden){
   button.disabled=false;
   sessionStorage.removeItem('bino_ads_v138_cooldown');
   notice('Cheklov muddati tugadi. Parolni tekshirib, bir marta kiring.');
 }
}
const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat('uz-UZ').format(Number(n||0))+' so‘m';
const node=(tag,text,cls)=>{const el=document.createElement(tag);el.textContent=text==null?'':String(text);if(cls)el.className=cls;return el};
const notice=t=>$('notice').textContent=t||'';
async function api(path,opts={}){
 const headers={'X-Bino-Ads-Token':token,...(opts.headers||{})};
 if(opts.body && !(opts.body instanceof FormData))headers['Content-Type']='application/json';
 const r=await fetch(path,{...opts,headers,cache:'no-store'});
 if(r.status===401||r.status===403){if(path!=='/api/ads/admin/login'){token='';sessionStorage.removeItem('bino_ads_v138_token');loginView();}}
 if(!r.ok){
   let msg='HTTP '+r.status;
   try{msg=(await r.json()).detail||msg}catch{}
   if(r.status===429 && path==='/api/ads/admin/login'){
     const headerSeconds=Number(r.headers.get('Retry-After'));
     const seconds=Number.isFinite(headerSeconds)&&headerSeconds>0?Math.ceil(headerSeconds):60;
     loginCooldownUntil=Date.now()+seconds*1000;
     sessionStorage.setItem('bino_ads_v138_cooldown',String(loginCooldownUntil));
     msg='Kirish urinishlari limiti tugadi. '+seconds+' soniyadan keyin qayta urinib ko‘ring.';
   }
   throw Error(typeof msg==='string'?msg:JSON.stringify(msg));
 }
 return r.headers.get('content-type')?.includes('json')?r.json():r;
}
function loginView(){const yes=!!token;$('login-panel').hidden=yes;$('workspace').hidden=!yes;$('logout').hidden=!yes}
function payload(form){const data=Object.fromEntries(new FormData(form));for(const k of ['advertiser_id','campaign_id','amount_som','price_som'])if(k in data)data[k]=Number(data[k]);return data}
async function submit(form,route,onDone){const button=form.querySelector('button[type=submit],button:not([type])');if(button)button.disabled=true;try{await api(route,{method:'POST',body:JSON.stringify(payload(form))});form.reset();notice('Saqlandi');await onDone()}catch(e){notice(e.message)}finally{if(button)button.disabled=false}}
function fillSelect(id,rows,caption){const el=$(id);el.replaceChildren();if(!rows.length){const opt=new Option(caption,'');el.add(opt);return}for(const r of rows)el.add(new Option(r.name||r.title,String(r.id)))}
function record(title,details){const d=node('div');d.append(node('strong',title),node('small',details));return d}
async function refresh(){
 if(!token)return;
 try{
  const [d,b,c,p,e]=await Promise.all(['dashboard','advertisers','campaigns','payments','expenses'].map(x=>api('/api/ads/admin/'+x)));
  for(const [key,val] of Object.entries({revenue:money(d.revenue_som),expenses:money(d.expenses_som),profit:money(d.profit_som),active:d.campaigns_active,views:d.views,clicks:d.clicks}))$(key).textContent=val;
  fillSelect('business-select',b,'Avval biznes qo‘shing');
  fillSelect('payment-campaign',c,'Avval reklama qo‘shing');
  $('business-list').replaceChildren(...(b.length?b.map(x=>{const el=node('div',null,'record');el.append(record(x.name,[x.contact_name,x.contact_phone].filter(Boolean).join(' · ')));return el}):[node('p','Bizneslar hali yo‘q')]));
  $('campaign-list').replaceChildren(...(c.length?c.map(x=>{
   const el=node('div',null,'record');el.append(record(x.title,x.advertiser+' · '+money(x.paid_som)+' / '+money(x.price_som)+' · '+x.views+' ko‘rish · '+x.clicks+' bosish'));
   const sel=node('select');sel.setAttribute('aria-label',x.title+' holati');for(const st of ['draft','active','paused'])sel.add(new Option(({draft:'Qoralama',active:'Faol',paused:'To‘xtatilgan'})[st],st));sel.value=x.status;
   sel.addEventListener('change',async()=>{try{await api('/api/ads/admin/campaigns/'+x.id,{method:'PATCH',body:JSON.stringify({status:sel.value})});notice('Holat yangilandi');await refresh()}catch(e){notice(e.message)}});el.append(sel);return el
  }):[node('p','Hali reklama yo‘q')]));
  $('payment-list').replaceChildren(...(p.length?p.map(x=>{const el=node('div',null,'record');el.append(record(money(x.amount_som),'Kampaniya #'+x.campaign_id+' · '+x.method+' · '+x.note));return el}):[node('p','To‘lovlar yo‘q')]));
  $('expense-list').replaceChildren(...(e.length?e.map(x=>{const el=node('div',null,'record');el.append(record(money(x.amount_som),x.category+' · '+x.note));return el}):[node('p','Xarajatlar yo‘q')]));
 }catch(e){notice(e.message)}
}
$('login-form').addEventListener('submit',async ev=>{
 ev.preventDefault();
 if(Date.now()<loginCooldownUntil){
   notice('Kirish vaqtincha cheklangan. '+Math.ceil((loginCooldownUntil-Date.now())/1000)+' soniyadan keyin urinib ko‘ring.');
   return;
 }
 const button=ev.currentTarget.querySelector('button');
 button.disabled=true;
 try{
   const r=await api('/api/ads/admin/login',{method:'POST',body:JSON.stringify(payload(ev.currentTarget))});
   token=r.token;
   sessionStorage.setItem('bino_ads_v138_token',token);
   ev.currentTarget.reset();
   loginView();
   notice('Xush kelibsiz');
   await refresh();
 }catch(e){notice(e.message)}
 finally{button.disabled=Date.now()<loginCooldownUntil}
});
$('logout').addEventListener('click',async()=>{try{await api('/api/ads/admin/logout',{method:'POST'})}catch{}token='';sessionStorage.removeItem('bino_ads_v138_token');loginView();notice('Chiqildi')});
document.querySelectorAll('[data-tab]').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('selected',x===btn));document.querySelectorAll('[data-panel]').forEach(x=>x.hidden=x.dataset.panel!==btn.dataset.tab)}));
$('business-form').addEventListener('submit',ev=>{ev.preventDefault();submit(ev.currentTarget,'/api/ads/admin/advertisers',refresh)});
$('payment-form').addEventListener('submit',ev=>{ev.preventDefault();submit(ev.currentTarget,'/api/ads/admin/payments',refresh)});
$('expense-form').addEventListener('submit',ev=>{ev.preventDefault();submit(ev.currentTarget,'/api/ads/admin/expenses',refresh)});
$('campaign-form').addEventListener('submit',async ev=>{
 ev.preventDefault();const f=ev.currentTarget;const btn=f.querySelector('button');btn.disabled=true;
 try{
  const data=payload(f);const file=$('campaign-image').files[0];
  if(file){const fd=new FormData();fd.append('media',file);const uploaded=await api('/api/ads/admin/upload',{method:'POST',body:fd});data.image_url=uploaded.image_url}
  await api('/api/ads/admin/campaigns',{method:'POST',body:JSON.stringify(data)});
  f.reset();notice('Reklama qo‘shildi');await refresh();
 }catch(e){notice(e.message)}finally{btn.disabled=false}
});
$('report').addEventListener('click',async e=>{e.preventDefault();try{const r=await api('/api/ads/admin/report.csv');const blob=await r.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='bino_ads_v138.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){notice(e.message)}});
loginView();cooldownDisplay();setInterval(cooldownDisplay,1000);if(token)api('/api/ads/admin/me').then(refresh).catch(e=>notice(e.message));
})();