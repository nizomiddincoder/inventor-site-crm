import { latinToCyrillic } from '@edu-crm/shared';

/**
 * Texts a visitor (lead) sees, in the three site languages. Staff, mentor and student
 * menus stay Uzbek (Latin) as before. uz-cyrl is generated from the Latin text.
 */
export type BotLang = 'uz-latn' | 'uz-cyrl' | 'ru';
export const BOT_LANGS: BotLang[] = ['uz-latn', 'uz-cyrl', 'ru'];

export function asLang(v: string | null | undefined): BotLang {
  return v === 'ru' || v === 'uz-cyrl' ? v : 'uz-latn';
}

const uz = {
  'lang.ask': "Tilni tanlang / Тилни танланг / Выберите язык:",
  'lang.saved': "Til: O'zbekcha (lotin)",
  'welcome.new': "Assalomu alaykum! <b>{org}</b> botiga xush kelibsiz.",
  'welcome.lead':
    "Assalomu alaykum, {name}! <b>{org}</b> botiga xush kelibsiz.\nKurslar bilan tanishing, ariza qoldiring yoki savolingizni yozing — menejerimiz javob beradi.",
  'ask.name': 'Ismingizni yozing (masalan: Aziz Karimov):',
  'ask.name.bad': 'Iltimos, ismingizni harflar bilan yozing (2–60 belgi).',
  'ask.contact': "Rahmat, <b>{name}</b>! Endi pastdagi «{button}» tugmasini bosing — menejerimiz shu raqam orqali siz bilan bog'lanadi.",
  'ask.contact.short': "Davom etish uchun pastdagi «{button}» tugmasini bosing.",
  'contact.own': "Iltimos, faqat o'zingizning raqamingizni «{button}» tugmasi orqali yuboring.",
  'contact.ok': "✅ Ma'lumotlaringiz qabul qilindi.",
  'btn.contact': '📱 Kontaktni ulashish',
  'btn.courses': '📚 Kurslar',
  'btn.apply': '📝 Kursga yozilish',
  'btn.ask': '✍️ Savol yozish',
  'btn.info': '📞 Aloqa',
  'btn.lang': '🌐 Til',
  'btn.refresh': '🔄 Menyuni yangilash',
  'courses.title': 'Bizning kurslar — batafsil ko\'rish uchun tanlang:',
  'courses.none': "Hozircha kurslar ro'yxati yo'q — menejerimiz maslahat beradi.",
  'courses.choose': 'Qaysi kurs sizni qiziqtiradi?',
  'courses.unsure': '🤔 Hali aniq emas — maslahat kerak',
  'course.price': 'Narxi: {price}',
  'course.priceAsk': "Narxi: ariza qoldiring, menejer aytib beradi",
  'course.duration': 'Davomiyligi: {n} hafta',
  'course.hours': '{n} soat',
  'course.apply': '📝 Shu kursga yozilish',
  'course.site': '🌐 Saytda batafsil',
  'course.back': '⬅️ Barcha kurslar',
  'course.notFound': 'Kurs topilmadi',
  'apply.done': "✅ <b>{course}</b> kursiga arizangiz qabul qilindi.\nMenejerimiz tez orada siz bilan bog'lanadi.",
  'apply.doneAdvice': "✅ Arizangiz qabul qilindi. Menejerimiz siz bilan bog'lanib, mos kursni tanlashga yordam beradi.",
  'apply.toast': 'Ariza qabul qilindi',
  'ask.prompt': 'Savolingizni yozing — menejerimiz shu yerda javob beradi.',
  'msg.delivered': '✅ Xabaringiz menejerga yetkazildi. Javob shu yerga keladi.',
  'menu.choose': 'Quyidagi menyudan tanlang 👇',
  'info.empty': "Aloqa ma'lumotlari hali kiritilmagan.",
  'link.ok': "🔗 Telegram'ingiz o'quvchi profiliga ulandi: <b>{name}</b>.\nEndi dars eslatmalari va so'rovnomalar shu yerga keladi.",
  'link.bad': "Havola eskirgan yoki allaqachon ishlatilgan. O'quv markazidan yangi havola so'rang.",
};

type Key = keyof typeof uz;

const ru: Record<Key, string> = {
  'lang.ask': uz['lang.ask'],
  'lang.saved': 'Язык: русский',
  'welcome.new': 'Здравствуйте! Добро пожаловать в бот <b>{org}</b>.',
  'welcome.lead':
    'Здравствуйте, {name}! Добро пожаловать в бот <b>{org}</b>.\nПознакомьтесь с курсами, оставьте заявку или напишите вопрос — менеджер ответит.',
  'ask.name': 'Напишите ваше имя (например: Азиз Каримов):',
  'ask.name.bad': 'Пожалуйста, напишите имя буквами (2–60 символов).',
  'ask.contact': 'Спасибо, <b>{name}</b>! Теперь нажмите кнопку «{button}» ниже — менеджер свяжется с вами по этому номеру.',
  'ask.contact.short': 'Чтобы продолжить, нажмите кнопку «{button}» ниже.',
  'contact.own': 'Пожалуйста, отправьте только свой номер кнопкой «{button}».',
  'contact.ok': '✅ Ваши данные приняты.',
  'btn.contact': '📱 Отправить контакт',
  'btn.courses': '📚 Курсы',
  'btn.apply': '📝 Записаться',
  'btn.ask': '✍️ Задать вопрос',
  'btn.info': '📞 Контакты',
  'btn.lang': '🌐 Язык',
  'btn.refresh': '🔄 Обновить меню',
  'courses.title': 'Наши курсы — выберите, чтобы узнать подробнее:',
  'courses.none': 'Список курсов пока пуст — менеджер подскажет.',
  'courses.choose': 'Какой курс вас интересует?',
  'courses.unsure': '🤔 Пока не знаю — нужна консультация',
  'course.price': 'Цена: {price}',
  'course.priceAsk': 'Цена: оставьте заявку, менеджер подскажет',
  'course.duration': 'Длительность: {n} нед.',
  'course.hours': '{n} ч',
  'course.apply': '📝 Записаться на курс',
  'course.site': '🌐 Подробнее на сайте',
  'course.back': '⬅️ Все курсы',
  'course.notFound': 'Курс не найден',
  'apply.done': '✅ Заявка на курс <b>{course}</b> принята.\nМенеджер скоро свяжется с вами.',
  'apply.doneAdvice': '✅ Заявка принята. Менеджер свяжется с вами и поможет выбрать курс.',
  'apply.toast': 'Заявка принята',
  'ask.prompt': 'Напишите ваш вопрос — менеджер ответит здесь.',
  'msg.delivered': '✅ Сообщение передано менеджеру. Ответ придёт сюда.',
  'menu.choose': 'Выберите в меню ниже 👇',
  'info.empty': 'Контакты ещё не заполнены.',
  'link.ok': '🔗 Ваш Telegram привязан к профилю ученика: <b>{name}</b>.\nНапоминания и опросы будут приходить сюда.',
  'link.bad': 'Ссылка устарела или уже использована. Попросите новую в учебном центре.',
};

/** Cyrillic Uzbek, generated once; HTML tags and {placeholders} are kept as they are. */
function toCyr(s: string): string {
  return s
    .split(/(<[^>]+>|\{[a-z]+\})/g)
    .map((part) => (part.startsWith('<') || part.startsWith('{') ? part : latinToCyrillic(part)))
    .join('');
}
const cyr = Object.fromEntries(Object.entries(uz).map(([k, v]) => [k, k === 'lang.ask' ? v : toCyr(v)])) as Record<Key, string>;
cyr['lang.saved'] = 'Тил: Ўзбекча (кирилл)';

const DICTS: Record<BotLang, Record<Key, string>> = { 'uz-latn': uz, 'uz-cyrl': cyr, ru };

export function tr(lang: BotLang | string | null | undefined, key: Key, vars: Record<string, string | number> = {}): string {
  const text = DICTS[asLang(lang)][key] ?? uz[key];
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

/** The same button in every language — handlers listen to all of them. */
export function allLangs(key: Key): string[] {
  return [...new Set(BOT_LANGS.map((l) => DICTS[l][key]))];
}

export const LANG_LABEL: Record<BotLang, string> = { 'uz-latn': "🇺🇿 O'zbekcha", 'uz-cyrl': '🇺🇿 Ўзбекча', ru: '🇷🇺 Русский' };
