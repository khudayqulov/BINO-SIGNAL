# BINO SIGNAL V153 — AWS serverni bir buyruqda faqat o‘qib audit qilish

Bu yordamchi skript jonli saytda xizmatlarni ishga tushirmaydi/to‘xtatmaydi, SQL bajarmaydi, Git yangilamaydi, fayllarni o‘chirmaydi va S3 bilan aloqa qilmaydi.

## Tekshiruvlar
- Git HEAD va origin/main ref, tracked/untracked soni — fayl nomlari chiqmaydi.
- Xizmatlar: nginx, PostgreSQL, bino-signal, Telegram bot, backup timer va monitor timer.
- Nginx syntax, local PostgreSQL readiness, 8000 va 8081 faqat loopback portlarida ekanligi.
- .env kalitlaridan ba’zilarining mavjudligi va .env fayl ruxsatlari — maxfiy qiymatlar chiqmaydi.
- Media kataloglaridagi fayllar soni va dunyo (other) read/write/execute ruxsatlari, symlinklar; fotosurat nomlari va mazmuni chiqmaydi.
- Lokal PostgreSQL/media arxivlarining soni va oxirgi backup yoshi.

**Cheklov:** S3 yaxlitligi, real autentifikatsiya, HTTPS sertifikat va barcha brauzer funksiyalarini V153 tekshirmaydi. Access/mode FAIL tashqi hujum borligini anglatmaydi, ammo sababni tekshirish zarur.

## AWS’da read-only ishga tushirish

Avval origin/main refni yangilash (serverdagi kodni o‘zgartirmaydi):

    cd ~/bino-signal && git fetch origin main

Keyin GitHub faylini joyga ko‘chirmasdan stdin orqali ishlatish:

    git show origin/main:scripts/audit_aws_readonly_v153.py | sudo python3 - --root /home/ubuntu/bino-signal

Faqat status va aggregate sonlar chiqadi, telefon, .env qiymati yoki foto nomlari chiqarilmaydi. Git status faqat o‘qiladi; untracked fayllar o‘chirilmaydi.

## Natijani talqin qilish

- PASS: tekshirilgan invariant mos.
- WARN: qo‘shimcha kontekst, xizmat yo‘q yoki o‘qish cheklangan.
- FAIL: jiddiy konfig/fayl ruxsati muammosi ehtimoli; operator ko‘rib chiqishi zarur.

Script hech qanday servisni tiklamaydi, sozlamani o‘zgartirmaydi. Public launch uchun P0 release gates hali alohida.
