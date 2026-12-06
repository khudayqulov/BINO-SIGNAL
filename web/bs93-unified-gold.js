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
 const name=document.createElement('h2');
 const img=document.createElement('div');img.className='bs93-city-image';img.setAttribute('role','img');img.setAttribute('aria-label','Zarafshon tungi shahar manzarasi');
 const city=document.createElement('b');
 const region=document.createElement('small');img.append(city,region);
 const map=document.createElement('a');map.className='bs93-city-map';map.href='/map.html?return=%2F%23new';
 const note=document.createElement('p');note.className='bs93-city-note';
 area.append(name,img,map,note);grid.append(area);
 home.insertBefore(grid,stats?.nextSibling||null);
 const captions={
  uz:['Bizning shahar','Zarafshon shahri','Navoiy viloyati','⌖ Shahar xaritasini ochish ↗','Shahar manzarasi · A dizayni asosida'],
  ru:['Наш город','Зарафшан','Навоийская область','⌖ Открыть карту города ↗','Вид города · На основе концепции А']
 };
 function translate(){
  const parts=captions[document.documentElement.lang==='ru'?'ru':'uz'];
  name.textContent=parts[0];city.textContent=parts[1];region.textContent=parts[2];map.textContent=parts[3];note.textContent=parts[4];
 }
 new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 translate();
})();
