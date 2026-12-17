# Katta videolar uchun Local Bot API Server

## Avval: sizga kerakmi?

Telegram botlari uchun 3 xil cheklov bor:

| Amal | Oddiy (bulut) Bot API | Local Bot API Server |
|---|---|---|
| Telegram'da allaqachon bor faylni qayta yuborish (`file_id` orqali) | **cheklov yo'q** | cheklov yo'q |
| Serverdan **yangi** fayl yuklab yuborish (masalan, web platformadan) | **50 MB** | 2000 MB |
| Bot faylni **o'zi yuklab olishi** (o'z serverida saqlash, zaxira) | **20 MB** | cheklov yo'q |

**Hozirgi materiallar funksiyasi** mentor videoni **botga Telegram orqali** yuboradi (Telegram
ilovasi 2 GB gacha ruxsat beradi). Bot faqat `file_id` ni saqlaydi va o'quvchilarga shu orqali
yuboradi — shuning uchun **300 MB lik video ham Local server'siz ishlaydi**.

**Local Bot API Server kerak bo'ladi, agar:**
1. Videolarni **web platformadan** (brauzer orqali) yuklamoqchi bo'lsangiz — bot ularni serverdan
   Telegram'ga yuklashi kerak, bu esa 50 MB dan katta fayllar uchun faqat Local server bilan mumkin.
2. Videolarning **nusxasini o'z serveringizda** saqlamoqchi bo'lsangiz (zaxira, platformada ko'rsatish)
   — 20 MB dan kattasini faqat Local server yuklab oladi.
3. Kelajakda **boshqa botga** o'tish ehtimoli bo'lsa: `file_id` faqat shu bot uchun ishlaydi; yangi
   botda eski videolarni qayta yuklash uchun asl fayllar kerak bo'ladi (2-band).

**Tavsiya:** hozircha shart emas. Yuqoridagi 1–3 holatdan biri kerak bo'lganda o'rnating.
Kod tayyor: faqat sozlamalar o'zgaradi.

---

## O'rnatish (serverda, Docker bilan)

> Vaqt: ~15 daqiqa. **Muhim:** 4-qadamdan keyin bot 10 daqiqagacha oddiy Bot API'ga qayta
> qaytarilmaydi — avval zaxira oling va ishni kam yuklangan vaqtda qiling.

### 1. `api_id` va `api_hash` oling
1. https://my.telegram.org ga telefon raqamingiz bilan kiring.
2. **API development tools** → ilova yarating (nomi ixtiyoriy, masalan "Inventor bot server").
3. `api_id` (raqam) va `api_hash` (uzun qator) ni nusxalang. Ularni hech kimga bermang.

### 2. `.env` ga yozing
```bash
cd /opt/inventor/edu-crm
nano .env
```
```
TELEGRAM_API_ID=1234567
TELEGRAM_API_HASH=0123456789abcdef0123456789abcdef
```
(`BOT_API_ROOT` ni hozircha **bo'sh** qoldiring.)

### 3. Local serverni ishga tushiring
```bash
docker compose --profile local-bot-api up -d telegram-bot-api
docker compose logs --tail 20 telegram-bot-api
```
Servis faqat ichki Docker tarmog'ida ishlaydi (`http://telegram-bot-api:8081`), tashqariga ochilmaydi.

### 4. Botni bulut Bot API'dan chiqaring (bir martalik)
```bash
TOKEN=$(grep '^BOT_TOKEN=' .env | cut -d= -f2-)
curl -s "https://api.telegram.org/bot$TOKEN/logOut"
# javob: {"ok":true,"result":true}
```

### 5. Bot va API'ni local serverga ulang
`.env` da:
```
BOT_API_ROOT=http://telegram-bot-api:8081
```
so'ng:
```bash
docker compose --profile local-bot-api up -d
docker compose logs --tail 20 bot     # "Using Local Bot API Server at http://telegram-bot-api:8081"
```
Telegram'da botga `/start` yozib tekshiring. (API ham ManyChat xabarlarini shu manzil orqali yuboradi.)

### 6. Server qayta yonganda
`telegram-bot-api` servisida ham `restart: unless-stopped` bor. Faqat har doim `--profile local-bot-api`
bilan ishga tushiring (yoki `.env` ga `COMPOSE_PROFILES=local-bot-api` qo'shing — shunda oddiy
`docker compose up -d` ham uni ishga tushiradi).

### Zaxira
Local server yuklab olingan fayllarni `tg-bot-api` Docker volume'ida saqlaydi. Uni ham zaxiralang:
```bash
docker run --rm -v edu-crm_tg-bot-api:/data -v /opt/backups:/backup alpine tar czf /backup/tg-bot-api.tgz -C /data .
```

### Orqaga qaytish (bulut Bot API'ga)
```bash
curl -s "http://localhost:8081/bot$TOKEN/logOut"   # yoki konteyner ichidan
```
`.env` da `BOT_API_ROOT=` ni bo'shating, 10 daqiqa kuting, `docker compose up -d`.

---

## Muammolar

| Belgi | Yechim |
|---|---|
| Bot logida `Unauthorized` / `Logged out` | 4-qadam bajarilgan, lekin `BOT_API_ROOT` yozilmagan (yoki aksincha) |
| `telegram-bot-api` qayta-qayta o'chib-yonadi | `TELEGRAM_API_ID` / `TELEGRAM_API_HASH` noto'g'ri |
| `logOut` dan keyin bulutga qaytib bo'lmayapti | 10 daqiqa kuting — Telegram cheklovi |

Rasmiy hujjat: https://core.telegram.org/bots/api#using-a-local-bot-api-server ·
manba kod: https://github.com/tdlib/telegram-bot-api. Compose'dagi `aiogram/telegram-bot-api`
image — shu rasmiy kodning keng tarqalgan Docker yig'masi (uchinchi tomon); xohlasangiz rasmiy
kodni o'zingiz yig'ishingiz mumkin.
