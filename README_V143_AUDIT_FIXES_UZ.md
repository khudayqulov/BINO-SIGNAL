# BINO SIGNAL V143 — kengaytirilgan kod va backup auditi
Sana: 2026-11-17. **Natija:** sifat nazorati kuchaytirildi; hali ommaviy launchga GO emas.

## Asosiy topilmalar

1. **Tasdiqlangan backup bo‘shlig‘i (AWS):** 17-noyabr arxivida faqat `proofs` fayli bor edi, 8-noyabrda yaratilgan `public_photos` fayli yo‘q edi. AWS /usr/local/sbin/bino-signal-backup.sh tar ro‘yxatidan `data/public_photos` tushib qolgan edi. Operator uni qo‘shdi va alohida test arxivida 2 ta fayl borligini tasdiqladi. Lekin navbatdagi avtomatik backup + S3 restore **hali tasdiqlanmagan**.
2. **Yana backupga kiritilmagan ehtimoliy kataloglar:** `app/ads_v138.py` -> `data/ads-media`; `app/main.py` -> `data/public_photo_drafts`. Bu kataloglar ilova ishlagan sari dinamik yaratiladi, shuning uchun ularni **mavjud bo‘lsa** zaxiralash shart. Dastlabki backup ro‘yxatida ular yo‘q.
3. **Frontend kontrakti:** GitHub main’dagi fuqarolar, xodimlar, reklama va xarita/portal HTML sahifalarining `/static/` va `/assets/` havolalari tekshirildi; mavjud GitHub fayllar bilan mos. Bu endi CI orqali doim tekshiriladi.
4. **Release gate:** production start cheklovi, `PUBLISHED` moderation va maxfiy surat API himoyasi ochilmadi. Boshqa ochiq P0: real AWS v142 deploy, HTTPS/role/OTP/E2E, backup restore, privacy tashkiliy tasdiqlar.

## V143 kodidagi aniq ishlar

- `scripts/media_backup_audit_v143.py`: 6 media katalogni backup ichidagi fayllar bilan **faqat o‘qish** usulida solishtiradi; o‘sha vaqtda mavjud bo‘lgan yetishmayotgan va hajmi mos kelmagan fayllarni topadi, backupdan keyin yozilgan fayllar bo‘yicha yolg‘on FAIL bermaydi, arxiv symlinklarini rad etadi. Surat nomi yoki tarkibi chop etilmaydi.
- `tests/test_media_backup_audit_v143.py`: barcha holatlar uchun sintetik, vaqtinchalik kataloglarda test.
- `scripts/check_frontend_assets_v143.py` va `tests/test_frontend_assets_v143.py`: CSS/JS/rasm havolalari mavjudligini tekshiradi; `.github/workflows/ci.yml` bu guardni doim ishga tushiradi.
- **AWS jonli backup skripti GitHub repo ichida emas; avtomatik o‘zgartirilmaydi.** Shuning uchun V143 PR merge qilish AWS cron skriptini almashtirmaydi.

## 6 ta media katalog — tiklash kontrakti

| Katalog | Vazifa | Backupga kiritilishi |
|---|---|---|
| `data/uploads` | Fuqarolar asl suratlari | HA |
| `data/proofs` | Xodim dalillari | HA |
| `data/staff_photos` | Xodim profillari | HA |
| `data/public_photos` | Moderator tasdiqlagan ommaviy foto nusxalar | HA |
| `data/public_photo_drafts` | Moderatsiya uchun maxfiy surat qoralamalari | HA (agar mavjud bo‘lsa) |
| `data/ads-media` | Reklama suratlari | HA (agar mavjud bo‘lsa) |

**Diqqat:** `public_photo_drafts` va `ads-media` mavjud bo‘lmagan paytda `tar`ga shartsiz qo‘shilsa, har kungi backup xatoga uchrashi mumkin. Operator backup skripti tar qismini ko‘rib, `-d` bilan mavjud kataloglarni massivga qo‘shadigan variantni tanlashi lozim. Avval eski skript backup nusxasini yaratish, `bash -n`, vaqtinchalik arxiv testi, S3 upload verifikatsiyasi, rollback. Jonli DB va eski backupni o‘chirmang.

## AWS operatori uchun read-only tekshiruv

Repository V143 mavjud bo‘lganda (yoki yangi skriptni `git show origin/main:scripts/media_backup_audit_v143.py | sudo python3 -` usulida ishga tushirganda, modul importi bilan bog‘liq cheklov yo‘q):

    sudo python3 scripts/media_backup_audit_v143.py --root /home/ubuntu/bino-signal --archive /var/backups/bino-signal/media_20261117_023022.tar.gz

*Bu buyruq faqat o‘qiydi, ammo serverda yangi kod bo‘lishi kerak.* `--root` to‘g‘ri yo‘l ekanini tekshiring. CI testlar jonli AWS bazasiga tegmaydi. Arxiv ichidagi eski fayllarni aniqlash uchun oxirgi mtime bilan taxminiy solishtirish ishlatiladi, bu snapshot/DB mosligini yoki foto mazmunini to‘liq isbotlamaydi.

### AWS'dagi backup avtomatik ishga tushadigan skript (tavsiya)

Media direktoriyalar mavjud bo‘lsa olinishi kerak, lekin mavjud bo‘lmasa `tar`ni xatoga tushirmasligi kerak. Mavjud `tar -czf ...` atrofidagi kodni **operator ko‘rganidan keyin** quyidagi namunaga moslashtirish mumkin:

    MEDIA_PATHS=()
    for d in data/uploads data/proofs data/staff_photos data/public_photos data/public_photo_drafts data/ads-media; do
      if [ -d "$ROOT/$d" ]; then
        MEDIA_PATHS+=("$d")
      fi
    done
    [ "${#MEDIA_PATHS[@]}" -gt 0 ] || { echo "No media dirs" >&2; exit 1; }
    tar -czf "$MEDIA_TMP" -C "$ROOT" "${MEDIA_PATHS[@]}"

Bu faqat `bash` bilan ishlaydi va mavjud service konfiguratsiyasiga mos kelishi kerak. `tar -tzf`, `sha256sum`, S3 object va S3dan alohida restore natijalarisiz GO berilmaydi.

## Keyingi umumiy tekshiruvlar
- Nginx Uvicorn proxylari hamda `TRUSTED_PROXY_IPS` sozlamasi: noto‘g‘ri bo‘lsa hamma fuqaro bitta limitga tushishi mumkin.
- Haqiqiy SMS/Telegram kirish va worker/ads_admin huquqlari: sinov foydalanuvchilari bilan.
- Git tarixi secret scanner; dependency lock va vulnerability scan.
- Ommaviy privacy, moderator roziligi, rasm metadata/havolalar, monitoring, recovery sinovi.
- AWS Security Group port 22 cheklovi va S3 lifecycle 30+ kun saqlash shartlari.
