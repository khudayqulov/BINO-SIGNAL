/* BINO SIGNAL v93: rearrange only visual blocks; existing navigation, API and form logic remain. */
(()=>{'use strict';
 const home=document.getElementById('page-home');
 if(!document.body.classList.contains('bs93-gold-public')||!home)return;
 if(home.querySelector('.bs93-home-main-grid'))return;
 const stats=document.getElementById('public-stats');
 const headings=[...home.children].filter(x=>x.classList.contains('section-heading'));
 if(headings[0])headings[0].classList.add('bs93-stat-title');
 const recent=home.querySelector('.bs90-recent');
 const grid=document.createElement('section');grid.className='bs93-home-main-grid';grid.setAttribute('aria-label','Murojaatlar va shahar hududi');
 if(recent)grid.appendChild(recent);
 const area=document.createElement('aside');area.className='bs93-city-panel';
 const name=document.createElement('h2');name.textContent='Bizning shahar';
 const img=document.createElement('div');img.className='bs93-city-image';img.setAttribute('role','img');img.setAttribute('aria-label','Zarafshon tungi shahar manzarasi');
 const city=document.createElement('b');city.textContent='Zarafshon shahri';
 const region=document.createElement('small');region.textContent='Navoiy viloyati';img.append(city,region);
 const map=document.createElement('a');map.className='bs93-city-map';map.href='/map.html?return=%2F%23new';map.textContent='⌖ Shahar xaritasini ochish ↗';
 const note=document.createElement('p');note.className='bs93-city-note';note.textContent='Shahar manzarasi · A dizayni asosida';
 area.append(name,img,map,note);grid.append(area);
 home.insertBefore(grid,stats?.nextSibling||null);
 const captions=[['UZ','Bizning shahar','Zarafshon shahri','Navoiy viloyati','⌖ Shahar xaritasini ochish ↗'],['RU','Наш город','Зарафшан','Навоийская область','⌖ Открыть карту города ↗']];
 function translate(){let lang='uz';try{const l=localStorage.getItem('bino_lang')||localStorage.getItem('bino_language');if(l==='ru')lang='ru';}catch{}const parts=captions[lang==='ru'?1:0];name.textContent=parts[1];city.textContent=parts[2];region.textContent=parts[3];map.textContent=parts[4];}
 translate();document.getElementById('lang-trigger')?.addEventListener('click',()=>setTimeout(translate,120));
})();
