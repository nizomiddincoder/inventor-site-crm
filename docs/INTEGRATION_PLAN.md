# Inventor sayti + Lumira CRM: integratsiya rejasi (0-bosqich)

Sana: 2026-12-17. Holat: **tasdiqlangan**, ish `feature/site-crm` branch'ida bosqichma-bosqich (10-bo'limga qarang).

---

## 1. Topilgan stek

| Qism | Papka | Texnologiya |
|---|---|---|
| API | `apps/api` | Node 22, Express 4, Prisma 6, PostgreSQL, zod, pino, multer |
| Web (CRM UI) | `apps/web` | Next.js 14 App Router (`output: standalone`), Tailwind, client-side sahifalar |
| Bot | `apps/bot` | grammY, **bot manager**: har markazning o'z boti (token DB'da shifrlangan), webhook yoki polling |
| Umumiy | `packages/shared` | rollar/ruxsatlar, enumlar, `normalizeUzPhone`, tarif funksiyalari |

- **Multi-tenant SaaS.** Har jadvalda `organizationId` bor; Inventor platformadagi bitta markaz (Organization). Platforma egasi `SUPER_ADMIN`, ro'yxatdan o'tish (`/register`), tariflar (`TARIFFS_ENABLED`) bor.
- **Autentifikatsiya:** JWT access token (15 daqiqa, `Authorization: Bearer`) + refresh cookie (`/api/auth`), sessiyalar jadvali, 2FA (TOTP), Telegram orqali kirish.
- **Rollar:** `ORG_ADMIN` (UI'da "Rahbar"), `MANAGER` ("Admin"), `OPERATOR`, `TEACHER`, `STUDENT`, `GUEST`, `SUPER_ADMIN`. Ruxsatlar `packages/shared/src/permissions.ts` da, backend tekshiradi. Login'dan keyin `homePathFor()` rolga qarab yo'naltiradi (`/dashboard`, `/me`, `/schedule`, ...). Xodimlar filial (`UserBranch`) bo'yicha ham cheklangan.
- **Web → API:** brauzer faqat web domeniga murojaat qiladi; `/api/*`, `/uploads/*`, `/health` Next route handler orqali `API_URL` ga proxy qilinadi.
- **Fayllar:** `UPLOAD_DIR` (Railway'da `/data/uploads`, volume) ommaviy; `PRIVATE_DIR` yopiq. Rasm yuklashda tur + magic-byte tekshiruvi bor, SVG taqiqlangan.
- **Migratsiyalar:** `prisma migrate` (34 ta migratsiya), deploy'da avtomatik `prisma migrate deploy`.
- **Fon vazifalari:** bot ichidagi umumiy scheduler (har daqiqa): lid SLA, dars eslatmalari, to'lov eslatmalari, qarzdorlar hisoboti, ommaviy xabarlar (`Broadcast`), dars rejasi va testlar, pulli kanal.
- **Railway:** asosiy variant **bitta servis** (`railway.json` → Dockerfile `app` → `scripts/start-all.sh`: API `127.0.0.1:4000`, web `$PORT`, bot manager `127.0.0.1:4100`) + Postgres + `/data` volume. Alohida servislar varianti ham bor (`railway.api/web/bot.json`).
- **Telegram:** bot webhook allaqachon bor: `https://<web>/api/telegram/webhook/<botId>` → bot manager, `secret_token` tekshiruvi bilan. Botda lid oqimi bor (`/start [payload]` → ism → `request_contact` → kurs tanlash), lidlar `TELEGRAM_LEADS_CHAT_ID` guruhiga xabar qilinadi.
- **Lid dublikati allaqachon hal qilingan:** ManyChat webhook va bot bir xil qoida bilan ishlaydi (telefonning oxirgi 9 raqami, `pg_advisory_xact_lock`, mavjud lidga izoh qo'shiladi, LOST → NEW).
- **Lid → o'quvchi** konvertatsiyasi bor (`POST /api/leads/:id/convert`, sinov darsi oqimi ham bor).
- **Inbox sahifasi** (`/inbox`: Instagram Direct, izohlar, Telegram) faqat UI-zagotovka, backend yo'q.
- **Hozirgi `/`** to'g'ridan-to'g'ri `/login` ga yo'naltiradi; ommaviy sayt yo'q.
- **Testlar:** vitest (api: 8 unit + 5 integratsion, bot: ~15). Integratsion testlar `TEST_E2E=1` va alohida test bazasini talab qiladi.

## 2. Arxitektura qarori: sayt qayerda

**Tanlov: 1-variant, sayt mavjud `apps/web` (Next.js 14) ichida ommaviy route'lar sifatida.** Yangi servis ham, yangi til ham yo'q.

- Next.js'ning **bir nechta root layout** imkoniyati: `app/(site)/layout.tsx` (yengil, SSR/ISR, CRM provayderlarisiz, minimal JS) va `app/(crm)/layout.tsx` (hozirgi layout: Auth/I18n/Theme). Route group URL'larni o'zgartirmaydi, **mavjud CRM manzillari o'zgarmaydi** (`/dashboard`, `/leads`, `/login`, ...).
- Sayt URL'lari o'zbekcha va CRM'nikidan farq qiladi (`/kurslar`, `/mentorlar`, `/yangiliklar`, `/biz-haqimizda`, `/kontaktlar`), shuning uchun to'qnashuv yo'q. Til prefikslari: `/` (uz-latn), `/uz-cyrl/...`, `/ru/...` (middleware ichki `[lang]` segmentiga rewrite qiladi).
- **Domenlar (tavsiya): `inventor.uz` → sayt, `crm.inventor.uz` → CRM.** Ikkala domen bitta Railway servisiga ulanadi; `middleware.ts` host bo'yicha ajratadi: sayt domenida CRM yo'llari `crm.` ga, CRM domenida `/` → `/login` (hozirgidek). Sababi: cookie/sessiya va CRM'ning barcha yo'llari o'zgarishsiz qoladi; `/crm` basePath varianti esa CRM'dagi har bir havola va API yo'lini o'zgartirishni talab qiladi.
- **Qaysi markaz sayti:** `SITE_ORG_SLUG` env (Inventor). Kontent jadvallari baribir `organizationId` bilan, ya'ni keyinchalik boshqa markazlarga ham sayt berish mumkin (host → org jadvali), hozir esa bitta markaz.
- **Ma'lumot oqimi:** sayt server komponentlari API'ning yangi **ommaviy, faqat o'qish** endpoint'laridan oladi: `GET /api/public/site/*` (JWT'siz, faqat `showOnSite`/published ma'lumot, rate limit). Prisma faqat API'da qoladi (hozirgi arxitektura).
- **"1 daqiqada yangilanish":** sahifalar ISR (`revalidate: 60`) + CRM'da saqlanganda API web'ning ichki `POST /api/_revalidate` (secret bilan) ga tag yuboradi, natijada **darhol** yangilanadi.
- **"Kirish" tugmasi:** `https://crm.inventor.uz/login`. Login sahifasi allaqachon kirgan foydalanuvchini `homePathFor()` bilan o'z kabinetiga yo'naltiradi, buni o'zgartirish shart emas.

## 3. Ma'lumotlar modeli: qayta ishlatiladigan va qo'shiladigan jadvallar

Barcha migratsiyalar **faqat qo'shuvchi** (yangi jadval, nullable/default'li ustun, yangi enum qiymati). Base matn = o'zbek lotin; tarjimalar `translations Json` ustunida: `{ "uz-cyrl": {...}, "ru": {...} }`. Kirill uchun `packages/shared` da lotin → kirill transliteratsiya funksiyasi va CRM'da "Avto-kirill" tugmasi.

| Prompt'dagi model | Qaror |
|---|---|
| **Course** | **Mavjud `Course` kengaytiriladi:** `slug` (org ichida unique), `shortDescription`, `fullDescription` (sanitizatsiya qilingan HTML), `imageUrl`, `siteCategory` (IT, Dizayn, Marketing, Moliya, Buxgalteriya, Biznes/HR, Logistika), `hoursPractical`, `hoursTheory`, `durationWeeks`, `scheduleText`, `format` (OFFLINE/ONLINE/HYBRID), `paymentOptions Json`, `discountText`, `audience`, `outcomes`, `hasCertificate`, `siteStatus` (OPEN/CLOSED/SOON), `showOnSite`, `sitePosition`, `showPrice`, `legacyPaths String[]`, `seoTitle/seoDescription/ogImage`, `translations`. Hozirgi `price` majburiy (NOT NULL), shuning uchun narxi yo'q kurslar `price = 0, showPrice = false` bo'ladi va saytda "Narxini bilish uchun ariza qoldiring" chiqadi. |
| **CourseModule** | Yangi. `courseId`, nom, soatlar, hafta, narx (nullable), `showPrice`, tartib, `translations`. Lid/arizada `courseModuleId`. |
| **CurriculumTopic** | Yangi. `courseId`, ixtiyoriy `moduleId`, matn, tartib, `translations`. Mavjud `CoursePlanItem` (bot yuboradigan dars-ma-dars materiallar va testlar) boshqa vazifa, unga tegilmaydi. |
| **Mentor** | Yangi `MentorProfile`: `teacherId` (unique, nullable, mavjud `Teacher` ga bog'lanadi), rasm, mutaxassislik, tajriba, bio, ijtimoiy tarmoqlar, `showOnSite`, tartib, `translations`; `CourseMentor` (kurs ↔ mentor). Teacher'ning `avatarUrl/specialization/experienceYears` qiymatlari boshlang'ich qiymat sifatida olinadi. |
| **O'qituvchi tahrirlari tasdiqdan keyin** | Yangi `ContentRevision` (entityType, entityId, payload, holat PENDING/APPROVED/REJECTED, kim yubordi/tasdiqladi). O'qituvchi saqlaganda to'g'ridan-to'g'ri yozilmaydi, admin tasdiqlaydi. |
| **Post** | Yangi `Post` (sarlavha, matn, rasmlar, kategoriya, holat DRAFT/SCHEDULED/PUBLISHED, `publishAt`, kanallar, `translations`) + `PostDelivery` (kanal, holat, tashqi id, xato, urinishlar). Telegram kanal sifatida mavjud `BroadcastChannel` qayta ishlatiladi (bot admin bo'lgan kanallar ro'yxati). |
| **Testimonial** | Yangi (ism, kurs, matn, rasm/video URL, ish joyi, manba: o'quvchi/admin, holat PENDING/APPROVED, `studentId` ixtiyoriy). |
| **Gallery / Achievement** | Yangi `GalleryItem` (tur: CLASSROOM/CERTIFICATE/EVENT, rasm, izoh) + `SiteStat` (raqam, yorliq, tartib). |
| **FAQ** | Yangi `Faq` (ixtiyoriy `courseId`, tartib, `translations`). |
| **SiteSettings** | Yangi, org bo'yicha 1:1. Mavjud `Organization` maydonlari (`logoUrl`, `brandColor`, `phone`, `address`, `telegram`, `instagram`) **qayta ishlatiladi**; SiteSettings'ga qolganlari: qo'shimcha telefonlar, email, ish vaqti, xarita koordinatasi/embed, banner matnlari, ranglar, SEO standartlari, `translations`. |
| **Lead** | **Mavjud `Lead` kengaytiriladi:** `courseModuleId`, `utm Json` (source/medium/campaign/term/content), `landingPage`, `referrer`, `instagramUserId`, `instagramUsername`. Holatlar mavjud enum'da qoladi (NEW → CONTACTED → INTERESTED → TRIAL → NEGOTIATION → ENROLLED / LOST), bu prompt'dagi zanjirdan kengroq, mos keladi. Manbalar enum'da allaqachon bor (WEBSITE, TELEGRAM, INSTAGRAM, PHONE, WALK_IN). Dublikat qoidasi mavjud kod bilan **bitta servisga** ajratiladi (`upsertInboundLead`) va sayt formasi, bot va Instagram uni ishlatadi. Konvertatsiya mavjud endpoint orqali bo'ladi. |
| **Conversation/Message** | Yangi `Conversation` (kanal TELEGRAM / INSTAGRAM_DM / INSTAGRAM_COMMENT, tashqi thread id, `leadId`/`studentId`, `lastInboundAt` (Instagram'ning 24 soatlik oynasi uchun), o'qilmaganlar) + `ConversationMessage` (IN/OUT, matn, media, `externalId` unique, yuborish holati, `sentById`). Mavjud `/inbox` UI shu jadvallarga ulanadi; lid kartasida ham ko'rinadi. |
| **Survey / Feedback** | Yangi `Survey` (savollar Json yoki `SurveyQuestion`, NPS, maqsad: guruh/kurs, trigger: qo'lda / modul oxiri / kurs oxiri), `SurveyDispatch`, `SurveyResponse` (studentId, javoblar, NPS). Past baho (0-6) bo'lsa adminga signal. |
| **Broadcast / Reminder** | Mavjud `Broadcast` + `BroadcastRecipient` (bot navbati, limitlar) **qayta ishlatiladi**; CRM'dan yaratish uchun API qo'shiladi (hozir faqat botdan). Yangi `MessageTemplate` (eslatma shablonlari). Mavjud dars/to'lov eslatmalari (bot) qoladi, ularning matni shablondan olinadigan qilinadi. |
| **O'quvchini botga ulash** | Yangi `TelegramLinkToken` (bir martalik, muddatli) → `?start=link_<token>` mavjud `TelegramAccount` ga yozadi. |
| **Integratsiya sirlari** | Yangi `IntegrationAccount` (org, provider META, page id, IG business id, token shifrlangan, `expiresAt`, holat). Env qiymatlari ham ishlaydi (prompt bo'yicha), DB versiyasi esa token muddatini kuzatish uchun. |

## 4. CRM'dagi yangi bo'limlar va ruxsatlar

Yangi ruxsatlar (`packages/shared/src/permissions.ts`): `site.read`, `site.write`, `site.settings`, `content.publish`, `feedback.manage`, `feedback.respond`, `mentor.self`, `reports.marketing`. Yangi tarif funksiyasi `website` (`TARIFFS_ENABLED=false` holatida hamma uchun ochiq).

| Rol (prompt) | Mavjud rol | Yangi huquqlar |
|---|---|---|
| Rahbar | `ORG_ADMIN` | hammasi + `site.settings` + hisobotlar |
| Admin | `MANAGER` | `site.read/write`, `content.publish`, `feedback.manage` (lidlar/inbox allaqachon bor) |
| Operator | `OPERATOR` | lidlar + inbox (bor), eslatmalar; sayt kontenti yo'q |
| O'qituvchi | `TEACHER` | `mentor.self` (o'z profili + o'z kurslari dasturi, tasdiq orqali), o'z guruhiga xabar/so'rovnoma |
| O'quvchi | `STUDENT` | `feedback.respond` (so'rovnoma, fikr qoldirish), bildirishnomalar (bor) |

Sahifalar (mavjud `components/ui`, `PageHeader`, `Table`, `Tabs`, `Dialog` komponentlari bilan, uslub buzilmaydi):
- **Sayt:** Kurslar (mavjud `/courses/[id]` ga "Sayt" tabi + modullar/mavzular), Mentorlar, Yangiliklar, Fikrlar (moderatsiya), Galereya, FAQ, Sozlamalar va SEO, "To'ldirilmagan maydonlar" vidjeti, "Saytda ko'rish" tugmasi.
- **Lidlar:** mavjud kanban/jadval qoladi; filtrlar (manba, kurs, operator, sana, UTM) va lid oynasida yozishmalar va javob yozish qo'shiladi.
- **Inbox:** mavjud UI haqiqiy ma'lumotga ulanadi (Telegram, IG Direct, IG izohlar, 24 soat oynasi ko'rsatkichi).
- **Kontent:** post yaratish, kanal tanlash, rejalashtirish, kalendar.
- **Qayta aloqa:** so'rovnomalar, shablonlar, ommaviy xabar, natijalar.
- **Hisobot:** mavjud `/reports` ga "Marketing" tabi: kanal bo'yicha lidlar, konversiya, operator samaradorligi, kurslarga qiziqish, NPS.

## 5. Ommaviy sayt

- Sahifalar: bosh, `/kurslar` (filtr), `/kurslar/[slug]`, `/mentorlar`, `/yangiliklar` + `/yangiliklar/[slug]`, `/biz-haqimizda`, `/kontaktlar`, chiroyli 404 (kurslarga yo'naltiradi). 15 kursning hammasi uchun sahifa bor, dasturi yo'q kurs qisqa tavsif va forma bilan chiqadi.
- Forma: `POST /api/public/leads` (ism, +998 niqobli telefon, kurs/modul, izoh, UTM, sahifa). Honeypot + IP rate limit; `upsertInboundLead` ishlatiladi; `TELEGRAM_LEADS_CHAT_ID` ga darhol xabar. Telegram tugmasi `t.me/<bot>?start=course_<slug>` (bot payload'ni taniydigan qilinadi).
- SEO: `generateMetadata` (title/description/OG/canonical/hreflang, CRM'dagi qiymat bo'sh bo'lsa avtomatik), `sitemap.xml`, `robots.txt` (hozirgi statik `public/robots.txt` host bo'yicha dinamikga almashtiriladi: CRM domeni `noindex`), JSON-LD: `EducationalOrganization`/`LocalBusiness`, `Course`, `FAQPage`.
- **301 redirectlar:** 15 ta eski `.html` manzil `Course.legacyPaths` va middleware orqali yangi `/kurslar/<slug>` ga (faqat sayt domenida).
- Tezlik: sayt layoutida CRM provayderlari yo'q, server komponentlar, `next/image` (`sharp` qo'shiladi, WebP/AVIF, o'lchamlar), lazy-loading, `next/font` (Manrope, mavjud). Mobil pastki panel: "Qo'ng'iroq" va "Yozilish". Ranglar SiteSettings'dan (berilmasa ko'k/to'q ko'k).

## 6. Telegram va Instagram

- **Telegram:** yangi bot yozilmaydi, **mavjud bot manager kengaytiriladi** (u allaqachon webhook va `secret_token` bilan ishlaydi). Prompt'dagi `TELEGRAM_BOT_TOKEN` o'rniga markaz boti CRM → Sozlamalar → Telegram bot'da ulanadi (hozirgi mexanizm), legacy `BOT_TOKEN` ham ishlaydi. Qo'shiladi: til tanlash, CRM'dan jonli kurs ro'yxati, narx va tafsilot, `course_<slug>` va `link_<token>` deep-link'lar, lidning har bir erkin xabari `Conversation` ga, operator javobi CRM → API → bot orqali boradi. Kanalga post: `BroadcastChannel` + yangi `Post` yetkazish ishchisi (albom bilan).
- **Instagram (Meta Graph API):** `GET/POST /api/meta/webhook` (verify token + `X-Hub-Signature-256`, buning uchun shu route'ga raw body), DM → `Conversation` + lid (telefon bo'lmasa IG id bo'yicha lid), izohlar ko'rinadi, ixtiyoriy avtomatik DM shabloni, javob (24 soat oynasi UI'da), Content Publishing (rasm/karusel/reels; media `https://inventor.uz/uploads/...` ommaviy URL'dan), token muddatini kunlik tekshiruv va rahbar/adminga ogohlantirish. Env: `META_APP_ID`, `META_APP_SECRET`, `META_PAGE_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ID`, `META_WEBHOOK_VERIFY_TOKEN`.

## 7. Avtomatlashtirish

Mavjud bot scheduler'iga (har daqiqa, idempotent `JobRun`) yangi vazifalar qo'shiladi: rejalashtirilgan postlar, "keyingi qo'ng'iroq" eslatmasi, davomat qoldirilganda xabar, modul/kurs oxiri so'rovnomasi, past NPS signali, kurs oxirida fikr so'rovi, Meta token tekshiruvi. Mavjudlari qoladi: 15 daqiqalik lid SLA (`LEAD_SLA_MINUTES`), dars va to'lov eslatmalari. SMS uchun faqat `SmsProvider` interfeysi va `noop` adapter.

## 8. Railway'da o'zgarishlar

- Yangi servis **kerak emas** (bitta `app` servisi qoladi). Postgres va `/data` volume hozirgidek.
- Domenlar: servisga `inventor.uz` va `crm.inventor.uz` custom domain qo'shiladi (DNS: CNAME/ALIAS, `docs/DEPLOY.md` da qo'llanma). `FRONTEND_URL` = `https://crm.inventor.uz,https://inventor.uz`.
- Yangi env: `SITE_ORG_SLUG`, `SITE_URL`, `CRM_PUBLIC_URL`, `REVALIDATE_SECRET`, `SITE_SEED` (bir martalik), `META_*` (5 ta), `TELEGRAM_LEADS_CHAT_ID` (mavjud). `.env.example` va `RAILWAY-VARIABLES.env` yangilanadi.
- Health-check: mavjud `/health` (web → api → baza).

## 9. Seed (boshlang'ich ma'lumot)

- Yangi **alohida, idempotent** skript `apps/api/prisma/seed-site.ts`. Mavjud `prisma/seed.ts` va `reset.ts` **bazani tozalaydi**, ularga tegilmaydi va ular ishlatilmaydi.
- `SITE_ORG_SLUG` markazida ishlaydi: kursni **nomi bo'yicha** mavjud `Course` ga moslaydi (bor bo'lsa sayt maydonlarini to'ldiradi, yo'q bo'lsa yaratadi, `price=0`, `showPrice=false`), modullar, mavzular, kontaktlar, eski URL'lar. Mentorlar `Teacher.fullName` bo'yicha moslanadi (so'zlar tartibi va yozilish variantlari hisobga olinadi); topilmaganlari uchun CRM o'qituvchisi **yaratilmaydi**, faqat `MentorProfile` (teacherId'siz) qoladi va ro'yxati chiqariladi. Ular eski saytda ommaviy ko'rsatilgani uchun saytda ko'rinadi (`showOnSite=true`), admin CRM'da yashirishi yoki o'qituvchiga bog'lashi mumkin. `--dry-run` rejimi bor. Railway'da `SITE_SEED=true` bilan har ishga tushishda xavfsiz ishlaydi (idempotent).

**Tasdiqlangan qarorlar (2026-12-17):** git — shu papkada repo, `feature/site-crm` branch, oxirida GitHub'ga push; operator — faqat o'ziga biriktirilgan + taqsimlanmagan lidlar (`leads.all` ruxsati yo'q); Rahbar — Inbox/chat yo'q, yangi bo'limlardan faqat marketing hisobotlari; Admin — sayt, kontent, lidlar, qayta aloqa, sayt sozlamalari; domenlar — Claude moslaydi; sayt faqat Inventor uchun, lekin markazga bog'langan shablon sifatida; slug — `SITE_ORG_SLUG` (seed topib beradi).

## 10. Bosqichlar

1. ✅ Tahlil va reja (shu fayl) — tasdiqlandi.
2. ✅ Ma'lumotlar modeli + migratsiyalar + `seed-site.ts` + transliteratsiya + umumiy `upsertInboundLead`.
3. ✅ CRM: "Sayt" bo'limi, ruxsatlar, ContentRevision, to'ldirilmagan maydonlar vidjeti.
   - API: `/api/site/*` (`apps/api/src/modules/site`) — kurslar/modullar/mavzular/mentorlar, yangiliklar, fikrlar, galereya, FAQ, raqamlar, sozlamalar, rasm yuklash (PNG/JPG/WEBP, magic-bytes, `SITE_UPLOAD_MAX_MB`), `/site/me` + `/site/revisions` (o'qituvchi taklifi → Admin tasdig'i).
   - Matnlar oddiy matn sifatida saqlanadi (teglar kesiladi, `lib/text.ts`), havolalar faqat https/http yoki `/uploads/…`.
   - Har tahrirdan keyin `revalidateSite()` → Next `POST /api/site-revalidate` (`x-revalidate-secret`); ulanmasa sahifalar 60 s ichida yangilanadi.
   - `SITE_ORG_SLUG` markazi tarifidan qat'i nazar `website` funksiyasiga ega (`withSiteFeature`).
   - CRM: `/site` (Admin), `/site/my` (o'qituvchi), kurs sahifasida «Sayt» tugmasi.
4. ✅ Ommaviy sayt: root layoutlarni ajratish, host middleware, sahifalar, 3 til, SEO, redirectlar, "Kirish", revalidate.
   - Tuzilma: `app/(crm)/…` (CRM, o'z root layouti) va `app/(site)/s/[lang]/…` (sayt, o'z root layouti, CRM provayderlarisiz). `middleware.ts` ommaviy manzilni ichki `/s/<til>/…` ga yo'naltiradi (`/` → uz-lotin, `/uz-cyrl/…`, `/ru/…`); CRM yo'llari (`lib/site/paths.ts` → `CRM_PREFIXES`) o'zgarishsiz.
   - Domen: `SITE_URL` va `CRM_PUBLIC_URL` hostlari har xil bo'lsa, sayt hostida faqat sayt, CRM hostida faqat CRM (ikkinchisining yo'llari u yerga yo'naltiriladi). Bitta host bo'lsa ikkalasi birga. "Kirish" → `${CRM_PUBLIC_URL}/login` → login sahifasi foydalanuvchini roli bo'yicha o'z kabinetiga olib kiradi.
   - Sahifalar: bosh, `/kurslar` (yo'nalish filtri, `?yonalish=`), `/kurslar/<slug>` (modullar akkordeoni, narx/to'lov, mentorlar, fikrlar, FAQ, o'xshash kurslar), `/mentorlar` (+ ichki), `/yangiliklar` (+ ichki, YouTube), `/biz-haqimizda` (raqamlar, galereya), `/kontaktlar` (xarita, `#ariza` — forma 5-bosqichda), 404.
   - Ma'lumot: API `GET /api/public/site/*` (`site-public.ts`, login yo'q, faqat `SITE_ORG_SLUG` markazi, faqat "saytda ko'rsatish" belgilangani, aniq `select` — ichki maydonlar chiqmaydi, narx faqat `showPrice` bo'lsa).
   - Kesh: sahifalar ISR (60 s) + CRM tahriridan keyin darhol `revalidateTag` (tekshirildi: tahrir 1–2 soniyada saytda). `start-all.sh` API'ga `WEB_INTERNAL_URL` beradi.
   - Hech qachon "o'lik" sahifa yo'q: yashirilgan/o'chirilgan kurs, mentor yoki yangilik → o'z ro'yxatiga yo'naltiriladi; noma'lum manzil → sayt dizaynidagi 404 (status 404, `noindex`). Next 14 ikki root layoutda `notFound()` ni bo'sh sahifa qilib berishi sababli 404 ni middleware `isSitePath` orqali `/topilmadi` ga beradi.
   - SEO: har sahifada title/description/canonical/hreflang (uz-Latn, uz-Cyrl, ru, x-default)/Open Graph; JSON-LD `EducationalOrganization`, `WebSite`, `Course`, `BreadcrumbList`, `FAQPage`, `ItemList`, `Person`, `NewsArticle`; `/sitemap.xml` (hreflang bilan), `/robots.txt` (CRM yopiq). Eski statik `public/robots.txt` olib tashlandi.
   - 301: 15 ta eski `*.html` → `/kurslar/<slug>` (avval `Course.legacyPaths`, keyin ichki ro'yxat, katta-kichik harf farqsiz); noma'lum `*.html` → bosh sahifa; `/uz/…` → `/…`; oxirgi `/` olib tashlanadi.
   - Rasmlar `next/image` + `sharp` (AVIF/WebP), shrift bitta umumiy modul (`lib/fonts.ts`).
   - Testlar: `apps/api/tests/integration/site-public.test.ts` (7).
5. ✅ Lidlar: sayt formasi + Telegram bot kengaytmasi + Conversation + Inbox (Telegram).
   - Sayt formasi (bosh sahifa, kurs sahifasi — modul tanlash bilan, kontaktlar): POST /api/public/leads (site/public-leads.ts). +998 niqob, honeypot (website maydoni), IP bo'yicha limit (PUBLIC_LEAD_RATE_LIMIT, 10 daqiqada 6), matn tozalanadi. Birinchi tashrif UTM/referrer'i 30 kun eslab qolinadi. Lid upsertInboundLead orqali (telefon bo'yicha bitta lid, takror ariza — faoliyat), sotuvga Telegram xabari (TELEGRAM_LEADS_CHAT_ID + menejerlar).
   - Bot: til tanlash (uz-lotin / uz-kirill / rus, TelegramAccount.lang — qo'shuvchi migratsiya 20261218100000_bot_lang), kurslar CRM'dan jonli (sayt markazida — saytdagi ro'yxat, tarjima, narx faqat ko'rsatilsa, saytga havola), kurs kartasi + «Yozilish», ?start=course_<slug> (saytdagi Telegram tugmasi), ?start=link_<token> (o'quvchini profilga ulash), «Savol yozish».
   - Yozishmalar: lid/o'quvchining botga yozgani Conversation/ConversationMessage ga (message_id bo'yicha idempotent), o'qilmaganlar soni, lid SLA ishga tushadi. CRM «Xabarlar» (/inbox, API /api/inbox): ro'yxat, qidiruv, kanal filtri, javob — bot orqali boradi, holati (yuborildi / yetkazilmadi) saqlanadi, javob lid SLA'sini to'xtatadi. Operator faqat o'z + taqsimlanmagan lidlar suhbatini ko'radi, Rahbarda Inbox yo'q. Lid kartasida «Yozishmalar», o'quvchi profilida «Telegram havola» (bir martalik, 7 kun, faqat sha256 saqlanadi).
   - Testlar: leads-inbox.test.ts (9), bot site-bot.test.ts (4).
6. ✅ Instagram: DM, izohlar, javob, kontent joylash, token kuzatuvi.
   - Webhook GET/POST /api/meta/webhook (modules/meta/meta.routes.ts): obuna tekshiruvi (META_WEBHOOK_VERIFY_TOKEN), har bir so'rov X-Hub-Signature-256 (HMAC, META_APP_SECRET, xom body) bilan tekshiriladi, noto'g'ri imzo — 401. Takror yetkazilgan hodisa (mid) qayta yozilmaydi.
   - Direct: birinchi xabar — Instagram lid (ism/@username Graph'dan), sotuvga Telegram xabari, SLA; xabarda telefon bo'lsa — shu telefondagi lid bilan birlashtiriladi. Izoh: suhbat (har bir asosiy izoh), IG_COMMENT_AUTOREPLY shabloni faol bo'lsa muallifga avtomatik Direct (private reply, bir marta).
   - Javob CRM «Xabarlar»dan: Direct — 24 soat oynasi ichida (keyin tugma yopiladi, sababi ko'rsatiladi), izohga — ochiq javob.
   - Kontent: post chop etilganda / rejalashtirilgan vaqtda (lib/post-publisher.ts, har daqiqada) sayt + Telegram kanal (rasm bilan, «Batafsil» havolasi) + Instagram (rasm / karusel / Reels, Content Publishing API). Har kanal holati PostDelivery da (havola, xato, 3 urinish, «Qayta yuborish»). CRM «Sayt → Yangiliklar»: kalendar ko'rinishi, kanal holatlari.
   - Token kuzatuvi: kuniga 2 marta debug_token + akkaunt tekshiruvi, 7 kun qolganda yoki xatoda Admin/Rahbarga bildirishnoma (kuniga 1 marta). Holat: «Sayt → Sozlamalar» (Instagram kartasi).
   - Testlar: meta-publish.test.ts (9).
7. ✅ Qayta aloqa: so'rovnomalar, shablonlar, ommaviy xabar (CRM'dan), eslatmalar, marketing hisobotlari.
   - CRM «Fikr-mulohaza» (Admin): so'rovnomalar (NPS 0–10, baho 1–5, matn, tanlov; tayyor NPS shabloni), qo'lda yuborish (guruh / kurs / barcha faol o'quvchilar) yoki avtomatik — modul tugaganda (guruh boshlanishi + modullar haftasi) va kurs tugaganda. Har o'quvchiga bot orqali bir martalik havola (/sorovnoma/<token>, faqat sha256 saqlanadi, noindex); Telegram'i yo'qlar uchun havola CRM'da ko'rsatiladi. Natijalar: NPS, tarafdor/noroz, savollar bo'yicha o'rtacha, matnli javoblar.
   - Past baho (0–6) — darhol Admin va Rahbarga (CRM bildirishnoma + Telegram). 9–10 bergan va rozilik bildirgan o'quvchining fikri «Sayt → Fikrlar»ga moderatsiya uchun tushadi.
   - Shablonlar (uz/ru, o'zgaruvchilar bilan, o'chirib qo'yish mumkin): so'rovnoma taklifi, darsga kelmaganlik, Instagram izohiga avtomatik Direct. Dars va to'lov eslatmalari — botda (avvaldan bor).
   - Ommaviy xabar CRM'dan: guruhlar / barcha o'quvchilar, darhol yoki vaqt belgilab — botning broadcast navbati orqali, hisobot muallif Telegram'iga.
   - Lid SLA (15 daq.) — botdagi mavjud tekshiruv (pps/bot/src/sla.ts): endi biriktirilgan operatorga ham (Telegram + CRM). Xodim harakati (qo'ng'iroq, izoh, holat) SLA'ni to'xtatadi.
   - Eslatmalar (lib/engagement.ts, har daqiqada): «keyingi qo'ng'iroq» vaqti kelganda operatorga, darsga kelmagan o'quvchiga Telegram (10 daqiqa kechikish bilan, bir marta).
   - Marketing hisobot (/marketing, Admin va Rahbar): kanallar va UTM kampaniyalar bo'yicha lidlar va konversiya, kurslarga qiziqish, operatorlar (lidlar, o'quvchi bo'lgan, yo'qotilgan, birinchi javob vaqti, SLA buzilishi), kunlik lidlar, NPS (umumiy va kurslar bo'yicha), yozishmalar soni.
   - «Kontent» kalendari — «Sayt → Yangiliklar» (6-bosqich). SMS — faqat interfeys (lib/sms.ts, provayder keyin ulanadi).
   - Migratsiya 20261218110000_feedback (qo'shuvchi): Lead.nextContactRemindedAt, Attendance.absenceNotifiedAt, SurveyResponse.moduleKey; shu relizda qo'shilgan SurveyResponse jadvalining unique kaliti moduleKey bilan kengaytirildi (ma'lumot o'zgarmaydi).
   - Testlar: eedback.test.ts (9).
8. ✅ Testlar, Lighthouse, `docs/DEPLOY.md`, Railway qo'llanmasi.
   - docs/DEPLOY.md: xizmatlar, o'zgaruvchilar, domenlar (inventor.uz → sayt, crm.inventor.uz → CRM), DNS, Volume, Telegram, Instagram/Meta, health-check, zaxira, muammolar.
   - Lighthouse (mobil, lokal prod build): bosh sahifa 97/100/100/100, kurslar 94/100/100/100, kurs sahifasi 97/100/100/100, mentorlar 94/100/100/100 (tezlik/kirish qulayligi/best practices/SEO). Sayt o'z kichik CSS'iga ega (	ailwind.site.config.ts, 82 → 30 KB).
   - Testlar: API 171 (5 ta eski, bu ishdan oldingi xatolar — pi.test rollar, payment-requests ×3, quizzes), bot 135.

## 11. Xavflar

1. **Root layoutni ajratish** (`(crm)` / `(site)`): barcha CRM sahifalari yangi guruhga ko'chadi (URL o'zgarmaydi). Xato bo'lsa CRM ochilmay qolishi mumkin, shuning uchun alohida commit, build va qo'lda tekshiruv.
2. **Multi-tenant chegarasi:** ommaviy endpoint'lar faqat `SITE_ORG_SLUG` markazini va faqat published ma'lumotni qaytarishi shart; buning uchun test yoziladi.
3. **Operator ko'rinishi:** hozir operator o'z filialidagi **barcha** lidlarni ko'radi. Prompt "faqat o'ziga biriktirilgan + taqsimlanmagan" deydi, bu ishlab turgan operatorlar uchun xatti-harakat o'zgarishi (pastdagi 2-savol).
4. **Rahbar va Inbox:** hozir `ORG_ADMIN` dan chat va Inbox ataylab yashirilgan, prompt esa "Rahbar: hamma narsa" deydi (3-savol).
5. **Bitta bot tokeni:** bir token bilan faqat bitta bot nusxasi ishlaydi. Lokal kompyuterda yoki eski serverda shu token bilan bot ishlasa, Telegram 409 beradi.
6. **Meta API:** App Review / ruxsatlar (`instagram_manage_messages`, `instagram_content_publish`, `pages_manage_metadata`) Meta tomonida tasdiqlanmagan bo'lsa, kod tayyor bo'ladi, lekin prod'da ishlamaydi.
7. **Eski sayt URL'lari** katta-kichik harfga sezgir (`/Front_azapro.html`), redirect aynan shunday yoziladi, kichik harfli variantlar ham qo'shiladi.
8. **Lighthouse ≥ 90:** kontent (katta rasmlar) CRM'dan keladi, avtomatik siqish shu sababli muhim (`sharp`ni Alpine'da tekshirish kerak).
9. **Testlar:** `node_modules` o'rnatilmagan, integratsion testlar alohida Postgres bazasini talab qiladi.
10. **Git:** papka git repozitoriy emas, prompt esa alohida branch va har bosqichda commit talab qiladi (1-savol).

## 12. Tasdiqlash uchun savollar

1. **Git:** bu papka git repo emas. Railway qaysi GitHub repodan deploy qiladi? Shu papkada `git init` qilib, hozirgi holatni `main` ga boshlang'ich commit qilib, ishni `feature/site-crm` branch'ida davom ettiraymi, yoki asl repo boshqa joydami?
2. **Operator lidlari:** operatorlarni "faqat o'ziga biriktirilgan + taqsimlanmagan" lidlar bilan cheklaymizmi (hozir filialdagi hammasini ko'radi)?
3. **Rahbar Inbox/chat:** `ORG_ADMIN` ga Inbox va yozishmalarni ochaymi, yoki hozirgidek faqat hisobotlar va sayt sozlamalari bo'lsinmi?
4. **Domen:** `crm.inventor.uz` (tavsiya) yoki `inventor.uz/crm`?
5. **Sayt boshqa markazlarga ham** kerakmi (SaaS funksiyasi sifatida), yoki faqat Inventor uchunmi? (Model ikkalasiga tayyor; farq faqat CRM'da "Sayt" bo'limini tarif orqali ko'rsatish.)
6. Inventor markazining `slug`i nima (CRM → Sozlamalar → Tashkilot)? `SITE_ORG_SLUG` va seed uchun kerak.
7. **Lokal test bazasi:** kompyuterda Docker yoki PostgreSQL bormi (migratsiya va integratsion testlar uchun)?
