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

// Both submission forms use the same pixel and upload limits.
const uploadPhotoLimit = 6 * 1024 * 1024;
function resizeReportPhoto(source, width, height) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1800 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d', {alpha: false});
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob?.type === 'image/jpeg' && blob.size <= uploadPhotoLimit) resolve(blob);
            else reject(new Error('JPEG conversion failed'));
        }, 'image/jpeg', 0.82);
    });
}

async function compressReportPhoto(file) {
    if (!file.type.startsWith('image/') || file.size > 32 * 1024 * 1024) throw Error('Invalid image');
    const image = new Image();
    const source = URL.createObjectURL(file);
    const canUploadOriginal = file.size <= uploadPhotoLimit && !/^image\/hei[cf]/i.test(file.type);
    try {
        image.src = source;
        await image.decode();
        const {naturalWidth: width, naturalHeight: height} = image;
        const jpeg = await resizeReportPhoto(image, width, height);
        if (canUploadOriginal && Math.max(width, height) <= 1800 && jpeg.size >= file.size) return file;
        return new File([jpeg], file.name.replace(/\.[^.]+$/, '') + '.jpg', {type: 'image/jpeg'});
    } catch (error) {
        if (canUploadOriginal && image.naturalWidth && image.naturalWidth * image.naturalHeight <= 25_000_000) return file;
        throw error;
    } finally {
        URL.revokeObjectURL(source);
    }
}
