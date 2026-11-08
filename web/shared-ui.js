/* BINO SIGNAL common browser helpers – loaded once per page before app.js or staff.js. */
'use strict';
(function (global) {
    const escapeMap = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
    global.BinoShared = Object.freeze({
        select: selector => document.querySelector(selector),
        selectAll: selector => [...document.querySelectorAll(selector)],
        escapeHtml: value => String(value ?? '').replace(/[&<>"']/g, character => escapeMap[character]),
        element: (tag, html) => {
            const node = document.createElement(tag);
            node.innerHTML = html;
            return node;
        },
        toast: message => {
            const node = document.querySelector('#toast');
            if (!node) return;
            node.textContent = message;
            node.style.display = 'block';
            clearTimeout(global.binoToast);
            global.binoToast = setTimeout(() => { node.style.display = 'none'; }, 4000);
        }
    });
})(window);
