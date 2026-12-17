# Xavfsizlik tuzatishlarini sinab ko'rish (2026-10-14)

Sayt: http://localhost:3000. Har bir qadamda **kutilgan natija** yozilgan.

> Muhim: JWT kaliti almashtirilgani uchun hamma bir marta qaytadan login qiladi — bu normal.

## 1. Login sahifasi
1. http://localhost:3000/login ni oching.
2. ✅ Sahifada demo admin email/paroli ko'rsatilgan blok **yo'q**.

## 2. Parol terishdan himoya
1. Mavjud bo'lmagan email (masalan `test@test.uz`) bilan 11 marta noto'g'ri parol kiriting.
2. ✅ 11-urinishda: «Too many failed login attempts. Try again in 15 minutes.»
3. Boshqa (to'g'ri) akkaunt bilan kirish ishlayveradi — bloklash faqat o'sha email uchun.

## 3. Admin o'zini bloklay olmaydi
1. Admin bilan kiring → Sozlamalar → Foydalanuvchilar.
2. O'zingizning akkauntingizni «Nofaol» qilishga urinib ko'ring.
3. ✅ Xato: «You cannot deactivate your own account».
4. Agar tashkilotda **bitta** faol admin qolgan bo'lsa, uni boshqa rolga o'tkazish yoki o'chirish ham
   ✅ rad etiladi: «The organization must keep at least one active admin».

## 4. Rasm yuklash (SVG taqiqlangan)
1. Sozlamalar → Tashkilot → logo yuklash.
2. `.svg` fayl tanlang → ✅ rad etiladi.
3. Oddiy `.png` / `.jpg` → ✅ yuklanadi.
4. Nomi `.png` qilib o'zgartirilgan matn fayl → ✅ «File content does not match its image type».

## 5. Mentor (o'qituvchi) cheklovlari
1. Sozlamalar → Foydalanuvchilar → yangi foydalanuvchi, rol **O'qituvchi** (sinov uchun).
2. Uni bitta guruhga mentor qilib biriktiring, boshqa guruhlarga biriktirmang.
3. Shu mentor bilan kiring:
   - ✅ Guruhlar ro'yxatida faqat o'z guruhi.
   - ✅ Boshqa guruh o'quvchisining profili ochilmaydi (URL'ni qo'lda yozsangiz ham — «Student not found»).
   - ✅ O'z o'quvchisi profilida **to'lovlar ro'yxati bo'sh**.
   - ✅ Yuqoridagi qidiruvda lidlar chiqmaydi.
4. Admin bilan shu mentorni (O'qituvchilar bo'limidan) o'chiring.
5. ✅ Mentor akkaunti endi kira olmaydi.
6. Sinovdan keyin sinov foydalanuvchisini o'chirib tashlang.

## 6. Kassir cheklovlari
1. Rol **Kassir** bo'lgan sinov foydalanuvchisi bilan kiring.
2. ✅ Dashboard'da «So'nggi lidlar» bo'sh.
3. ✅ Qidiruvda lidlar chiqmaydi.
4. ✅ Hisobotlar → Lidlar hisoboti ochilmaydi (ruxsat yo'q).
5. ✅ To'lovlar, qarzlar, boshqa hisobotlar odatdagidek ishlaydi.

## 7. To'lov va narx o'zgarishlari jurnalda
1. Biror to'lov summasini tahrirlang (yoki yozilishda chegirmani o'zgartiring).
2. Sozlamalar → Faoliyat jurnali.
3. ✅ Yozuvda **oldingi va yangi** summa ko'rinadi (`amountBefore` / `amountAfter`, `before` / `after`).

## 8. Obuna (tashkilot to'xtatilsa)
Faqat SUPER_ADMIN sinay oladi: tashkilot holatini `SUSPENDED` qiling → ✅ shu tashkilot xodimlari
login qila olmaydi («Organization subscription is suspended»). Keyin `ACTIVE` ga qaytaring.

## Avtomatik tekshiruv natijasi (2026-10-14)
Lokal ishlab turgan tizimda 20 ta tekshiruv o'tdi: tokensiz → 401; eski kalit bilan yasalgan token → 401;
login; dashboard, o'quvchilar, lidlar, guruhlar, to'lovlar, qarzlar, jadval, hisobotlar, to'lov so'rovlari,
testlar → 200; SVG va soxta PNG → 400; boshqa tashkilot kursi bilan lid → 404; o'zini bloklash → 400;
11-xato login → 429; login sahifasida demo parol yo'q.
