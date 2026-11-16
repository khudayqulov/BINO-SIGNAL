# BINO SIGNAL V141 — ommaviy ishga tushirish auditi
Sana: 2026-11-16. Qaror: **NO-GO** (ommaviy ishga tushirishga hali ruxsat yo‘q).

## Tekshirilgan dalillar
- GitHub main V140 commit: d2b64777b6ea4d2210195344c1eda0177023e594; CI PASS.
- app/main.py startup(): APP_ENV=production o‘rnatilganda ataylab RuntimeError ko‘tariladi.
- app/main.py moderate_issue(): PUBLISHED uchun 409; publication_preflight ready_for_publication=False.
- GET /api/issues faqat PUBLISHED ma’lumotlarni qaytaradi. POST /api/issues esa tasdiqlangan test fuqarodan ariza qabul qilishi mumkin. Demak nashr jarayoni ishga tushmaguncha boshqa fuqarolar arizalarni ko‘ra olmaydi va tasdiqlay olmaydi.
- issue_public_safe() xom telefon, asl manzil, koordinatalar va suratlarni chiqarmaydigan alohida serializer; aynan tasdiqlangan matn va fotoni tekshirish kerak.
- ADS Center V140 katalogga faol reklamani chiqaradi; push-VAPID serverda alohida sozlanadi.
- 2026-11-08 auditda AWS restore, haqiqiy E2E, load va privacy yakuniy tasdiqlanmagan.
- Bu tekshiruv muhiti 2026-11-16 kuni domenni DNS orqali ocholmadi. Bu saytning o‘chiqligini isbotlamaydi. Server va boshqa tarmoqlardan tekshirilsin.

## P0 — ommaviy launch uchun majburiy
| ID | Muammo | Qabul mezoni | Holat |
|---|---|---|---|
| P0-01 | Murojaatni ommaviy nashr qilish bloklangan | Faqat admin tasdiqlagan public title/description/area va tekshirilgan foto nusxasi nashr; telefon, raw matn, koordinata, original foto hech qachon chiqmasin; huquqlar va rollback testlari PASS | BLOK |
| P0-02 | Production start bloklangan | Telefonni tasdiqlash siyosati, real SMS/Telegram OTP, rate limit, maxfiylik, ruxsatlar, audit va operatorning GO tasdig‘idan keyin alohida review PR | BLOK |
| P0-03 | AWS real versiya va brauzer E2E | V140+ stagingda, HTTPS va /healthz, fuqarolar/admin/worker/reklama oqimi PASS; read-only HTTP tekshiruv va rollback | TEKSHIRILMAGAN |
| P0-04 | Backupdan restore tekshirilmagan | Haqiqiy backup maxfiy, alohida disposable staging bazaga tiklash va DB yaxlitlik testi PASS; recovery vaqti yozilgan | TEKSHIRILMAGAN |
| P0-05 | Maxfiylik xabarnomasi / mas’ul | UZ/RU, saqlash-o‘chirish muddati, mas’ul tashkilot va kontakt, rozilik, bolalar ma’lumotlari, qonuniy tekshiruv | YETISHMAYDI |
| P0-06 | Mahalliy operatsion mas’ul | Kim murojaatni qabul qilish, qayta yo‘naltirish va yakunlash uchun javob beradi? Ish vaqti va javob berish tartibi tasdiqlangan | TASDIQLANMAGAN |

## P1 — sinovchilar sonini oshirishdan oldin
| ID | Vazifa | Qabul mezoni |
|---|---|---|
| P1-01 | Nginx/TLS/Trusted Proxy | PUBLIC_URL, ALLOWED_HOSTS, HSTS, COOKIE_SECURE, X-Real-IP va TRUSTED_PROXY_IPS real konfiguratsiyasi mos; Uvicorn internaldan tashqariga ochilmagan |
| P1-02 | Login va ruxsatlar | Fuqaro, worker, admin, ads_admin, anonim; 401/403 va logout/expiry/OTP cooldown E2E PASS |
| P1-03 | Load va resurs | Faqat alohida stagingda 25/50/100 bir vaqtdagi test; p95, 5xx, RAM, DB pool, Nginx limit ko‘rilgan |
| P1-04 | Oflayn xodim qaydlari | IndexedDB shifrlanmagani hisobga olingan; qurilma yo‘qolganda sessiya va lokal ma’lumotni bekor qilish rejasi |
| P1-05 | Git/paket xavfsizligi | Git history secret scanning; dependency vulnerability scan; requirements.lock mavjudligi (READMEda bor deb yozilgan, lekin repo tarkibida topilmadi) |
| P1-06 | Reklama boshqaruvi | Faol/draft/paused/muddati tugagan reklama barcha holatlari; admin rollari, linklar, to‘lovlar tekshirilgan |
| P1-07 | Log va backup monitoring | Maxfiy token/telefon/log masalasi, disk, CPU, RAM, DB, push worker va oxirgi muvaffaqiyatli backup monitoringi |

## Sinov matritsasi
| Oqim | Kutilgan natija |
|---|---|
| Fuqaro murojaat yuboradi | Ariza muallif kabinetida; begona shaxs xom ma’lumotni ko‘rmaydi |
| Admin public draft tayyorlaydi | Tasdiqlangan hududiy matn, foto uchun alohida inson tekshiruvi |
| Boshqa fuqaro murojaatni ko‘radi / tasdiqlaydi | Faqat real published bo‘lsa; bitta identity bitta tasdiq |
| Worker topshiriq oladi | Faqat tegishli ish ochiq; boshqa ish yopiq |
| Xodim ishni yakunlaydi | Holat, xabar, fuqarodan 1–5 baho uzluksiz |
| ADS admin reklama chiqaradi | Active va sanalar mos bo‘lsa /reklamalar; paused/draft bo‘lsa yo‘q |
| Anon maxfiy API ni so‘raydi | Staff/ADS/citizen yopiq (401/403); original suratlar 404 |
| Restore sinovi | Jonli PostgreSQLni o‘zgartirmasdan alohida bazaga tiklanadi |

## Qaror mezoni
- NO-GO: hech bo‘lmasa bitta P0 ochiq bo‘lsa.
- STAGING PILOT: cheklangan xabardor testchilar, maxfiyligi kelishilgan ma’lumotlar va faol monitoring.
- PUBLIC GO: barcha P0 PASS, kritik P1 PASS, ikkita mustaqil E2E, backup restore, rollback va yozma ruxsat.

**Muhim:** APP_ENV yoki PUBLISHED himoyalarini shunchaki o‘chirib yuborish mumkin emas. Har bir xavfsizlik cheklovi alohida sinov va ko‘rib chiqishdan so‘ng o‘zgartiriladi.
