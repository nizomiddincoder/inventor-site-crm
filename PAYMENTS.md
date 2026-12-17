# To'lovlar: eslatmalar, qo'lda tasdiqlash, Payme/Click uchun tayyorgarlik

## Hozir nima ishlaydi

| Funksiya | Qayerda |
|---|---|
| To'lov eslatmalari: muddatdan 3 kun oldin, muddat kuni, kechikkanda har 3 kunda (ko'pi bilan 3 marta) | Telegram bot, har kuni soat `PAYMENT_REMINDER_TIME` (10:00) dan keyin |
| O'quvchi «💳 To'lov qildim» → summa → chek (rasm/PDF) | Telegram bot → **To'lov so'rovi** (kutilmoqda) |
| Admin/kassir chekni ko'rib **tasdiqlaydi** yoki **rad etadi** | CRM → To'lovlar → **To'lov so'rovlari** |
| Haftalik qarzdorlar ro'yxati (xulosa + to'liq CSV) | Telegram bot → adminlar, `DEBTORS_REPORT_WEEKDAY` (dushanba) `DEBTORS_REPORT_TIME` (09:00) |

- **To'lov muddati** = o'quvchi yozilishining (Enrollment) "tugash sanasi" (`endDate`) — CRM'da
  o'quvchi profili → kurs → tahrirlash. Sanasi yo'q yozilishlarga eslatma bormaydi (lekin haftalik ro'yxatda bor).
- Eslatma faqat **botga ulangan** o'quvchiga boradi. Muddat sanasi o'zgarsa — eslatmalar yangi sanadan qayta boshlanadi.
- **Tasdiqlanmaguncha** so'rov qarzga ta'sir qilmaydi. Tasdiqlanganda oddiy to'lov sifatida yoziladi
  (hisobotlar, qarzlar, dashboard — hammasi avvalgidek ishlaydi) va o'quvchiga Telegram'da xabar boradi.
  Rad etilsa — sabab bilan xabar boradi.
- Tasdiqlash huquqi: `payments.write` (markaz admini, menejer, kassir).

## Kod tuzilishi (API: `apps/api/src/modules/payments/`)

```
payment.service.ts         recordPaymentTx() — YAGONA joy, Payment yozadi va paidAmount'ni oshiradi
payments.routes.ts         POST /api/payments (qo'lda to'lov) → recordPayment()
payment-requests.routes.ts GET /api/payment-requests, /:id/receipt, POST /:id/confirm, /:id/reject
student-notify.ts          o'quvchiga Telegram xabari (tasdiq/rad)
providers/
  types.ts                 PaymentProvider interfeysi, ProviderPaymentEvent
  manual.ts                hozirgi yagona provayder (chek + qo'lda tasdiq)
  registry.ts              provayderlar ro'yxati + /api/payments/providers/<id> webhook'lari
  apply.ts                 applyProviderPayment() — avtomatik to'lov, idempotent
```
Bot: `apps/bot/src/payments/` (`schedule.ts`, `reminders.ts`, `debtors-report.ts`, `claim.ts`) va
`features/payments.ts`.

## Payme yoki Click'ni qo'shish (keyin)

1. **Shartnoma va kalitlar:** Payme Business / Click Merchant kabinetidan merchant ID, secret key
   (Click: `service_id`, `merchant_id`, `secret_key`). `.env` ga yozing, `config/env.ts` ga qo'shing.
2. **Provayder fayli:** `providers/payme.ts` (yoki `click.ts`), `PaymentProvider` ni amalga oshiradi:
   - `id: 'payme'`, `requiresManualConfirmation: false`;
   - `createCheckout()` — o'quvchi uchun to'lov havolasi (summa **tiyin**da: so'm × 100; buyurtma ID
     sifatida `enrollmentId` yoki alohida jadval);
   - `webhookRouter()` — provayder chaqiradigan endpointlar. Payme: JSON-RPC (`CheckPerformTransaction`,
     `CreateTransaction`, `PerformTransaction`, `CancelTransaction`, `CheckTransaction`) + Basic-auth tekshiruvi.
     Click: `prepare` / `complete` + `sign_string` MD5 tekshiruvi.
3. **Pul tushganda** (Payme `PerformTransaction`, Click `complete` muvaffaqiyatli) faqat:
   ```ts
   await applyProviderPayment({
     provider: 'payme', externalId: transactionId, organizationId, enrollmentId, studentId,
     amount: amountTiyin / 100, paidAt: new Date(), method: 'CARD',
   });
   ```
   U bir xil `externalId` ni ikki marta qo'llamaydi (provayder qayta-qayta chaqirsa ham), to'lovni yozadi,
   qarzni kamaytiradi va o'quvchiga xabar beradi.
4. **Ro'yxatga qo'shish:** `providers/registry.ts` → `PROVIDERS` ga `paymeProvider`. Webhook manzili
   avtomatik: `https://<domen>/api/payments/providers/payme/...` (JWT talab qilmaydi — imzoni provayder fayli tekshiradi).
5. **Botda tugma** (ixtiyoriy): eslatma xabariga «Payme orqali to'lash» — `createCheckout()` havolasi.
6. **Bekor qilish/qaytarish** (Payme `CancelTransaction` to'lovdan keyin): to'lovni CRM'dagi kabi
   soft-delete qilish va `paidAmount` ni qayta hisoblash (`payments.routes.ts` dagi DELETE mantig'i) —
   shu bosqichda qo'shiladi.

Payme/Click'ning sinov (sandbox) muhitida to'liq o'tkazmasdan production'ga chiqarmang.
