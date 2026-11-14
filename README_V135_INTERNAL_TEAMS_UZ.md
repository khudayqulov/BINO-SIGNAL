# BINO SIGNAL v135 — Admin / Worker / Brigadalar

Asos: `dc12f91` (`feature/internal-systems-v135`), v134 ustiga qo'shiladi.

## Nima qo'shildi

- Admin uchun `/staff/teams` ishchi guruhlar paneli: ijrochilar, quvvat, tayyorlik, brigada tarkibi diagnostikasi, pending so'rovlar.
- Worker uchun o'z brigadalari va ishga tayyorlik holatini ko'rish.
- Worker smena/tanaffus haqida so'rov qoldira oladi; faqat admin tasdiqlaganda dispatch `available` o'zgaradi.
- Bir xodimning bir vaqtning o'zida bitta pending so'rovi; parallel so'rovlar PostgreSQL row lock bilan tekshiriladi.
- Eski so'rov yangi admin o'zgarishlarini ustidan yozib yubormaydi.
- Ruxsatlar API darajasida cheklangan: `current_staff` + `worker/admin` role check.
- Jamoalar va adminning xodim yaratish / brigada o'zgartirish / dispatch sozlamalari bo'yicha PII-siz audit yozuvlari v134 `admin_audit_v134` jadvaliga bitta tranzaksiyada kiritiladi.
- `staff_availability_requests_v135` yangi jadval (additive, mavjud ma'lumotlarni o'chirmaydi).

## Patchni Windows Git Bash orqali o'rnatish

1. `feature/internal-systems-v135` branchida bo'ling, source `dc12f91` bilan mos bo'lsin.
2. ZIP'ni `Downloads` ichiga saqlang.
3. Git Bash'da:

```bash
cd ~/Downloads/BINO-SIGNAL-security-update
python ~/Downloads/BINO_SIGNAL_V135_INTERNAL_TEAMS_PATCH.zip .
python -m pytest -q tests/test_security_regressions.py
python -m scripts.smoke_internal_ops_v134
python -m scripts.smoke_internal_teams_v135
python scripts/check_source_secrets.py
git diff --check
git status --short
```

Installer ikkita mavjud faylning manba xeshini tekshiradi va faqat mos bo'lsa, o'zgartiradi; `.env`, `data/`, `.venv` va AWS serveriga tegmaydi.

## Deployment

GitHub'da alohida PR yarating, CI tekshirilsin. AWS `APP_ENV=staging` qoladi. Oldingi backup, serverdagi kuzatiladigan Git fayllari tozaligi, alohida PostgreSQL backup hamda local Linux sinovlari tasdiqlanmaguncha deploy qilmang. O'rnatishda FastAPI startup `Base.metadata.create_all()` yangi jadvalni yaratadi. Bu schema migratsiyasining o'rnini barcha kelgusi versiyalar uchun bosa olmaydi.

## Qaydlar

- Ishga tayyorlik holati o'zgarganda mavjud vazifalar avtomatik qayta biriktirilmaydi.
- Brigada xatolari ogohlantirishdir, kod ularni avtomatik tuzatmaydi.
- Foydalanuvchi akkauntlari, maxfiy tokenlar, parollar yoki shaxsiy fuqaro ma'lumotlari v135 paneliga chiqarilmaydi.
- Katta E2E testlar v139 uchun saqlanadi; v135 faqat minimal sintaksis, izolyatsiyalangan smoke va mavjud security regressions bilan tekshirildi.
