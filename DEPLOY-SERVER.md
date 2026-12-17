# Serverga o'rnatish: CRM + Telegram bot (Docker)

Natijada serverda 4 ta konteyner ishlaydi: **PostgreSQL**, **API**, **Web (CRM sayti)** va
**Telegram bot**. Hammasi bitta bazada. Server o'chib-yonsa ham avtomatik qayta ishga tushadi.
Har kecha bazaning zaxira nusxasi olinadi.

Kerak bo'ladi: Ubuntu 22.04/24.04 server (kamida 2 GB RAM), unga SSH orqali kirish va Telegram.

---

## 0-qadam. Kompyuterda: kodni GitHub'ga yuborish

Serverga kodni GitHub orqali olib o'tamiz. Hozir ba'zi muhim fayllar (masalan, tarjimalar)
git'ga qo'shilmagan, ularsiz sayt yig'ilmaydi.

1. Git o'rnating (agar yo'q bo'lsa): https://git-scm.com/download/win yoki PowerShell'da
   `winget install --id Git.Git -e`
2. Loyiha papkasida:
   ```
   cd "C:\Users\LAPTOP\Documents\Inventor LLM"
   git status            # .env fayllar ro'yxatda CHIQMASLIGI kerak
   git add -A
   git commit -m "Telegram bot, docker-compose, backup"
   git push origin main
   ```
   `git status` da `.env` yoki `backups/` ko'rinsa — to'xtang, ular yuborilmasligi kerak.

## 1-qadam. Telegram'da bot yaratish

1. Telegram'da **@BotFather** → `/newbot` → nom va username bering.
2. Bergan **token**ni saqlab qo'ying (masalan `123456789:AA...`). Uni hech kimga bermang.

## 2-qadam. Serverni tayyorlash

```bash
ssh root@SERVER_IP
apt update && apt install -y git curl
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker          # Docker server yonganda o'zi ishga tushadi
ufw allow OpenSSH && ufw allow 3000/tcp && ufw --force enable
```

## 3-qadam. Kodni yuklab olish

```bash
git clone https://github.com/nizomiddincoder/Inventor-LLM-02.git /opt/inventor
cd /opt/inventor/edu-crm
```
(Repo yopiq bo'lsa, GitHub token yoki deploy key so'raladi.)

## 4-qadam. Sozlamalar (.env)

```bash
cp .env.example .env
chmod 600 .env
openssl rand -hex 24    # → POSTGRES_PASSWORD uchun
openssl rand -hex 48    # → JWT_SECRET uchun
nano .env
```
To'ldiring:
- `POSTGRES_PASSWORD` — yuqoridagi birinchi qiymat
- `JWT_SECRET` — ikkinchi qiymat
- `BOT_TOKEN` — BotFather bergan token
- `BOT_ORG_SLUG=my-education-center` (hozirgi markazingiz shu nom bilan saqlangan)
- `FRONTEND_URL=http://SERVER_IP:3000` (keyinroq domen bo'lsa — domen)
- `LEAD_WEBHOOK_SECRET` — ManyChat uchun (`openssl rand -hex 32`), batafsil [MANYCHAT.md](MANYCHAT.md)

## 5-qadam. Hozirgi ma'lumotlarni kompyuterdan serverga ko'chirish

**Kompyuterda** (PowerShell):
```
cd "C:\Users\LAPTOP\Documents\Inventor LLM\edu-crm"
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
scp backups\edu_crm_XXXX.dump root@SERVER_IP:/opt/inventor/edu-crm/
```
(`XXXX` — yaratilgan fayl nomi, skript ekranga chiqaradi.)

**Serverda:**
```bash
cd /opt/inventor/edu-crm
docker compose up -d postgres
docker compose exec -T postgres pg_restore -U postgres -d edu_crm --no-owner < edu_crm_XXXX.dump
rm edu_crm_XXXX.dump
```

## 6-qadam. Hammasini ishga tushirish

```bash
docker compose up -d --build     # birinchi marta 5–10 daqiqa oladi
docker compose ps                # 4 ta xizmat: running
docker compose logs -f bot       # "Bot @... started" chiqishi kerak (Ctrl+C — chiqish)
```
API ishga tushganda bazaga bot uchun yangi jadvalni (`TelegramAccount`) o'zi qo'shadi.

Tekshirish:
- CRM: `http://SERVER_IP:3000`, eski login/parollar bilan kiring.
- Bot: Telegram'da botni oching → `/start` → **📱 Telefon raqamni yuborish**.

> ⚠️ Shundan keyin kompyuterdagi eski nusxani o'chiring (`edu-crm\stop-dev.bat`, avtoyuklashni
> olib tashlang). Aks holda xodimlar ikki xil bazada ishlab qoladi.

## 6b-qadam. Domen va HTTPS (ManyChat uchun shart)

1. Domen provayderingizda `crm` subdomeni uchun **A-yozuv** qo'shing → `SERVER_IP`.
2. Serverda Caddy o'rnating (HTTPS sertifikatni o'zi oladi va yangilab turadi):
   ```bash
   apt install -y caddy
   echo 'crm.inventor.uz {
     reverse_proxy localhost:3000
   }' > /etc/caddy/Caddyfile
   systemctl reload caddy
   ufw allow 80/tcp && ufw allow 443/tcp && ufw delete allow 3000/tcp
   ```
3. `.env` da: `FRONTEND_URL=https://crm.inventor.uz`, `COOKIE_SECURE=true`, so'ng
   `docker compose up -d`.
4. Brauzerda `https://crm.inventor.uz/health` → `{"status":"ok"}`.

ManyChat sozlamalari — [MANYCHAT.md](MANYCHAT.md).

## 7-qadam. Server qayta yonganda avtomatik ishga tushish

Hamma narsa allaqachon sozlangan: Docker server yonganda ishga tushadi (`systemctl enable docker`),
konteynerlarda esa `restart: unless-stopped` bor. Tekshirib ko'rish:
```bash
reboot
# 1–2 daqiqadan keyin qayta kiring:
cd /opt/inventor/edu-crm && docker compose ps
```

## 8-qadam. Kunlik zaxira nusxa (backup)

```bash
cd /opt/inventor/edu-crm
chmod +x scripts/backup-db.sh
./scripts/backup-db.sh             # sinov: "backup OK" chiqishi kerak
crontab -e
```
Oxiriga qo'shing (har kuni soat 02:30 da, 14 kunlik nusxalar saqlanadi):
```
30 2 * * * /opt/inventor/edu-crm/scripts/backup-db.sh >> /opt/inventor/edu-crm/backups/backup.log 2>&1
```
Nusxalar: `/opt/inventor/edu-crm/backups/`. **Tavsiya:** ularni haftada bir marta boshqa joyga
ham ko'chiring (kompyuterga `scp`, Google Drive va h.k.). Server butunlay buzilsa, faqat
o'sha nusxa qutqaradi.

Bazani nusxadan tiklash (joriy ma'lumotlar o'chadi!):
```bash
docker compose exec -T postgres pg_restore -U postgres -d edu_crm --clean --if-exists --no-owner < backups/edu_crm_XXXX.dump
```

## Yangilash (kod o'zgarganda)

```bash
cd /opt/inventor/edu-crm
git pull
docker compose up -d --build
```

---

## Bot qanday ishlaydi

Foydalanuvchi telefon raqamini yuboradi. Bot uni CRM'dagi raqamlar bilan solishtiradi
(oxirgi 9 raqam bo'yicha) va rolni tanlaydi:

| Kim | Qayerdan topiladi | Menyu |
|---|---|---|
| **Admin** | Sozlamalar → Foydalanuvchilar (rol: Markaz admini yoki Menejer), **telefoni kiritilgan bo'lishi shart** | Bugungi hisobot, Yangi lidlar, Qarzdorlar |
| **Mentor** | O'qituvchilar bo'limidagi telefon | Bugungi darslar, Haftalik jadval, Guruhlarim |
| **O'quvchi** | O'quvchilar bo'limidagi telefon (faol yoki muzlatilgan) | Dars jadvalim, To'lovlarim, Davomatim |
| **Lid** | Topilmasa — CRM'da avtomatik yangi lid ochiladi (manba: Telegram) | Kurslar, Kursga yozilish, Aloqa |

- Rol har bir xabarda qayta tekshiriladi: lid o'quvchiga aylansa, menyu o'zi o'zgaradi.
- Bot faqat foydalanuvchining **o'z** raqamini qabul qiladi (boshqa birovning kontaktini yuborib bo'lmaydi).
- Ota-onalar raqami hozircha hisobga olinmaydi (keyingi bosqich).
- Admin/mentor sifatida kirish uchun CRM'da shu odamning telefoni Telegram'dagi raqami bilan bir xil bo'lishi kerak.

### O'quvchi va mentor

- **Ulanish:** o'quvchi/mentor botda `/start` → ism → «📱 Kontaktni ulashish». Telefoni CRM'dagi
  o'quvchi (yoki o'qituvchi) profilidagi raqam bilan bir xil bo'lsa — bot o'sha profilga ulanadi
  va "Platformadagi profilingizga ulandingiz: …" deb guruhlarini ko'rsatadi.
- **Dars eslatmalari** (dars jadvali bo'yicha, avtomatik): dars kuni ertalab soat **08:00** da va
  darsdan **1 soat oldin** — o'quvchilarga va mentorga. Bekor qilingan darslarga yuborilmaydi.
  Vaqtlar `.env` da: `REMINDER_MORNING_TIME`, `REMINDER_BEFORE_MINUTES`.
- **Davomat (mentor):** «📝 Davomat» → bugungi dars → har o'quvchi uchun ✅ keldi / ❌ kelmadi,
  «✅ Qolganlar keldi», so'ng «💾 Yakunlash». Natija darhol CRM'ning **Davomat** bo'limida,
  o'quvchi profilida va hisobotlarda ko'rinadi.
- **Davomat (QR):** mentor ro'yxat ostidagi «📷 QR kod» ni bosadi → bot QR rasm yuboradi (15 daqiqa
  amal qiladi, har bosishda yangi). Mentor uni ekranda ko'rsatadi, o'quvchilar telefon kamerasi bilan
  skanerlaydi → Telegram'da bot ochiladi → davomat o'zi "keldi" bo'ladi. CRM'da ism ostida
  "QR orqali" yozuvi chiqadi. Faqat shu guruh o'quvchisi va faqat dars kuni ishlaydi.
  ⚠️ QR rasmni suratga olib darsda yo'q do'stiga yuborish mumkin (15 daqiqa ichida) — shubhali
  holatda mentor ro'yxatda ❌ ni bosib tuzatadi.

### Pulli kanal

Kanalga kirish faqat join request orqali, bot faol obunachilarni tasdiqlaydi, muddati tugaganlarni
chiqaradi va har kuni hisobot yuboradi. To'lov saytda. Sozlash va sayt uchun API — [PAID-CHANNEL.md](PAID-CHANNEL.md).
`.env`: `PAID_CHANNEL_WEBHOOK_SECRET`, `BOT_USERNAME`, `PAID_CHANNEL_SITE_URL`.

### To'lovlar

- **Eslatmalar** (avtomatik, soat 10:00 dan): muddatdan 3 kun oldin, muddat kuni, kechikkanda har
  3 kunda (ko'pi bilan 3 marta). Muddat = o'quvchi yozilishining tugash sanasi (CRM → o'quvchi → kurs).
- **O'quvchi** botda «💳 To'lov qildim» → summa → chek rasmi/PDF → admin/kassirga xabar boradi.
- **Tasdiqlash:** CRM → **To'lovlar** → «To'lov so'rovlari» (qizil raqam — kutayotganlar soni) →
  «Ko'rish» (chek) → «Tasdiqlash» (summani tuzatish mumkin) yoki «Rad etish» (sabab bilan).
  Tasdiqlangach qarz kamayadi, o'quvchiga Telegram'da xabar boradi.
- **Har dushanba 09:00** adminlarga qarzdorlar ro'yxati (xulosa + to'liq CSV fayl).
- Payme/Click keyin qo'shiladi — tayyorlov va qadamlar: [PAYMENTS.md](PAYMENTS.md).

### Dars materiallari va testlar

**Mentor yoki admin** (botda «📚 Materiallar»):
1. Guruh → dars → **«➕ Material qo'shish»** → video, fayl (PDF, prezentatsiya…) yoki matn yuboring
   (bir nechtasini ketma-ket) → «✅ Tayyor».
2. **«📝 Test»** → savollarni yozing (bir xabarda bir nechta, bo'sh qator bilan ajrating):
   ```
   1. Python'da ro'yxat qaysi qavsda yoziladi?
   A) ()
   B) [] *
   C) {}
   ```
   To'g'ri javob oxiriga `*`. 5–10 ta savol, 2–6 variant → «✅ Tayyor».
3. **«📤 O'quvchilarga yuborish»** — guruhning botga ulangan o'quvchilariga materiallar va test
   tugmasi boradi. Hammasi **protect_content** bilan: uzatib (forward) bo'lmaydi, saqlab/yuklab
   olinmaydi (Telegram'ning o'zi cheklaydi; ekranni boshqa telefon bilan suratga olishning oldini olib bo'lmaydi).
4. Test **48 soat** ochiq (`QUIZ_DEADLINE_HOURS`), o'tish bali **60%** (`QUIZ_PASS_PERCENT`).
   Muddat tugagach mentorga **o'tmaganlar va topshirmaganlar ro'yxati** keladi (mentor botga
   ulanmagan bo'lsa — adminga). «📊 Natijalar» — istalgan payt joriy holat.

**O'quvchi:** xabardagi «▶️ Testni boshlash» → savollar birma-bir, har biriga bir marta javob →
oxirida ball. «📚 Materiallar» tugmasi — oxirgi 30 kun materiallarini qayta ochish.

**Platformada:** chap menyuda **«Testlar»** — har bir test bo'yicha o'tdi/o'tmadi/topshirmadi,
o'rtacha ball, har bir o'quvchi natijasi va har bir savolga to'g'ri javob foizi. O'qituvchi faqat
o'z guruhlarini ko'radi.

**Katta videolar:** botga Telegram orqali yuborilgan video (2 GB gacha) qo'shimcha sozlamasiz
ishlaydi. Web'dan yuklash yoki videolarni o'z serverda saqlash kerak bo'lsa — [LOCAL-BOT-API.md](LOCAL-BOT-API.md).

### E'lonlar (admin)

1. **«📣 E'lon yuborish»** → matn, rasm yoki video yuboring (izoh bilan bo'lishi mumkin; qalin,
   kursiv, havolalar saqlanadi).
2. Bot **oldindan ko'rinishni** ko'rsatadi — o'quvchilar aynan shuni oladi.
3. **Auditoriya** (bir nechtasini tanlash mumkin): ☑️ Barcha o'quvchilar · ☑️ guruhlar · ☑️ kanallar.
   Bir odam ikki marta olmaydi.
4. **«🚀 Yuborish»** yoki **«🕒 Rejalashtirish»** (1 soatdan keyin / ertaga 09:00 / o'zingiz yozgan
   vaqt, masalan `18:30` yoki `15.10 18:30`, 30 kungacha).
5. Yuborish navbat bilan, **sekundiga 25 tadan oshmaydi**. Tugagach adminga statistika keladi:
   jami, yetkazildi, xato (botni bloklagan, chat topilmadi, boshqa).
   **«📋 E'lonlar»** — oxirgi 10 ta e'lon holati; rejalashtirilgan yoki yuborilayotganini bekor qilish.

- **Kanal/guruh qo'shish:** botni kanalga **admin** qilib qo'shing ("Xabar yuborish" huquqi bilan),
  guruhga — oddiy a'zo yetarli. Buni CRM admini (botga ulangan) qilishi shart — shunda kanal avtomatik
  ro'yxatga tushadi va admin "✅ … qo'shildi" xabarini oladi. Boshqa odam qo'shsa — e'tiborga olinmaydi.
- E'lon faqat **botga ulangan** o'quvchilarga boradi (Telegram qoidasi: bot birinchi bo'lib yoza olmaydi).
- Bot qayta ishga tushsa, yarim yo'lda qolgan yuborish qolgan joyidan davom etadi.

### ⚠️ Bir martalik: eski darslar sanasini tuzatish

Avval avtomatik yaratilgan darslar bazada **1 kun oldin** saqlangan edi (kod tuzatildi). Yangi
versiyani o'rnatgandan keyin **bir marta**:
```bash
./scripts/backup-db.sh                                        # avval zaxira!
docker compose exec api npx tsx prisma/fix-lesson-dates.ts           # nima o'zgarishini ko'rsatadi
docker compose exec api npx tsx prisma/fix-lesson-dates.ts --apply   # tuzatadi
```
Kompyuterdagi (Windows) bazada: `cd edu-crm\apps\api` → `npx tsx prisma/fix-lesson-dates.ts`
(hozir 12 ta dars topadi), so'ng `--apply`. Faqat **yangi kod** ishga tushirilgan bo'lsa qiling.

### Yangi mijoz (lid) yo'li

1. `/start` → bot ismini so'raydi (Telegram'dagi ismini bitta tugma bilan tanlash mumkin).
2. **📱 Kontaktni ulashish** tugmasi → telefon. Shu zahoti CRM'ga lid tushadi
   (manba: Telegram). Shu raqamli lid bor bo'lsa — yangisi ochilmaydi, mavjudi yangilanadi.
3. Kurs tanlash (yoki «Hali aniq emas — maslahat kerak») → sotuv menejeriga Telegram xabar.

### Reklama havolalari (qaysi reklama ishlayotganini bilish uchun)

Har bir reklama uchun alohida havola bering:
```
https://t.me/BOT_USERNAME?start=reklama1
https://t.me/BOT_USERNAME?start=instagram_story_oktabr
```
`start=` dan keyingi so'z lidning **Manba / kampaniya** maydoniga yoziladi (CRM'da lid
tarixida va Telegram xabarlarda ko'rinadi). Faqat lotin harflari, raqamlar, `_` va `-`, 64 belgigacha.

### 15 daqiqalik nazorat

Bot yoki ManyChat orqali kelgan lidga xodim **15 daqiqa** ichida javob bermasa (CRM'da
qo'ng'iroq/izoh yozmasa, holatini o'zgartirmasa yoki lidni tahrirlamasa), markaz adminiga
Telegram'da ogohlantirish va CRM bildirishnomasi boradi (har bir murojaat uchun bir marta).
- Muddat: `.env` → `LEAD_SLA_MINUTES=15`
- Kechasi bezovta qilmasligi uchun: `LEAD_SLA_WORK_HOURS=09:00-21:00` — tunda kelgan lid
  bo'yicha ogohlantirish ertalab 09:00 da keladi.
- Admin ogohlantirishni olishi uchun botga kirib, telefonini yuborgan bo'lishi kerak.

## Muammolar

| Belgi | Yechim |
|---|---|
| `Set BOT_TOKEN in .env` | `.env` to'ldirilmagan — 4-qadam |
| Bot javob bermaydi | `docker compose logs bot` — token xato yoki `BOT_ORG_SLUG` noto'g'ri |
| Admin "Mehmon" bo'lib kirdi | CRM → Sozlamalar → Foydalanuvchilar'da telefonini kiriting, botda **🔄 Menyuni yangilash** |
| Bir xil token bilan ikki joyda bot ishlasa — `409 Conflict` | Botni faqat bitta joyda ishga tushiring |
