# BINO SIGNAL V141 — AWS operator tekshiruv yo‘riqnomasi
Faqat vakolatli operator. Bu buyruqlar o‘qish/tekshirish uchun; deploy emas.

## 1. Serverdagi haqiqiy holat
Ubuntu terminalda /home/ubuntu/bino-signal katalogiga kiring.

    pwd
    git status --short
    git rev-parse HEAD
    git branch --show-current
    sudo nginx -t
    systemctl is-active nginx bino-signal.service bino-signal-bot.service bino-signal-backup.timer
    systemctl list-timers --all --no-pager | grep -F bino-signal

One-shot backup.service o‘zi inactive bo‘lishi mumkin; timer va backup natijasini tekshiring.

## 2. Read-only v141 HTTP test
V141 kodi bor loyiha nusxasida:

    python -m scripts.release_probe_v141 --base-url https://bino-signal.duckdns.org

Ushbu skript 13 ta GET so‘rov yuboradi. Login qilmaydi; yozuv yaratmaydi; javob tanasi, telefon, token va shaxsiy ma’lumotni ekranga chiqarmaydi. PASS — faqat texnik HTTP natija, production GO emas. WARN — qo‘lda sinov kerak. FAIL — sabab aniqlanmaguncha deploy qilmang.

Local nusxa:

    python -m scripts.release_probe_v141 --base-url http://127.0.0.1:8000

## 3. Kod tekshiruvi (alohida lokal/sintetik muhitda)
    python -m pytest -q tests
    python scripts/check_source_secrets.py
    python -m compileall -q app scripts
    node scripts/smoke_ads_login_ui_v138.cjs

Sintetik testlarni production DATABASE_URL bilan ishga tushirmang.

## 4. Maxfiy konfiguratsiyani faqat PASS/FAIL sifatida tasdiqlang
- APP_ENV=staging (production hali bloklangan)
- PUBLIC_URL HTTPS va ALLOWED_HOSTS domeni bir xil
- COOKIE_SECURE=1; REQUIRE_VERIFIED_PHONE=1
- BOT_USERNAME, BOT_TOKEN valid; SMS_PROVIDER staging siyosatiga mos
- TRUSTED_PROXY_IPS faqat ishonchli Nginx TCP peer; Nginx X-Real-IPni o‘zi o‘rnatadi
- Uvicorn 127.0.0.1:8000 (internet uchun ochiq emas)
- Loglarda SMS kodlar, API tokenlar, parollar, telefonlar, aniq manzillar yo‘q

**Hech qachon** .env, DB paroli, bot tokeni, OTP yoki real fuqaro ma’lumotini chatga/GitHubga joylamang. Bash tarixiga maxfiy buyruq kiritmang. sudo nginx -T chiqaradigan maxfiy sozlamalarni ham yubormang.

## 5. Backup va rollback gate
- Oxirgi muvaffaqiyatli nusxa, sana, hash va off-server saqlanishi tekshirilsin.
- Nusxani faqat boshqa disposable PostgreSQL bazaga tiklang; jonli bino_signal bazasiga restore qilmang.
- Qayta tiklangan bazada schema, jadvallar va health PASS.
- Joriy va oldingi ishlagan Git SHA, deploy va rollback rejasi yozib qo‘yilsin.
- Joriy deployment yomonlashsa, trafikni to‘xtatish va oldingi versiyaga qaytish tartibi oldindan tasdiqlansin.

## 6. Release ketma-ketligi
CI PASS → staging backup+restore PASS → v141 probe PASS → UI E2E PASS → privacy+mas’ullar GO → alohida production release PR → kuzatuvli deploy. Hozirgi production va PUBLISHED bloklari saqlanadi.
