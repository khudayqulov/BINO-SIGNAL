# BINO SIGNAL v139 — Fuqarolar uchun mahalliy reklama va ixtiyoriy push

## Qayerga qo‘shildi?
- Asosiy fuqaro saytining yuqori menyusida **Reklamalar ↗**.
- Bosh sahifada **Mahalliy reklama va takliflar** bo‘limi, eski sponsor kartasi bilan birga.
- Alohida ochiq sahifa: `/reklamalar`. Faol reklamalar rasmi, matni, muddatini ko‘rsatadi; faqat ichki `/ads/go/{id}` orqali tashqi havolaga o‘tadi.
- Reklama adminida faol reklama yonida **Push xabar yuborish** tugmasi.

## Push xavfsizligi va shaffoflik
- Brauzer Web Push ruxsatini FAQAT fuqaro `Bildirishnomani yoqish` tugmasini bosganda so‘raydi.
- Fuqaro `O‘chirish` tugmasi bilan reklama obunasini bekor qiladi; xodim obunalariga tegilmaydi.
- Obunalar alohida `ads_push_subscribers_v139` jadvalida. Telefon, shikoyat va manzil bilan bog‘lanmaydi.
- Faqat reklama admini faol kampaniya uchun **bir marta** push navbatga qo‘ya oladi; yangi yoki mavjud obunachiga avtomatik xabar yuborilmaydi.
- Push matnida faqat reklama sarlavhasi; bildirishnomani bosish `/reklamalar` sahifasiga olib boradi.
- Navbat jadvali: `ads_push_announcements_v139`, `ads_push_deliveries_v139`.
- Yetkazib berish natijasida "qabul qilindi" faqat push xizmati javobidir, foydalanuvchi ko‘rganini bildirmaydi.
- Hozircha reklamalarni shaxsiy xulq-atvor bo‘yicha nishonga olish yo‘q.

## Push ishga tushirish shartlari
- HTTPS (yoki localhost) va mos brauzer, xizmat ishchisi `/sw.js`.
- Server muhitida maxfiy `WEBPUSH_VAPID_PRIVATE_KEY`, ommaviy `WEBPUSH_VAPID_PUBLIC_KEY` va `WEBPUSH_VAPID_SUBJECT`.
- `pywebpush` kutubxonasi `requirements.txt` orqali o‘rnatiladi.
- Push jo‘natish uchun **bir dona** rejalashtirilgan worker kerak. Masalan, mos tarzda konfiguratsiya qilingan systemd timer har daqiqada quyidagini chaqiradi:
```bash
cd /home/ubuntu/bino-signal
/home/ubuntu/bino-signal/.venv/bin/python -m scripts.deliver_ads_push_v139
```
  Ishlayotgan serverda timer yoqishdan oldin alohida review, token va DB backup tekshiruvlari kerak.
- VAPID yo‘q bo‘lsa, fuqaro interfeysi pushni `hali sozlanmagan` deb bildiradi va yoqish tugmasini bloklaydi. Reklamalar katalogi mustaqil ishlayveradi.

## Lokal test
```bash
python -m compileall -q app scripts
python -m scripts.smoke_ads_v138
python -m scripts.smoke_ads_v139
python -m pytest -q tests
node --check web/ads-admin-v138.js
node --check web/ads-public-v139.js
node --check web/sw.js
python scripts/check_source_secrets.py
```

## Deploy chegarasi
`main` branchga kod qo‘shilishi AWS serverga avtomatik o‘rnatilganini anglatmaydi.
AWS joriy branch/commit, DB backup, `.env` xavfsizligi, systemd, DB schema va health-check oldindan tekshirilishi shart.
Reklama ma’lumotlarini faqat test bazada sinovdan o‘tkazing; haqiqiy PostgreSQL’da tasodifan sintetik testlar bajarmang.
