/* v21 Citizen phone verification; no personal number may be arbitrarily changed. */
'use strict';
(() => {
    const input = document.querySelector('#report-form input[name="phone"]');
    const status = document.getElementById('phone-verify-status');
    const verifyForm = document.getElementById('phone-code-form');
    const help = document.getElementById('phone-verify-help');
    const codeInput = document.getElementById('phone-code-input');
    const codeBtn = document.getElementById('phone-code-btn');
    const cabinetBtn = document.getElementById('tg-open-cabinet');
    if (!input || !status || !verifyForm || !codeInput || !codeBtn) return;

    let confirmed = '';
    function T(uz, ru) { return document.documentElement.lang === 'ru' ? ru : uz; }

    async function refresh() {
        try {
            const result = await req('/citizen/phone/status');
            if (result.verified) {
                confirmed = result.phone || '';
                input.value = confirmed;
                input.readOnly = true;
                input.title = T('Telegramda tasdiqlangan raqam', 'Номер подтверждён через Telegram');
                status.textContent = T('✅ PROFIL TASDIQLANDI · Telefon: ', '✅ ПРОФИЛЬ ПОДТВЕРЖДЁН · Телефон: ') + confirmed;
                verifyForm.classList.add('hidden');
                if (help) help.classList.add('hidden');
            } else {
                confirmed = '';
                input.readOnly = false;
                input.removeAttribute('title');
                input.placeholder = '+998 90 123 45 67';
                status.textContent = T(
                    '🔒 Murojaat uchun raqamingizni Telegram bot orqali tasdiqlang.',
                    '🔒 Для обращения подтвердите свой номер через Telegram-бота.'
                );
                verifyForm.classList.remove('hidden');
                if (help) help.classList.remove('hidden');
            }
        } catch (e) {
            status.textContent = T('Telefon tekshiruvida xato: ', 'Ошибка проверки: ') + e.message;
        }
    }

    async function submitCode() {
        const entered = codeInput.value.trim().toUpperCase();
        if (!/^[A-Z0-9]{5}$/.test(entered)) {
            status.textContent = T(
                'Telegram botdan olingan 5 belgili kodni kiriting.',
                'Введите 5-значный код из Telegram-бота.'
            );
            codeInput.focus();
            return;
        }
        codeBtn.disabled = true;
        status.textContent = T('Tekshirilmoqda…', 'Проверяем…');
        try {
            await req('/citizen/phone/confirm', {
                method: 'POST',
                body: JSON.stringify({ code: entered })
            });
            codeInput.value = '';
            await refresh();
            window.dispatchEvent(new Event('bino:citizen-changed'));
        } catch (err) {
            status.textContent = err.message;
        } finally {
            codeBtn.disabled = false;
        }
    }

    codeBtn.addEventListener('click', submitCode);
    codeInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitCode();
        }
    });
    cabinetBtn?.addEventListener('click', () => {
        document.querySelector('.navbtn[data-page="track"]')?.click();
    });
    document.getElementById('report-form')?.addEventListener('reset', () => {
        if (confirmed) {
            setTimeout(() => {
                input.value = confirmed;
                input.readOnly = true;
            }, 0);
        }
    });

    req('/meta').then(data => {
        const username = data.login_bot_username || data.bot_username || '';
        if (!/^[a-zA-Z0-9_]{5,32}$/.test(username)) return;
        document.querySelectorAll('[data-bino-login-bot]').forEach(a => {
            a.href = 'https://t.me/' + username;
        });
    }).catch(() => {});

    window.addEventListener('bino:citizen-changed', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refresh();
    });

    refresh();
})();
