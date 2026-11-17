# BINO SIGNAL V145 — AWS media backup bo‘shliqlarini nazoratli tuzatish

**Haqiqiy topilma:** AWS `/usr/local/sbin/bino-signal-backup.sh` avval `data/public_photos` ni olmagan, operator uni qo‘shib vaqtinchalik tar testidan o‘tkazdi. Kodda yana ikki dinamik katalog: `data/public_photo_drafts` va `data/ads-media`. Bu kataloglar bo‘lmasa `tar` ularga shartsiz havola bilan ishlashda xato beradi.

**V145** faqat aynan kutilgan `tar -czf "$MEDIA_TMP" -C "$ROOT" ...` blokini topa olsagina patch qilishga mo‘ljallangan. `--apply` **berilmasa hech narsa o‘zgartirmaydi**. Yangi kodda faqat mavjud bo‘lgan media kataloglar to‘plami tar'ga o'tadi, qolganlari ham keyin yaratilganda avtomatik zaxiralanadi.

## Operator uchun xavfsiz tartib

**1.** AWSda `cd ~/bino-signal && git fetch origin main` bajariladi; GitHub PR CI yashil ekanini oldindan tekshiring.

**2.** Avval read-only dry-run:

    git show origin/main:scripts/patch_aws_media_backup_v145.py | sudo python3 - --script /usr/local/sbin/bino-signal-backup.sh

Kutilgan `V145 BACKUP PATCH: ready_to_apply` yoki `already_patched`.

**3.** Backupni patch qilishga ruxsat bo‘lsa, `--apply` bilan aynan shu helper chaqiriladi. U birinchi bo‘lib asl faylning timestamp nusxasini yaratadi, yangi variantni `bash -n` bilan tekshiradi, keyin atomik almashtiradi. S3 upload, PostgreSQL, cron/timer **ishga tushirilmaydi**. Skript kutilgan formatda bo‘lmasa FAIL bo‘lib, faylni o‘zgartirmaydi.

    git show origin/main:scripts/patch_aws_media_backup_v145.py | sudo python3 - --script /usr/local/sbin/bino-signal-backup.sh --apply

**4.** Operator `sudo bash -n /usr/local/sbin/bino-signal-backup.sh` va `sudo grep -nE 'BINO_MEDIA_BACKUP_COMPLETE_V145|MEDIA_DIRS|MEDIA_PRESENT|tar -czf' /usr/local/sbin/bino-signal-backup.sh` bilan tekshiradi. Hech qanday parol/tokenni chatga yubormang.

**5.** Keyin real backup xizmatini faqat nazoratli oynada ishga tushiring; yakuniy arxivda 6 media katalog va fayllar sonini V143 read-only auditor yordamida solishtiring; S3 bucketdagi yangi media arxiv va PostgreSQL dump mavjudligini alohida tekshiring. Yangi S3 nusxasidan sinov restore uchun alohida joy tanlang.

## Qaytish

Asl backup nusxasi `/usr/local/sbin/bino-signal-backup.sh.before-v145-YYYYMMDDTHHMMSSZ` ko‘rinishida yaratiladi. Nosozlik bo‘lsa operator mavjud backupni tekshirib nusxadan qaytaradi. Hech qachon avtomatik `rm`, `git clean` yoki jonli DB restore qilmang.

## Cheklov
GitHub’dagi V145 merge **AWSning o‘zini yangilamaydi**. Hamma serverdagi komandalar odam tomonidan alohida bajariladi. Sintaksis va unit test PASS bo‘lishi, keyingi backup/S3 restore amalda PASS bo‘lmaguncha public launchga ruxsat berilmaydi.
