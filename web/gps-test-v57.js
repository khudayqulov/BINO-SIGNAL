/* BINO SIGNAL GPS diagnostic: external script required by strict CSP. */
(()=>{'use strict';const $=id=>document.getElementById(id);let watch=null,timer=null,best=Infinity;
const say=(v,bad=false)=>{$('result').textContent=v;$('result').classList.toggle('bad',bad)};
const stop=()=>{if(watch!==null&&navigator.geolocation)navigator.geolocation.clearWatch(watch);if(timer!==null)clearTimeout(timer);watch=null;timer=null;$('stop').disabled=true;$('start').disabled=false};
$('secure').textContent=window.isSecureContext?'Ha':'Yo‘q';
$('start').addEventListener('click',()=>{stop();best=Infinity;
 if(!window.isSecureContext){say('HTTPS yoki localhost talab qilinadi.',true);return}
 if(!navigator.geolocation){say('Brauzer GPS xizmatini qo‘llab-quvvatlamaydi.',true);return}
 $('status').textContent='Qidirilmoqda';$('start').disabled=true;$('stop').disabled=false;
 watch=navigator.geolocation.watchPosition(pos=>{const {latitude:lat,longitude:lon,accuracy:a}=pos.coords;
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isFinite(a)||a<=0)return;
  if(a<best){best=a;$('accuracy').textContent='±'+Math.round(a)+' m';$('coords').textContent=lat.toFixed(5)+', '+lon.toFixed(5);}
  $('status').textContent='O‘lchandi';say(a>80?'GPS taxminiy: ochiq hududda qayta tekshiring.':'GPS javobi olindi; tanlangan binoni qo‘lda tekshiring.');
 },error=>{say(error.code===1?'GPS ruxsati berilmagan.':error.code===3?'GPS javobi vaqtida kelmadi.':'GPS qurilmasida xato.',true);$('status').textContent='Xato';stop()},
 {enableHighAccuracy:true,maximumAge:0,timeout:16000});timer=setTimeout(()=>{stop();say('40 soniyalik sinov tugadi.')},40000);
 });$('stop').addEventListener('click',()=>{stop();say('GPS to‘xtatildi.')});
 $('clear').addEventListener('click',()=>{stop();best=Infinity;$('accuracy').textContent='—';$('coords').textContent='—';$('status').textContent='Tayyor';say('Ma’lumotlar tozalandi.')});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});window.addEventListener('pagehide',stop);
})();
