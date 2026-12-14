# BINO SIGNAL’da akkaunt himoyasi

## O‘rnatish va tekshirish

PostgreSQL va media zaxirasini tekshiring. Web xizmatining odatiy ishga tushishi
`staff_login_guard` va `security_alerts` jadvallarini yaratadi. Yangi kod o‘rnatilgach
avval web xizmatini, keyin `verification_bot.py` ishlatadigan xizmatni yangilang.

```bash
sudo systemctl restart bino-signal.service &&
curl -fsS --retry 8 --retry-connrefused --retry-delay 2 --max-time 5 \
  -H 'Host: bino-signal.duckdns.org' http://127.0.0.1:8000/healthz &&
sudo systemctl restart bino-signal-bot.service &&
sudo systemctl is-active bino-signal.service bino-signal-bot.service
```

Admin sifatida /xodim sahifasidagi 👤 tugmasini bosing. Telegramni ulash
tugmasi bergan buyruqni 10 daqiqa ichida faqat o‘z botingizning shaxsiy chatiga
yuboring. Profilni qayta ochib, Telegramni uzish tugmasi chiqqanini tekshiring.
Agar bot avval ulangan bo‘lsa, qayta ulash shart emas.

* Admin va ishchilarda 10 daqiqada ketma-ket 5 ta xatodan keyin 15 daqiqa kutish kerak.
  Muvaffaqiyatli kirish hisoblagichni tozalaydi. IP cheklovlari alohida ishlaydi.
  Bitta blok uchun har bir ulangan faol adminga bitta xabar navbatga qo‘yiladi.
  Yetkazib bo‘lmasa bir soat ichida jami besh martagacha uriniladi.
* Harakatlar tarixi xodim ID va murojaat ID bo‘yicha filtrlanadi. Vaqt Toshkent bo‘yicha.
  Parol, token va Telegram kodi jurnalga yozilmaydi.
* Boshqa qurilmalardan chiqish shu akkauntning qolgan veb-sessiyalarini yopadi.
  Qurilma keyingi so‘rovda qayta kirishi kerak. Avval yuklangan sahifa qolishi mumkin.
  Fuqarolarda yangi SMS sessiya ochilganda eski sessiya avtomatik yopiladi.

## Monitoring

`PUBLIC_URL` HTTPS domeni va `BOT_TOKEN` sozlanganida bot har 30 soniyada
`/healthz` orqali veb-xizmat va bazani tekshiradi. Ikki muvaffaqiyatsiz tekshiruvdan
keyin faol, Telegram ulangan adminlarga ogohlantirish, tiklanganda yana xabar boradi.
Botning o‘zi yoki butun server o‘chsa, shu serverdagi kuzatuv ham to‘xtaydi.
Bu tekshiruv vizual interfeys yoki barcha funksiyalarning ishlashini kafolatlamaydi.

Boshqa Linux serverda kuzatish uchun quyidagi buyruqlarni loyiha katalogidan bajaring.
Alohida botdan foydalaning. Uning shaxsiy chatida avval /start yuboring.
`/etc/bino-availability.env` faylini faqat root o‘qiy olsin. Unda PUBLIC_URL,
BOT_TOKEN va MONITOR_ADMIN_CHAT_ID (musbat shaxsiy chat raqami) alohida
KEY=value satrlarida bo‘lsin. Sirlarni repozitoriyga joylamang.

```bash
sudo install -d -m 755 /opt/bino-monitor
sudo install -m 644 app/availability.py /opt/bino-monitor/
sudo python3 -m venv /opt/bino-monitor/venv
sudo /opt/bino-monitor/venv/bin/pip install 'httpx>=0.27,<1'
sudo install -m 644 scripts/bino-availability.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now bino-availability.service
sudo systemctl is-active bino-availability.service
```

Tashqi kuzatuvni tekshirgach, takroriy xabarlar kelmasligi uchun asosiy botda
`BINO_MONITOR=0` qilib botni qayta ishga tushirish mumkin. Login xabarlari ishlayveradi.

## AWS va trafik

AWS terminalida loyiha papkasidan `sudo python3 scripts/audit_aws_readonly_v153.py --root "$PWD"`
buyrug‘ini bajaring. U Nginx sozlamalarini o‘zgartirmaydi. INFO faqat direktiva
topilganini bildiradi. Aynan saytga tegishli server va location bo‘limida qoidalar
amal qilishini tekshiring. Proksi ortida haqiqiy mijoz IP manzili ishonchli manbadan
kelishi kerak. Umumiy mobil IP manzillarda haddan tashqari past limit qo‘ymang.

AWS konsolida EC2 Security Group, CloudFront yoki ALB ishlatilsa unga biriktirilgan
WAF qoidalari, Shield holati va CloudWatch ogohlantirishlarini alohida tekshiring.
Mahalliy hisobot AWS tarmog‘idagi DDoS himoyasini tasdiqlamaydi.
