# CRM: Railway'ga joylash

Bu papkada **dasturning o'zi** bor: CRM (sayt interfeysi), API va Telegram bot. Reklama sahifasi (landing) yo'q:
dastur manzili ochilganda to'g'ridan-to'g'ri **kirish oynasi** chiqadi.

## 1. Kodni GitHub'ga yuklash

Yangi bo'sh repozitoriy yarating va shu papkadan yuboring:

```powershell
cd "<shu papkaning yo'li>"
git init
git add -A
git commit -m "CRM"
git branch -M main
git remote add origin <repozitoriy manzili>
git push -u origin main
```

`.env` fayllar papkaga kiritilmagan, ularni GitHub'ga yubormang.

## 2. Railway'da (bitta xizmat yetadi)

1. **New Project → Deploy from GitHub repo** va repozitoriyni tanlang. `railway.json` va `Dockerfile` bor,
   Railway o'zi API + sayt + botni bitta xizmatda ishga tushiradi.
2. **+ New → Database → PostgreSQL** qo'shing.
3. Xizmat → **Variables → Raw Editor**: tayyor ro'yxat **`RAILWAY-VARIABLES.env`** faylida. Uni joylab, `<...>` joylarini to'ldiring.
   Asosiylari:

| O'zgaruvchi | Qiymat |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Railway ro'yxatidan tanlang) |
| `JWT_SECRET` | uzun tasodifiy matn, kamida 32 belgi |
| `NODE_ENV` | `production` |
| `FRONTEND_URL` | `https://<sizning-domen>` (xizmatning ommaviy manzili) |
| `COOKIE_SECURE` | `true` |
| `TARIFFS_ENABLED` | `false` (paketlar tayyor bo'lgach `true`) |
| `SIGNUP_ENABLED` | `true` yoki `false` (ro'yxatdan o'tish kerak bo'lmasa) |

Birinchi kirish uchun egasini yaratish: `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`, `SEED_ADMIN_ROLE`
(`SUPER_ADMIN`) qiymatlarini qo'yib bir marta ishga tushiring, kirgach parolni almashtiring va bu qiymatlarni o'chiring.

4. **Settings → Networking → Generate Domain** (yoki o'z domeningizni ulang).
5. **Fayllar uchun Volume:** xizmatga Volume qo'shing va `/app/apps/api/uploads` hamda `/app/apps/api/private-files`
   papkalariga ulang. Bo'lmasa rasmlar va materiallar har yangilanishda yo'qoladi.

## 3. Telegram bot

Har bir markaz o'z botini dasturning ichida ulaydi: **Sozlamalar → Telegram bot** (tokenni @BotFather beradi).
Alohida `BOT_TOKEN` shart emas. Botlar xizmat ichida avtomatik ishga tushadi (`BOT_ENABLED=true`, standart).

## 4. Tekshirish

- `https://<domen>/health`: javob 200 bo'lishi kerak.
- `https://<domen>`: kirish oynasi ochiladi.
- Loglarda `prisma migrate deploy` xatosiz tugaganini ko'ring (jadvallarni o'zi yaratadi).

## Keyinchalik

- Boshqa o'zgaruvchilar ro'yxati: `.env.example`.
- Pulli kanal va to'lov ulanishlari: `PAID-CHANNEL.md`, `PAYMENTS.md`, `MANYCHAT.md`.
- API, sayt va botni alohida xizmat qilmoqchi bo'lsangiz: `railway.api.json`, `railway.web.json`, `railway.bot.json`.
