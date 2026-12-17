# Claude Code uchun prompt: Inventor sayti + Lumira CRM yagona tizimi

> **Qanday ishlatish:** Lumira CRM loyihasi papkasida Claude Code'ni oching va quyidagi "PROMPT" bo'limini to'liq nusxalab yuboring. Oxiridagi "Ilova A" (kurslar ma'lumoti) ham promptning bir qismi, uni ham qo'shib yuboring.
> `[TO'LDIRILADI: ...]` deb belgilangan joylarni oldindan o'zingiz to'ldirsangiz yaxshi, to'ldirilmasa Claude Code ularni CRM'da bo'sh maydon sifatida qoldiradi va keyin CRM orqali kiritasiz.

---

## PROMPT

Sen tajribali full-stack dasturchisan. Bu papkada **Lumira CRM** degan tayyor va ishlab turgan CRM tizimi bor. U **Railway**'da ishlaydi va unda 5 ta rol uchun alohida sahifalar bor: **o'quvchi, o'qituvchi, admin, rahbar (direktor), operator**. CRM "Inventor — Zamonaviy Kasblar Markazi" (Qo'qon, inventor.uz) o'quv markazi uchun ishlatiladi.

**Vazifa:** Shu CRM ustiga quyidagilarni qurish va bitta yaxlit tizimga aylantirish:
1. inventor.uz uchun **yangi ommaviy veb-sayt** (eski sayt o'rniga).
2. Saytning barcha kontentini (kurslar, narxlar, mentorlar, yangiliklar, fikrlar, kontaktlar, SEO) **CRM ichidan boshqarish**. Alohida admin panel YO'Q, hammasi CRM'da.
3. **Sayt forma, Telegram bot va Instagram Direct** orqali keladigan arizalarni CRM'ga lid sifatida tushirish.
4. CRM'dan **kontent joylash** (sayt yangiliklari + Telegram kanal + Instagram) va **o'quvchilarga qayta aloqa** (eslatma, xabar, so'rovnoma).
5. Saytdagi **"Kirish"** tugmasi CRM login sahifasiga olib boradi va foydalanuvchi o'z roli sahifasiga tushadi.

Telegram bot va Instagram biznes akkaunt allaqachon mavjud, tokenlar environment variable orqali beriladi.

### 0-bosqich. Avval CRM'ni o'rgan (kod yozmasdan)
Hech narsa o'zgartirishdan oldin:
- Loyihaning texnologiyalarini aniqla: til, framework, frontend, ORM, ma'lumotlar bazasi, migratsiya usuli, autentifikatsiya (session/JWT), rollar va ruxsatlar qanday ishlashi, fayl yuklash qayerga saqlanishi, Railway konfiguratsiyasi (`railway.json`/`Procfile`/Dockerfile, servislar, env o'zgaruvchilar), cron/fon vazifalari, mavjud Telegram/xabar yuborish kodi.
- Mavjud jadvallarni ko'rib chiq: o'quvchilar, guruhlar, kurslar, o'qituvchilar, to'lovlar, davomat, lidlar (agar bor bo'lsa). **Mavjud jadvallarni qayta ishlat**, dublikat yaratma (masalan CRM'da `courses` bo'lsa, saytga kerakli maydonlarni shunga qo'sh).
- `docs/INTEGRATION_PLAN.md` fayliga qisqa reja yoz: topgan stek, qaysi jadvallar qayta ishlatiladi, qaysilari qo'shiladi, sayt qayerda joylashadi, Railway'da nima o'zgaradi, xavflar. Rejani menga ko'rsat va tasdiqlashimni kut, keyin kodga o't.

### Texnologiya tanlash qoidasi
- **Asosiy qoida: CRM qaysi stekda bo'lsa, shunga mosla.** Yangi til yoki ortiqcha servis qo'shma.
- Sayt SEO uchun **server tomonda render** bo'lishi shart (SSR yoki SSG + qayta generatsiya). Sof SPA bo'lmasin.
- Variantlar (tartib bo'yicha):
  1. CRM SSR qila oladigan framework'da bo'lsa (Next.js, Nuxt, Laravel, Django, Rails, NestJS+shablon va h.k.), sayt **shu ilova ichida ommaviy route'lar** sifatida qilinadi (`/`, `/kurslar`, ...), CRM esa `/crm` yoki `crm.inventor.uz` ostida qoladi.
  2. Agar CRM faqat SPA + API bo'lsa, **shu repoda alohida Railway servisi** sifatida Next.js (App Router) sayt qilinadi. U CRM bilan **bitta ma'lumotlar bazasini** yoki CRM'ning ichki API'sini ishlatadi.
- Domen: sayt `inventor.uz`, CRM `crm.inventor.uz` (yoki `/crm`). Tanlovni rejada asosla.

### 1. Ma'lumotlar modeli (CRM'ga qo'shiladigan yoki kengaytiriladigan)
Mavjud modellarni kengaytir, yo'q bo'lsa qo'sh:
- **Course (kurs):** nomi, slug, kategoriya (IT, Dizayn, Marketing, Moliya, Buxgalteriya, Biznes/HR, Logistika), qisqa tavsif, to'liq tavsif, rasm, mentor(lar), soat (amaliy/nazariy), davomiylik (hafta), dars jadvali (kunlar, vaqt), format (oflayn/onlayn), **narx**, to'lov variantlari (to'liq, oylik, bo'lib to'lash), chegirma, **kimga mos** (yosh, boshlang'ich daraja), **kursdan keyin nima qila oladi**, sertifikat bor/yo'q, holat (faol/yopiq/tez kunda), saytda ko'rinish tartibi, SEO maydonlari.
- **CourseModule:** kurs ichidagi modullar (masalan Buxgalteriyaning 5 moduli), har birining soati, davomiyligi, narxi, mavzulari. Modulga alohida yozilish mumkin bo'lsin.
- **CurriculumTopic:** dastur mavzulari ro'yxati (tartib bilan).
- **Mentor:** CRM'dagi o'qituvchi (teacher) bilan **bog'langan** bo'lsin. Saytda ko'rinadigan maydonlar: rasm, mutaxassislik, tajriba yili, qisqa bio, ijtimoiy tarmoqlar, saytda ko'rsatish (ha/yo'q).
- **Post (yangilik/e'lon):** sarlavha, matn, rasm(lar), kategoriya, holat (qoralama/rejalashtirilgan/chop etilgan), chop etish vaqti, kanallar (sayt / Telegram kanal / Instagram), har kanal uchun yuborish natijasi.
- **Testimonial:** bitiruvchi fikri (ism, kurs, matn, rasm/video, ishga joylashgan joyi), tasdiqlangan bo'lsa saytda chiqadi.
- **Achievement / Gallery:** sertifikat namunasi, o'quv xonalari suratlari, raqamlar (bitiruvchilar soni va h.k.).
- **FAQ**.
- **SiteSettings:** manzil, telefonlar, email, ish vaqti, xarita, ijtimoiy tarmoqlar, logotip, bosh sahifa banner matnlari, SEO standart qiymatlari.
- **Translations:** kontent maydonlari 3 tilda: **o'zbek lotin (asosiy), o'zbek kirill, rus**. Kirill uchun lotindan avtomatik transliteratsiya tugmasi bo'lsin (keyin qo'lda tuzatish mumkin).
- **Lead (lid/ariza):** ism, telefon (+998 formatda normallashtirilgan), qiziqqan kurs/modul, manba (`website`, `telegram`, `instagram`, `phone`, `walk-in`), UTM parametrlari, izoh, holat (Yangi → Bog'lanildi → Sinov darsi → Yozildi → Rad etdi), mas'ul operator, keyingi qo'ng'iroq vaqti, tarix (har bir harakat log). Telefon bo'yicha **dublikat tekshiruvi**: bir xil raqam qayta kelsa, yangi lid emas, mavjudiga yangi murojaat qo'shiladi. "Yozildi" holatida bir tugma bilan **o'quvchiga aylantirish** (CRM'ning mavjud o'quvchi yaratish oqimiga ulab).
- **Conversation/Message:** Telegram va Instagram yozishmalari lid/o'quvchiga bog'langan holda.
- **Survey / Feedback:** so'rovnomalar (savollar, javoblar, NPS 0-10), qaysi guruh/kursga yuborilgani.
- **Broadcast / Reminder:** ommaviy xabar va avtomatik eslatmalar shablonlari, yuborish tarixi.

### 2. CRM ichidagi yangi bo'limlar va rollar
CRM'ning mavjud dizayni va komponentlaridan foydalan, uslubni buzma.
- **"Sayt" bo'limi:** Kurslar, Modullar, Mentorlar, Yangiliklar, Fikrlar, Galereya, FAQ, Sayt sozlamalari, SEO. Har bir tahrirdan keyin "Saytda ko'rish" tugmasi. O'zgarish saytda **darhol** (yoki kesh tozalangach 1 daqiqa ichida) ko'rinsin.
- **"Lidlar" bo'limi:** kanban (holatlar bo'yicha) va jadval ko'rinishi, filtrlar (manba, kurs, operator, sana), lid kartasida yozishmalar tarixi va CRM'dan turib Telegram/Instagram'ga javob yozish.
- **"Kontent" bo'limi:** post yaratish, kanallarni tanlash, rejalashtirish, kontent kalendari.
- **"Qayta aloqa" bo'limi:** so'rovnomalar, eslatma shablonlari, ommaviy xabar, natijalar statistikasi.
- **"Hisobot":** kanal bo'yicha lidlar soni, konversiya (lid → o'quvchi), operator samaradorligi, kurslar bo'yicha qiziqish, NPS.
- **Ruxsatlar** (mavjud rol tizimiga qo'shib):
  - **Rahbar:** hamma narsa + hisobotlar + sayt sozlamalari.
  - **Admin:** sayt kontenti, kontent joylash, lidlar, qayta aloqa.
  - **Operator:** lidlar (faqat o'ziga biriktirilgan + yangi taqsimlanmaganlar), yozishmalar, eslatmalar. Sayt kontentini tahrirlay olmaydi.
  - **O'qituvchi:** o'z mentor profilini va o'z kurslari dasturini tahrirlash (admin tasdiqlagandan keyin saytga chiqadi), o'z guruhiga xabar/so'rovnoma.
  - **O'quvchi:** so'rovnomalarni to'ldirish, fikr qoldirish (moderatsiyadan keyin saytda), bildirishnomalar.

### 3. Ommaviy veb-sayt
**Sahifalar:**
- **Bosh sahifa:** kuchli sarlavha va "Kursga yozilish" tugmasi, kurs kategoriyalari, mashhur kurslar, nega Inventor (raqamlar), mentorlar, bitiruvchilar fikrlari, sertifikat namunasi, o'quv xonalari suratlari, FAQ, kontaktlar va xarita, ariza formasi.
- **Kurslar katalogi** (`/kurslar`): kategoriya va format bo'yicha filtr, kartada narx, davomiylik, mentor.
- **Kurs sahifasi** (`/kurslar/[slug]`): tavsif, kimga mos, kursdan keyin nima qila oladi, dastur (modullar va mavzular, yig'iladigan bo'limlar), soat va davomiylik, jadval, **narx va to'lov variantlari**, mentor, fikrlar, FAQ, **yozilish formasi** (modul tanlash bilan).
- **Mentorlar**, **Yangiliklar** (ro'yxat + ichki sahifa), **Biz haqimizda**, **Kontaktlar**.
- **"Kirish" tugmasi** (headerda): CRM login sahifasiga o'tadi, kirgandan keyin rolga mos sahifaga yo'naltiradi. Agar foydalanuvchi allaqachon kirgan bo'lsa, to'g'ridan-to'g'ri o'z kabinetiga.
- 404 sahifa ham chiroyli va kurslarga yo'naltiruvchi bo'lsin. **Hech bir kurs sahifasi 404 bermasin** (eski saytda Back-End, Modellashtirish, Tarmoq administratori, Logistika USA sahifalari buzilgan edi).

**Ariza formasi:** ism, telefon (+998 niqob bilan), kurs (kurs sahifasida avtomatik tanlangan), ixtiyoriy izoh. Spamdan himoya: honeypot maydon + IP bo'yicha rate limit. Yuborilgach: rahmat xabari, CRM'da lid yaratiladi, operatorlar Telegram guruhiga darhol bildirishnoma ketadi (`TELEGRAM_LEADS_CHAT_ID`). UTM va qaysi sahifadan kelgani saqlansin. Saytda Telegram botga o'tish tugmasi ham bo'lsin (deep-link `?start=course_<slug>` bilan, bot kursni taniydi).

**Dizayn:** zamonaviy, toza, ishonchli ta'lim markazi uslubi. **Mobile-first** (ko'p foydalanuvchi telefondan kiradi). Logotip va brend ranglari `[TO'LDIRILADI: logo fayli va ranglar]`, berilmasa neytral ko'k/to'q ko'k palitra tanla va SiteSettings'dan o'zgartiriladigan qil. Telefonda pastda doimiy "Qo'ng'iroq qilish" va "Yozilish" tugmalari.

**Til:** uz-latn (standart), uz-cyrl, ru. URL: `/`, `/uz-cyrl/...`, `/ru/...`. Til almashtirgich headerda. `hreflang` teglari.

**SEO:**
- Har sahifada title, description, Open Graph, canonical; kontent CRM'dagi SEO maydonlaridan olinadi, bo'sh bo'lsa avtomatik generatsiya.
- `sitemap.xml`, `robots.txt`, schema.org: `EducationalOrganization`/`LocalBusiness` (manzil, telefon), har kursga `Course`, FAQ'ga `FAQPage`.
- Maqsadli so'rovlar: "Qo'qon IT kurslari", "Qo'qon buxgalteriya kursi", "Qo'qonda SMM kursi", "Курсы в Коканде" va h.k.
- **Eski URL'lardan 301 redirect** (Google'dagi havolalar yo'qolmasin): `/Front_azapro.html`, `/Back_end.html`, `/Savodxonlik_mahmudaka.html`, `/Grafik_azapro.html`, `/mobilografiya.html`, `/smm_azapro.html`, `/trading.html`, `/Buxg_full.html`, `/moliya_audit.html`, `/moliyaviy_texnologiya.html`, `/biznes_tizim.html`, `/hr_menejment.html`, `/Model_azapro.html`, `/tarmoq_admin.html`, `/Logistika.html` → yangi kurs sahifalariga.

**Tezlik:** Lighthouse mobil Performance, SEO, Accessibility ≥ 90. Rasmlar avtomatik siqilsin (WebP/AVIF, o'lchamlar), lazy-loading, shriftlar optimallashtirilgan, keraksiz JS yo'q.

### 4. Telegram integratsiyasi
- Mavjud botni (`TELEGRAM_BOT_TOKEN`) CRM'ga **webhook** orqali ula (Railway URL, `secret_token` bilan tekshiruv). Agar CRM'da allaqachon bot kodi bo'lsa, shuni kengaytir.
- Bot funksiyalari: til tanlash, kurslar ro'yxati (CRM'dan jonli), kurs haqida ma'lumot va narx, "Yozilish" (ism + telefonni `request_contact` tugmasi bilan), savol yozish. Hammasi CRM'da lid va yozishma sifatida tushadi.
- Operator CRM'dagi lid kartasidan javob yozsa, bot orqali foydalanuvchiga boradi.
- O'quvchilar botga ulanishi: CRM'dagi o'quvchi profili uchun bir martalik havola (`?start=link_<token>`), shundan keyin bot o'quvchiga eslatma va so'rovnomalar yuboradi.
- **Telegram kanal** (`TELEGRAM_CHANNEL_ID`, bot kanalda admin): CRM'dan post chop etish (matn + rasm/albom), rejalashtirilgan vaqtda.

### 5. Instagram integratsiyasi
- Meta Graph API (Instagram biznes akkaunt + bog'langan Facebook sahifa). Env: `META_APP_ID`, `META_APP_SECRET`, `META_PAGE_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ID`, `META_WEBHOOK_VERIFY_TOKEN`.
- **Direct xabarlar:** webhook orqali kelgan DM'lar CRM'da yozishma va lid sifatida tushadi (imzo `X-Hub-Signature-256` tekshiruvi bilan). Operator CRM'dan javob yozadi (Meta'ning 24 soatlik javob oynasi qoidasini hisobga ol va UI'da ko'rsat).
- **Izohlar:** postlardagi izohlar (masalan "narxi qancha?") CRM'da ko'rinsin, ixtiyoriy ravishda avtomatik DM javob shabloni.
- **Kontent joylash:** CRM'dan rasm/karusel/reels post (Content Publishing API; media ommaviy URL'da bo'lishi kerak, shuning uchun fayllarni ommaviy storage'ga yukla). API cheklovlari va xatolar post kartasida ko'rsatilsin.
- Token muddatini kuzatib borish va tugashidan oldin rahbar/adminga ogohlantirish.

### 6. Qayta aloqa va avtomatlashtirish
Fon vazifalari (CRM'dagi mavjud cron/queue mexanizmi, yo'q bo'lsa Railway cron servisi):
- Yangi lidga 15 daqiqa ichida javob berilmasa, operatorga va adminga eslatma.
- Lidning "keyingi qo'ng'iroq" vaqti kelganda operatorga eslatma.
- O'quvchiga: dars eslatmasi (darsdan oldin), to'lov muddati eslatmasi (CRM to'lov ma'lumotlaridan), davomat qoldirilganda xabar.
- Har modul/kurs oxirida avtomatik so'rovnoma (NPS + 2-3 savol). Past baho (0-6) kelsa, adminga darhol signal.
- Kurs tugagach fikr qoldirish so'rovi, tasdiqlangan fikrlar saytdagi Testimonial'ga o'tadi.
- Ommaviy xabar: guruh/kurs/holat bo'yicha filtrlab Telegram orqali yuborish (Telegram limitlarini hisobga olib navbat bilan).
- SMS kanal uchun interfeys (adapter) tayyorla, lekin provayder ulash ixtiyoriy: `[TO'LDIRILADI: SMS provayder, masalan Eskiz.uz, kerakmi?]`.

### 7. Xavfsizlik va sifat
- Barcha tokenlar faqat env o'zgaruvchilarda, kodda yoki repoda sir bo'lmasin. `.env.example` faylini yangila.
- Webhook'lar imzo/secret bilan tekshirilsin; ommaviy endpoint'larda rate limit; fayl yuklashda tur va hajm tekshiruvi; HTML kontent sanitizatsiya qilinsin (XSS).
- Mavjud CRM funksiyalari **buzilmasin**: mavjud testlarni ishlat, yangi qismlar uchun test yoz (lid yaratish, dublikat, rollar ruxsatlari, webhook'lar, sayt sahifalari render).
- Migratsiyalar faqat qo'shuvchi bo'lsin. Mavjud ma'lumotni o'chiradigan yoki o'zgartiradigan migratsiya kerak bo'lsa, avval menga ayt.
- Ishni alohida git branch'da qil, har bosqichdan keyin commit.

### 8. Railway
- Kerakli servislar va env o'zgaruvchilar ro'yxatini `docs/DEPLOY.md`'ga yoz (nima, qayerdan olinadi).
- Domenlar: `inventor.uz` → sayt, `crm.inventor.uz` → CRM (DNS sozlash qo'llanmasi bilan).
- Fayllar (rasmlar) uchun doimiy saqlash: Railway volume yoki S3-mos storage (CRM'da nima ishlatilsa).
- Health-check endpoint, xatolar logi.

### 9. Boshlang'ich ma'lumot (seed)
- **Ilova A**'dagi ma'lumotlardan seed skript yoz: 15 kurs, modullar, mavzular, mentorlar, kontaktlar. Mentorlarni CRM'dagi mavjud o'qituvchilar bilan ism bo'yicha moslashtir, topilmasa yangi yaratma, ro'yxatini menga ko'rsat.
- Yo'q ma'lumotlar (`[TO'LDIRILADI]`): narxlar, 4 kursning dasturi, rasmlar, fikrlar. Ular CRM'da bo'sh qolsin, kurs saytda **"Narxini bilish uchun ariza qoldiring"** ko'rinishida chiqsin, dasturi yo'q kurs esa qisqa tavsif + forma bilan chiqsin (404 emas). CRM'da "To'ldirilmagan maydonlar" ro'yxati (vidjet) bo'lsin.
- Email: hozirgi `inventor@gmail.com` saqlanadi, lekin SiteSettings'dan o'zgartirsa bo'ladi (`[TO'LDIRILADI: info@inventor.uz kabi domen pochta ochilsa]`).

### Ish tartibi va topshirish
Bosqichlar:
1. 0-bosqich: tahlil va reja (`docs/INTEGRATION_PLAN.md`) → mening tasdiqim.
2. Ma'lumotlar modeli + migratsiyalar + seed.
3. CRM'da "Sayt" bo'limi va rollar.
4. Ommaviy sayt (sahifalar, til, SEO, redirectlar, "Kirish").
5. Lidlar: sayt forma + Telegram bot.
6. Instagram DM, izohlar va kontent joylash.
7. Qayta aloqa, eslatmalar, so'rovnomalar, hisobotlar.
8. Testlar, Lighthouse tekshiruvi, `docs/DEPLOY.md`, Railway'ga chiqarish qo'llanmasi.

Har bosqich oxirida: nima qilinganini, qanday tekshirishni va keyingi bosqichni qisqa yoz. Biror narsa noaniq bo'lsa yoki CRM tuzilishi bu prompt bilan to'g'ri kelmasa, taxmin qilib katta o'zgarish qilma, savol ber.

**Qabul mezonlari:**
- CRM'da kurs narxini o'zgartirsam, saytda 1 daqiqa ichida yangilanadi.
- Saytdagi formadan, Telegram botdan va Instagram DM'dan yuborilgan ariza CRM'da lid bo'lib chiqadi, manbasi to'g'ri, bir telefon ikki marta lid bo'lmaydi.
- Operator CRM'dan Telegram va Instagram'ga javob yoza oladi.
- CRM'dan bitta post bir vaqtda saytga, Telegram kanalga va Instagram'ga chiqadi.
- Saytdagi "Kirish" har bir rolni o'z sahifasiga olib boradi.
- 15 ta kurs sahifasining hammasi ochiladi, eski URL'lar yangi sahifalarga 301 bilan o'tadi.
- Sayt 3 tilda ishlaydi, mobil Lighthouse ≥ 90.
- Mavjud CRM funksiyalari (o'quvchi, o'qituvchi, admin, rahbar, operator sahifalari) avvalgidek ishlaydi.

---

## Siz to'ldiradigan ma'lumotlar (BOSS uchun)
- [ ] Har bir kurs va modul narxi, to'lov variantlari (oylik, bo'lib to'lash), chegirmalar
- [ ] Back-End, Modellashtirish (AutoCAD, 3Ds MAX), Tarmoq administratori, Logistika USA kurslarining dasturi, soati, davomiyligi
- [ ] Dars jadvallari (qaysi kun, soat), format (oflayn/onlayn)
- [ ] Logotip, brend ranglari, o'quv xonalari suratlari, mentorlar rasmlari, sertifikat namunasi
- [ ] Bitiruvchilar fikrlari va ishga joylashganlar natijalari, raqamlar (nechta bitiruvchi va h.k.)
- [ ] Domen pochta (masalan info@inventor.uz) ochiladimi
- [ ] Operatorlar Telegram guruhi ID'si, Telegram kanal ID'si
- [ ] Instagram: Facebook sahifaga bog'langanmi, Meta developer ilovasi bormi
- [ ] SMS kerakmi (masalan Eskiz.uz)
- [ ] CRM qaysi domen/manzilda bo'lsin: `crm.inventor.uz` yoki `inventor.uz/crm`

---

## Ilova A. Kurslar ma'lumoti (seed uchun, inventor.uz'dan 2026-12-17 da yig'ilgan)


## Umumiy
- Nomi: INVENTOR — Innovation Center, "Zamonaviy Kasblar Markazi". Shior: "Kasbga yo'naltirilgan kurslar. INVENTOR ta'lim platformasi bilan o'zingizga qulay vaqtda, istalgan joyda, chegarasiz ta'lim oling!"
- Yuridik: © 2024 INVENTOR BROTHERS CORPORATION LLC
- Manzil: Qo'qon shahar, Istiqlol ko'chasi 1-tor, 2-uy
- Telefonlar: +998 97 595 95 03; +998 97 596 95 03; +998 90 292 95 64
- Email: inventor@gmail.com
- Ro'yxatdan o'tish / "Kirish": https://t.me/inventor_center
- Telegram kanal: https://t.me/inventorkokand; Instagram: https://www.instagram.com/inventor.kokand/
- Saytda narxlar ko'rsatilmagan. Kurslar soni: 15 (11 tasining sahifasi ishlaydi, 4 tasi 404).

## Mentorlar (bosh sahifadan)
- Usmanov Ahadjon — Moliyachi-Auditor, Treyder, Dasturchi, Marketolog, Biznes-Konsultant; 12 yil. Kurslari: Back-End, Trading, Moliya Audit, Moliyaviy texnologiyalar, Biznes tizimlashtirish, HR menejment, Tarmoq administratori, Logistika USA.
- Nabiyev Azamatjon — Front-End developer, SMM menejer; 4 yil. Kurslari: Grafik dizayn, SMM, Modellashtirish.
- Sharofiddinov Sodirjon — Mobilograf, Treyder; 3 yil. Kursi: Mobilografiya.
- Abdug'afforov Mahmudjon — Buxgalter, Marketolog, Menejer; 3 yil. Kursi: Full Stack Buxgalteriya.
- Qodirov Azizbek — Front-End developer; 2 yil.
- Madaminov Abdulhamid — Mentor; 1 yil.
- Kurs sahifalarida qo'shimcha: Saidov Mavlonxon (Front-End, Grafik dizayner, Redux-saga, Vue-JS, C++; 3 yil) — Front-End kursi; Mamatqulov Sirojiddin (Front-End developer; 2 yil) — Kompyuter savodxonligi.

## Qisqa jadval
| # | Kurs | Mentor | Soat | Davomiylik |
|---|---|---|---|---|
| 1 | Front-End | Saidov Mavlonxon | 48 | 8 hafta |
| 2 | Back-End | Usmanov Ahadjon | — | sahifa 404 |
| 3 | Kompyuter savodxonligi | Mamatqulov Sirojiddin | 48 | 8 hafta |
| 4 | Grafik dizayn | Nabiyev Azamatjon | 72 | 12 hafta |
| 5 | Mobilografiya | Sharofiddinov Sodirjon | 78 | 12 hafta |
| 6 | SMM Marketing | Nabiyev Azamatjon | 48 | 8 hafta |
| 7 | Trading (Halol investitsiya) | Usmanov Ahadjon | 36 | 9 hafta |
| 8 | Full Stack Buxgalteriya (5 modul) | Abdug'afforov Mahmudjon | 24×4 + 48 | 4×4 + 8 hafta |
| 9 | Moliya Audit (3 modul) | Usmanov Ahadjon | 48 + 24 + 48 | 8 + 4 + 8 hafta |
| 10 | Moliyaviy texnologiyalar | Usmanov Ahadjon | 68 | 12 hafta |
| 11 | Biznes tizimlashtirish | Usmanov Ahadjon | 72 | 12 hafta |
| 12 | HR menejment | Usmanov Ahadjon | 72 | 9 hafta |
| 13 | Modellashtirish (AutoCAD, 3Ds MAX) | Nabiyev Azamatjon | — | sahifa 404 |
| 14 | Tarmoq administratori | Usmanov Ahadjon | — | sahifa 404 |
| 15 | Logistika USA | Usmanov Ahadjon | — | sahifa 404 |

Barcha soatlar yarmi amaliy, yarmi nazariy (Mobilografiya bundan mustasno: 24 amaliy + 54 nazariy).

# Kurslar batafsil
## 1. Front-End Dasturlash (Web dasturlash Front-End) — /Front_azapro.html
- Mentor: Saidov Mavlonxon — Front-End developer, Grafik dizayner, Redux-saga, Vue-JS, C++; tajriba 3 yil
- Hajm: 48 soat (24 amaliy + 24 nazariy); davomiylik: 8 hafta; ro'yxatdan o'tish: t.me/inventor_center
- Mavzular: Web dasturlash haqida tushuncha (internet, brauzerlar, Front-End/Back-End, DOCTYPE, HTML atributlari); HTML (sarlavhalar, xatboshi, stillar, formatlash, izohlar, CSS kirish); CSS (havolalar, rasmlar, jadvallar, ro'yxatlar, ID, Class); CSS blok va formlar (block/inline, div/span, form, layout semantics); Media (head, audio/video, best practices, loyiha); CSS qo'shimcha (selectors, specificity); inheritance, combinators, !important; Box model, margin/padding, display, text-align/decoration; amaliy mashg'ulot; Position (static, relative, fixed, absolute, sticky, z-index, overflow); background, gradient, filterlar; formlarga stil; o'lchov birliklari (%, em, rem, vh, px); responsive (viewport, RWD, media queries, breakpoint); shriftlar; animatsiyalar (2D/3D transform, transitions, animations); Flexbox; CSS Grid; yakuniy loyiha — moslashuvchan (responsive) sayt yaratish.
## 2. Back-End Dasturlash — /Back_end.html
- Bosh sahifadagi mentor: Usmanov Ahadjon
- Kurs sahifasi saytda ochilmaydi (404 Not Found, 2026-12-17 holatiga). Batafsil dastur yo'q.

## 3. Kompyuter savodxonligi — /Savodxonlik_mahmudaka.html
- Mentor: Mamatqulov Sirojiddin — Front-End developer, tajriba 2 yil
- Hajm: 48 soat (24 amaliy + 24 nazariy); davomiylik: 8 hafta
- Mavzular: Kompyuter bilan ishlash (ichki tuzilishi, klaviatura/sichqoncha, papka, nusxa/ko'chirish, tezkor tugmalar); Word (shrift, abzas, jadval, rasm/figura/SmartArt, diagramma, kolontitul, dizayn/maket, rezyume tayyorlash); Excel (asosiy bo'limlar, stil/yacheyka, vstavka, havolalar, hisob-kitob; SUMM/SUMMESLI/SUMMESLIMN, SCHYOT/SCHYOTESLI/SCHYOTESLIMN, PROPIS/STROCHN/PROPNACH, VPR, ESLI/ESLIOSHIBKA formulalari); PowerPoint (prezentatsiya, animatsiyalar).
## 4. Grafik Dizayn — /Grafik_azapro.html
- Mentor: Nabiyev Azamatjon — Front-End developer, SMM menejer; tajriba 4 yil
- Hajm: 72 soat (36 amaliy + 36 nazariy); davomiylik: 12 hafta
- Mavzular: Grafik dizayn asoslari (rastr, vektor, fraktal grafika); Adobe Photoshop (yangi fayl, saqlash, ishchi panellar, asboblar, shakllar); ranglar (RGB, CMYK, LAB, Grayscale); matn va shriftlar; Brush tool, qatlamlar (layers); Mask va manipulyatsion dizayn; Pen tool (path, shape, qirqish); amaliy: banner yasash; Guides; solid color, gradient, tekstura; filtrlar (Smart filter, Camera RAW, Vanishing point, Blur, Distort, Noise, Pixelate, Sharpen, Stylize, High pass); Healing brush (retush); 3x4, 10x15 hujjat rasmlari va obyektivka; vizitka, flayer (broshura), banner/billboard standartlari; template va mockup; foydali saytlar; Corel Draw (vektor, import/export, chiziqlar, Shape tool, flayer/vizitka/banner loyihalash); seminar: dizayndan daromad topish (frilans saytlar, Telegram, ijtimoiy tarmoqlar, mijozga ishni ko'rsatish).
## 5. Mobilografiya — /mobilografiya.html
- Mentor: Sharofiddinov Sodirjon — Mobilograf, Treyder; tajriba 3 yil
- Hajm: 78 soat (saytda: 24 amaliy + 54 nazariy); davomiylik: 12 hafta
- Mavzular: Kirish (mobilografiya, kontent, kamera sozlamalari); tasvirga olish (qo'lda, kadrlar); bazaviy montaj (musiqa, taktlar, vizual kontent); trend montaj, Speed Ramp; gorizontal format, smartfon RIG va stabilizatorlar; rakurslar va planlar, Title/LUT/Alpha transitions; VN trendlari (maska, chromakey, slow motion — Time Cut, CapCut, VSCO; PNG o'tishlar, Magic Eraser); CapCut trendlari (klonlash, Motion Blur); yorug'lik (sxemalar, tabiiy yorug'lik, manual mode); Expert kontent va Instagram Reels, Storismaker (oblojka, dizayn); Fashion/Beauty, street fashion; Magazine kontent (Match Cut, Lightroom); Avtomobil kontenti (luxury, tijoriy rolik, trailer, speed video, avto obzor); buyumning tijoriy tasviri (makro, sun'iy/tabiiy yorug'lik, Lightroom); Food kontent; Inshootlar/binolar (eksteryer-interyer, live obzor, tijoriy vizual kontent, Lightroom ranglash).
## 6. SMM Marketing — /smm_azapro.html
- Mentor: Nabiyev Azamatjon — Front-End developer, SMM menejer; tajriba 4 yil
- Hajm: 48 soat (24 amaliy + 24 nazariy); davomiylik: 8 hafta
- 1-modul, SMM va marketingga kirish: SMM nima, marketing turlari, SMM menejer ish formatlari va jamoa, marketing jarayonlari va xatolari, film/kitoblar; daromad topish, mijoz bilan kelishuv; biznes modellar, SMM strategiyasi tuzish.
- 2-modul, tarmoqlar: ijtimoiy tarmoqlar va statistikasi, O'zbekistondagi aktual tarmoqlar, giveaway zarari; Telegram (guruh, kanal, so'rovnoma, foydali botlar, kanal rivojlantirish); konstruktor orqali bot (chat bot, menu bot, internet-market bot); Canva; Instagram (qadoqlash); Facebook va Meta sozlamalari.
- 3-modul, texnik darslar: cloud, Google Disk, Sheets, Forms; havolalar: Telegraph, Taplink, Onelink, Bitly.
- 4-modul, strategiya: tadqiqotlar, miqdor/sifat tahlili, auditoriya demografik va psixografik tahlili, amaliy tahlil.
- 5-modul, targeting: Instagram target (auditoriya, hudud), Facebook Ads, Google Ads.
## 7. Trading — Halol aksiyalarga investitsiya — /trading.html
- Mentor: Usmanov Ahadjon — Moliyachi-Auditor, Treyder, Dasturchi, Marketolog, Biznes-Konsultant; tajriba 12 yil
- Hajm: 36 soat (18 amaliy + 18 nazariy); davomiylik: 9 hafta
- Mavzular: aksiyalarga investitsiya (moliya bozori, aksiya bozori, atamalar, indekslar, fond bozori nazorati, ma'lumot saytlari); fundamental tahlil (makro, geosiyosiy, sanoat, moliyaviy hisobotlar, risk, raqobatchilar, boshqaruv sifati, ichki qiymat); aksiya halolligini tekshirish (AAOIFI Shariat standarti, taqiqlangan faoliyat/daromad/aktiv/majburiyat, harom qismdan voz kechish, zakot); broker (turlari, xizmat haqi, O'zbekistonda hisob ochish, Toshkent fond birjasi, Interactive Brokers, depozit, AQSh birjasida savdo); moliyaviy tahlil (vertikal/gorizontal, moliyaviy sog'lomlik, rentabellik, samaradorlik, o'sish, baholash ko'rsatkichlari); texnik tahlil (trend, talab-taklif, support/resistance, yapon shamlari, grafik shakllari, Fibonacci, Volume, EMA, RSI, MACD); risk boshqaruvi (riskka bardoshlik, diversifikatsiya, portfel tuzish); strategiyalar (Value — Classic, Uorren Baffett, Growth — Stable, Dividend — Dogs, Kings).
## 8. Full Stack Buxgalteriya — /Buxg_full.html
- Mentor: Abdug'afforov Mahmudjon — Buxgalter, Marketolog, Menejer; tajriba 3 yil
- 5 ta modul (sahifada tablar). Har biri alohida ro'yxatdan o'tish (t.me/inventor_center):
  - **Buxgalteriya Foundation** — 24 soat (12+12), 4 hafta: ichki hujjatlar (ariza, mehnat shartnomasi, buyruq, jadvallar); tashqi hujjatlar (rezyume, firma blankasi, aloqa xatlari, Telegramda hujjat almashish); hisob-kitob hujjatlari (formulalar, tabel, oylik hisoblash); my.gov.uz, elektron raqamli imzo (E-imzo).
  - **Buxgalteriya hisobi** — 24 soat (12+12), 4 hafta: buxgalteriya hisobi asoslari; balans; hisobvaraqlar rejasi, ikkiyoqlama yozuv (provodka), "balansdan balansgacha" sikl; moliyaviy natijalar hisoboti; kichik biznesda hisob yuritish; pul mablag'lari (kassa, hisob-kitob schyoti, hisobdor shaxslar); ish haqi va undan ushlanmalar; TMZ, materiallar, ishonchnoma, QQS va hisob-faktura; asosiy vositalar va amortizatsiya; nomoddiy aktivlar.
  - **Soliq hisobi** — 24 soat (12+12), 4 hafta: my.soliq.uz, stat.uz, fo.birdarcha.uz; elektron hisob-faktura, shartnoma, ishonchnoma, dalolatnoma; hisobotlar (daromad va ijtimoiy soliq, aylanma soliq, qat'iy belgilangan soliq, foyda solig'i, aylanma saldo, INPS, tuzatuvchi hisobotlar); soliq to'lash va qarzdorlik/penya tahlili; soliq imtiyozlari; soliq operatorlari (Didox, Soliqservis, Hujjat.uz, Faktura.uz, Exdocs), MXIK kodlari; yillik hisobotlar (balans, moliyaviy natija, statistika).
  - **1C 8.3 Dasturi** — 24 soat (12+12), 4 hafta: dastur interfeysi, buxgalter monitori; hisob siyosati, hisobvaraqlar rejasi, boshlang'ich qoldiqlar, operatsiyalar; standart hisobotlar; bank (to'lov topshiriqnomalari, valyuta); kassa orderlari; hisobdor shaxslar; kontragentlar; nomenklatura; tovar/xizmat xaridi va savdosi, tara; ombor (ko'chirish, inventarizatsiya, komplekt); ishlab chiqarish va tayyor mahsulot; asosiy vositalar va amortizatsiya; nomoddiy aktivlar; ish haqi va xodimlar; davr yopish.
  - **Glav Bux 2.0** — 48 soat (24+24), 8 hafta: qonunchilik va yangiliklar, yuridik shaxs shakllari (MChJ, XK, OK, QK, shirkat), ro'yxatdan o'tkazish/tugatish, QQS guvohnoma, litsenziya; buxgalterning top xatolari (kontragent tekshirish, imtiyozlar, ta'sischilar ulushi); kunlik/oylik/choraklik/yillik ish rejalari, tuzatuvchi ESF, dalolatnomalar, onlayn kassa; kassa va bank (MobileBank, BankKlient, korporativ karta); mehnat va ish haqi (Mehnat kodeksi); kameral soliq tekshiruvlari, barqarorlik reytingi; asosiy vositalar va inventarizatsiya; ombor va TMZ; balans va foyda solig'i hisoboti, sinov balansi; shaxsiy va kasbiy ko'nikmalar, auditga tayyorlanish.
## 9. Moliya Audit — /moliya_audit.html
- Mentor: Usmanov Ahadjon (12 yil)
- 3 ta modul (tablar):
  - **Moliyaviy hisob** — 48 soat (24+24), 8 hafta: moliyaviy hisobotlar, balans, daromadlar hisoboti; doimiy/vaqtinchalik hisobvaraqlar, transformatsiya jadvali; pul mablag'lari va qisqa muddatli investitsiyalar; shubhali debitorlik qarzlari; TMZ tannarxini baholash; asosiy vositalar (amortizatsiya usullari, qayta baholash, chiqib ketish); nomoddiy aktivlar; diskontlangan pul oqimlari, annuitetlar; ijara hisobi; moliyaviy vositalar va qimmatli qog'ozlar; majburiyatlar va obligatsiyalar; qarz xarajatlari va kapitallashtirish; xususiy kapital, aksiya va dividendlar; foyda solig'i farqlari, pul harakati hisoboti; valyuta kursi farqlari.
  - **Moliyaviy tahlil** — 24 soat (12+12), 4 hafta: vertikal/gorizontal tahlil; moliyaviy sog'lomlik (ishchi kapital, likvidlilik, leveraj, qoplash, debitorlik); rentabellik; samaradorlik (aktiv, kapital, investitsiya kapitali); o'sish (daromad, foyda, EPS, sof pul oqimi); pul oqimlari (operatsion, investitsion, moliyaviy).
  - **Boshqaruv hisobi** — 48 soat (24+24), 8 hafta: boshqaruv hisobi mohiyati; xarajatlarni tasniflash va baholash (doimiy/o'zgaruvchan); materiallar va mehnat xarajatlari; ustama xarajatlar; buyurtma va jarayon bo'yicha kalkulyatsiya; kompleks ishlab chiqarish; direct costing va absorption costing; CVP tahlili, zararsizlik nuqtasi, operatsion dastak; rejalashtirish va byudjetlashtirish; standard costing va og'ishlar tahlili; narx belgilash; investitsiya qarorlari.
## 10. Moliyaviy Texnologiyalar (FinTech) — /moliyaviy_texnologiya.html
- Mentor: Usmanov Ahadjon (12 yil)
- Hajm: 68 soat (34 amaliy + 34 nazariy); davomiylik: 12 hafta
- Mavzular: FinTech — moliya va IT integratsiyasi, tarixi, tendensiyalar; banklar va FinTech hamkorligi; dasturlash asoslari (HTML, CSS, JavaScript; PHP, Python, Flutter); texnik vazifa (talablar, tuzilma, xavfsizlik); FinTech'da UX dizayn; identifikatsiya texnologiyalari (Touch ID, Trulioo); FinTech hublar (Fransiya, Niderlandiya, Lyuksemburg, Hindiston, Singapur), startaplar; biznes modellar (B2B, B2C, B2G, C2C); onlayn banklar, kichik biznes yechimlari; to'lov tizimlari (xalqaro o'tkazmalar, Apple Pay); blokcheyn va kriptovalyuta; raqamli valyutalar konvergensiyasi; kapital jalb qilish (venchur, farishta investorlar, onlayn kapital bozorlari); FinTech kelajagi (API iqtisodiyoti, BankTech, pulsiz kelajak).
## 11. Biznes Tizimlashtirish — /biznes_tizim.html
- Mentor: Usmanov Ahadjon (12 yil)
- Hajm: 72 soat (36 amaliy + 36 nazariy); davomiylik: 12 hafta
- Moliya tizimlashtirish: daromad/xarajat, kassa, moliyaviy operatsiyalar, ta'sischi sarfi, soliq, ish haqi, chegirmalar, balans, zararsizlik nuqtasi, sof foyda, tannarx, moliyaviy reja va tahlil.
- HR tizimlashtirish: qadriyat va missiya, lavozim yo'riqnomalari, mezonlar, checklistlar, ichki nizomlar, xodim portreti, suhbat mezonlari, baholash, maosh va imtiyozlar, KPI, rag'batlantirish, GANTT chart, SSP jadvali, vaqt jadvali, karyera xaritasi va greyd tizimi, lavozim oshirish, ishdan bo'shatish, xodimlar aylanmasi tahlili.
- CRM tizimlashtirish: mijoz bazasi va tahlili, teginish nuqtalari, segmentatsiya, SWOT, omnichannel support, mijoz jalb qilish strategiyasi, CRM dasturlari, API integratsiya, ERP, B2B/B2C, sodiqlik dasturi.
- Marketing tizimlashtirish: strategiya, maqsadli mijoz, raqobatchilar tahlili, kontent reja, media plan, trafik yaratish, reklama tahlili.
## 12. HR Menejment — /hr_menejment.html
- Mentor: Usmanov Ahadjon (12 yil)
- Hajm: 72 soat (36 amaliy + 36 nazariy); davomiylik: 9 hafta
- Mavzular: kompaniya missiyasi, oliy maqsad, strategiya, HR SMART maqsadlar, qadriyatlar (mashhur kompaniyalar misolida); HR rejalashtirish, ishchi kuchi, tashkiliy tuzilma, ichki nizom va nazorat; ishga olish (lavozim yo'riqnomasi, e'lon, manbalar, saralash, intervyu, ish taklifi, adaptatsiya/onboarding); maosh va imtiyozlar (KPI'ga bog'langan bonuslar, uzoq muddatli bonus, nomoddiy mukofot, greyding); KPI tizimi (turlari, xatolar, HR/moliya/marketing bo'limi KPI'lari); xodimlarni baholash (rezerv, ketish sabablari, exit-intervyu, HR metrikalar); o'qitish va rivojlantirish (treninglar, kompetensiya, o'rganish madaniyati); motivatsiya; mehnat qonunchiligi (shartnoma, rasmiylashtirish, bekor qilish asoslari, ta'tillar, chet el fuqarolarini yollash).
## 13. Modellashtirish (AutoCAD, 3Ds MAX) — /Model_azapro.html
- Bosh sahifadagi mentor: Nabiyev Azamatjon. Kurs sahifasi 404 (ochilmaydi).

## 14. Tarmoq Administratori — /tarmoq_admin.html
- Bosh sahifadagi mentor: Usmanov Ahadjon. Kurs sahifasi 404 (ochilmaydi).

## 15. Logistika USA — /Logistika.html
- Bosh sahifadagi mentor: Usmanov Ahadjon. Kurs sahifasi 404 (ochilmaydi).
