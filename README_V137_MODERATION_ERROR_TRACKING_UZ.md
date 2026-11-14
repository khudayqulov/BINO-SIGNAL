# BINO SIGNAL v137 — Surat moderatsiyasi va ichki xatolar nazorati

Asos: `feature/internal-systems-v135`, v136 commit `22ca8b8`. Hozircha faqat Git feature branch. **AWS serverga o'rnatmang.**

## Nima qo'shildi

- Admin uchun `/staff/moderation-center` va faqat shu tabda ochiladigan staff menyu havolasi.
- Suratlarni `PENDING`, `APPROVED`, `REJECTED`, `ALL` bo'yicha sahifalash. v134 dagi faqat oxirgi 200 ta surat cheklovi yangi API'da yo'q.
- Yopiq asl fotosuratni faqat Admin bosganda xavfsiz staff endpoint orqali yuklash; ochiq foto URL yoki fayl nomi berilmaydi.
- Moderatsiyada eskirgan rasm uchun `409` (shaffof, shaxsiy ma'lumotsiz revision); bitta rasmni ikki marta qaror qilish `409`. Rad etishga sabab shart. Qaror audit yozuvi bilan bitta DB tranzaksiyada saqlanadi.
- Asl suratni tasdiqlash **jamoatchilikka avtomatik nashr qilmaydi**. v134 ning mavjud public-photo tasdiqlash himoyasi saqlangan.
- Yangi `internal_error_events_v137` jadvalida faqat ushlanmagan xato turi, HTTP 5xx, metod va vaqt saqlanadi. IP, route, request body, query, cookie, access token, erkin matn, surat va stack trace yo'q.
- Jarayondagi yozish soni 60/minut bilan cheklangan (har process uchun); DB ishlamasa original request javobi o'zgarmaydi, jurnalga faqat xavfsiz storage exception turi yoziladi.
- Admin 24 soatlik va ko'rilmagan xatolar sonini, sahifalangan xatolarni ko'radi; "Ko'rib chiqildi" ACK atomik audit yozuvi bilan saqlanadi. Bu xatoni **avtomatik tuzatmaydi**.
- Sentry v134 da opt-in bo'lib qoladi; ushbu modul uni majburlab yoqmaydi.

## Windows Git Bash

ZIP'ni `C:\Users\xuday\Downloads\BINO_SIGNAL_V137_MODERATION_ERRORS_PATCH.zip` nomi bilan saqlang.

```bash
cd ~/Downloads/BINO-SIGNAL-security-update
python ~/Downloads/BINO_SIGNAL_V137_MODERATION_ERRORS_PATCH.zip .
python -m compileall -q app scripts
python -m scripts.smoke_internal_moderation_v137
python -m scripts.smoke_internal_dispatch_v136
python -m scripts.smoke_internal_teams_v135
python -m scripts.smoke_internal_ops_v134
python -m pytest -q tests/test_security_regressions.py
python scripts/check_source_secrets.py
git diff --check
git status --short
```

Barchasi to'g'ri bo'lsa:

```bash
git add -A
git commit -m "feat: v137 version-safe photo moderation and private error monitoring"
git push origin feature/internal-systems-v135
```

## Chegaralar

- Hali AWS'da sinovdan o'tmagan; v139 da umumiy E2E sinov.
- Yangi jadval startup vaqtida `Base.metadata.create_all` orqali yaratiladi, mavjud jadvallar o'zgartirilmaydi.
- Eski xatolar avtomatik kiritilmaydi; bu modulni qo'llagandan keyingi 5xx hodisalar yoziladi.
- Kelishilganidek, staging qoladi; production yoqilmaydi.
