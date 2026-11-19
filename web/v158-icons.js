/* V158: self-contained modern line icons. Preserves existing gold theme and event handlers. */
(() => {
  'use strict';
  const shapes = {
    pen:'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z',
    list:'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
    shield:'M12 2 20 5v6c0 5-3 8-8 11C7 19 4 16 4 11V5z',
    map:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z M12 10h.01',
    megaphone:'m3 11 18-5v12L3 13v-2Z M7 14l2 7h4l-2-6',
    user:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
    camera:'M4 7h4l2-3h4l2 3h4v13H4z M12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    folder:'M3 5h7l2 3h9v12H3z',
    key:'M15 7a5 5 0 1 0-5 5l2 2v3h3v3h3v-5l-5-5',
    bot:'M12 2v3 M5 8h14v12H5z M2 12h3 M19 12h3 M9 13h.01 M15 13h.01 M9 17h6',
    lock:'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
    search:'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16 M17 17l5 5',
    tools:'M14.7 6.3a5 5 0 0 0-6.4 6.4L3 18l3 3 5.3-5.3a5 5 0 0 0 6.4-6.4l-3.3 1-2-2 1.3-3Z',
    inbox:'M3 4h18v16H3z M3 14h5l2 3h4l2-3h5',
    bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
    phone:'M6 2h12v20H6z M11 18h2',
    worker:'M4 20h16 M6 13a6 6 0 0 1 12 0 M12 7V3 M5 14h14',
    chat:'M4 4h16v12H9l-5 4z',
    archive:'M3 4h18v5H3z M5 9v12h14V9 M10 14h4',
    people:'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M2 21v-3a6 6 0 0 1 12 0v3 M17 12a4 4 0 1 0 0-8 M16 15a6 6 0 0 1 6 6'
  };
  const map = new Map([['✍️','pen'],['📋','list'],['👤','user'],['📣','megaphone'],['📍','map'],['🗺️','map'],['📷','camera'],['📸','camera'],['📁','folder'],['🔑','key'],['🤖','bot'],['🔒','lock'],['🔐','lock'],['🔎','search'],['🛠️','tools'],['📥','inbox'],['🔔','bell'],['📲','phone'],['👷','worker'],['💬','chat'],['🗄️','archive'],['👥','people']]);
  const ns='http://www.w3.org/2000/svg';
  function makeIcon(key) {
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.9');
    svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    svg.classList.add('bino-v158-icon');
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d',shapes[key]);
    svg.append(path);
    return svg;
  }
  function init(){
    // Icons are replaced only in dedicated icon-only spans. No labels, i18n
    // text nodes or interactive elements are rewritten.
    document.querySelectorAll('.bs76-card-symbol,.first-login-icon,.citizen-v32-icon,.worker-welcome-icon,.staff-identity-icon,.staff-icon-button,.wp70-tool-icon,.directory-avatar,.bs76-action-icon,.profile-top-icon').forEach(el=>{
      const key=map.get(el.textContent.trim());
      if(!key || el.querySelector('svg')) return;
      el.replaceChildren(makeIcon(key));
      el.setAttribute('aria-hidden','true');
    });
    // Decorative leading emoji in fixed buttons retain original translation text.
    document.querySelectorAll('[data-bino-v158-icon]').forEach(el=>{
      const key=el.dataset.binoV158Icon;
      if(!shapes[key] || el.querySelector('.bino-v158-icon')) return;
      el.prepend(makeIcon(key));
    });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
