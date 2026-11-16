/* BINO SIGNAL ADS CENTER v138 — usable, accessible admin workspace. */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const money = n => new Intl.NumberFormat('uz-UZ').format(Number(n || 0)) + ' so‘m';
  const number = n => new Intl.NumberFormat('uz-UZ').format(Number(n || 0));
  const make = (tag, className, value) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (value !== undefined && value !== null) el.textContent = String(value);
    return el;
  };
  const state = { businesses: [], campaigns: [], payments: [], expenses: [],
                  dashboard: null, tab: 'overview' };
  let token = sessionStorage.getItem('bino_ads_v138_token') || '';
  let loginCooldownUntil = 0;
  let loading = false;
  let previewUrl = null;

  function notice(message, kind = 'info') {
    const el = $('notice');
    el.textContent = message || '';
    el.classList.toggle('show', !!message);
    el.classList.toggle('error', kind === 'error');
    el.classList.toggle('success', kind === 'success');
  }

  function friendlyError(detail, status) {
    if (Array.isArray(detail)) {
      const first = detail[0];
      if (first && typeof first.msg === 'string') {
        const fields = {
          advertiser_id: 'Biznes', title: 'Sarlavha',
          target_url: 'Havola', image_url: 'Rasm',
          start_date: 'Boshlanish sanasi', end_date: 'Tugash sanasi',
          amount_som: 'Summa', price_som: 'Narx',
        };
        const key = Array.isArray(first.loc) ? first.loc[first.loc.length - 1] : '';
        return (fields[key] || 'Ma’lumot') + ': kiritilgan qiymatni tekshiring.';
      }
    }
    if (typeof detail === 'string') return detail;
    if (status === 403) return 'Bu amal uchun ruxsat yo‘q.';
    if (status === 401) return 'Sessiya tugagan. Qayta kiring.';
    return 'So‘rov bajarilmadi (HTTP ' + status + ').';
  }

  async function api(path, options = {}) {
    const headers = { 'X-Bino-Ads-Token': token, ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(path, { ...options, headers, cache: 'no-store' });
    if ((response.status === 401 || response.status === 403) &&
        path !== '/api/ads/admin/login') {
      token = '';
      sessionStorage.removeItem('bino_ads_v138_token');
      loginView();
    }
    if (!response.ok) {
      let detail;
      try { detail = (await response.json()).detail; } catch { detail = null; }
      if (response.status === 429 && path === '/api/ads/admin/login') {
        const seconds = Number(response.headers.get('Retry-After'));
        const delay = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60;
        loginCooldownUntil = Date.now() + delay * 1000;
        throw new Error('Kirish limiti tugadi. ' + delay + ' soniyadan keyin qayta urinib ko‘ring.');
      }
      throw new Error(friendlyError(detail, response.status));
    }
    return response.headers.get('content-type')?.includes('json')
      ? response.json() : response;
  }

  function loginView() {
    const signedIn = !!token;
    $('login-panel').hidden = signedIn;
    $('workspace').hidden = !signedIn;
    $('logout').hidden = !signedIn;
    $('refresh-data').hidden = !signedIn;
    $('user-chip').hidden = !signedIn;
    $('sidebar-menu').hidden = !signedIn;
    if (!signedIn) {
      $('view-title').textContent = 'Reklama boshqaruvi';
      $('view-subtitle').textContent = 'Mahalliy bizneslar uchun qulay reklama tizimi.';
    } else {
      setTab(state.tab);
    }
  }

  function cooldownDisplay() {
    const button = $('login-form').querySelector('button');
    const left = Math.max(0, Math.ceil((loginCooldownUntil - Date.now()) / 1000));
    if (left > 0) {
      button.disabled = true;
      notice('Kirish vaqtincha cheklangan: ' + left + ' soniya qoldi.', 'error');
    } else if (button.disabled && $('workspace').hidden) {
      button.disabled = false;
      notice('Kirish cheklovi tugadi. Login va parolni tekshirib, bir marta kiring.');
    }
  }

  function setTab(tab) {
    const meta = {
      overview: ['Umumiy holat', 'Barcha reklamalar va hisobotlarni ko‘rish.'],
      businesses: ['Reklama beruvchilar', 'Mahalliy bizneslarni ro‘yxatdan o‘tkazing.'],
      campaigns: ['Reklama chiqarish', 'E’lon yarating va fuqarolar sahifasida ko‘rsating.'],
      finance: ['Moliya va foyda', 'To‘lovlarni, xarajatlarni va sof foydani kuzating.'],
    };
    if (!meta[tab]) return;
    state.tab = tab;
    $('view-title').textContent = meta[tab][0];
    $('view-subtitle').textContent = meta[tab][1];
    document.querySelectorAll('[data-tab]').forEach(btn => {
      const current = btn.dataset.tab === tab;
      btn.classList.toggle('selected', current);
      if (current) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-panel]').forEach(section => {
      section.hidden = section.dataset.panel !== tab;
    });
  }

  function stepLink(tab) {
    setTab(tab);
    if (typeof window !== 'undefined' && window.innerWidth <= 760) {
      $('workspace').scrollIntoView({ behavior: 'smooth' });
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function payload(form) {
    const entries = Object.fromEntries(new FormData(form));
    for (const field of ['advertiser_id', 'campaign_id', 'amount_som', 'price_som']) {
      if (field in entries) entries[field] = Number(entries[field]);
    }
    return entries;
  }

  function fillSelect(id, data, emptyText) {
    const el = $(id);
    el.replaceChildren();
    if (data.length === 0) {
      el.add(new Option(emptyText, ''));
      el.disabled = true;
      return;
    }
    el.disabled = false;
    el.add(new Option('Tanlang...', ''));
    data.forEach(item => el.add(new Option(item.name || item.title, String(item.id))));
  }

  function emptyState(title, text, symbol = '◈', actionLabel = '', toTab = '') {
    const outer = make('div', 'empty-state');
    outer.append(make('span', 'empty-symbol', symbol));
    outer.append(make('strong', '', title));
    outer.append(make('p', '', text));
    if (actionLabel) {
      const button = make('button', 'btn btn-muted', actionLabel);
      button.type = 'button';
      button.addEventListener('click', () => stepLink(toTab));
      outer.append(button);
    }
    return outer;
  }

  function renderBusinesses() {
    const text = $('business-search').value.trim().toLocaleLowerCase('uz-UZ');
    const list = state.businesses.filter(b =>
      [b.name, b.contact_name, b.contact_phone].some(v =>
        (v || '').toLocaleLowerCase('uz-UZ').includes(text)));
    const nodes = list.map(b => {
      const row = make('article', 'record');
      const initials = make('span', 'business-avatar', (b.name || 'B').slice(0, 1).toUpperCase());
      const body = make('div', 'record-body');
      body.append(make('strong', '', b.name));
      const info = [b.contact_name, b.contact_phone].filter(Boolean).join(' · ');
      body.append(make('small', '', info || 'Aloqa ma’lumotlari kiritilmagan'));
      if (b.notes) body.append(make('small', '', b.notes));
      row.append(initials, body);
      return row;
    });
    if (!nodes.length) nodes.push(text
      ? emptyState('Biznes topilmadi', 'Qidiruv so‘zini o‘zgartirib ko‘ring.', '⌕')
      : emptyState('Bizneslar hali yo‘q', 'Avval birinchi reklama beruvchini chapdagi shakl orqali kiriting.', '▤'));
    $('business-list').replaceChildren(...nodes);
    $('business-count').textContent = number(state.businesses.length) + ' ta biznes';
  }

  function zarafshonDate() {
    // ISO-like local date (Uzbekistan timezone), not the visitor's timezone.
    try {
      return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent',
        year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch {
      return new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    }
  }

  function campaignStage(c) {
    if (c.status === 'draft') return ['draft', 'Qoralama'];
    if (c.status === 'paused') return ['paused', 'To‘xtatilgan'];
    const today = zarafshonDate();
    if (c.start_date > today) return ['scheduled', 'Boshlanishi kutilmoqda'];
    if (c.end_date < today) return ['expired', 'Muddati tugagan'];
    return ['live', 'Saytda faol'];
  }

  function formatDate(value) {
    if (!value) return '—';
    const parts = String(value).split('-');
    return parts.length === 3 ? parts[2] + '.' + parts[1] + '.' + parts[0] : String(value);
  }

  function renderCampaigns() {
    const search = $('campaign-search').value.trim().toLocaleLowerCase('uz-UZ');
    const filter = $('campaign-filter').value;
    const list = state.campaigns.filter(c => {
      const [phase] = campaignStage(c);
      const textMatches = [c.title, c.advertiser, c.description]
        .some(v => (v || '').toLocaleLowerCase('uz-UZ').includes(search));
      const filterMatches = filter === 'all' || (filter === 'active'
        ? phase === 'live' : phase === filter);
      return textMatches && filterMatches;
    });

    const nodes = list.map(c => {
      const row = make('article', 'record campaign-record');
      const block = make('div', 'campaign-row');
      const image = c.image_url ? make('img', 'campaign-thumb') :
        make('span', 'campaign-thumb campaign-thumb-placeholder', 'BINO ADS');
      if (c.image_url) {
        image.src = c.image_url;
        image.alt = 'Reklama rasmi: ' + c.title;
        image.loading = 'lazy';
      }
      const info = make('div', 'record-body');
      const tags = make('div', 'campaign-badges');
      const [stage, stageLabel] = campaignStage(c);
      tags.append(make('span', 'status-tag ' + stage, stageLabel));
      info.append(tags, make('strong', '', c.title), make('small', '', c.advertiser));
      if (c.description) info.append(make('small', '', c.description));
      info.append(make('small', '',
        formatDate(c.start_date) + ' — ' + formatDate(c.end_date) +
        ' · Ko‘rishlar: ' + number(c.views) + ' · Bosishlar: ' + number(c.clicks)));
      block.append(image, info);

      const footer = make('div', 'campaign-footer');
      const paid = Number(c.paid_som || 0), price = Number(c.price_som || 0);
      const totals = make('div', 'campaign-price');
      const amount = make('b', '', money(paid));
      totals.append(make('span', '', 'To‘langan: '), amount,
        make('span', '', ' / ' + money(price)));
      footer.append(totals);
      const controls = make('div', 'record-controls');
      const select = make('select');
      select.setAttribute('aria-label', c.title + ' reklama holatini o‘zgartirish');
      select.add(new Option('Qoralama', 'draft'));
      select.add(new Option('Faol', 'active'));
      select.add(new Option('To‘xtatilgan', 'paused'));
      select.value = c.status;
      select.addEventListener('change', async () => {
        const previous = c.status;
        select.disabled = true;
        try {
          await api('/api/ads/admin/campaigns/' + c.id, {
            method: 'PATCH', body: JSON.stringify({ status: select.value }),
          });
          await refresh();
          notice('“' + c.title + '” reklamasi holati yangilandi.', 'success');
        } catch (error) {
          select.value = previous;
          notice(error.message, 'error');
        } finally { select.disabled = false; }
      });
      controls.append(select);
      if (stage === 'live') {
        const viewPublic = make('a', 'record-action ads-view-v140', '📣 Fuqarolar sahifasida ko‘rish ↗');
        viewPublic.href = '/reklamalar';
        viewPublic.target = '_blank';
        viewPublic.rel = 'noopener noreferrer';
        controls.append(viewPublic);
      }
      if (stage === 'live') {
        const sendPush = make('button', 'record-action', '🔔 Push xabar yuborish');
        sendPush.type = 'button';
        sendPush.title = 'Bu reklama uchun rozilik bergan fuqarolarga bir marta xabar yuborish';
        sendPush.addEventListener('click', async () => {
          if (!window.confirm('“' + c.title +
            '” reklamasi haqida bildirishnomani rozilik bergan qurilmalarga yuborishni tasdiqlaysizmi? ' +
            'Bitta kampaniya uchun bu amal faqat bir marta bajariladi.')) return;
          sendPush.disabled = true;
          try {
            const result = await api('/api/ads/admin/push/announce/' + c.id, {
              method: 'POST',
            });
            notice('Push yuborish navbatiga ' + result.queued + ' ta obuna qo‘shildi. ' +
              'Yetkazish uchun push xizmati ishlashi kerak.', 'success');
          } catch (error) {
            notice(error.message, 'error');
            sendPush.disabled = false;
          }
        });
        controls.append(sendPush);
      }
      footer.append(controls);
      block.append(footer);
      row.append(block);
      return row;
    });
    if (!nodes.length) nodes.push(state.campaigns.length
      ? emptyState('Mos reklama topilmadi', 'Qidiruv yoki filtrni o‘zgartirib ko‘ring.', '⌕')
      : emptyState('Reklama hali yaratilmagan',
          'Chapdagi shakl orqali birinchi reklama kampaniyangizni yarating.', '◈'));
    $('campaign-list').replaceChildren(...nodes);
    $('campaign-count').textContent = number(state.campaigns.length) + ' ta reklama';
  }

  function renderTransactions(id, records, type) {
    const rows = records.map(item => {
      const row = make('article', 'record');
      const body = make('div', 'record-body');
      const amount = make('strong', '', (type === 'expense' ? '− ' : '+ ') + money(item.amount_som));
      if (type === 'expense') amount.style.color = '#f2b4a7';
      else amount.style.color = '#8ce0bd';
      body.append(amount);
      const campaign = state.campaigns.find(c => c.id === item.campaign_id);
      const categoryNames = {
        bank: 'Bank o‘tkazmasi', cash: 'Naqd pul', card: 'Karta',
        other: 'Boshqa', server: 'Server va hosting',
        design: 'Dizayn', marketing: 'Marketing', operations: 'Ish faoliyati',
      };
      const label = type === 'expense'
        ? (categoryNames[item.category] || item.category)
        : (campaign ? campaign.title : 'Reklama #' + item.campaign_id) +
          ' · ' + (categoryNames[item.method] || item.method);
      body.append(make('small', '', label));
      if (item.note) body.append(make('small', '', item.note));
      if (item.created_at) body.append(make('small', '', 'Qayd: ' +
        new Date(item.created_at).toLocaleDateString('uz-UZ')));
      row.append(body);
      return row;
    });
    $(id).replaceChildren(...(rows.length ? rows : [emptyState(
      type === 'expense' ? 'Xarajat yozuvlari yo‘q' : 'To‘lovlar hali kiritilmagan',
      type === 'expense'
        ? 'Xarajat bo‘lsa, yuqoridagi shakldan kiriting.'
        : 'Reklama uchun haqiqiy to‘lov olingach shu yerda qayd eting.',
      type === 'expense' ? '−' : '+')]));
  }

  function refreshSummary(d) {
    const values = {
      revenue: money(d.revenue_som), expenses: money(d.expenses_som),
      profit: money(d.profit_som), active: number(d.campaigns_active),
      views: number(d.views), clicks: number(d.clicks),
      'finance-revenue': money(d.revenue_som),
      'finance-expenses': money(d.expenses_som),
      'finance-profit': money(d.profit_som),
    };
    Object.entries(values).forEach(([id, value]) => { $(id).textContent = value; });
  }

  async function refresh() {
    if (!token || loading) return;
    loading = true;
    $('refresh-data').disabled = true;
    try {
      const [dashboard, businesses, campaigns, payments, expenses] =
        await Promise.all(['dashboard', 'advertisers', 'campaigns', 'payments', 'expenses']
          .map(endpoint => api('/api/ads/admin/' + endpoint)));
      state.dashboard = dashboard;
      state.businesses = businesses;
      state.campaigns = campaigns;
      state.payments = payments;
      state.expenses = expenses;
      refreshSummary(dashboard);
      fillSelect('business-select', businesses, 'Avval biznes qo‘shing');
      fillSelect('payment-campaign', campaigns, 'Avval reklama qo‘shing');
      $('campaign-submit').disabled = businesses.length === 0;
      renderBusinesses();
      renderCampaigns();
      renderTransactions('payment-list', payments, 'payment');
      renderTransactions('expense-list', expenses, 'expense');
    } catch (error) {
      notice(error.message, 'error');
    } finally {
      loading = false;
      $('refresh-data').disabled = false;
    }
  }

  async function submit(form, path, successMessage) {
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      await api(path, { method: 'POST', body: JSON.stringify(payload(form)) });
      form.reset();
      await refresh();
      notice(successMessage, 'success');
    } catch (error) { notice(error.message, 'error'); }
    finally { if (button) button.disabled = false; }
  }

  $('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    // Save form while Event.currentTarget still points to it.
    const form = event.currentTarget;
    if (Date.now() < loginCooldownUntil) {
      notice('Kirish uchun ' + Math.ceil((loginCooldownUntil - Date.now()) / 1000) +
        ' soniya qoldi.', 'error');
      return;
    }
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const result = await api('/api/ads/admin/login', {
        method: 'POST', body: JSON.stringify(payload(form)),
      });
      token = result.token;
      sessionStorage.setItem('bino_ads_v138_token', token);
      $('logged-username').textContent = result.username || 'Reklama admini';
      form.reset();
      loginView();
      notice('Xush kelibsiz', 'success');
      await refresh();
    } catch (error) {
      notice(error.message, 'error');
    } finally {
      button.disabled = Date.now() < loginCooldownUntil;
    }
  });

  $('logout').addEventListener('click', async () => {
    try { await api('/api/ads/admin/logout', { method: 'POST' }); }
    catch { /* client-side sign-out always clears the stored token */ }
    token = '';
    sessionStorage.removeItem('bino_ads_v138_token');
    loginView();
    notice('Akkauntdan chiqdingiz.', 'success');
  });

  document.querySelectorAll('[data-tab]').forEach(button => {
    button.addEventListener('click', () => stepLink(button.dataset.tab));
  });
  document.querySelectorAll('[data-go]').forEach(button => {
    button.addEventListener('click', () => stepLink(button.dataset.go));
  });

  $('refresh-data').addEventListener('click', async () => {
    await refresh();
    if (token) notice('Ma’lumotlar yangilandi.', 'success');
  });
  $('business-search').addEventListener('input', renderBusinesses);
  $('campaign-search').addEventListener('input', renderCampaigns);
  $('campaign-filter').addEventListener('change', renderCampaigns);

  $('business-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const created = await api('/api/ads/admin/advertisers', {
        method: 'POST', body: JSON.stringify(payload(form)),
      });
      form.reset();
      await refresh();
      $('business-select').value = String(created.id);
      stepLink('campaigns');
      notice('Biznes saqlandi va tanlandi. Endi reklama ma’lumotlarini kiriting.', 'success');
    } catch (error) { notice(error.message, 'error'); }
    finally { button.disabled = false; }
  });
  $('payment-form').addEventListener('submit', event => {
    event.preventDefault();
    submit(event.currentTarget, '/api/ads/admin/payments',
      'To‘lov qayd etildi. Tushum va foyda hisoblandi.');
  });
  $('expense-form').addEventListener('submit', event => {
    event.preventDefault();
    submit(event.currentTarget, '/api/ads/admin/expenses',
      'Xarajat qayd etildi. Foyda ko‘rsatkichi yangilandi.');
  });

  const publishStatus = $('campaign-status');
  function updatePublishAction() {
    $('campaign-submit').textContent = publishStatus.value === 'active'
      ? '📣 Saqlash va e’lon qilish' : 'Qoralama sifatida saqlash';
  }
  publishStatus.addEventListener('change', updatePublishAction);
  updatePublishAction();

  const start = $('campaign-start');
  const end = $('campaign-end');
  if (!start.value) start.value = zarafshonDate();
  if (!end.value) {
    const future = new Date(start.value + 'T12:00:00Z');
    future.setUTCDate(future.getUTCDate() + 6);
    end.value = future.toISOString().slice(0, 10);
  }
  end.min = start.value;
  start.addEventListener('change', () => {
    end.min = start.value;
    if (end.value && end.value < start.value) end.value = start.value;
  });

  $('campaign-image').addEventListener('change', event => {
    const file = event.currentTarget.files?.[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    $('image-preview').hidden = true;
    if (!file) return;
    if (file.size > 3_000_000) {
      event.currentTarget.value = '';
      notice('Rasm hajmi 3 MB dan oshmasligi kerak.', 'error');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      event.currentTarget.value = '';
      notice('Faqat JPG, PNG yoki WebP rasm tanlang.', 'error');
      return;
    }
    previewUrl = URL.createObjectURL(file);
    $('image-preview-img').src = previewUrl;
    $('image-preview').hidden = false;
  });

  $('campaign-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('campaign-submit');
    const data = payload(form);
    if (data.end_date < data.start_date) {
      notice('Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.', 'error');
      return;
    }
    button.disabled = true;
    const resultBox = $('campaign-publish-result-v140');
    resultBox.hidden = true;
    resultBox.replaceChildren();
    try {
      const file = $('campaign-image').files?.[0];
      if (file) {
        const body = new FormData();
        body.append('media', file);
        const response = await api('/api/ads/admin/upload', {
          method: 'POST', body,
        });
        data.image_url = response.image_url;
      }
      const created = await api('/api/ads/admin/campaigns', {
        method: 'POST', body: JSON.stringify(data),
      });
      form.reset();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = null;
      $('image-preview').hidden = true;
      start.value = zarafshonDate();
      end.min = start.value;
      const future = new Date(start.value + 'T12:00:00Z');
      future.setUTCDate(future.getUTCDate() + 6);
      end.value = future.toISOString().slice(0, 10);
      await refresh();
      updatePublishAction();
      let message = 'Reklama qoralama sifatida saqlandi. Fuqarolarga hozircha ko‘rinmaydi.';
      let kind = 'info';
      const today = zarafshonDate();
      if (data.status === 'active' && data.start_date > today) {
        message = 'Reklama saqlandi. ' + formatDate(data.start_date) +
          ' sanasidan boshlab fuqarolarga ko‘rinadi.';
      } else if (data.status === 'active' && data.end_date < today) {
        message = 'Reklama saqlandi, ammo muddati o‘tganligi uchun saytda ko‘rinmaydi.';
      } else if (data.status === 'active') {
        try {
          const publicData = await api('/api/ads/public/list');
          const visible = Array.isArray(publicData.items) &&
            publicData.items.some(ad => ad.id === created.id);
          if (visible) {
            message = 'Reklama e’lon qilindi va hozir fuqarolar sahifasida ko‘rinmoqda.';
            kind = 'live';
          } else {
            message = 'Reklama saqlandi. Lekin ommaviy ro‘yxatda hozircha tasdiqlanmadi; sanalarni va server holatini tekshiring.';
          }
        } catch {
          message = 'Reklama saqlandi. Fuqarolar sahifasini ochib ko‘rinishini tekshiring.';
        }
      }
      const label = document.createElement('span');
      label.textContent = message + ' ';
      const link = make('a', '', 'Reklamalar sahifasini ochish ↗');
      link.href = '/reklamalar';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      resultBox.dataset.state = kind;
      resultBox.replaceChildren(label, link);
      resultBox.hidden = false;
      notice(message, 'success');
    } catch (error) {
      notice(error.message, 'error');
    } finally {
      button.disabled = state.businesses.length === 0;
    }
  });

  $('report').addEventListener('click', async event => {
    event.preventDefault();
    try {
      const response = await api('/api/ads/admin/report.csv');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'bino_ads_v138.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      notice('CSV hisoboti yuklandi.', 'success');
    } catch (error) { notice(error.message, 'error'); }
  });

  loginView();
  cooldownDisplay();
  setInterval(cooldownDisplay, 1000);
  if (token) {
    api('/api/ads/admin/me')
      .then(result => {
        $('logged-username').textContent = result.username || 'Reklama admini';
        refresh();
      })
      .catch(error => notice(error.message, 'error'));
  }
})();
