# CRM

O'quv markazlari uchun CRM: lidlar, o'quvchilar, guruhlar, dars jadvali, davomat, to'lovlar, qarzlar,
xarajatlar, hisobotlar, filiallar, chat, o'quvchi kabineti (darslar, testlar, coin va sovg'alar do'koni)
va Telegram bot.

| Qism | Papka | Texnologiya |
|---|---|---|
| API | `apps/api` | Node.js 22, Express, Prisma, PostgreSQL |
| Web | `apps/web` | Next.js 14 (standalone) — `/api` so'rovlarini API'ga o'zi uzatadi |
| Bot | `apps/bot` | grammY (long polling) |
| Umumiy | `packages/shared` | ruxsatlar, enumlar, sanalar |

---

## 1. GitHub'ga yuklash

1. GitHub'da yangi **Private** repository oching (masalan `crm`), README qo'shmasdan.
2. Shu papkada (PowerShell):

```powershell
git init
git add .
git commit -m "CRM"
git branch -M main
git remote add origin https://github.com/<akkaunt>/crm.git
git push -u origin main
```

`.env` fayllar, `node_modules`, build natijalari, yuklangan fayllar va bazalar `.gitignore` da — ular GitHub'ga ketmaydi.
**Hech qachon parol/token/kalitni kodga yozmang** — ular faqat Railway Variables'da turadi.

---

## 2. Railway'da ishga tushirish

Bitta Railway **Project** ichida 4 ta servis bo'ladi: **Postgres**, **api**, **web**, **bot** (bot ixtiyoriy).
Servis nomlarini aynan shunday qo'ying — quyidagi `${{api.…}}` havolalar shu nomlarga tayanadi.

### 2.0. Oddiy variant: bitta servis (api + web birga)

Alohida `api` va `web` ochish o'rniga **bitta** GitHub servisi yetadi — u ildizdagi `railway.json`
(Dockerfile `app` bosqichi) bilan API'ni ichkarida (`127.0.0.1:4000`) va saytni `$PORT` da birga ishga tushiradi.

1. **New → Database → PostgreSQL** va **New → GitHub Repo** (shu repo).
2. Servis **Settings → Config-as-code** — bo'sh qoldiring yoki `/railway.json` yozing.
3. **Volumes → Add volume**, Mount path: `/data`.
4. **Variables:** quyidagi 2.2-bo'limdagi api o'zgaruvchilari (`DATABASE_URL` = `${{<Postgres nomi>.DATABASE_URL}}`,
   `JWT_SECRET`, `NODE_ENV`, `COOKIE_SECURE`, `FRONTEND_URL`, `UPLOAD_DIR`, `PRIVATE_DIR`, `SEED_ADMIN_*` …).
   `PORT`, `API_URL`, `HOST` **qo'ymang** — skript o'zi belgilaydi.
5. **Networking → Generate Domain** → `https://<domen>/health` → `{"status":"ok"}`.

Quyidagi 2.1–2.3 — servislarni alohida ajratish varianti (katta yuklama uchun).

### 2.1. Postgres
**New → Database → PostgreSQL**. Nomi: `Postgres`.

### 2.2. api
1. **New → GitHub Repo →** repository'ni tanlang. Servis nomi: `api`.
2. **Settings → Config-as-code → Railway Config File:** `/railway.api.json`
3. **Settings → Volumes → Add volume**, Mount path: `/data` (yuklangan rasmlar, dars materiallari va chat fayllari
   shu yerda saqlanadi — volume'siz har deploy'da o'chib ketadi).
4. **Variables:**

| O'zgaruvchi | Qiymat |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `NODE_ENV` | `production` |
| `PORT` | `4000` |
| `JWT_SECRET` | 96 belgili tasodifiy satr (pastdagi buyruq bilan) |
| `PASSWORD_VAULT_KEY` | 64 belgili tasodifiy satr (xodim parollarini shifrlash; **keyin o'zgartirmang**) |
| `COOKIE_SECURE` | `true` |
| `FRONTEND_URL` | web'ning manzili, masalan `https://web-production-xxxx.up.railway.app` |
| `UPLOAD_DIR` | `/data/uploads` |
| `PRIVATE_DIR` | `/data/private-files` |
| `SEED_ADMIN_EMAIL` | **sizning** (platforma egasi) login email'ingiz |
| `SEED_ADMIN_PASSWORD` | platforma egasi paroli (≥ 8 belgi) |
| `SEED_ADMIN_NAME` | ism-familiya |
| `SEED_ADMIN_ROLE` | `SUPER_ADMIN` — platforma egasi (o'z markazi yo'q, barcha markazlarni ko'radi) |
| `TARIFFS_ENABLED` | hozircha **qo'ymang** (o'chiq): hamma markazda barcha imkoniyatlar cheklovsiz, demo/obuna muddati tugamaydi, narxlar va Billing yashirin. `true` — tariflar va to'lovlar qayta yoqiladi |
| `TRIAL_DAYS` | `7` — har bir yangi ro'yxatdan o'tganga beriladigan bepul demo kunlari |
| `SIGNUP_ENABLED` | `true` — saytda ro'yxatdan o'tish ochiq (`false` = yopiq) |
| `EMAIL_VERIFICATION` | `auto` — pochta sozlangan bo'lsa ro'yxatdan o'tishda emailga 6 xonali kod yuboriladi (`on` / `off`) |
| `RESEND_API_KEY` | resend.com kaliti (tavsiya — Railway SMTP portlarini to'sishi mumkin) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | yoki oddiy SMTP (masalan Gmail: `smtp.gmail.com`, 465, `true`, pochta, "App password") |
| `MAIL_FROM` | jo'natuvchi, masalan `CRM <no-reply@sizningdomen.uz>` |

Tasodifiy kalit yaratish (PowerShell):

```powershell
-join ((1..48) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
```

(96 belgi chiqadi; `PASSWORD_VAULT_KEY` uchun `1..32` qiling.)

**Baza toza boshlanadi:** hech qanday demo ma'lumot yo'q. `SEED_ADMIN_*` faqat **birinchi ishga tushishda**
platforma egasi akkauntini yaratadi (o'z markazi yo'q). Parolni unutsangiz: `SEED_ADMIN_FORCE=true` + yangi parol
qo'yib qayta deploy qiling, kirgach `SEED_ADMIN_FORCE` ni o'chiring.

**Foydalanuvchi yo'li:**
1. `https://<web>/` — landing page (imkoniyatlar, «7 kunlik bepul demo», «Kirish»).
2. «Bepul demo» → `/register` — markaz nomi, ism, telefon, email, parol. Har bir ro'yxatdan o'tganga **alohida,
   bo'sh** markaz ochiladi (boshqalarning ma'lumotini ko'rmaydi), u shu markazning Super admini bo'ladi.
3. Dastur ichida tepada «Demo: N kun qoldi». Muddat tugasa kirish to'xtaydi (ma'lumotlar o'chmaydi), login
   sahifasida «Demo muddati tugadi» chiqadi.
4. Siz `SEED_ADMIN_EMAIL` bilan kirsangiz — **Markazlar** sahifasi: kim qachon ro'yxatdan o'tgani (ism, email,
   telefon), demo tugash sanasi, nechta o'quvchi/guruh qo'shgani; tugmalar «+7 kun», «Faollashtirish» (pullik
   obuna — muddatsiz), «To'xtatish».

Ro'yxatdan o'tish bitta IP'dan soatiga 5 tagacha cheklangan.

Baza jadvallari api har ishga tushganda avtomatik yaratiladi/yangilanadi (`prisma migrate deploy`).
**`db:seed` / `db:reset` ni serverda ishga tushirmang** — ular bazani to'liq tozalaydi.

### 2.3. web
1. **New → GitHub Repo →** o'sha repository. Servis nomi: `web`.
2. **Settings → Config-as-code → Railway Config File:** `/railway.web.json`
3. **Variables:**

| O'zgaruvchi | Qiymat |
|---|---|
| `API_URL` | `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:${{api.PORT}}` |
| `NODE_ENV` | `production` |

4. **Settings → Networking → Generate Domain** (yoki o'z domeningizni ulang). Shu manzilni api'dagi
   `FRONTEND_URL` ga yozing. Foydalanuvchilar faqat **web** manziliga kiradi; api'ga public domain shart emas
   (ManyChat webhook yoki pulli kanal kerak bo'lsa — web manzili orqali ham ishlaydi: `https://<web>/api/leads`).

### 2.4. bot (ixtiyoriy, Telegram)
1. **New → GitHub Repo →** o'sha repository. Servis nomi: `bot`.
2. **Settings → Config-as-code → Railway Config File:** `/railway.bot.json`
3. **Variables:**

| O'zgaruvchi | Qiymat |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `NODE_ENV` | `production` |
| `BOT_TOKEN` | @BotFather bergan token |
| `BOT_ORG_SLUG` | qaysi markazga xizmat qiladi — slug (Markazlar sahifasida nom ostida) |
| `CRM_URL` | web manzili (`https://…`) — dars materiallari fayllarini yuborish uchun |

API'ga ham qo'shing: `TELEGRAM_BOT_TOKEN` (= `BOT_TOKEN`) va `TELEGRAM_BOT_USERNAME` (botning @siz nomi) —
lid va to'lov xabarlari, dars o'zgarishi bildirishnomalari uchun.

Bitta token bilan **faqat bitta** bot nusxasi ishlay oladi (aks holda Telegram 409 xato beradi) — lokal
kompyuterda shu token bilan bot ishlayotgan bo'lsa, uni to'xtating.

### 2.5. Tekshirish
- `https://<web>/health` → `{"status":"ok"}` (web → api → baza zanjiri ishlayapti).
- `https://<web>/` → landing page ochiladi.
- `https://<web>/login` → `SEED_ADMIN_EMAIL` / parol bilan kiring → «Markazlar» sahifasi.
- Boshqa brauzerda (yoki inkognito) «Bepul demo» orqali ro'yxatdan o'tib ko'ring — yangi bo'sh markaz ochiladi.

---

## 3. Qo'shimcha sozlamalar (ixtiyoriy)

| Servis | O'zgaruvchi | Vazifasi |
|---|---|---|
| api | `LEAD_WEBHOOK_SECRET` (≥32), `LEAD_WEBHOOK_ORG_SLUG` | ManyChat lid webhook (`MANYCHAT.md`) |
| api | `PAID_CHANNEL_WEBHOOK_SECRET` (≥32) | Pulli Telegram kanal (`PAID-CHANNEL.md`) |
| api | `TELEGRAM_LEADS_CHAT_ID` | Yangi lidlar xabari Telegram guruhga |
| api | `QUIZ_DEADLINE_HOURS` (48), `MATERIAL_MAX_MB` (45), `CHAT_FILE_MAX_MB` (20) | Test muddati, fayl hajmlari |
| bot | `LEAD_SLA_MINUTES`, `LEAD_SLA_WORK_HOURS` | Lidga javob kechiksa adminga ogohlantirish |
| bot | `REMINDERS_ENABLED`, `REMINDER_MORNING_TIME`, `REMINDER_BEFORE_MINUTES` | Dars eslatmalari |
| bot | `PAYMENT_REMINDERS_ENABLED`, `PAYMENT_REMINDER_TIME`, `DEBTORS_REPORT_WEEKDAY/TIME` | To'lov eslatmalari |
| bot | `QUIZ_PASS_PERCENT`, `QUIZ_DEADLINE_HOURS`, `PLAN_AUTO_DELIVERY` | Testlar va dars rejasini avtomatik yuborish |

To'liq ro'yxat: `.env.example`, `apps/api/src/config/env.ts`, `apps/bot/src/config.ts`.

---

## 4. Lokal ishlab chiqish

```powershell
npm install
copy apps\api\.env.example apps\api\.env   # DATABASE_URL va JWT_SECRET ni to'ldiring
npm run db:deploy
npm run dev                                 # api :4000, web :3000
```

Testlar: `npm test` (unit), `TEST_E2E=1` bilan — alohida test bazada integratsiya testlari.

## 5. Zaxira nusxa
Railway Postgres → **Backups** bo'limida avtomatik zaxirani yoqing. Qo'lda: `scripts/backup-db.sh`
(`pg_dump -Fc`) — `DEPLOY-SERVER.md` ga qarang.
