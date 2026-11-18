# BINO SIGNAL — KATTA AUDIT VA RIVOJLANTIRISH DASTURI (V152)

**Audit bazasi:** GitHub V151, commit 7c831b808ffc8dc576116c789a1ff5f15e93bb35. **Operator AWS holati:** commit 86c6cdd (V139).
**Qaror:** PUBLIC NO-GO. CI PASS — production va brauzer E2E tasdig‘i emas.

## 1. Hozirgi platforma: aniq o‘lchov

GitHub V151 da 234 tracked fayl: web/ 168, asosiy katalog 21, scripts/ 16, app/ 11, tests/ 9, assets/ 6, docs/ 2, CI 1. Shundan 39 Python, 73 JavaScript, 84 CSS, 14 HTML.
app/main.py taxminan 5,327 qator. Backendni birdan qayta yozish emas, rollback va testlar yordamida bosqichma-bosqich modullashtirish zarur.
AWS V139 → GitHub V151: 12 commit, 33 fayl farqi. AWS da 17 untracked, 0 tracked o‘zgarish; qo‘shilgan fayllar bilan nom to‘qnashuvi 0. Bu yangilash xavfsiz ekanini hali isbotlamaydi.

### Sahifalarning siqilmagan lokal statik resurslari

Quyidagi baseline HTML src/href havolalari bo‘yicha GitHub blob hajmi yig‘indisi; real foydalanuvchi trafigi, siqilgan transfer, TLS, cache, CDN yoki Core Web Vitals emas:

| Sahifa | Lokal asset havolalari | JS fayl | CSS fayl | Statik hajm |
|---|---:|---:|---:|---:|
| Fuqaro index.html | 66 | 25 | 39 | taxminan 497 KiB |
| Staff/admin staff.html | 58 | 41 | 15 | taxminan 932 KiB |
| ADS admin | 3 | 1 | 2 | taxminan 48 KiB |
| ADS public | 2 | 1 | 1 | taxminan 13 KiB |

Bu ishlash bo‘yicha **optimallashtirish imkoniyati**, o‘zi productiondagi xato degani emas.

## 2. V152 — kodda tuzatilgan aniq xatolar

1. GPS diagnostika sahifasidagi ichki JavaScript FastAPI ning qat’iy CSP (script-src self, unsafe-inline yo‘q) bilan ishlamas edi. JavaScript alohida web/gps-test-v57.js fayliga ajratilib, HTML tashqi script ga ulanadi.
2. Oflayn sahifadagi onclick yordamida ishlaydigan “Qayta urinish” tugmasi CSP tufayli ishlamas edi. Endi oddiy href="/" havolasi ishlatiladi, hatto JS taqiqlansa ham. Service Worker cache versiyasi v66 ga oshirildi.
3. scripts/check_csp_html_v152.py va sintetik testlar barcha 14 HTML sahifani inline script, event handler va javascript: havolalari uchun tekshiradi. GitHub CI gate qo‘shildi.

V152 GitHub’da mavjud bo‘lishi AWS V139 kodi o‘z-o‘zidan yangilandi degani emas.

## 3. Backup/audit tasdiqlangan dalillari

- Media backup dastlab data/public_photos ni unutgan. AWS backup shell script V145 bilan operator tomonidan tuzatildi, mavjud 6 media katalogdan fayllar yig‘iladi.
- 2026-11-18 05:12 UTC: PostgreSQL va media backup yaratilib, S3 ga muvaffaqiyatli upload bo‘lgan (systemd jurnalida SUCCESS).
- S3 dan qayta yuklangan media arxiv SHA-256 bo‘yicha lokalga mos. V143 media audit: proofs 1/1, public_photos 1/1, qolgan mavjud kataloglar bo‘sh. ads-media hozir yaratilmagan — WARN.
- S3 PostgreSQL dump lokal dump bilan cmp mos. pg_restore --list PASS. Alohida vaqtinchalik bazaga S3 dumpdan restore PASS; 50 jadval, issues, staff, ads_campaigns_v138 mavjud. Sinov bazasi o‘chirildi.
- Qolgan: media fayllarni izolyatsiya qilingan katalogga chiqarib haqiqiy tiklash; S3 lifecycle kunlarini, boshqa account/region DR, alerting va RTO/RPO ni tekshirish.

## 4. Butun loyiha audit matritsasi

| Modul | Kod / mavjud dalil | Majburiy keyingi sinov |
|---|---|---|
| Auth: citizen, worker, admin, ads_admin | Kodda role guard va regressiya testlar mavjud | Barcha rol va expiry/OTP bilan staging E2E |
| Public privacy | Default fail-closed, V142 staging gate | Ikki mustaqil moderator, sintetik published, UZ/RU privacy |
| Citizen | Murojaat, qidirish, kuzatish, tasdiq, baho API | Browser/Mobile har holatli E2E |
| Worker / brigada | Assignment, status, photo, offline | Begona vazifa rad etilishi, concurrency va queue |
| ADS / biznes | Kampaniya, media, push, payment API | Browser opt-in/out va moliyaviy reconciliation |
| Geomap | Pilot cheklovlari, reverse, buildings | Real manzil, GPS, provider outage |
| Telegram | Verification va staff bot modullari | Sinov hisoblari bilan retries, duplicate, privacy |
| PostgreSQL | Izolyatsiyalangan restore PASS | Foreign keys, query EXPLAIN, migration rollback |
| Security | CSRF/CSP/RBAC CI, secure photos | Audit login/session/secret history va pen-test stagingda |
| AWS/Operations | Nginx 80/443 va 8000 localhost, timers | SG, real IP, cert expiry, rollback, alert |
| Accessibility | HTML lang, 14 HTML dastlabki statik nazorat | Keyboard, labels, contrasts, screen readers |
| Performance | Fayl soni va statik hajm baseline | Mobile Core Web Vitals, p95, 5xx, load in staging |
| DR | S3 DB dump va izolyatsiyalangan restore PASS | S3 media restore, region/account incident drill |

## 5. Yana 9 yo‘nalishda kengaytirish

1. Performance — CSS/JS qatlamlarini inventarizatsiya, lazy-load, gzip/Brotli, Core Web Vitals, p95 va xotira; oldin o‘lchab keyin refactor.
2. Scalability — multi-city city_id, scoped admin/worker permissions, city-specific map/boundary, migration rollback va izolyatsiya testi.
3. Monitoring — 5xx, backup freshness, push queue, Telegram status, DB pool, CPU/RAM/disk, alert va redacted logs.
4. Disaster Recovery — muqobil nusxa, retention, checksum, restore rehearsal, o‘lchangan RTO/RPO.
5. Accessibility — klaviatura, ekran o‘qish, ko‘rinadigan fokus, accessible names, UZ/RU xatolik matnlari.
6. SEO/PWA — faqat ommaviy ma’lumot sahifalar indekslanishi; maxfiy sahifalar no-store/noindex; offline, update va cache.
7. Database Optimization — filter indekslar, paginated queries, EXPLAIN ANALYZE sintetik katta dataset, migration test.
8. Security Hardening — pinned deps va audit, tarixiy secret scan, token sessiyalar, private file perms, rate limits, staging pen-test.
9. Automated Testing — unit, API integration, ajratilgan PostgreSQL, Playwright mobil E2E, regression, CI release gates.

## 6. Katta yo‘l xaritasi

### A. P0 muammolar, launchdan oldin
- #6 public moderated publication; #7 production auth/OTP; #8 staging HTTPS/DNS/rollback; #9 backup monitoring; #10 privacy va mas’ullar; #16 media tiklashni yakunlash.
- Har biriga evidence + tests + mas’ul + rollback. Fuqarolar maxfiyligini tashkiliy tasdiq.
- Biror P0 ochiq bo‘lsa ommaviy launch NO-GO.

### B. Funksional integratsiya
- Sintetik fuqarolar, xodimlar, admin, ADS admin: create issue → moderation → assignment → progress → resolved → feedback. Faqat ruxsatli akkaunt ko‘rsin; negative tests 401/403.
- SMS/Telegram, push va reklama sanalari/payment real stagingda izolyatsiyalangan sinov.

### C. 14 HTML va 168 frontend fayl
- Mobile 320/375/768/1440 px; kartalar, panel, status, filtr, UZ/RU, keyboard, GPS va offline.
- Unused CSS/JS, bundled assets, static cache, real browser network waterfall.
- O‘zgartirishdan oldin baseline screenshot va rollback.

### D. Scale
- PostgreSQL EXPLAIN, concurrency, shared queues/rate limiting; Redis/konteyner kabi murakkablik faqat o‘lchangan ehtiyoj bo‘lsa.
- Multi-city tenancy faqat keyingi mustaqil migratsiya, legal review va scoped RBAC bilan.

### E. Operatsiya, release va jamoa
- Incident runbook, monitoring, 24/7 emas bo‘lsa ham aniq mas’ul va javob SLA.
- PR → CI → isolated staging → 2 mustaqil E2E → written GO → phased deployment → rollback.
- Kuzatiladigan metrikalar: 5xx, p95, tugallangan murojaatlar, eskirgan vazifalar, moderation backlog, backup age.

## 7. Qattiq xavfsizlik qoidalari

- Ishlayotgan V139 ga testsiz git pull, restart yoki production flagni yoqish YO‘Q.
- 17 ta untracked faylni git clean yoki reset --hard bilan o‘chirmaslik.
- Jonli PostgreSQLda load test yoki restore bajarilmasin; faqat izolatsiyalangan staging.
- Telefon, GPS, xom foto, token, maxfiy ariza matnlarini log, GitHub Issue va chatga yubormaslik.
- PASS faqat bevosita o‘lchangan holatga; CI yashil bo‘lishi real AWSni to‘liq tasdiqlamaydi.
