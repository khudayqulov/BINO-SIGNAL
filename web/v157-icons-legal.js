/* BINO SIGNAL V157 — accessible, local SVG icons and legal navigation. */
(()=>{
 const icons={
  pen:'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z',
  list:'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
  user:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  megaphone:'m3 11 18-5v12L3 13v-2Z M7 14l2 7h4l-2-6',
  lock:'M5 11h14v10H5z M8 11V7a4 4 0 1 1 8 0v4',
  bolt:'m13 2-9 12h7l-1 8 10-12h-7V2Z',
  water:'M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z',
  trash:'M3 6h18 M8 6V4h8v2 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  light:'M9 18h6 M10 22h4 M9 14a6 6 0 1 1 6 0c-1 1-1 2-1 4h-4c0-2 0-3-1-4Z',
  map:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z M12 10h.01',
  shield:'M12 2 20 5v6c0 5-3 8-8 11C7 19 4 16 4 11V5z',
  arrow:'M5 12h14 m-6-6 6 6-6 6'
 };
 const emoji=[[/^✍️?\s*/u,'pen'],[/^📋\s*/u,'list'],[/^👤\s*/u,'user'],[/^📣\s*/u,'megaphone'],[/^🔐\s*/u,'lock'],[/^⚡\s*/u,'bolt'],[/^💧\s*/u,'water'],[/^🗑️?\s*/u,'trash'],[/^💡\s*/u,'light'],[/^📍\s*/u,'map'],[/^🛡️?\s*/u,'shield']];
 const ns='http://www.w3.org/2000/svg';
 function svg(name){const s=document.createElementNS(ns,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('focusable','false');s.setAttribute('class','bino-v157-icon');const p=document.createElementNS(ns,'path');p.setAttribute('d',icons[name]);s.append(p);return s;}
 function upgrade(el){if(el.querySelector(':scope > .bino-v157-icon'))return;const t=[...el.childNodes].find(n=>n.nodeType===3 && n.textContent.trim());if(!t)return;const val=t.textContent;for(const [regex,name] of emoji){if(regex.test(val)){t.textContent=val.replace(regex,'');el.insertBefore(svg(name),t);return;}}}
 function init(){
  document.querySelectorAll('.bs76-card-symbol,.first-login-icon,.navbtn,.bino-local-ads-nav-v139,.role-pill,.auth-overline').forEach(upgrade);
  document.querySelectorAll('.footer').forEach(footer=>{if(footer.querySelector('.bino-v157-legal-links'))return;const nav=document.createElement('nav');nav.className='bino-v157-legal-links';nav.setAttribute('aria-label','Huquqiy ma’lumotlar');[['/static/legal/terms-v157.html','Foydalanish shartlari'],['/static/legal/privacy-v157.html','Maxfiylik siyosati']].forEach(([href,label])=>{const a=document.createElement('a');a.href=href;a.textContent=label;nav.append(a);});footer.append(nav);});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
