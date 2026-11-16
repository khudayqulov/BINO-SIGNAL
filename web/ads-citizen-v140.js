/* BINO SIGNAL v140 - current active ads count on citizen homepage. */
(() => {
  'use strict';
  const count = document.getElementById('bino-ads-count-v140');
  if (!count) return;
  let busy = false;
  async function refreshCount() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch('/api/ads/public/list', { cache:'no-store' });
      if (!response.ok) throw new Error('No public catalog');
      const data = await response.json();
      if (!Array.isArray(data.items)) throw new Error('Bad public catalog');
      const n = data.items.length;
      count.textContent = n ? '· ' + n + ' ta faol reklama' : '· Hozircha reklama yo‘q';
    } catch {
      count.textContent = '· Reklamalarni ko‘rish';
    } finally { busy = false; }
  }
  refreshCount();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCount();
  });
})();
