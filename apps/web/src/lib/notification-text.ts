/**
 * In-app notifications are stored in English by the API and the bot (and old rows
 * stay as they were written). In Uzbek and Russian mode they are translated here,
 * at display time, so both new and existing notifications read in that language.
 * Add a line here whenever a new notification text is introduced on the server.
 */

const TITLES: Record<string, string> = {
  'New lead': 'Yangi lid',
  'Course application': 'Kursga ariza',
  'New student': "Yangi oʻquvchi",
  'Payment received': "Toʻlov qabul qilindi",
  'New group': 'Yangi guruh',
  'Payment overdue': "Toʻlov muddati oʻtdi",
  'Payment due soon': "Toʻlov muddati yaqin",
  'Coin shop order': "Coin doʻkonidan buyurtma",
  'Course request (Telegram)': "Kursga ariza (Telegram)",
  'Quiz results': 'Test natijalari',
  'Payment to confirm': "Tasdiqlanishi kerak boʻlgan toʻlov",
  'Weekly debtors report': 'Haftalik qarzdorlar hisoboti',
  'Lead waiting for a response': 'Lid javob kutmoqda',
  'Welcome to EduCRM': 'Xush kelibsiz!',
};

const TITLES_RU: Record<string, string> = {
  'New lead': 'Новый лид',
  'Course application': 'Заявка на курс',
  'New student': 'Новый ученик',
  'Payment received': 'Оплата получена',
  'New group': 'Новая группа',
  'Payment overdue': 'Оплата просрочена',
  'Payment due soon': 'Скоро срок оплаты',
  'Coin shop order': 'Заказ в магазине монет',
  'Course request (Telegram)': 'Заявка на курс (Telegram)',
  'Quiz results': 'Результаты теста',
  'Payment to confirm': 'Оплата на подтверждение',
  'Weekly debtors report': 'Еженедельный отчёт по должникам',
  'Lead waiting for a response': 'Лид ждёт ответа',
  'Welcome to EduCRM': 'Добро пожаловать!',
};

/** [English pattern, Uzbek replacement] — `$1`, `$2` keep names and numbers. */
const MESSAGES: [RegExp, string][] = [
  [/^A new lead was added to the pipeline$/, "Lidlar roʻyxatiga yangi lid qoʻshildi"],
  [/^A student made a payment$/, "Oʻquvchi toʻlov qildi"],
  [/^Your demo workspace is ready\. .*$/, "Ish maydoningiz tayyor. Boshlash uchun bosh sahifani koʻrib chiqing."],
  [/^(.+) was added to the pipeline \(Telegram bot\)$/, "$1 lidlar roʻyxatiga qoʻshildi (Telegram bot)"],
  [/^(.+) applied for (.+)$/, '$1 «$2» kursiga ariza qoldirdi'],
  [/^(.+) was added to the pipeline$/, "$1 lidlar roʻyxatiga qoʻshildi"],
  [/^(.+) was enrolled$/, "$1 oʻqishga qabul qilindi"],
  [/^(.+) paid (.+?) so.m$/, "$1 $2 soʻm toʻladi"],
  [/^Group (.+) was created$/, '$1 guruhi yaratildi'],
  [/^(.+) has an outstanding debt \(past due date\)$/, "$1 qarzdor (toʻlov muddati oʻtgan)"],
  [/^(.+) has an outstanding debt \(due within 3 days\)$/, "$1 qarzdor (toʻlov muddatiga 3 kundan kam qoldi)"],
  [/^(.+) — needs advice$/, '$1 — maslahat kerak'],
  [/^(.+): (\d+) passed, (\d+) did not pass$/, "$1: $2 ta oʻtdi, $3 ta oʻtmadi"],
  [/^(.+) reported a payment of (.+) for (.+)$/, "$1 $3 uchun $2 toʻlov qilganini bildirdi"],
  [/^(\d+) enrollments in debt, total (.+)$/, "$1 ta qarzdor oʻqish, jami $2"],
  [/^(.+) has had no response for (\d+) min$/, "$1 $2 daqiqadan beri javob kutmoqda"],
];

/** [English pattern, Russian replacement]. */
const MESSAGES_RU: [RegExp, string][] = [
  [/^A new lead was added to the pipeline$/, 'В воронку добавлен новый лид'],
  [/^A student made a payment$/, 'Ученик внёс оплату'],
  [/^Your demo workspace is ready\. .*$/, 'Ваш кабинет готов. Для начала загляните на главную.'],
  [/^(.+) was added to the pipeline \(Telegram bot\)$/, '$1 добавлен в воронку (Telegram-бот)'],
  [/^(.+) applied for (.+)$/, '$1 оставил(а) заявку на курс «$2»'],
  [/^(.+) was added to the pipeline$/, '$1 добавлен в воронку'],
  [/^(.+) was enrolled$/, '$1 зачислен на обучение'],
  [/^(.+) paid (.+?) so.m$/, '$1 оплатил $2 сум'],
  [/^Group (.+) was created$/, 'Создана группа $1'],
  [/^(.+) has an outstanding debt \(past due date\)$/, '$1 — долг (срок оплаты прошёл)'],
  [/^(.+) has an outstanding debt \(due within 3 days\)$/, '$1 — долг (до срока оплаты меньше 3 дней)'],
  [/^(.+) — needs advice$/, '$1 — нужна консультация'],
  [/^(.+): (\d+) passed, (\d+) did not pass$/, '$1: сдали $2, не сдали $3'],
  [/^(.+) reported a payment of (.+) for (.+)$/, '$1 сообщил об оплате $2 за $3'],
  [/^(\d+) enrollments in debt, total (.+)$/, 'Записей с долгом: $1, всего $2'],
  [/^(.+) has had no response for (\d+) min$/, '$1 ждёт ответа уже $2 мин'],
];

export function notificationTitle(title: string, lang: string): string {
  if (lang === 'uz') return TITLES[title] ?? title;
  if (lang === 'ru') return TITLES_RU[title] ?? title;
  return title;
}

export function notificationMessage(message: string, lang: string): string {
  const table = lang === 'uz' ? MESSAGES : lang === 'ru' ? MESSAGES_RU : null;
  if (!table) return message;
  for (const [re, repl] of table) if (re.test(message)) return message.replace(re, repl);
  return message;
}
