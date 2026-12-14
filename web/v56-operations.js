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
