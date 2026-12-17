# ManyChat → CRM: Instagram lidlarini avtomatik qabul qilish

Instagram'da odam ManyChat suhbatida telefonini qoldirsa, u avtomatik ravishda CRM'ning
**Lidlar** bo'limiga tushadi va sotuv menejeriga Telegram orqali xabar boradi.

---

## 1. Oldindan kerak bo'ladigan narsalar

1. **CRM internetda, HTTPS bilan ochilishi kerak** (masalan `https://crm.inventor.uz`).
   ManyChat kompyuteringizdagi `localhost` ga ulana olmaydi. Qanday qilish —
   [DEPLOY-SERVER.md](DEPLOY-SERVER.md), 6b-qadam.
2. **Maxfiy kalit.** Serverda bir marta yarating:
   ```bash
   openssl rand -hex 32
   ```
   Chiqqan uzun qatorni `edu-crm/.env` faylidagi `LEAD_WEBHOOK_SECRET=` ga yozing va
   `docker compose up -d` qiling. Bu kalit — "parol": uni faqat ManyChat'ga kiritasiz,
   boshqa hech kimga bermang.
3. **Telegram xabarlari uchun:** sotuv menejeri Telegram botga kirib, telefon raqamini yuborgan
   bo'lishi kerak. Uning raqami CRM'da (Sozlamalar → Foydalanuvchilar) kiritilgan va roli
   **Menejer** bo'lishi kerak. Menejer topilmasa, xabar markaz adminiga boradi. Xohlasangiz,
   `.env` dagi `TELEGRAM_LEADS_CHAT_ID` ga sotuv guruhingiz ID'sini yozing — xabar o'sha guruhga
   ham tushadi (botni guruhga qo'shish kerak).

## 2. ManyChat'da telefonni so'rash

Flow (suhbat ssenariysi) ichida foydalanuvchidan telefon raqamini so'raydigan blok bo'lishi kerak:
**Send Message** blokida savol bering → **User Input** (Reply type: **Phone**) → javobni
ManyChat'ning tizim maydoniga **Phone** saqlang. Shunda `{{phone}}` o'zgaruvchisi to'ladi.

Kampaniya nomini yuborish uchun Flow'ga **Set Custom Field** qo'shib, `campaign` degan
maydonga reklama nomini yozing (masalan "Oktabr IELTS"). Bu ixtiyoriy.

## 3. External Request'ni sozlash (asosiy qism)

Flow'da telefon saqlangandan keyin:

1. **+ Add Action** → **External Request** ni tanlang.
2. **Request type:** `POST`
3. **Request URL:**
   ```
   https://crm.inventor.uz/api/leads
   ```
   (`crm.inventor.uz` o'rniga o'z domeningiz.)
4. **Headers** bo'limi → **Add Header**:

   | Key | Value |
   |---|---|
   | `X-Webhook-Secret` | 1-bo'limda yaratgan maxfiy kalit |
   | `Content-Type` | `application/json` |

5. **Body** bo'limi → turi **JSON** → quyidagini yozing. `{{...}}` qismlarini qo'lda
   yozmang — **Add Variable** tugmasi bilan tanlang:
   ```json
   {
     "first_name": "{{first_name}}",
     "last_name": "{{last_name}}",
     "phone": "{{phone}}",
     "source": "instagram",
     "campaign": "{{campaign}}",
     "instagram_username": "{{ig_username}}"
   }
   ```
   - `first_name`, `last_name` — Instagram profilidagi ism va familiya
   - `phone` — **majburiy**. Har qanday ko'rinishda bo'lishi mumkin: `90 123 45 67`,
     `+998901234567`… CRM uni o'zi `+998XXXXXXXXX` ga keltiradi
   - `source` — `instagram` deb qoldiring
   - `campaign`, `instagram_username` — ixtiyoriy; bo'sh qolsa ham xato bo'lmaydi
6. **Test the Request** tugmasini bosing. Javob **201** (yangi lid) yoki **200** (bu raqamli lid
   allaqachon bor edi, yangilandi) bo'lsa — hammasi to'g'ri. CRM'da Lidlar bo'limini oching.
7. *(Ixtiyoriy)* **Response mapping:** `$.data.leadId` ni Custom Field'ga saqlab qo'ysangiz,
   keyinchalik qaysi CRM lidiga tegishli ekani bilinadi.
8. **Save** → Flow'ni **Publish** qiling.

## 4. Nima bo'ladi?

| Holat | Natija |
|---|---|
| Yangi raqam | CRM'da yangi lid (manba: Instagram, holat: Yangi) + CRM bildirishnomasi + menejerga Telegram xabar |
| Bu raqam bilan lid allaqachon bor | Yangi lid **ochilmaydi**. Mavjud lidga "qayta murojaat" izohi va yangi kampaniya yoziladi. Ism, menejer va holat o'zgarmaydi |
| Avval "Yo'qotilgan" bo'lgan lid qaytdi | Holati yana **Yangi** bo'ladi |
| Telefon noto'g'ri (masalan 5 ta raqam) | Lid yaratilmaydi, ManyChat'ga **422** xatosi qaytadi |
| Kalit noto'g'ri | **401**, hech narsa yozilmaydi |

## 5. Xatolar

| ManyChat'dagi javob | Sabab va yechim |
|---|---|
| `401 Invalid webhook secret` | Header'dagi kalit `.env` dagi `LEAD_WEBHOOK_SECRET` bilan bir xil emas (bo'sh joy qolmaganini tekshiring) |
| `401 Authentication required` | Header nomi xato yozilgan — aynan `X-Webhook-Secret` bo'lishi kerak |
| `422 Validation failed` (phone) | Raqam O'zbekiston raqami emas yoki `{{phone}}` bo'sh — telefonni so'raydigan blok External Request'dan **oldin** turganini tekshiring |
| `503 Lead webhook is not configured` | Serverda `LEAD_WEBHOOK_SECRET` yoki `BOT_ORG_SLUG` yozilmagan |
| Timeout / ulana olmadi | Domen yoki HTTPS ishlamayapti — brauzerda `https://domen/health` ni oching |
| Lid tushdi, lekin Telegram xabar kelmadi | Menejer botga raqamini yubormagan yoki CRM'da uning telefoni/roli to'g'ri emas. `docker compose logs api` da `Telegram sendMessage` qatorlarini qarang |
