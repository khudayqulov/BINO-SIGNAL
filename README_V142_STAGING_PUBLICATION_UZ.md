# BINO SIGNAL V142 — faqat nazoratli stagingda murojaat nashri
**Production hamon BLOKLANGAN.** Ommaviy ishga tushirish ruxsati emas. Ushbu o‘zgarish P0-01 muammosini baholash uchun sinov mexanizmi.

## Nima o‘zgardi?
- Oddiy rejimda (default) /api/issues bo‘sh ro‘yxat, /api/issues/{id} va original fotosurat yo‘llari yopiq.
- Yangi nazoratli staging gate: kod faqat APP_ENV=staging va ENABLE_PUBLIC_ISSUE_PUBLISH=1 bo‘lganda *maxsus tasdiqlangan* murojaatni nashr etishga ruxsat berishi mumkin.
- Hatto bu gate yoqilgan bo‘lsa ham, faqat administrator tomonidan oldindan tasdiqlangan public title, description va area SHA256 qiymati mos bo‘lishi, surat bo‘lsa u alohida tasdiqlangan nusxa bilan mavjud bo‘lishi, admin nashr so‘rovida privacy_reviewed=true ni alohida ko‘rsatishi shart.
- Public ro‘yxat faqat tasdiqlangan va chiqishga ruxsat berilgan PUBLISHED yozuvlardan yig‘iladi. Gate o‘chirilsa, avvalgi nashrlar ham anon API’dan ko‘rinmaydi.
- HIDDEN qayta PENDING holatga o‘tkazilmasdan to‘g‘ridan-to‘g‘ri e’lon qilinmaydi.
- Admin nashr amali auditga qayd qilinadi, ammo shaxsiy matn logga yozilmaydi.
- Production startup’dagi eski xavfsizlik blokirovkasi o‘zgarishsiz qoladi.

## Qaerda qo‘llash mumkin?
FAKAT odamlar haqidagi real ma’lumotlar bo‘lmagan, alohida test muhitida. Bu flagni hozirgi ochiq AWS saytida yoqmang. Avval #6–#10 P0 release blockerlarini hal qiling, backup/restore, maxfiylik siyosati va rasm/tekst inson ko‘rigi yozma tasdiqlansin. Fuqaro arizasini ommaga chiqarishda anonimlashtirishni moderatorning o‘zi mas’uliyat bilan tekshirishi kerak.

## Sinov
    python -m scripts.smoke_staging_publication_v142
    python -m pytest -q tests
    python scripts/check_source_secrets.py

Synthetic smoke DB maxsus vaqtinchalik SQLite faylga yo‘naltiriladi. Jonli databasega hech qachon ishga tushirmang.

## Keyingi talablar
- Huquqiy tasdiq va ikki mustaqil moderator ko‘rigi siyosatini tashkilotchilar bilan kelishish.
- Tizim interfeysiga e’lonni tasdiqlash amaliyoti faqat nazoratli testdan keyin qo‘shiladi; mavjud admin UI orqali avtomatik nashr qilinmaydi.
- Sinovdan keyin ham prod uchun alohida mustaqil xavfsizlik tekshiruvi va GO ruxsati kerak.
