# BINO SIGNAL v138 — Zarafshon mahalliy reklamalar

## Holati
Bu **sinov uchun feature branch**. AWS serverga o‘rnatilmagan, `main` o‘zgarmagan.
Mavjud Citizen/Admin/Worker panellari va dizayni saqlangan.

## Tizim
- **/ads-admin**: reklama admin uchun alohida panel.
- **ads_admin** roli: mavjud `staff` jadvalida, biroq eski `current_staff` buni rad etadi; reklama API ham faqat ads_admin ni qabul qiladi.
- Bizneslar: nom, aloqa ma’lumotlari (faqat maxfiy admin API).
- Reklamalar: sarlavha, matn, tasdiqlangan HTTPS havola, yuklangan WebP rasm, narx, start/end, draft/active/paused.
- Fuqarolar **Bosh sahifa**sida aniq belgilangan **REKLAMA** kartasi; murojaat shakllariga tegilmagan.
- Statistikada views = reklama API dan berilgan javoblar soni; clicks = ichki redirect so‘rovlari soni. Ular noyob odamlar sonini anglatmaydi.
- Tushum = qayd etilgan to‘lovlar; sof foyda = tushum - xarajat. Reklama narxi tushumga avtomatik qo‘shilmaydi.
- Rasmlar original formatda serve qilinmaydi; maxfiy upload yo‘lidan tekshirilib, nomi random WebP ko‘rinishida chiqariladi.
- Kiritilgan o‘zgarishlar alohida `ads_audit_v138` jadvalida metadata bilan qayd etiladi.

## Lokal sinov
```bash
git fetch origin
git switch feature/local-ads-v138
python -m compileall -q app scripts
python -m pytest -q tests/test_ads_v138.py
python -m pytest -q tests
python scripts/check_source_secrets.py
git diff --check
```

`tests/test_ads_v138.py` alohida SQLite sinov bazasidan foydalanadi. Lokal testlarni bajarishdan oldin loyiha dependency'lari o‘rnatilgan bo‘lishi kerak. AWS live bazada testlarni bajarmang.

## Reklama adminini yaratish
**Faqat loyiha uchun maxsus sinov DB yoki backup tekshirilgan staging muhitda**, schema yangilangandan keyin:
```bash
python -m scripts.create_ads_admin_v138
```
Loginni yozing va parolni terminalda yashirin kiriting (kamida 16 belgi).
Skriptni AWS serverda tasodifan ishga tushirmang. Sizning `DATABASE_URL` qaysi bazaga qaraganini oldindan tekshiring; parolni yoki `.env` ni chat/GitHubga yubormang.

## Xavfsizlik va qo‘shimcha ishlar
- Ommaviy ishga tushirishdan oldin real infra staging testi, SQL backup va schema migratsiya rollback rejasi talab etiladi.
- API rate limit hozir process xotirasida; ko‘p workerda Nginx/Redis birgalikdagi limit talab etiladi.
- Statistika basic counters, reklamani firibgarlik ko‘rishlardan himoya qilish (bot filtrlar, impression de-duplication) alohida ish.
- Moliyaviy hisobot naqd/bank tushumini **qo‘lda tasdiqlash**ga tayanadi; to‘lov gateway integratsiyasi yo‘q.
- O‘tkazmalarni qaytarish, tahrirlash va moliyaviy reconciliation keyingi versiyaga tegishli.
- Reklama havolasini bosishdan avval domenni reklama admini tekshiradi; tashqi saytga yo‘naltirish uchun link tekshiruvi bor.
- Shaxsiy foydalanuvchi ma’lumotlari reklama API ga kiritilmaydi. Maxfiy reklama beruvchi aloqalari faqat admin API da.

## Deploy
Hozircha **DEPLOY QILMANG**. Avval barcha CI/testlar va staging browser sinovlari PASS bo‘lsin. So‘ng DB backup, monitoring va rollback bilan alohida reja tuzing.

## Lokal login 429 yoki login/parol mos kelmasa
`429` — noto‘g‘ri kirish urinishlari sababli 5 daqiqalik autentifikatsiya limiti. 
Birinchi navbatda demo akkaunti aynan Uvicorn ishga tushgan bir xil SQLite bazada borligini tasdiqlash kerak.

1. Lokal server terminalida `Ctrl+C` bilan Uvicorn'ni to‘xtating.
2. **Git Bash**, loyiha ildizi:
```bash
APP_ENV=development DATABASE_URL='sqlite:///./data/ads_v138_demo.sqlite' python -m scripts.repair_ads_admin_v138
```
Login: `admin_ads` (yoki o‘zingiz tanlagan); 16+ belgili yangi parolni 2 marta yashirin kiriting. Natijada `PASS` chiqadi.
3. Xuddi shu lokal SQLite bazasi bilan Uvicorn ishga tushiring:
```bash
APP_ENV=development DATABASE_URL='sqlite:///./data/ads_v138_demo.sqlite' python -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```
4. `http://127.0.0.1:8010/ads-admin` ni qayta ochib login qiling.

Ushbu repair skripti **faqat** `APP_ENV=development` va demo `DATABASE_URL` bilan ishlaydi: serverdagi PostgreSQL akkauntlarga ta’sir qilmaydi. Agar yangi parol qo‘yilsa, oldingi demo sessiyalar bekor qilinadi. Hech qachon parolni chatga yoki Git’ga yubormang.
