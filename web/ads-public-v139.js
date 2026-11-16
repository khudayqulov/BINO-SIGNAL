/* BINO SIGNAL v139: citizen local advertisements and voluntary Web Push. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const displayStatus = message => { byId('push-status').textContent = message; };
  const optInKey = 'bino_ads_push_opt_in_v139';

  function isOptedIn() {
    try { return localStorage.getItem(optInKey) === '1'; }
    catch { return false; }
  }
  function setOptIn(enabled) {
    try {
      if (enabled) localStorage.setItem(optInKey, '1');
      else localStorage.removeItem(optInKey);
    } catch { /* privacy mode: server-side opt-out still works */ }
  }

  async function api(path, options = {}) {
    const response = await fetch(path, { cache: 'no-store', ...options });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(typeof data.detail === 'string'
        ? data.detail : 'So‘rov xatosi (HTTP ' + response.status + ')');
    }
    return response.json();
  }

  function card(ad) {
    const link = document.createElement('a');
    link.className = 'ad-card';
    if (!/^\/ads\/go\/[1-9][0-9]*$/.test(ad.click_url || '')) return null;
    link.href = ad.click_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer sponsored';
    link.setAttribute('aria-label', 'Reklama: ' + ad.title);
    if (/^\/ads\/media\/[a-f0-9]{32}\.webp$/.test(ad.image_url || '')) {
      const img = document.createElement('img');
      img.src = ad.image_url;
      img.alt = 'Reklama tasviri';
      img.loading = 'lazy';
      link.append(img);
    } else {
      const cover = document.createElement('div');
      cover.className = 'ad-cover';
      cover.textContent = '✦';
      cover.setAttribute('aria-hidden', 'true');
      link.append(cover);
    }
    const info = document.createElement('span');
    info.className = 'ad-info';
    for (const [tag, className, text] of [
      ['span', 'ad-flag', 'REKLAMA'],
      ['strong', '', ad.title],
      ['p', '', ad.description || 'Mahalliy biznes taklifi'],
      ['small', '', 'Muddat: ' + ad.end_date],
      ['span', 'ad-open', 'Batafsil ko‘rish ↗'],
    ]) {
      const el = document.createElement(tag);
      if (className) el.className = className;
      el.textContent = text;
      info.append(el);
    }
    link.append(info);
    return link;
  }

  let loadingAds = false;
  async function loadAds() {
    if (loadingAds) return;
    loadingAds = true;
    const button = byId('refresh-ads');
    button.disabled = true;
    try {
      const data = await api('/api/ads/public/list');
      const list = Array.isArray(data.items) ? data.items : [];
      const nodes = list.map(card).filter(Boolean);
      byId('ads-list').replaceChildren(...nodes);
      if (!nodes.length) {
        const empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = 'Hozircha faol reklama yo‘q. Yangi takliflar shu yerda paydo bo‘ladi.';
        byId('ads-list').replaceChildren(empty);
      }
      byId('ad-count').textContent = nodes.length + ' ta reklama';
    } catch {
      const error = document.createElement('p');
      error.className = 'empty';
      error.textContent = 'Reklamalarni yuklab bo‘lmadi. Internetni tekshirib, “Yangilash” tugmasini bosing.';
      byId('ads-list').replaceChildren(error);
      byId('ad-count').textContent = '—';
    } finally { button.disabled = false; loadingAds = false; }
  }

  function pushSupported() {
    return window.isSecureContext && 'Notification' in window &&
      'serviceWorker' in navigator && 'PushManager' in window;
  }
  function fromBase64Url(base64) {
    const pad = '='.repeat((4 - base64.length % 4) % 4);
    const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, ch => ch.charCodeAt(0));
  }
  async function existingSubscription() {
    if (!('serviceWorker' in navigator)) return null;
    const registration = await navigator.serviceWorker.getRegistration('/');
    return registration ? registration.pushManager.getSubscription() : null;
  }

  async function updatePushUI() {
    const enabled = isOptedIn();
    byId('enable-ads-push').hidden = enabled;
    byId('disable-ads-push').hidden = !enabled;
    if (!pushSupported()) {
      byId('enable-ads-push').disabled = true;
      displayStatus('Bu brauzer Web Pushni qo‘llamaydi yoki HTTPS mavjud emas.');
      return;
    }
    try {
      const config = await api('/api/ads/push/config');
      if (!config.available) {
        byId('enable-ads-push').disabled = true;
        displayStatus('Reklama push xabarlari serverda hali yoqilmagan. Reklamalarni hozir ko‘rishingiz mumkin.');
        return;
      }
      byId('enable-ads-push').disabled = Notification.permission === 'denied';
      if (Notification.permission === 'denied') {
        displayStatus('Brauzer bildirishnomani bloklagan. Ruxsatni brauzer sozlamalaridan o‘zgartirish mumkin.');
      } else {
        displayStatus(enabled
          ? 'Reklama xabarlari shu qurilmada yoqilgan. Xohlagan payt o‘chirishingiz mumkin.'
          : 'Yangi reklamalar haqida bildirishnoma olish uchun “Yoqish” tugmasini bosing.');
      }
    } catch {
      displayStatus('Push holatini tekshirib bo‘lmadi. Keyinroq urinib ko‘ring.');
    }
  }

  byId('enable-ads-push').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (!pushSupported()) throw new Error('Bu qurilmada Web Push ishlamaydi');
      const config = await api('/api/ads/push/config');
      if (!config.available || !config.public_key) {
        throw new Error('Server Web Push xabarlarini hali qo‘llab-quvvatlamaydi');
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        throw new Error('Bildirishnomaga ruxsat berilmadi');
      }
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: fromBase64Url(config.public_key),
        });
      }
      const data = subscription.toJSON();
      if (!data.endpoint || !data.keys?.p256dh || !data.keys?.auth) {
        throw new Error('Brauzer push obunasini yaratib bo‘lmadi');
      }
      await api('/api/ads/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: data.endpoint, p256dh: data.keys.p256dh, auth: data.keys.auth,
        }),
      });
      setOptIn(true);
      displayStatus('Reklama xabarlari yoqildi.');
    } catch (error) {
      displayStatus(error.message || 'Bildirishnomani yoqib bo‘lmadi.');
    } finally { await updatePushUI(); }
  });

  byId('disable-ads-push').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const subscription = await existingSubscription();
      if (subscription) {
        await api('/api/ads/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
      }
      // Do not unsubscribe the browser PushManager: the same origin's push
      // subscription can also be used for staff task notifications.
      setOptIn(false);
      displayStatus('Reklama xabarlari o‘chirildi.');
    } catch (error) {
      displayStatus(error.message || 'O‘chirishda xatolik. Qayta urinib ko‘ring.');
    } finally { await updatePushUI(); }
  });

  byId('refresh-ads').addEventListener('click', loadAds);
  // An ad published by admin appears when a visitor opens or returns to this page.
  // Refresh once per minute only while this tab is visible; no push permission needed.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadAds();
  });
  window.setInterval(() => { if (!document.hidden) loadAds(); }, 60_000);
  loadAds();
  updatePushUI();
})();
