/* BINO SIGNAL — Admin Moderation v335.2 */
(() => {
  'use strict';

  function init() {
    const menu = document.getElementById('worker-tabs');

    if (!menu || document.getElementById('bs-moderation-button')) {
      return;
    }

    const btn = document.createElement('button');

    btn.id = 'bs-moderation-button';
    btn.type = 'button';
    btn.className = 'sidebar-tab admin-only';
    btn.textContent = '🛡️ Moderatsiya';
    btn.hidden = true;

    menu.append(btn);

    const dialog = document.createElement('dialog');
    dialog.id = 'bs-moderation-dialog';
    dialog.className = 'bs-moderation-dialog';

    const top = document.createElement('div');
    top.className = 'bs-mod-top';

    const heading = document.createElement('h2');
    heading.textContent = 'Murojaatlar moderatsiyasi';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Yopish';
    closeBtn.type = 'button';

    top.append(heading, closeBtn);

    const note = document.createElement('p');

    note.textContent =
      'Administrator matn va surat loyihalarini tayyorlashi mumkin. ' +
      'Ommaviy nashr yakuniy xavfsizlik tekshiruvigacha bloklangan.';

    const msg = document.createElement('p');
    msg.setAttribute('role', 'status');

    const main = document.createElement('div');
    main.className = 'bs-mod-grid';

    const list = document.createElement('div');
    list.className = 'bs-mod-list';

    const detail = document.createElement('div');
    detail.className = 'bs-mod-detail';

    main.append(list, detail);
    dialog.append(top, note, msg, main);

    document.body.append(dialog);

    let recognizedToken = null;
    let isAdmin = false;
    let photoUrl = null;
    let controller = null;
    let nonce = 0;
    const moderationPhotoUrls = new Set();
    const moderationPhotoRequests = new Set();

    function token() {
      try {
        return sessionStorage.getItem('bino_staff') || '';
      } catch {
        return '';
      }
    }

    function cleanPhoto() {
      nonce++;

      if (controller) {
        controller.abort();
        controller = null;
      }

      if (photoUrl) {
        URL.revokeObjectURL(photoUrl);
        photoUrl = null;
      }

      for (const request of moderationPhotoRequests) {
        request.abort();
      }
      moderationPhotoRequests.clear();

      for (const url of moderationPhotoUrls) {
        URL.revokeObjectURL(url);
      }
      moderationPhotoUrls.clear();
    }

    function clear() {
      cleanPhoto();

      list.replaceChildren();
      detail.replaceChildren();

      if (dialog.open) {
        dialog.close();
      }
    }

    async function api(path, options = {}) {
      const t = token();

      if (!t) {
        throw Error('Xodim sessiyasi yo‘q');
      }

      const res = await fetch('/api' + path, {
        ...options,
        headers: {
          ...(options.headers || {}),
          'X-Bino-Staff-Token': t
        },
        credentials: 'same-origin',
        cache: 'no-store'
      });

      if (token() !== t) {
        clear();
        throw Error('Sessiya o‘zgardi');
      }

      if (res.status === 401 || res.status === 403) {
        isAdmin = false;
        btn.hidden = true;
        clear();
      }

      if (!res.ok) {
        throw Error('HTTP ' + res.status);
      }

      return res;
    }

    async function verify() {
      const t = token();

      if (!t) {
        isAdmin = false;
        btn.hidden = true;
        clear();
        return false;
      }

      try {
        const res = await api('/staff/me');
        const staff = await res.json();

        if (token() !== t) {
          return false;
        }

        isAdmin = staff.role === 'admin';
        btn.hidden = !isAdmin;

        if (!isAdmin) {
          clear();
        }

        return isAdmin;

      } catch {
        isAdmin = false;
        btn.hidden = true;
        clear();
        return false;
      }
    }

    async function review(issue) {
      cleanPhoto();
      detail.replaceChildren();

      const text = document.createElement('p');

      text.textContent =
        'ID: ' + issue.id +
        '\nModeratsiya: ' +
        (issue.moderation_status || 'PENDING') +
        '\nIsh holati: ' + (issue.status || '-') +
        '\nSarlavha: ' + (issue.title || '-') +
        '\nTavsif: ' + (issue.description || '-') +
        '\nManzil: ' + (issue.address || '-') +
        '\nKoordinata: ' +
        (issue.lat ?? '-') + ', ' +
        (issue.lng ?? '-');


      detail.append(text);

      // BINO_QA_QUICK_NAV_V2 — navigate long moderation review without losing context.
      const quickNav = document.createElement('nav');
      quickNav.className = 'bs-qa-quick-nav';
      quickNav.setAttribute('aria-label', 'Moderatsiya bo‘limlariga o‘tish');
      const navDraft = document.createElement('button');
      navDraft.type = 'button';
      navDraft.textContent = '🌍 Matn';
      const navPhoto = document.createElement('button');
      navPhoto.type = 'button';
      navPhoto.textContent = '📸 Surat';
      const navDecision = document.createElement('button');
      navDecision.type = 'button';
      navDecision.textContent = '✅ Tasdiq';
      const navPreflight = document.createElement('button');
      navPreflight.type = 'button';
      navPreflight.textContent = '🧪 Tayyorgarlik';
      quickNav.append(navDraft, navPhoto, navDecision, navPreflight);
      detail.prepend(quickNav);

      // BINO_MODERATION_ACTIONS_V3353
      const issueId = Number(issue.id);

      if (!Number.isSafeInteger(issueId) || issueId <= 0) {
        return;
      }

      const viewNonce = nonce;

      const actions = document.createElement('section');
      actions.className = 'bs-mod-actions';

      const heading = document.createElement('h3');
      heading.textContent = 'Moderatsiya boshqaruvi';

      const label = document.createElement('label');
      label.textContent = 'Sabab yoki izoh (ixtiyoriy)';

      const reason = document.createElement('textarea');
      reason.maxLength = 300;
      reason.rows = 2;
      reason.placeholder = 'O‘zgarish sababini yozing…';

      const buttons = document.createElement('div');
      buttons.className = 'bs-mod-action-buttons';

      const pendingBtn = document.createElement('button');
      pendingBtn.type = 'button';
      pendingBtn.textContent = '⏳ Tekshiruvga qaytarish';

      const hiddenBtn = document.createElement('button');
      hiddenBtn.type = 'button';
      hiddenBtn.textContent = '🚫 Yashirish';

      const message = document.createElement('p');
      message.setAttribute('role', 'status');

      label.append(reason);
      buttons.append(pendingBtn, hiddenBtn);

      actions.append(
        heading,
        label,
        buttons,
        message
      );

      detail.append(actions);

      let busy = false;

      function refreshControls() {
        const status = issue.moderation_status || 'PENDING';

        pendingBtn.disabled =
          busy || status === 'PENDING';

        hiddenBtn.disabled =
          busy || status === 'HIDDEN';
      }

      async function changeModeration(status) {
        if (busy || !dialog.open || !isAdmin) {
          return;
        }

        if (
          status === 'HIDDEN' &&
          !window.confirm(
            'Ushbu murojaatni ommadan yashirishni tasdiqlaysizmi?'
          )
        ) {
          return;
        }

        if (!await verify()) {
          return;
        }

        if (
          !dialog.open ||
          nonce !== viewNonce
        ) {
          return;
        }

        const expectedToken = token();

        busy = true;
        refreshControls();

        message.textContent = 'Saqlanmoqda…';

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/moderation',
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                status,
                reason: reason.value.trim().slice(0, 300)
              })
            }
          );

          const updated = await response.json();

          if (
            nonce !== viewNonce ||
            !dialog.open ||
            token() !== expectedToken
          ) {
            return;
          }

          if (updated.moderation_status !== status) {
            throw Error('Server kutilmagan javob qaytardi');
          }

          issue.moderation_status = status;

          text.textContent = text.textContent.replace(
            /\nModeratsiya: [^\n]+/,
            '\nModeratsiya: ' + status
          );

          for (
            const item of list.querySelectorAll(
              'button[data-issue-id]'
            )
          ) {
            if (
              item.dataset.issueId === String(issueId)
            ) {
              item.textContent =
                '#' + issueId +
                ' · ' + status +
                ' · ' + (issue.title || 'Sarlavhasiz');
            }
          }

          reason.value = '';
          message.textContent =
            '✅ Moderatsiya holati saqlandi';

        } catch (error) {
          if (
            nonce === viewNonce &&
            dialog.open
          ) {
            message.textContent =
              '❌ Saqlashda xatolik: ' + error.message;
          }

        } finally {
          busy = false;

          if (
            nonce === viewNonce &&
            dialog.open
          ) {
            refreshControls();
          }
        }
      }

      pendingBtn.addEventListener(
        'click',
        () => changeModeration('PENDING')
      );

      hiddenBtn.addEventListener(
        'click',
        () => changeModeration('HIDDEN')
      );

      refreshControls();


      // BINO_PUBLIC_DRAFT_EDITOR_V3366

      const draftSection = document.createElement('section');
      draftSection.className = 'bs-public-draft';

      const draftHeading = document.createElement('h3');
      draftHeading.textContent = '🌍 Ommaviy ma’lumotlar';

      const draftHelp = document.createElement('p');
      draftHelp.textContent =
        'Bu matnlar asl murojaatdan alohida saqlanadi. ' +
        'Telefon, xonadon raqami, aniq GPS va boshqa ' +
        'shaxsiy ma’lumotlarni kiritmang.';

      const draftForm = document.createElement('form');
      draftForm.className = 'bs-public-draft-form';

      function makeField(labelText, kind, min, max) {
        const label = document.createElement('label');
        label.textContent = labelText;

        const field = document.createElement(kind);
        field.required = true;
        field.minLength = min;
        field.maxLength = max;
        field.autocomplete = 'off';

        if (kind === 'textarea') {
          field.rows = 4;
        }

        label.append(field);

        draftForm.append(label);

        return field;
      }

      const publicTitle = makeField(
        'Ommaviy sarlavha',
        'input',
        5,
        150
      );

      const publicDescription = makeField(
        'Ommaviy tavsif',
        'textarea',
        10,
        1200
      );

      const publicArea = makeField(
        'Ommaviy hudud',
        'input',
        3,
        160
      );

      publicTitle.placeholder =
        'Masalan: 4-mikrorayonda suv ta’minoti muammosi';

      publicDescription.placeholder =
        'Muammoning umumiy mazmuni. Shaxsiy ma’lumotlarsiz.';

      publicArea.placeholder =
        'Masalan: Zarafshon shahri, 4-mikrorayon';

      const previewHeading = document.createElement('h4');
      previewHeading.textContent = 'Oldindan ko‘rish';

      const preview = document.createElement('div');
      preview.className = 'bs-public-draft-preview';

      function updatePreview() {
        preview.textContent =
          'SARLAVHA\n' +
          (publicTitle.value.trim() || '—') +
          '\n\nTAVSIF\n' +
          (publicDescription.value.trim() || '—') +
          '\n\nHUDUD\n' +
          (publicArea.value.trim() || '—');
      }

      const confirmation = document.createElement('label');
      confirmation.className = 'bs-public-draft-confirm';

      const confirmationCheck = document.createElement('input');
      confirmationCheck.type = 'checkbox';

      const confirmationText = document.createElement('span');
      confirmationText.textContent =
        'Matnni tekshirdim: unda telefon raqami, ' +
        'to‘liq uy manzili, xonadon, aniq GPS ' +
        'yoki boshqa shaxsiy ma’lumot yo‘q.';

      confirmation.append(
        confirmationCheck,
        confirmationText
      );

      const saveDraft = document.createElement('button');
      saveDraft.type = 'submit';
      saveDraft.className = 'btn btn-gold';
      saveDraft.textContent = '💾 Ommaviy matnni saqlash';
      saveDraft.disabled = true;

      const draftMessage = document.createElement('p');
      draftMessage.setAttribute('role', 'status');
      draftMessage.textContent = 'Ma’lumotlar yuklanmoqda…';

      draftForm.append(
        previewHeading,
        preview,
        confirmation,
        saveDraft,
        draftMessage
      );

      draftSection.append(
        draftHeading,
        draftHelp,
        draftForm
      );

      detail.append(draftSection);

      // BINO_PUBLIC_TEXT_REVIEW_UI_V3
      const textReviewBox = document.createElement('section');
      textReviewBox.className = 'bs-public-draft';
      const textReviewHeading = document.createElement('h3');
      textReviewHeading.textContent = '🛡️ Ommaviy matnni tekshirish';
      const textReviewHint = document.createElement('p');
      textReviewHint.textContent =
        'Matnni saqlang, keyin unda shaxsiy ma’lumot yo‘qligini tekshiring. ' +
        'Tasdiq matnning aynan shu versiyasiga biriktiriladi. Nashr qilish bloklangan.';
      const textApproveBtn = document.createElement('button');
      textApproveBtn.type = 'button';
      textApproveBtn.textContent = '✅ Matnni tasdiqlash';
      const textRevokeBtn = document.createElement('button');
      textRevokeBtn.type = 'button';
      textRevokeBtn.textContent = '🔒 Matn tasdiqini bekor qilish';
      const textReviewActions = document.createElement('div');
      textReviewActions.className = 'bs-mod-action-buttons';
      textReviewActions.append(textApproveBtn, textRevokeBtn);
      const textReviewMsg = document.createElement('p');
      textReviewMsg.setAttribute('role', 'status');
      textReviewMsg.textContent = 'Matn holati yuklanmoqda…';
      textReviewBox.append(textReviewHeading, textReviewHint, textReviewActions, textReviewMsg);
      detail.append(textReviewBox);
      let textApprovalState = null;
      let textApprovalDirty = false;
      let textApprovalBusy = false;

      const draftToken = token();

      let draftLoaded = false;
      let draftSaving = false;

      function draftIsCurrent() {
        return (
          isAdmin &&
          dialog.open &&
          nonce === viewNonce &&
          token() === draftToken &&
          draftSection.isConnected
        );
      }

      function updateSaveState() {
        saveDraft.disabled =
          !draftLoaded ||
          draftSaving ||
          !confirmationCheck.checked;
      }

      for (const field of [
        publicTitle,
        publicDescription,
        publicArea
      ]) {
        field.addEventListener('input', () => {
          confirmationCheck.checked = false;
          textApprovalDirty = true;
          updateTextReviewButtons();
          updatePreview();
          updateSaveState();
        });
      }

      confirmationCheck.addEventListener(
        'change',
        updateSaveState
      );

      updatePreview();

      async function loadPublicDraft() {
        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-draft'
          );

          const data = await response.json();

          if (!draftIsCurrent()) return;

          publicTitle.value = data.public_title || '';
          publicDescription.value =
            data.public_description || '';
          publicArea.value = data.public_area || '';

          draftLoaded = true;
          textApprovalDirty = false;
          textApprovalState = data;
          textReviewMsg.textContent = data.text_approved
            ? '✅ Matn tasdiqlangan. Nashr qilinmagan.'
            : 'Matn hali tasdiqlanmagan.';
          updateTextReviewButtons();

          draftMessage.textContent =
            'Ommaviy matnlarni tahrirlash mumkin. ' +
            'Saqlash murojaatni avtomatik nashr qilmaydi.';

          updatePreview();
          updateSaveState();

        } catch (error) {
          if (draftIsCurrent()) {
            draftMessage.textContent =
              '❌ Yuklashda xatolik: ' + error.message;
          }
        }
      }

      draftForm.addEventListener('submit', async event => {
        event.preventDefault();

        if (
          !draftIsCurrent() ||
          !draftLoaded ||
          draftSaving ||
          !confirmationCheck.checked
        ) {
          return;
        }

        const payload = {
          title: publicTitle.value.trim(),
          description: publicDescription.value.trim(),
          area: publicArea.value.trim()
        };

        publicTitle.value = payload.title;
        publicDescription.value = payload.description;
        publicArea.value = payload.area;

        if (!draftForm.reportValidity()) {
          return;
        }

        const confirmed = window.confirm(
          'Ommaviy matnlar shaxsiy ma’lumotlardan ' +
          'tozalanganini tasdiqlaysizmi?\n\n' +
          'Bu amal murojaatni nashr qilmaydi.'
        );

        if (!confirmed) return;

        if (!await verify()) return;

        if (!draftIsCurrent()) return;

        draftSaving = true;
        updateSaveState();

        draftMessage.textContent = 'Saqlanmoqda…';

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-draft',
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify(payload)
            }
          );

          const saved = await response.json();

          if (!draftIsCurrent()) return;

          if (
            saved.public_title !== payload.title ||
            saved.public_description !== payload.description ||
            saved.public_area !== payload.area
          ) {
            throw Error('Server javobi kutilgan qiymatlarga mos emas');
          }

          confirmationCheck.checked = false;

          draftMessage.textContent =
            '✅ Ommaviy matnlar saqlandi. ' +
            'Murojaat hali nashr qilinmagan.';
          textApprovalDirty = false;
          textApprovalState = null;
          updateTextReviewButtons();
          void reloadTextApproval();

        } catch (error) {
          if (draftIsCurrent()) {
            draftMessage.textContent =
              '❌ Saqlashda xatolik: ' + error.message;
          }

        } finally {
          draftSaving = false;

          if (draftIsCurrent()) {
            updateSaveState();
          }
        }
      });

      // Review state must match the *saved* draft, never unsaved form content.
      function updateTextReviewButtons() {
        const active = draftIsCurrent() && !textApprovalBusy &&
          draftLoaded && !draftSaving && !textApprovalDirty;
        textApproveBtn.disabled = !active ||
          !textApprovalState?.draft_sha256 || textApprovalState?.text_approved;
        textRevokeBtn.disabled = !active || !textApprovalState?.text_approved;
      }

      async function reloadTextApproval() {
        try {
          const res = await api('/staff/issues/' + issueId + '/public-draft');
          const data = await res.json();
          if (!draftIsCurrent()) return;
          // Inputs might have changed during this request. Never approve stale text.
          if (textApprovalDirty) return;
          if (data.public_title !== publicTitle.value.trim() ||
              data.public_description !== publicDescription.value.trim() ||
              data.public_area !== publicArea.value.trim()) {
            textApprovalDirty = true;
            textReviewMsg.textContent = '❌ Matn serverdagidan farq qiladi. Saqlang yoki qayta oching.';
          } else {
            textApprovalState = data;
            textReviewMsg.textContent = data.text_approved
              ? '✅ Matnning shu versiyasi tasdiqlangan. Nashr qilinmagan.'
              : 'Matn hali tasdiqlanmagan. Tasdiqlashdan oldin maxfiylikni tekshiring.';
          }
        } catch (error) {
          if (draftIsCurrent()) textReviewMsg.textContent = '❌ ' + error.message;
        } finally {
          if (draftIsCurrent()) updateTextReviewButtons();
        }
      }

      async function handleTextReview(action) {
        if (!draftIsCurrent() || textApprovalBusy || textApprovalDirty ||
            !textApprovalState) return;
        const approved = action === 'approve';
        if (approved && (!textApprovalState.draft_sha256 ||
                          textApprovalState.text_approved)) return;
        if (!approved && !textApprovalState.text_approved) return;
        if (!window.confirm(approved
          ? 'Ommaviy sarlavha, tavsif va hududni tekshirdingizmi? Shaxsiy ma’lumot yo‘qligini tasdiqlaysizmi?'
          : 'Ommaviy matnning tasdiqini bekor qilasizmi?')) return;
        if (!await verify() || !draftIsCurrent()) return;
        textApprovalBusy = true;
        updateTextReviewButtons();
        textReviewMsg.textContent = 'Amal bajarilmoqda…';
        try {
          const res = await api('/staff/issues/' + issueId + '/public-draft/' + action, {
            method: 'POST',
            ...(approved ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                draft_sha256: textApprovalState.draft_sha256,
                privacy_reviewed: true
              })
            } : {})
          });
          const result = await res.json();
          if (!draftIsCurrent()) return;
          textApprovalState = result;
          textReviewMsg.textContent = result.text_approved
            ? '✅ Tasdiq saqlandi. Murojaat nashr qilinmagan.'
            : '🔒 Matn tasdiqi bekor qilindi.';
        } catch (error) {
          if (draftIsCurrent()) textReviewMsg.textContent = '❌ ' + error.message;
        } finally {
          textApprovalBusy = false;
          if (draftIsCurrent()) updateTextReviewButtons();
        }
      }
      textApproveBtn.addEventListener('click', () => { void handleTextReview('approve'); });
      textRevokeBtn.addEventListener('click', () => { void handleTextReview('revoke'); });
      updateTextReviewButtons();

      // Load asynchronously without delaying private photo loading.
      void loadPublicDraft();

      // BINO_PUBLIC_PHOTO_EDITOR_V3374
      const photoEditor = document.createElement('section');
      photoEditor.className = 'bs-public-photo-editor';

      const photoHeading = document.createElement('h3');
      photoHeading.textContent = '📸 Ommaviy surat loyihasi';

      const photoHelp = document.createElement('p');
      photoHelp.textContent =
        'Faqat oldindan tahrirlangan suratni yuklang. ' +
        'Yuzlar, avtomobil raqamlari, hujjatlar va ' +
        'shaxsiy ma’lumotlar ko‘rinmasligi kerak. ' +
        'Bu amal suratni nashr qilmaydi.';

      const photoForm = document.createElement('form');
      photoForm.className = 'bs-public-photo-form';

      const photoLabel = document.createElement('label');
      photoLabel.textContent = 'Tahrirlangan suratni tanlang';

      const photoPicker = document.createElement('input');
      photoPicker.type = 'file';
      photoPicker.accept = 'image/jpeg,image/png,image/webp';
      photoPicker.required = true;

      photoLabel.append(photoPicker);

      const photoPreview = document.createElement('img');
      photoPreview.className = 'bs-public-photo-preview';
      photoPreview.alt = 'Ommaviy surat loyihasi';
      photoPreview.hidden = true;

      const photoConfirmation = document.createElement('label');
      photoConfirmation.className = 'bs-public-photo-confirm';

      const photoCheck = document.createElement('input');
      photoCheck.type = 'checkbox';

      const photoCheckText = document.createElement('span');
      photoCheckText.textContent =
        'Suratni ko‘rib chiqdim. Shaxsiy ma’lumotlar ' +
        'yashirilganini tasdiqlayman.';

      photoConfirmation.append(
        photoCheck,
        photoCheckText
      );

      const photoSave = document.createElement('button');
      photoSave.type = 'submit';
      photoSave.className = 'btn btn-gold';
      photoSave.textContent = '💾 Surat loyihasini saqlash';
      photoSave.disabled = true;

      const photoMessage = document.createElement('p');
      photoMessage.setAttribute('role', 'status');
      photoMessage.textContent = 'Surat loyihasi tekshirilmoqda…';

      photoForm.append(
        photoLabel,
        photoPreview,
        photoConfirmation,
        photoSave,
        photoMessage
      );

      photoEditor.append(
        photoHeading,
        photoHelp,
        photoForm
      );

      detail.append(photoEditor);

      let photoSaving = false;
      let photoPreviewUrl = null;
      let previewRequestVersion = 0;

      function validPhotoFile(file) {
        return Boolean(
          file &&
          file.size > 0 &&
          file.size <= 6 * 1024 * 1024 &&
          [
            'image/jpeg',
            'image/png',
            'image/webp'
          ].includes(file.type)
        );
      }

      function updatePhotoButton() {
        photoSave.disabled =
          photoSaving ||
          !draftIsCurrent() ||
          !validPhotoFile(photoPicker.files?.[0]) ||
          !photoCheck.checked;
      }

      function showPhotoPreview(blob, message) {
        if (!draftIsCurrent()) return;

        if (photoPreviewUrl) {
          URL.revokeObjectURL(photoPreviewUrl);
          moderationPhotoUrls.delete(photoPreviewUrl);
          photoPreviewUrl = null;
        }

        photoPreviewUrl = URL.createObjectURL(blob);
        moderationPhotoUrls.add(photoPreviewUrl);

        photoPreview.src = photoPreviewUrl;
        photoPreview.hidden = false;
        photoMessage.textContent = message;
      }

      async function loadSavedPhotoDraft() {
        const version = ++previewRequestVersion;
        const ctrl = new AbortController();
        moderationPhotoRequests.add(ctrl);

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-photo-draft',
            {
              signal: ctrl.signal
            }
          );

          const blob = await response.blob();

          if (
            blob.type !== 'image/jpeg' ||
            blob.size <= 0 ||
            blob.size > 8 * 1024 * 1024
          ) {
            throw Error('Surat formati noto‘g‘ri');
          }

          if (
            !draftIsCurrent() ||
            version !== previewRequestVersion ||
            photoPicker.files?.length
          ) {
            return;
          }

          showPhotoPreview(
            blob,
            '✅ Saqlangan surat loyihasi. Hali nashr qilinmagan.'
          );

        } catch (error) {
          if (
            !draftIsCurrent() ||
            version !== previewRequestVersion ||
            photoPicker.files?.length
          ) {
            return;
          }

          photoMessage.textContent =
            error.message === 'HTTP 404'
              ? 'Hali surat loyihasi yuklanmagan.'
              : 'Suratni yuklashda xatolik: ' + error.message;

        } finally {
          moderationPhotoRequests.delete(ctrl);
        }
      }

      photoPicker.addEventListener('change', () => {
        ++previewRequestVersion;
        photoCheck.checked = false;

        const file = photoPicker.files?.[0];

        if (!file) {
          photoMessage.textContent = 'Surat tanlanmagan.';
          updatePhotoButton();
          void loadSavedPhotoDraft();
          return;
        }

        if (!validPhotoFile(file)) {
          photoMessage.textContent =
            '❌ JPEG, PNG yoki WebP tanlang. Hajm 6 MB dan oshmasin.';
          photoPreview.hidden = true;
          updatePhotoButton();
          return;
        }

        showPhotoPreview(
          file,
          'Tanlangan surat. Hali serverga yuborilmagan.'
        );

        updatePhotoButton();
      });

      photoCheck.addEventListener(
        'change',
        updatePhotoButton
      );

      photoForm.addEventListener('submit', async event => {
        event.preventDefault();

        if (
          !draftIsCurrent() ||
          photoSaving ||
          !photoCheck.checked
        ) {
          return;
        }

        const file = photoPicker.files?.[0];

        if (!validPhotoFile(file)) {
          photoMessage.textContent = '❌ Faylni tekshiring.';
          return;
        }

        if (!window.confirm(
          'Suratda shaxsiy ma’lumotlar yashirilganmi?\n\n' +
          'Surat faqat yopiq loyiha sifatida saqlanadi.'
        )) {
          return;
        }

        if (!await verify() || !draftIsCurrent()) {
          return;
        }

        photoSaving = true;
        updatePhotoButton();
        photoMessage.textContent = 'Surat saqlanmoqda…';

        const form = new FormData();
        form.append('photo', file, file.name);

        const ctrl = new AbortController();
        moderationPhotoRequests.add(ctrl);

        try {
          const response = await api(
            '/staff/issues/' + issueId + '/public-photo-draft',
            {
              method: 'POST',
              body: form,
              signal: ctrl.signal
            }
          );

          const result = await response.json();

          if (!draftIsCurrent()) return;

          if (
            result.draft_uploaded !== true ||
            result.approved !== false
          ) {
            throw Error('Server javobi kutilganidek emas');
          }

          photoPicker.value = '';
          photoCheck.checked = false;

          photoMessage.textContent =
            '✅ Surat loyihasi saqlandi. Nashr qilinmagan.';

          void loadSavedPhotoDraft();

        } catch (error) {
          if (draftIsCurrent()) {
            photoMessage.textContent =
              '❌ Saqlashda xatolik: ' + error.message;
          }

        } finally {
          moderationPhotoRequests.delete(ctrl);
          photoSaving = false;

          if (draftIsCurrent()) {
            updatePhotoButton();
          }
        }
      });

      void loadSavedPhotoDraft();

      // BINO_FINAL_REVIEW_CONTROLS_V1
      const approvalBox = document.createElement('section');
      approvalBox.className = 'bs-photo-approval';
      const approvalTitle = document.createElement('h3');
      approvalTitle.textContent = 'Suratni tasdiqlash / rad etish';
      const approvalInfo = document.createElement('p');
      approvalInfo.setAttribute('role', 'status');
      const approvalButtons = document.createElement('div');
      approvalButtons.className = 'bs-mod-action-buttons';
      const reloadReview = document.createElement('button');
      reloadReview.type = 'button';
      reloadReview.textContent = '🔄 Qayta tekshirish';
      const approve = document.createElement('button');
      approve.type = 'button';
      approve.textContent = '✅ Tasdiqlash';
      const reject = document.createElement('button');
      reject.type = 'button';
      reject.textContent = '❌ Rad etish';
      const revoke = document.createElement('button');
      revoke.type = 'button';
      revoke.textContent = '🔒 Tasdiqni bekor qilish';
      approvalButtons.append(reloadReview, approve, reject, revoke);
      approvalBox.append(approvalTitle, approvalInfo, approvalButtons);
      detail.append(approvalBox);
      // BINO_RELEASE_GATE_UI_V4 — read-only release checklist, no publish button.
      const preflightBox = document.createElement('section');
      preflightBox.className = 'bs-release-preflight';
      const preflightTitle = document.createElement('h3');
      preflightTitle.textContent = '🧪 Nashrga tayyorlik tekshiruvi';
      const preflightIntro = document.createElement('p');
      preflightIntro.textContent = 'Bu faqat diagnostika. Nashr qilish bloklangan.';
      const preflightResult = document.createElement('div');
      preflightResult.setAttribute('role', 'status');
      preflightResult.className = 'bs-release-preflight-result';
      const preflightReload = document.createElement('button');
      preflightReload.type = 'button';
      preflightReload.textContent = '🔄 Tayyorlikni tekshirish';
      preflightBox.append(preflightTitle, preflightIntro, preflightReload, preflightResult);
      detail.append(preflightBox);
      async function runPreflight() {
        if (!draftIsCurrent()) return;
        preflightReload.disabled = true;
        preflightResult.textContent = 'Tekshirilmoqda…';
        try {
          const response = await api('/staff/issues/' + issueId + '/publication-preflight');
          const state = await response.json();
          if (!draftIsCurrent()) return;
          const lines = [
            state.text_approved ? '✅ Matn: tasdiqlangan' : '❌ Matn: tasdiqlanmagan',
            state.original_photo_exists
              ? (state.approved_public_photo_exists ? '✅ Surat: nusxa mavjud' : '❌ Surat: xavfsiz nusxa yo‘q')
              : '➖ Asl surat yuklanmagan',
            '🔒 Nashr: bloklangan',
            ...((Array.isArray(state.blockers) ? state.blockers : []).map(item => '• ' + String(item)))
          ];
          preflightResult.textContent = lines.join('\n');
        } catch (error) {
          if (draftIsCurrent()) preflightResult.textContent = 'Xatolik: ' + error.message;
        } finally {
          if (draftIsCurrent()) preflightReload.disabled = false;
        }
      }
      preflightReload.addEventListener('click', () => { void runPreflight(); });
      void runPreflight();
      // Scroll only within the detailed review pane.
      for (const [control, section] of [
        [navDraft, draftSection],
        [navPhoto, photoEditor],
        [navDecision, approvalBox],
        [navPreflight, preflightBox]
      ]) {
        control.addEventListener('click', () => {
          if (!dialog.open || !section.isConnected) return;
          section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
      let approvalBusy = false;
      let reviewState = null;
      let reviewedHash = '';
      let reviewVersion = 0;

      function approvalCurrent() {
        return draftIsCurrent() && approvalBox.isConnected;
      }

      function refreshApprovalButtons() {
        const active = !approvalBusy && approvalCurrent();
        reloadReview.disabled = !active;
        approve.disabled = !active || !reviewedHash || !reviewState?.has_draft;
        reject.disabled = !active || !reviewedHash || !reviewState?.has_draft;
        revoke.disabled = !active || !reviewState?.has_approved_photo;
      }

      async function sha256Blob(blob) {
        const input = await blob.arrayBuffer();
        const hash = await crypto.subtle.digest('SHA-256', input);
        return Array.from(new Uint8Array(hash))
          .map(v => v.toString(16).padStart(2, '0')).join('');
      }

      async function refreshReview() {
        const version = ++reviewVersion;
        reviewState = null;
        reviewedHash = '';
        refreshApprovalButtons();
        if (!approvalCurrent()) return;
        approvalInfo.textContent = 'Surat holati tekshirilmoqda…';
        try {
          const res = await api('/staff/issues/' + issueId + '/public-photo-review');
          const state = await res.json();
          if (!approvalCurrent() || version !== reviewVersion) return;
          if (state.has_draft) {
            // Read the same bytes shown in the admin preview, then hash them.
            const imgRes = await api('/staff/issues/' + issueId + '/public-photo-draft');
            const blob = await imgRes.blob();
            if (!approvalCurrent() || version !== reviewVersion) return;
            if (blob.type !== 'image/jpeg' || !blob.size || blob.size > 8 * 1024 * 1024) {
              throw Error('Tasdiqlash uchun surat formati noto‘g‘ri');
            }
            const calculatedHash = await sha256Blob(blob);
            if (!approvalCurrent() || version !== reviewVersion) return;
            if (calculatedHash !== state.draft_sha256) {
              throw Error('Surat o‘zgargan. Qayta tekshiring.');
            }
            // Use this exact downloaded blob as the reviewed image.
            if (!photoPicker.files?.length) {
              showPhotoPreview(blob, 'Tasdiqlash uchun tekshirilgan surat.');
            } else {
              // Selected local file is not the server draft; disallow approval.
              throw Error('Avval tanlangan lokal faylni yuklang yoki tanlovni bekor qiling.');
            }
            reviewedHash = calculatedHash;
          }
          reviewState = state;
          approvalInfo.textContent = state.has_approved_photo
            ? '✅ Surat tasdiqlangan, ammo murojaat nashr qilinmagan.'
            : state.has_draft
              ? 'Suratni yuqoridagi previewda tekshiring, keyin tasdiqlang yoki rad eting.'
              : 'Hali surat loyihasi yo‘q.';
        } catch (error) {
          if (approvalCurrent() && version === reviewVersion) {
            approvalInfo.textContent = '❌ ' + error.message;
          }
        } finally {
          if (approvalCurrent() && version === reviewVersion) refreshApprovalButtons();
        }
      }

      async function decidePhoto(action) {
        if (!approvalCurrent() || approvalBusy) return;
        const state = reviewState;
        if (action !== 'revoke' && (!state?.has_draft || !reviewedHash)) return;
        if (action === 'revoke' && !state?.has_approved_photo) return;
        const labels = {
          approve: 'tasdiqlash', reject: 'rad etish', revoke: 'tasdiqni bekor qilish'
        };
        if (!window.confirm('Suratni ' + labels[action] + 'ni tasdiqlaysizmi?')) return;
        if (!await verify() || !approvalCurrent()) return;
        approvalBusy = true;
        refreshApprovalButtons();
        approvalInfo.textContent = 'Amal bajarilmoqda…';
        try {
          const payload = action === 'revoke' ? null : {
            draft_sha256: reviewedHash,
            ...(action === 'approve' ? { privacy_reviewed: true } : {})
          };
          const res = await api(
            '/staff/issues/' + issueId + '/public-photo/' + action,
            { method: 'POST', ...(payload ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            } : {}) }
          );
          await res.json();
          if (!approvalCurrent()) return;
          reviewedHash = '';
          reviewState = null;
          photoPicker.value = '';
          photoCheck.checked = false;
          updatePhotoButton();
          ++previewRequestVersion;
          if (photoPreviewUrl) {
            URL.revokeObjectURL(photoPreviewUrl);
            moderationPhotoUrls.delete(photoPreviewUrl);
            photoPreviewUrl = null;
          }
          photoPreview.removeAttribute('src');
          photoPreview.hidden = true;
          approvalInfo.textContent = '✅ Amal bajarildi. Murojaat nashr qilinmadi.';
        } catch (error) {
          if (approvalCurrent()) approvalInfo.textContent = '❌ ' + error.message;
        } finally {
          approvalBusy = false;
          if (approvalCurrent()) void refreshReview();
        }
      }

      reloadReview.addEventListener('click', () => { void refreshReview(); });
      approve.addEventListener('click', () => { void decidePhoto('approve'); });
      reject.addEventListener('click', () => { void decidePhoto('reject'); });
      revoke.addEventListener('click', () => { void decidePhoto('revoke'); });
      photoPicker.addEventListener('change', () => {
        reviewedHash = '';
        reviewState = null;
        ++reviewVersion;
        refreshApprovalButtons();
      });
      photoForm.addEventListener('submit', () => {
        reviewedHash = '';
        reviewState = null;
        refreshApprovalButtons();
      });
      // Follow successful upload and load the server-side draft, not the local file.
      const photoUploadObserver = new MutationObserver(() => {
        if (approvalCurrent() && photoMessage.textContent.includes('Surat loyihasi saqlandi')) {
          photoUploadObserver.disconnect();
          void refreshReview();
        }
      });
      photoUploadObserver.observe(photoMessage, { childList: true, characterData: true, subtree: true });
      void refreshReview();

      if (!issue.photo_url) {
        return;
      }

      const hint = document.createElement('p');
      hint.textContent = 'Surat yuklanmoqda…';

      const img = document.createElement('img');
      img.alt = 'Yopiq murojaat surati';

      detail.append(hint, img);

      const id = Number(issue.id);

      if (!Number.isSafeInteger(id) || id <= 0) {
        return;
      }

      const currentNonce = nonce;
      const ctrl = new AbortController();

      controller = ctrl;

      try {
        const t = token();

        const res = await fetch(
          '/api/staff/issues/' + id + '/photo',
          {
            headers: {
              'X-Bino-Staff-Token': t
            },
            credentials: 'same-origin',
            cache: 'no-store',
            signal: ctrl.signal
          }
        );

        if (token() !== t || !res.ok) {
          throw Error('Foto ochilmadi');
        }

        const blob = await res.blob();

        if (
          blob.type !== 'image/jpeg' ||
          blob.size > 8 * 1024 * 1024 ||
          !blob.size
        ) {
          throw Error('Foto noto‘g‘ri');
        }

        if (
          nonce !== currentNonce ||
          !img.isConnected
        ) {
          return;
        }

        photoUrl = URL.createObjectURL(blob);
        img.src = photoUrl;

        hint.remove();

      } catch {
        if (
          nonce === currentNonce &&
          hint.isConnected
        ) {
          hint.textContent =
            'Suratni ochib bo‘lmadi';
        }

      } finally {
        if (controller === ctrl) {
          controller = null;
        }
      }
    }

    btn.addEventListener('click', async () => {
      if (!await verify()) {
        return;
      }

      dialog.showModal();

      msg.textContent = 'Murojaatlar yuklanmoqda…';

      cleanPhoto();
      list.replaceChildren();
      detail.replaceChildren();

      try {
        const expectedToken = token();
        const res = await api('/staff/issues');
        const data = await res.json();

        if (
          token() !== expectedToken ||
          !dialog.open ||
          !isAdmin
        ) {
          return;
        }

        const issues = Array.isArray(data)
          ? data
          : data && Array.isArray(data.issues)
            ? data.issues
            : null;

        if (!issues) {
          throw Error('API javob shakli noma’lum');
        }

        msg.textContent =
          'Jami: ' + issues.length + ' murojaat. Nashr qilish hozircha bloklangan.';

        for (const issue of issues) {
          const b = document.createElement('button');

          b.type = 'button';
          b.dataset.issueId = String(issue.id);

          b.textContent =
            '#' + issue.id + ' · ' +
            (issue.moderation_status || 'PENDING') +
            ' · ' +
            (issue.title || 'Sarlavhasiz');

          b.addEventListener('click', () => {
            review(issue);
          });

          list.append(b);
        }

        if (!issues.length) {
          list.textContent = 'Murojaat topilmadi.';
        }

      } catch (e) {
        msg.textContent = 'Yuklanmadi: ' + e.message;
      }
    });

    closeBtn.addEventListener('click', () => {
      dialog.close();
    });

    dialog.addEventListener('close', () => { cleanPhoto(); list.replaceChildren(); detail.replaceChildren(); });

    let verifying = false;

    async function monitor() {
      const current = token();

      if (
        current === recognizedToken ||
        verifying
      ) {
        return;
      }

      recognizedToken = current;
      verifying = true;

      try {
        await verify();
      } finally {
        verifying = false;
      }
    }

    monitor();
    setInterval(() => {
    if (!document.hidden) {
        monitor();
    }
}, 1500);

document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
        monitor();
    }
});;

    window.addEventListener(
      'pagehide',
      cleanPhoto
    );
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
