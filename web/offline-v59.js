/* BINO SIGNAL v59 — manually synced, per-account offline worker notes.
 * No authorization tokens, contact details, addresses or private task payloads
 * are stored in the offline cache. No background task mutations.
 */
(() => {
  'use strict';
  const root = document.getElementById('bino-offline-v59');
  if (!root) return;
  const standalone = root.hasAttribute('data-standalone');
  const byId = id => root.querySelector('#' + id);
  const KEY = 'bino_v59_offline_notes_';
  const TASKS = 'bino_v59_offline_task_codes_';
  const context = () => {
    try {
      const value = Number(sessionStorage.getItem('bino_v59_staff_id'));
      return Number.isSafeInteger(value) && value > 0 ? value : null;
    } catch { return null; }
  };
  const jget = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      const value = raw ? JSON.parse(raw) : fallback;
      return Array.isArray(value) ? value : fallback;
    } catch {return fallback;}
  };
  const jput = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { return false; }
  };
  let serverAvailable = false;
  let syncing = false;
  let lastUser = null;
  let timer = null;
  root.innerHTML = `
    <div class="bo59-card" role="region" aria-label="Oflayn ish qaydlari">
      <header class="bo59-header"><div><span class="bo59-eyebrow">BINO SIGNAL / FIELD NOTES</span>
        <h2>📶 Internet va oflayn ishlar</h2><p>Internet uzilib qolsa, ish qaydini shu qurilmada saqlang. Server qayta ishlaganda o‘zingiz yuborasiz.</p>
      </div><button type="button" class="bo59-x" id="bo59-close" aria-label="Yopish">✕</button></header>
      <div class="bo59-status"><span class="bo59-led" id="bo59-led"></span><strong id="bo59-status">Aloqa tekshirilmoqda…</strong><button type="button" id="bo59-check">↻ Tekshirish</button></div>
      <p class="bo59-notice">🔐 Faqat vazifa kodi va ish qaydi saqlanadi. Fuqaroning F.I.Sh., telefon raqami, aniq manzili yoki maxfiy ma’lumotlarini yozmang. Qurilmangizga kiradigan boshqa odam ham brauzer xotirasini ko‘ra olishi mumkin.</p>
      <p class="bo59-notice bo59-info" id="bo59-context" aria-live="polite"></p>
      <form id="bo59-form" class="bo59-form">
        <label>Vazifa <select required id="bo59-task"><option value="">Vazifalar yuklanmoqda…</option></select></label>
        <label>Oflayn ish qaydi <textarea required minlength="10" maxlength="600" id="bo59-note" rows="4" placeholder="Bajarilgan ish yoki adminga izoh (10–600 belgi)"></textarea></label>
        <button type="submit" class="bo59-primary">＋ Qurilmaga saqlash</button>
      </form>
      <section class="bo59-saved"><div class="bo59-list-head"><h3>Saqlangan qaydlar <span id="bo59-count">0</span></h3><button type="button" id="bo59-sync" class="bo59-secondary">☁ Serverga yuborish</button></div>
        <div id="bo59-list" class="bo59-list" aria-live="polite"></div></section>
      <p class="bo59-note">⚠️ Oflayn holatda murojaatni yakunlash, surat yuklash, yangi vazifa tayinlash va GPS xaritalari ishlamasligi mumkin. Qaydlar avtomatik yuborilmaydi; serverda vazifaga kirish huquqingiz qayta tekshiriladi.</p>
      <div class="bo59-footer"><span id="bo59-flash" role="status" aria-live="polite"></span><a href="/xodim" id="bo59-return">Xodim kabinetiga qaytish ↗</a></div>
    </div>`;
  if (!standalone) {
    root.setAttribute('aria-labelledby', 'bo59-heading');
    byId('bo59-return').hidden = true;
  } else {
    byId('bo59-close').hidden = true;
  }
  const flash = (message, error = false) => {
    const el = byId('bo59-flash');el.textContent = message;el.classList.toggle('bo59-error', error);
  };
  function taskRows(user) {
    if (!user) return [];
    return jget(TASKS + user, []).filter(t => Number.isSafeInteger(t.id) && t.id > 0 && /^[\w-]{1,40}$/.test(t.code)).slice(0, 300);
  }
  function noteRows(user) {
    if (!user) return [];
    return jget(KEY + user, []).filter(d =>
      d && typeof d.id === 'string' && /^[a-f0-9-]{36}$/.test(d.id) &&
      Number.isSafeInteger(d.issue_id) && d.issue_id > 0 &&
      typeof d.message === 'string' && d.message.length <= 600 &&
      typeof d.at === 'string' && Number.isFinite(Date.parse(d.at))).slice(0, 50);
  }
  function saveNotes(user, drafts) {
    return jput(KEY + user, drafts.slice(0, 50));
  }
  function render() {
    const user = context();
    const active = Boolean(user);
    byId('bo59-context').textContent = active
      ? 'Xodim sessiyasi: ushbu qurilmada faqat joriy foydalanuvchining qaydlari ko‘rsatiladi.'
      : 'Oldin xodim sifatida saytga kirish zarur. Oflayn sahifa uchun aynan o‘sha brauzer oynasidan foydalaning.';
    const sel = byId('bo59-task');
    const prev = sel.value;
    sel.replaceChildren(new Option(active ? '— Vazifani tanlang —' : '— Avval xodim sifatida kiring —', ''));
    taskRows(user).forEach(t => sel.add(new Option(t.code, String(t.id))));
    if (Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
    byId('bo59-form').querySelectorAll('button, textarea, select').forEach(el => el.disabled = !active || (el.tagName === 'SELECT' && sel.options.length < 2));
    const list = byId('bo59-list');list.replaceChildren();
    const drafts = noteRows(user);
    byId('bo59-count').textContent = String(drafts.length);
    drafts.forEach(d => {
      const item = document.createElement('article');item.className = 'bo59-entry';
      const top = document.createElement('div');top.className = 'bo59-entry-head';
      const name = document.createElement('strong');
      name.textContent = taskRows(user).find(t => t.id === d.issue_id)?.code || ('Vazifa #' + d.issue_id);
      const timestamp = document.createElement('small');timestamp.textContent = new Date(d.at).toLocaleString('uz-UZ');
      const remove = document.createElement('button');remove.type = 'button';remove.textContent = 'O‘chirish';remove.className = 'bo59-remove';
      remove.addEventListener('click', () => {
        if (!confirm('Bu qaydni qurilmadan butunlay o‘chirasizmi?')) return;
        if (!saveNotes(user, noteRows(user).filter(x => x.id !== d.id))) return flash('Brauzer xotirasiga yozib bo‘lmadi.', true);
        render();flash('Qayd qurilmadan o‘chirildi.');
      });
      const message = document.createElement('p');message.textContent = d.message;
      top.append(name, timestamp, remove);item.append(top, message);list.append(item);
    });
    if (!drafts.length) {
      const empty = document.createElement('p');empty.className = 'bo59-empty';empty.textContent = 'Hozircha saqlangan qayd yo‘q.';list.append(empty);
    }
    byId('bo59-sync').disabled = !active || !serverAvailable || !drafts.length || syncing;
    lastUser = user;
  }
  async function checkServer() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const r = await fetch('/healthz', {cache:'no-store',signal:controller.signal});
      if (!r.ok || !(await r.json()).ok) throw Error();
      serverAvailable = true;
    } catch { serverAvailable = false; }
    finally {clearTimeout(timeout);}
    byId('bo59-led').classList.toggle('bo59-offline', !serverAvailable);
    byId('bo59-status').textContent = serverAvailable ? 'Server bilan aloqa bor' : 'Serverga aloqa yo‘q — oflayn rejim';
    const indicator = document.getElementById('bo59-top-status');
    if (indicator) {
      indicator.textContent = serverAvailable ? '● Online' : '● Offline';
      indicator.dataset.offline = String(!serverAvailable);
      indicator.title = 'Serverga ulanish holati';
    }
    render();
    return serverAvailable;
  }
  byId('bo59-check').addEventListener('click', checkServer);
  byId('bo59-form').addEventListener('submit', ev => {
    ev.preventDefault();
    const user = context();const task = Number(byId('bo59-task').value);
    const message = byId('bo59-note').value.trim();
    if (!user || !taskRows(user).some(x => x.id === task)) return flash('Avval vazifa tanlang.', true);
    if (message.length < 10 || message.length > 600) return flash('10–600 belgi yozing.', true);
    const drafts = noteRows(user);
    if (drafts.length >= 50) return flash('50 ta qayd chegarasi to‘ldi. Avvalgilarni yuboring yoki o‘chiring.', true);
    if (!globalThis.crypto?.randomUUID) return flash('Bu brauzerda xavfsiz qayd identifikatori mavjud emas.',true);
    const item = {id:crypto.randomUUID(),issue_id:task,message,at:new Date().toISOString()};
    if (!saveNotes(user, [...drafts, item])) return flash('Qurilmaga saqlanmadi. Brauzer xotirasini tekshiring.',true);
    byId('bo59-note').value='';render();flash('Qayd qurilmada saqlandi. U serverga hali yuborilmadi.');
  });
  async function syncNotes() {
    if (syncing) return;
    const user = context();
    if (!user || !await checkServer()) return flash('Server bilan aloqa yo‘q.',true);
    let token;
    try { token = sessionStorage.getItem('bino_staff'); } catch {}
    if (!token) return flash('Serverga yuborish uchun xodim kabinetiga qayta kiring.',true);
    syncing=true;render();
    const headers = {'X-Bino-Staff-Token':token,'Content-Type':'application/json'};
    try {
      const identity = await fetch('/api/staff/me', {headers,cache:'no-store'});
      if (!identity.ok) throw Error('Sessiya tugagan. Qayta kiring.');
      const staff = await identity.json();
      if (Number(staff.id) !== user) throw Error('Bu qaydlar boshqa xodim sessiyasiga tegishli.');
      const drafts = noteRows(user);
      let sent=0;
      for (const item of drafts) {
        const response = await fetch('/api/staff/offline-notes/sync', {
          method:'POST',headers,body:JSON.stringify({client_id:item.id,issue_id:item.issue_id,message:item.message}),cache:'no-store'
        });
        if (!response.ok) {
          let detail = 'Xabarni yuborib bo‘lmadi ('+response.status+').';
          try {const data=await response.json();if(typeof data.detail==='string')detail=data.detail;} catch {}
          throw Error(detail + ' Yuborilmagan qaydlar saqlanadi.');
        }
        if (!saveNotes(user,noteRows(user).filter(d => d.id !== item.id))) {
          throw Error('Server oldi, ammo lokal qaydni o‘chirib bo‘lmadi. Keyingi yuborishda dublikat yaratilmaydi.');
        }
        sent++;
      }
      flash(sent ? sent + ' ta qayd vazifa suhbatiga yuborildi.' : 'Yuboriladigan qayd yo‘q.');
    } catch (e) {flash(e.message,true);}
    finally {syncing=false;render();}
  }
  byId('bo59-sync').addEventListener('click', syncNotes);
  const opener = document.getElementById('bo59-menu');
  const statusBtn = document.getElementById('bo59-top-status');
  function show() {render();if (!standalone && typeof root.showModal === 'function' && !root.open)root.showModal();checkServer();}
  if (opener) opener.addEventListener('click',show);
  if (statusBtn) statusBtn.addEventListener('click',show);
  byId('bo59-close').addEventListener('click',()=>{if(!standalone && root.open)root.close();});
  if (!standalone) root.addEventListener('click',e=>{if(e.target===root)root.close();});
  const onConnectivity=()=>checkServer();
  window.addEventListener('online',onConnectivity);
  window.addEventListener('offline',onConnectivity);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkServer();});
  window.binoOfflineStaffMount=staff=>{
    if (!Number.isSafeInteger(Number(staff.id))) return;
    try {sessionStorage.setItem('bino_v59_staff_id',String(staff.id));} catch {}
    lastUser=staff.id;render();
    const token = sessionStorage.getItem('bino_staff');
    if (!token) return;
    fetch('/api/staff/worker-pro/summary',{headers:{'X-Bino-Staff-Token':token},cache:'no-store'})
      .then(r=>{if(!r.ok)throw Error('Vazifalar olinmadi');return r.json();})
      .then(data=>{
        if(context()!==staff.id)return;
        const rows=(data.tasks||[]).filter(t=>Number.isSafeInteger(t.issue_id)&&t.issue_id>0 && typeof t.code==='string')
          .slice(0,300).map(t=>({id:t.issue_id,code:t.code.slice(0,40)}));
        // Save only task IDs and codes, never task addresses, phones, or titles.
        if(jput(TASKS + staff.id,rows))render();
      }).catch(()=>{});
  };
  window.binoOfflineStaffClear=()=>{
    try{sessionStorage.removeItem('bino_v59_staff_id');}catch{}
    lastUser=null;if(!standalone && root.open)root.close();render();
  };
  render();checkServer();
  timer=setInterval(()=>{if(!document.hidden)checkServer();},30000);
  window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
})();
