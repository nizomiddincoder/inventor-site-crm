# Inventor — sayt + CRM: Railway'ga joylash

Bitta Railway xizmati: **sayt** (inventor.uz), **CRM** (crm.inventor.uz), **API** va **Telegram bot**
bitta konteynerda ishlaydi (`Dockerfile` → `app` target, `scripts/start-all.sh`). Bundan tashqari
Railway **PostgreSQL** va fayllar uchun **Volume** kerak.

```
Internet ─► Railway xizmati ($PORT)
              ├─ Next.js (sayt + CRM, domen bo'yicha ajratadi)  :$PORT
              ├─ API (Express, Prisma)                           127.0.0.1:4000
              └─ Bot manager (grammY)                            127.0.0.1:4100
            PostgreSQL (Railway plugin)   Volume: /app/apps/api/uploads, /app/apps/api/private-files
```

## 1. Tayyorgarlik

1. Kod GitHub'da (shu repo). Railway → **New Project → Deploy from GitHub repo**.
   `railway.json` avtomatik o'qiladi: Dockerfile build, `start-all.sh`, health-check `/health`.
2. **Add → Database → PostgreSQL**. Xizmat o'zgaruvchilariga `DATABASE_URL=${{Postgres.DATABASE_URL}}` qo'shing.
3. **Volume**: xizmat → Settings → Volumes → `/app/apps/api/uploads` (sayt rasmlari, 1–5 GB yetadi).
   Ikkinchi volume — `/app/apps/api/private-files` (shaxsiy fayllar). Volume'siz har deployda rasmlar o'chadi.

Migratsiyalar har startda `prisma migrate deploy` bilan qo'llanadi; ular faqat qo'shuvchi
(mavjud ma'lumot o'chirilmaydi).

## 2. O'zgaruvchilar (Railway → Variables)

Barcha sirlar faqat shu yerda — kodda va repoda yo'q. To'liq ro'yxat va izohlar: `.env.example`.

| O'zgaruvchi | Majburiy | Qiymat / izoh |
|---|---|---|
| `DATABASE_URL` | ✅ | `${{Postgres.DATABASE_URL}}` |
| `JWT_SECRET` | ✅ | `openssl rand -hex 48` (kamida 32 belgi) |
| `NODE_ENV` | ✅ | `production` |
| `COOKIE_SECURE` | ✅ | `true` |
| `SITE_URL` | ✅ | `https://inventor.uz` |
| `CRM_PUBLIC_URL` | ✅ | `https://crm.inventor.uz` |
| `FRONTEND_URL` | ✅ | `https://crm.inventor.uz` (CORS, havolalar) |
| `SITE_ORG_SLUG` | ✅ | `inventor` — saytni ko'rsatadigan markaz (CRM → Sozlamalar → Tashkilot) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ORG_SLUG` | birinchi deploy | birinchi Rahbar akkaunti (`SEED_ORG_SLUG=inventor`) |
| `SITE_SEED` | bir marta | `true` — saytning boshlang'ich kontenti (kurslar, dasturlar, kontaktlar). Keyingi deployda `false` |
| `REVALIDATE_SECRET` | tavsiya | `openssl rand -hex 32` (bo'sh bo'lsa JWT_SECRET'dan olinadi) |
| `TELEGRAM_BOT_TOKEN` yoki CRM → Sozlamalar → Telegram bot | ✅ | markaz boti |
| `TELEGRAM_BOT_USERNAME` | tavsiya | botning @username'i (o'quvchi havolalari uchun) |
| `TELEGRAM_LEADS_CHAT_ID` | ixtiyoriy | yangi arizalar tushadigan sotuv guruhi (`-100…`) |
| `TELEGRAM_CHANNEL_ID` | ixtiyoriy | yangiliklar uchun kanal (bot kanalga admin bo'lishi shart) |
| `LEAD_SLA_MINUTES`, `LEAD_SLA_WORK_HOURS` | ixtiyoriy | javobsiz lid ogohlantirishi (standart 15 daq., `09:00-21:00`) |
| `PUBLIC_LEAD_RATE_LIMIT` | ixtiyoriy | sayt formasi: bitta IP'dan 10 daqiqada nechta ariza (6) |
| `META_APP_ID`, `META_APP_SECRET` | Instagram | Meta ilovasi |
| `META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`, `INSTAGRAM_BUSINESS_ID` | Instagram | 5-bo'limga qarang |
| `META_WEBHOOK_VERIFY_TOKEN` | Instagram | ixtiyoriy tasodifiy satr |
| `RESEND_API_KEY` yoki `SMTP_*`, `MAIL_FROM` | ixtiyoriy | email |

`PORT` ni qo'lda bermang — Railway o'zi beradi.

### Qaysilarini Railway'ga yozish shart emas

Quyidagilarni **CRM → Sozlamalar → Integratsiyalar** sahifasida kiritish mumkin (Rahbar, asosiy markaz).
Bazada saqlanadi, sirlar shifrlanadi, qayta deploy kerak emas (bot ~30 soniyada oladi):

- Telegram: arizalar guruhi (`TELEGRAM_LEADS_CHAT_ID`), yangiliklar kanali (`TELEGRAM_CHANNEL_ID`) — bot qo'shilgan guruh/kanallar ro'yxatdan tanlanadi; bot tokeni — Sozlamalar → Telegram bot
- Instagram: `META_APP_ID`, `META_APP_SECRET`, `META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`, `INSTAGRAM_BUSINESS_ID`, `META_WEBHOOK_VERIFY_TOKEN`
- Webhook sirlari: `LEAD_WEBHOOK_SECRET`, `LEAD_WEBHOOK_ORG_SLUG`, `PAID_CHANNEL_WEBHOOK_SECRET` ("Yaratish" tugmasi)
- Email: `RESEND_API_KEY`, `SMTP_*`, `MAIL_FROM`, `APP_NAME`, `EMAIL_VERIFICATION`
- Sozlamalar: `LEAD_SLA_*`, eslatma/to'lov/qarzdor vaqtlari, test muddati, `BROADCAST_RATE_PER_SECOND` va boshqalar

Sahifada kiritilgan qiymat Railway o'zgaruvchisidan **ustun**; "Tozalash" bosilsa Railway qiymatiga qaytadi,
shuning uchun eski deploy buzilmaydi. Railway'da **faqat** quyidagilar qolishi kifoya:
`DATABASE_URL`, `JWT_SECRET`, `NODE_ENV`, `COOKIE_SECURE`, `SITE_URL`, `CRM_PUBLIC_URL`, `FRONTEND_URL`,
`SITE_ORG_SLUG`, `SEED_ADMIN_*` (birinchi deploy) va ixtiyoriy `BOT_TOKEN_KEY` (sirlarni shifrlash kaliti).
Bular serverga baza o'qilishidan oldin kerak yoki boshqa sirlarni himoya qiladi.

> `JWT_SECRET` (yoki `BOT_TOKEN_KEY`) ni almashtirsangiz, bazadagi sirlarni o'qib bo'lmaydi — ularni sahifada qayta kiriting.

## 3. Domenlar

Railway → xizmat → Settings → **Networking → Custom Domain**: ikkalasini qo'shing:

- `inventor.uz` (va kerak bo'lsa `www.inventor.uz`)
- `crm.inventor.uz`

Railway har biri uchun DNS yozuvini ko'rsatadi. Domen provayderingizda (masalan, ahost / webname / Cloudflare):

| Turi | Nomi | Qiymat |
|---|---|---|
| `CNAME` | `crm` | Railway bergan `xxxx.up.railway.app` |
| `CNAME` | `www` | Railway bergan `yyyy.up.railway.app` |
| `ALIAS`/`ANAME` yoki CNAME flattening | `@` (inventor.uz) | Railway bergan qiymat. Provayder ildizga CNAME bermasa — Cloudflare'ga o'tkazing (bepul) yoki `www` ni asosiy qilib, `@` dan `www` ga redirect qo'ying |

Railway SSL sertifikatni o'zi chiqaradi (odatda 5–30 daqiqa). Cloudflare ishlatilsa: SSL rejimi
**Full**, Railway'ning `_railway-verify` TXT yozuvi ham qo'shilsin.

Domenlar ulangach, ilova o'zi ajratadi (`SITE_URL` va `CRM_PUBLIC_URL` xostlari farq qilsa):

- `inventor.uz` — faqat sayt. Saytdagi **«Kirish»** → `https://crm.inventor.uz/login`; kirgandan keyin
  har kim o'z kabinetiga tushadi (rahbar, admin, operator, o'qituvchi, o'quvchi).
- `crm.inventor.uz` — faqat CRM; u yerda sayt manzillari saytga yo'naltiriladi.
- Eski `.html` sahifalar (15 ta) 301 bilan yangi manzillarga o'tadi; kurs sahifasi hech qachon 404 bermaydi.

Domen hali ulanmagan bo'lsa ham hammasi `*.up.railway.app` manzilida bitta xostda ishlaydi
(sayt `/`, CRM `/login`).

## 4. Telegram

1. @BotFather → yangi bot → tokenni CRM → **Sozlamalar → Telegram bot** ga kiriting (yoki `TELEGRAM_BOT_TOKEN`).
2. Botni kanalga **admin** qilib qo'shing — kanal CRM'da paydo bo'ladi; yangiliklar shu kanalga ketadi.
3. Sotuv guruhi: botni guruhga qo'shing, guruh ID'sini `TELEGRAM_LEADS_CHAT_ID` ga yozing.
4. Saytdagi Telegram tugmasi `t.me/<bot>?start=course_<slug>` — bot kursni darhol ochadi.
   O'quvchini ulash: CRM → o'quvchi → **Telegram havola** (bir martalik, 7 kun).

## 5. Instagram (Meta)

1. developers.facebook.com → **Create App** (Business) → **Instagram Graph API**, **Messenger**, **Webhooks**.
2. Instagram akkaunt **Business/Creator** bo'lsin va Facebook sahifaga ulangan bo'lsin.
3. Graph API Explorer: sahifa tokeni (long-lived, 60 kun) — ruxsatlar: `instagram_basic`,
   `instagram_manage_messages`, `instagram_manage_comments`, `instagram_content_publish`,
   `pages_show_list`, `pages_messaging`, `pages_manage_metadata`.
   `META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`, `INSTAGRAM_BUSINESS_ID` ni CRM → Sozlamalar → Integratsiyalar → Instagram'ga yozing.
4. Webhooks → Instagram: Callback URL `https://crm.inventor.uz/api/meta/webhook`,
   Verify token = `META_WEBHOOK_VERIFY_TOKEN`; obuna: `messages`, `comments`.
   Har so'rov `X-Hub-Signature-256` (META_APP_SECRET) bilan tekshiriladi.
5. Prod uchun Meta **App Review** kerak (yuqoridagi ruxsatlar). Tasdiqdan oldin faqat ilova
   rollaridagi (tester) akkauntlar bilan ishlaydi.
6. Token muddati kuniga 2 marta tekshiriladi; 7 kun qolganda Admin va Rahbarga bildirishnoma keladi.
   Holat: CRM → Sayt → Sozlamalar → Instagram kartasi. Yangi token → CRM → Sozlamalar → Integratsiyalar'da
   almashtiring (redeploy shart emas; bu yerdagi qiymat Railway'dagidan ustun).

Instagram'ga rasm joylash uchun rasm ochiq manzilda bo'lishi kerak (`SITE_URL/uploads/...`) — shuning
uchun Volume va `SITE_URL` majburiy.

## 6. Tekshirish (deploydan keyin)

- `https://crm.inventor.uz/health` → `{"status":"ok"}` (Railway health-check ham shu).
- `https://inventor.uz/` — 3 tilda (`/`, `/uz-cyrl`, `/ru`), `/sitemap.xml`, `/robots.txt`.
- Saytdan ariza yuboring → CRM → Lidlar (manba «Sayt»), sotuv guruhiga Telegram xabari.
- Botga `/start` → til tanlash → kurslar → «Yozilish».
- CRM → Sayt bo'limida kurs matnini o'zgartiring → saytda bir necha soniyada yangilanadi.
- Lighthouse (mobil): sayt sahifalari 94–100 (tezlik, kirish qulayligi, SEO, best practices).

## 7. Zaxira nusxa

Railway PostgreSQL → **Backups** (kunlik) yoqing. Qo'lda: `scripts/backup-db.sh`
(`BACKUP_KEEP_DAYS`). Volume'ni ham vaqti-vaqti bilan yuklab oling.

## 8. Muammolar

| Belgi | Sabab / yechim |
|---|---|
| Deploy health-check'da yiqiladi | `DATABASE_URL` yo'q yoki `JWT_SECRET` < 32 belgi — Deploy Logs'ni ko'ring |
| Saytda rasmlar yo'qolgan | Volume ulanmagan |
| «Kirish» CRM'ga emas, saytga qaytaradi | `CRM_PUBLIC_URL` / `SITE_URL` noto'g'ri yoki domen hali ulanmagan |
| Sayt o'zgarishlari kechikadi | `WEB_INTERNAL_URL` ni o'zgartirmang (start-all.sh o'zi beradi); `REVALIDATE_SECRET` web va API'da bir xil |
| Instagram xabarlari kelmaydi | Webhook obunasi, App Review, `META_APP_SECRET` (imzo xatosi → 401 logda) |
| Telegram kanalga post ketmaydi | Bot kanalga admin emas yoki `TELEGRAM_CHANNEL_ID` noto'g'ri — Yangiliklar → «Qayta yuborish» xatoni ko'rsatadi |
