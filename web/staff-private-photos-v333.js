
(() => {
  'use strict';

  const selector = 'img[data-bino-private-photo]';
  const photoUrls = new Map();

  function release(img) {
    const url = photoUrls.get(img);

    if (url) {
      URL.revokeObjectURL(url);
      photoUrls.delete(img);
    }
  }

  async function loadPhoto(img) {
    if (img.dataset.binoPhotoStarted === '1') return;

    img.dataset.binoPhotoStarted = '1';

    const issueId = img.dataset.binoPrivatePhoto;

    if (!/^[1-9]\d*$/.test(issueId || '')) return;

    let token;

    try {
      token = sessionStorage.getItem('bino_staff');
    } catch {
      return;
    }

    if (!token) return;

    try {
      const response = await fetch(
        '/api/staff/issues/' + issueId + '/photo',
        {
          method: 'GET',
          headers: {
            'X-Bino-Staff-Token': token
          },
          cache: 'no-store',
          credentials: 'same-origin'
        }
      );

      if (!response.ok) {
        throw new Error('Photo request failed');
      }

      const blob = await response.blob();

      if (blob.type !== 'image/jpeg') {
        throw new Error('Unexpected image type');
      }

      if (!img.isConnected) return;

      if (
        sessionStorage.getItem('bino_staff') !== token
      ) {
        return;
      }

      const url = URL.createObjectURL(blob);

      photoUrls.set(img, url);
      img.src = url;

    } catch {
      if (img.isConnected) {
        img.title = document.documentElement.lang === 'ru' ? 'Не удалось загрузить фото' : 'Rasmni yuklab bo‘lmadi';
      }
    }
  }

  function scan(root) {
    if (!(root instanceof Element)) return;

    if (root.matches(selector)) {
      loadPhoto(root);
    }

    root.querySelectorAll(selector).forEach(loadPhoto);
  }

  function releaseRemoved(root) {
    if (!(root instanceof Element)) return;

    if (root.matches(selector)) {
      release(root);
    }

    root.querySelectorAll(selector).forEach(release);
  }

  function init() {
    if (!document.body) return;

    const observer = new MutationObserver(records => {
      for (const record of records) {
        record.removedNodes.forEach(releaseRemoved);
        record.addedNodes.forEach(scan);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    scan(document.body);

    window.addEventListener('pagehide', () => {
      observer.disconnect();

      for (const url of photoUrls.values()) {
        URL.revokeObjectURL(url);
      }

      photoUrls.clear();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      init,
      { once: true }
    );
  } else {
    init();
  }
})();
