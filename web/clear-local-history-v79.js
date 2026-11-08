"use strict";
const button=document.getElementById("clear");
button.addEventListener("click",()=>{
    const out=document.getElementById("result");
    if(!window.indexedDB){out.textContent="IndexedDB mavjud emas.";return;}
    button.disabled=true;
    out.textContent="Tozalanmoqda...";
    const request=indexedDB.deleteDatabase("bino-offline-v62");
    request.onsuccess=()=>{out.textContent="✅ Shu brauzerdagi oflayn vazifalar va qaydlar tozalandi.";button.disabled=false;};
    request.onerror=()=>{out.textContent="Xato: boshqa BINO SIGNAL tablarini yopib qayta urinib ko‘ring.";button.disabled=false;};
    request.onblocked=()=>{out.textContent="Boshqa BINO SIGNAL tablari ochiq. Ularni yopib qayta urinib ko‘ring.";button.disabled=false;};
});
