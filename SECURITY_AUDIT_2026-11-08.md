# BINO SIGNAL — kod xavfsizligi bo‘yicha ko‘rib chiqish

**Sana:** 2026-11-08  
**Asos:** foydalanuvchi yuborgan `BINO-SIGNAL-main.zip` (GitHub export); unda `.git` tarixi, AWS/Nginx konfiguratsiyasi, `.env`, PostgreSQL bazasi va real foydalanuvchi sessiyalari mavjud emas.  
**Muhit:** lokal Python 3.13, FastAPI TestClient, alohida vaqtinchalik SQLite baza, Node.js 22.  
**Hukm:** **STAGING uchun koddagi ayrim himoyalar yaxshilandi; umumiy production tasdig‘i berilmaydi.**

## Bajarilgan aniq tuzatishlar

1. **CSRF Origin tekshiruvi:** bir xil domen, lekin `http`/`https` farqli bo‘lsa, xavfli yozuvchi so‘rovlar rad etiladi. Staging/production rejimida faqat `PUBLIC_URL` bilan aniq mos keluvchi **HTTPS** Origin ruxsat etiladi; reverse proxy ichidagi HTTP sxemasi bilan adashtirilmaydi. Ilgari kod bir xil Host va istalgan `http/https` sxemasini yetarli deb qabul qilardi. `Sec-Fetch-Site: cross-site` bloki saqlandi.
2. **Rate limiting va reverse proxy:** manba IP uchun `rate_client_ip()` qo‘shildi. `X-Real-IP` faqat `TRUSTED_PROXY_IPS` ichida **aniq ko‘rsatilgan, haqiqiy TCP peer** uchun ishlatiladi; aks holda Nginx yuborgan yoki mijoz yasagan IP sarlavhasi ishonchsiz deb hisoblanadi. Bu kerakli Nginx sozlamalari bilan barcha fuqarolarni `127.0.0.1` umumiy kvotasiga tushib qolishidan saqlaydi. **Serverda alohida sozlash kerak.**
3. **Xususiy suratlar:** yangi yaratiladigan `data/` va xususiy upload kataloglariga `0700` rejimi so‘raladi. `save_image()` JPEG faylni `O_EXCL` yordamida va dastlabki lahzadan `0600` ruxsatida yaratadi. Original fayl nomi ishlatilmaydi, EXIF olib tashlanadi, rasm qayta kodlanadi. **Oldingi kataloglar va fayllar avtomatik chmod qilinmaydi.**
4. **Oflayn worker qaydlari:** sahifada worker sessiyasi va faol xodim ID si mavjud bo‘lmasa IndexedDB qaydlari ko‘rsatilmaydi; faol workerga tegishli qaydlar bilan cheklanadi, turli worker qaydlari aralashib ketmaydi. Sessiya tugaganda ID brauzer xotirasidan o‘chiriladi. Oflayn qaydlarning o‘zi **qurilmada shifrlanmagan** — bu qolayotgan risk, UI cheklovi uni to‘liq bartaraf etmaydi.
5. **Test/CI:** 14 ta sintetik xavfsizlik regressiya testi qo‘shildi, GitHub Actions da ishga tushadigan qilindi. Manba fayllarda yuqori ishonchli credential belgilarini qidiradigan maxfiylik tekshiruvi qo‘shildi (Git tarixini emas).
6. **Brauzer keshini yangilash:** tuzatilgan JS fayllar uchun versiya query-parametrlar yangilandi; avvalgi `immutable` cache eskirgan JS ni ushlab qolmasligi uchun.

## Koddan o‘rganilgan va sinovdan o‘tgan himoyalar

| Himoya / jarayon | Dalil / tekshiruv | Natija |
| --- | --- | --- |
| Xodimning tokensiz API kirishi | TestClient `GET /api/staff/issues`, `/api/staff/me` | 401 |
| Worker admin moderatsiyasiga kira olmasligi | TestClient `PATCH moderation`, admin draft/preflight GET | 403 |
| Yashirin murojaat va tasdiqlangan surat | `PENDING` sintetik issue; ommaviy API va `/public-photos` | Ro‘yxat bo‘sh; 404 |
| Admin tomonidan ommaviy nashr | `PATCH .../moderation` `PUBLISHED` | 409, blok saqlanadi |
| Ommaviy matn tasdiqlash va o‘zgarganda bekor bo‘lishi | API approval SHA256 va keyingi edit | PASS, eski SHA 409 |
| Ommaviy surat qoralamasi, SHA va tasdiq | JPEG yuklash, SHA, rad/approve, publik GET | PASS, nashr etilmagan surat 404 |
| CSRF / Origin himoyasi | Noto‘g‘ri origin va cross-site yozuvchi so‘rovlar | 403 |
| Nginx IP sarlavhasini soxtalashtirish | Doimiy proxy peer va turli/soxta client IP lar | Test PASS |
| Cookie flaglari | Sintetik Telegram bir martalik kodidan yaratilgan cookie | `HttpOnly`, `Secure`, `SameSite=Lax` |
| Bir martalik kod | Birinchi tasdiq muvaffaqiyatli, takroriy ishlatish | 400 |
| Surat EXIF va fayl ruxsatlari | Lokal sintetik JPEG | EXIF yo‘q, Linux `0600` |
| Production start blokirovkasi | `APP_ENV=production` bilan startup | Xavfsiz rad (`RuntimeError`) |
| Sintaksis va credential tekshiruvlari | Python compileall, Node `--check`, maxfiylik guard | PASS |

**Testlar:** `python -m pytest -q tests` → **14 passed**, 2 ogohlantirish (`FastAPI @on_event` eskirgan interfeys) — funksional xato emas.

## Hali yakunlanmagan xavflar va ishlar

| Daraja | Masala | Keyingi ish |
| --- | --- | --- |
| Yuqori (production uchun) | **`PUBLISHED` va production rejimi ataylab bloklangan.** Public ochishga hali xavfsizlik kafolati yo‘q. | To‘liq staging va tashqi audit tugamaguncha blok saqlansin. |
| Yuqori | **Per-process backend limiter** ko‘p Uvicorn worker ichida umumiy emas; Nginx login cheklovi mavjud, ammo barcha qimmat API lar uchun bir xil himoya isbotlanmagan. | Real IP sozlamasini tekshirish, Nginx/Redis asosida umumiy throttling, ekspluatatsiyasiz nazorat ostida testlar. |
| Yuqori | **AWS PostgreSQL, Nginx, TLS, GitHub CI va server service fayllari ZIP tarkibida yo‘q.** | Stagingda deploy va rollbackni tekshirish, xatolik loglarini maxfiylashtirish, server konfiguratsiyasini ko‘rib chiqish. |
| O‘rta | Xodim tokeni **`sessionStorage`** da; XSS bo‘lsa JS undan foydalanishi mumkin. | Serverdagi HttpOnly staff session + CSRF yechimini loyihalash yoki CSP/SRI va DOM xavfsizlik auditini kuchaytirish. |
| O‘rta | Oflayn work qaydlari IndexedDB da shifrlanmagan; lokal qurilmaga kiruvchi kishi DevTools orqali olishi mumkin. | Lokal shifrlash yoki qurilma xotirasida saqlashni o‘chirish siyosati. |
| O‘rta | Barcha xususiy kataloglar va ilgari yuklangan fayllarning Linux ruxsatlarini tasdiqlash talab etiladi. | Serverda `data/uploads`, `data/proofs`, `data/staff_photos` va real fayllar uchun owner/mode auditi. |
| O‘rta | `requirements.lock` README da tilga olingan, ZIP da mavjud emas; Python paketlari versiya oralig‘iga bog‘liq. | Reproducible lock va dependency vulnerability scan. |
| O‘rta | ZIP da `.git` tarixi yo‘q. Manba scanner o'tgani Git tarixida sirlar yo‘qligini bildirmaydi. | Ishonchli GitHub runnerda Git history secret scan va aniqlangan kalitlarni almashtirish. |
| O‘rta | Telegram contact tasdig‘i Telegram akkauntining kontaktini tekshiradi; SIM egasini mustaqil tasdiqlamaydi. | Mahalliy qonunchilik va telefon egasi uchun tasdiq siyosatini alohida baholash. |
| O‘rta | Brauzer E2E, PostgreSQL/real AWS ko‘p worker, accessibility, performance/load va penetration testlar bu ZIP bilan bajarilmadi. | Ishlab turgan stagingda sinov rejasini to‘ldirish. |

## Deploydan oldin

- GitHub CI yashil bo‘lsin; ishonchsiz `main` update bo‘lsa darhol deploy qilmang.
- `TRUSTED_PROXY_IPS=127.0.0.1,::1` ni **faqat** Nginx backendga `127.0.0.1` dan murojaat qilishi va `proxy_set_header X-Real-IP $remote_addr;` sozlanganidan so‘ng server muhitiga qo‘shish mumkin. Uvicorn porti tashqi internetga to‘g‘ridan-to‘g‘ri ochilmaganiga ishonch hosil qiling.
- Eski fayllarga avtomatik ruxsat tuzatish yo‘q: avval `stat`, ownership va servis foydalanuvchisini tekshiring.
- Server deployment helper rollback va DB backup imkonini tekshiring; patch **SQL sxemani o‘zgartirmaydi**.
- `APP_ENV=production`, `PUBLISHED` blokini, Basic Auth ni va ma’lumotlar maxfiyligi cheklovlarini hozircha o‘zgartirmang.

**Ushbu hujjat statik + lokal regression review hisobotidir, attestatsiya yoki production ruxsatnomasi emas.**
