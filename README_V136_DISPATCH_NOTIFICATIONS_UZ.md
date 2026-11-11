# BINO SIGNAL v136 — Dispatch, Notifications va Audit

Asos: `feature/internal-systems-v135`, commit `3e66259`. **AWS serverga deploy qilinmaydi.**

## Yangi qo‘shimchalar

- Admin uchun `/staff/dispatch-center`: ochiq biriktirilmagan murojaatlar soni, 24 soatdan oshganlari, Telegram xabarlari yetkazish navbati, 3+ yetkazish urinishlari, saytdagi o‘qilmagan xabarlar va dispatch audit tarixi.
- Worker uchun shu sahifada faqat **o‘ziga hozir biriktirilgan faol** vazifalarning bildirishnomalari; o‘qildi deb belgilash; sahifalash. Xabarni o‘qish Telegram yetkazildi degani emas.
- Admin dispatch, brigada dispatchi va eski Admin editori orqali o‘zgartirishlarda v134 `admin_audit_v134` jadvaliga **shaxsiy ma'lumotlarsiz** audit yozuvi kiritiladi.
- Worker xabarni tasdiqlashi ham auditga qayd etiladi. Harakat DB tranzaksiyasi bilan atomik saqlanadi.
- Mavjud `staff_notifications` + `admin_audit_v134` dan foydalaniladi: **yangi jadval yoki migratsiya kerak emas**.
- Xabarlarni bot orqali yuborish mexanizmi qayta yozilmaydi; bu modul faqat amaldagi outbox monitoringi va saytdagi inboxni yaxshilaydi.

## Git Bash: lokal o‘rnatish

1. ZIP arxivni `C:\Users\xuday\Downloads\BINO_SIGNAL_V136_DISPATCH_NOTIFICATIONS_PATCH.zip` ga saqlang.
2. Windows Git Bash'da:

```bash
cd ~/Downloads/BINO-SIGNAL-security-update
git branch --show-current
git status --short
python ~/Downloads/BINO_SIGNAL_V136_DISPATCH_NOTIFICATIONS_PATCH.zip .
```

Installer mavjud `app/main.py` va `web/staff.html` fayllarining SHA-256 versiyasini, branch nomini va bo‘sh tracked working tree ni tekshiradi. Mos kelmasa hech narsaga tegmaydi.

3. Minimal texnik tekshiruv:

```bash
python -m compileall -q app scripts
python -m scripts.smoke_internal_dispatch_v136
python -m scripts.smoke_internal_teams_v135
python -m scripts.smoke_internal_ops_v134
python -m pytest -q tests/test_security_regressions.py
python scripts/check_source_secrets.py
git diff --check
git status --short
```

4. O‘tgandan keyingina Git branchga saqlang; `main`/AWS deployni hozircha qilmang:

```bash
git add -A
git commit -m "feat: v136 dispatch notification inbox and atomic audit"
git push origin feature/internal-systems-v135
```

## Chegaralar

- Bu alohida funksional E2E sinovdan o‘tmagan; v139 umumiy sinovi oxiriga qoldirilgan.
- Telegram yetkazish xatolari yoki bog‘lanmagan Telegram akkauntlariga xabar yetkazish avtomatik tuzatilmaydi; monitor ularni ko‘rsatadi. Bot mavjud retry mexanizmiga suyanadi.
- Audit commitdan oldingi eski harakatlarni qayta yaratmaydi.
- Token, fuqaro telefon raqami, aniq manzil, erkin matn va foto tasvirlar audit/overview javoblariga qo‘shilmaydi.
- Ses­siya `sessionStorage` bilan ishlaydi: ichki panelni xuddi login qilingan tabda ochish kerak.
