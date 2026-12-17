# Pulli Telegram kanal

To'lov **saytda** bo'ladi. Sayt to'lovdan keyin CRM'ga xabar beradi, bot esa kanalga kirishni boshqaradi:

```
Sayt (to'lov) ──POST /api/channel-subscriptions──► CRM (obuna muddati)
                                                    │
Foydalanuvchi ──join request──► Kanal ──► Bot: obuna faolmi? → tasdiqlash / rad etish
                                          Bot: 3 kun va 1 kun oldin ogohlantirish
                                          Bot: muddat tugadi → chiqarish (ban + unban)
                                          Bot: har kuni tekshiruv → adminga hisobot
```

## 1. Kanalni sozlash (bir marta)

1. Kanal **yopiq (private)** bo'lsin — ochiq kanalga (@username) har kim so'rovsiz kiradi.
2. Botni kanalga **admin** qiling, huquqlar: **«Foydalanuvchilarni qo'shish»** (join request'larni tasdiqlash)
   va **«Foydalanuvchilarni bloklash»** (muddati tugaganlarni chiqarish). Buni botga ulangan CRM admini qilsin.
3. Botda: **«💎 Pulli kanallar» → «➕ Kanalni pulli qilish»** → kanalni tanlang. Bot:
   - huquqlarini tekshiradi;
   - **faqat so'rov orqali** ishlaydigan havola yaratadi (`creates_join_request`);
   - kanal **ID** sini beradi (saytga kerak).
4. Kanal sozlamalarida **boshqa barcha taklif havolalarini bekor qiling** (bot ularni ko'ra olmaydi).
   «🔒 Asosiy havolani yangilash» tugmasi kanalning asosiy havolasini almashtiradi.

## 2. Sayt dasturchisi uchun

To'lov muvaffaqiyatli bo'lgach (serverdan, brauzerdan EMAS):

```http
POST https://crm.inventor.uz/api/channel-subscriptions
X-Webhook-Secret: <PAID_CHANNEL_WEBHOOK_SECRET>
Content-Type: application/json

{
  "channel_id": "clx…",              // botdagi kanal ID (yoki Telegram chat id "-100…")
  "external_id": "order-12345",      // saytdagi to'lov ID — bir xil ID ikki marta hisoblanmaydi
  "days": 30,                        // YOKI "expires_at": "2026-11-14T00:00:00Z"
  "phone": "+998901234567",          // telefon va/yoki
  "telegram_user_id": "123456789",   // (Telegram Login Widget bo'lsa)
  "full_name": "Ali Valiyev",
  "amount": 99000
}
```

Javob (`201` yangi, `200` takror):
```json
{ "success": true, "data": {
    "subscriptionId": "…", "expiresAt": "2026-11-13T10:00:00.000Z", "duplicate": false,
    "linked": false,
    "claimUrl": "https://t.me/InventorBot?start=cs_x7k2…",
    "joinUrl": "https://t.me/+AbCdEf…" } }
```

- **Uzaytirish:** shu odam (Telegram ID yoki telefon bo'yicha) uchun yangi to'lov muddatni **joriy tugash
  sanasidan** davom ettiradi (muddat o'tib ketgan bo'lsa — bugundan).
- **Foydalanuvchiga ko'rsating:** `linked: false` bo'lsa — **`claimUrl`** tugmasi ("Telegram'ga ulash").
  U botni ochadi, obunani Telegram akkauntiga ulaydi va kanalga kirish tugmasini beradi.
  Yoki foydalanuvchi botga avval telefon raqamini ulashgan bo'lsa (o'sha raqam saytda ham bo'lsa),
  bot uni so'rov paytida o'zi topadi.
- **Xatolar:** `401` — kalit noto'g'ri, `404` — kanal topilmadi, `422` — maydonlar noto'g'ri
  (`days` yoki `expires_at` dan aynan bittasi, `phone` yoki `telegram_user_id` majburiy), `503` — serverda kalit yo'q.
- Qayta urinish xavfsiz: tarmoq uzilsa, xuddi shu `external_id` bilan qayta yuboring.

## 3. Bot nima qiladi

| Hodisa | Natija |
|---|---|
| Join request, obuna faol | ✅ tasdiqlanadi, "X gacha" xabari |
| Join request, obuna yo'q / tugagan | ❌ rad etiladi, sabab va sayt havolasi bilan xabar |
| Tugashiga 3 kun / 1 kun qoldi | ⏳ ogohlantirish (09:00–21:00 oralig'ida, `PAID_CHANNEL_NOTIFY_HOURS`) |
| Muddat tugadi | kanaldan chiqariladi (**ban + unban** — keyin to'lab qayta kira oladi), xabar boradi. Kanal adminlari hech qachon chiqarilmaydi |
| Har kuni 08:00 (`PAID_CHANNEL_AUDIT_TIME`) | adminlarga hisobot: kanalda nechta odam, faol obunachilar, **obunasiz turganlar ro'yxati** + «🚫 Chiqarish» tugmasi |

## ⚠️ Telegram cheklovi: bot kanal a'zolari ro'yxatini ko'ra olmaydi

Bot faqat **o'zi ko'rgan** a'zolarni biladi: join request orqali kirganlar va bot admin bo'lgandan keyin
kirgan/chiqqanlar. Shuning uchun:
- Bot qo'shilishidan **oldin** kanalda bo'lganlar hisobotda **«noma'lum a'zolar»** soni sifatida chiqadi
  (kanaldagi jami − adminlar − bot bilganlar). Ularni bir marta qo'lda tozalang yoki yangi kanal oching.
- Eski taklif havolalari bekor qilinmasa, odamlar so'rovsiz kirishi mumkin — bot ularni kirgan zahoti
  ko'radi va kunlik hisobotda «obunasiz» deb ko'rsatadi.
