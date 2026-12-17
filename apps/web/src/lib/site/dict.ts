import { latinToCyrillic } from '@edu-crm/shared';
import type { PublicLang } from './paths';

/** Fixed texts of the public site. uz-cyrl is generated from uz (placeholders like {n} are kept). */
const uz = {
  'nav.courses': 'Kurslar',
  'nav.mentors': 'Mentorlar',
  'nav.news': 'Yangiliklar',
  'nav.about': 'Biz haqimizda',
  'nav.contacts': 'Kontaktlar',
  'nav.login': 'Kirish',
  'nav.menu': 'Menyu',
  'nav.home': 'Bosh sahifa',

  'home.heroTitle': 'Zamonaviy kasblarni amaliyot orqali o‘rganing',
  'home.heroSubtitle': 'IT, dizayn, marketing, moliya va buxgalteriya bo‘yicha kurslar. Tajribali mentorlar, real loyihalar va sertifikat.',
  'home.ctaCourses': 'Kurslarni ko‘rish',
  'home.ctaConsult': 'Bepul konsultatsiya',
  'home.whyUs': 'Nega aynan biz',
  'home.ourCourses': 'Kurslarimiz',
  'home.allCourses': 'Barcha kurslar',
  'home.ourMentors': 'Mentorlarimiz',
  'home.allMentors': 'Barcha mentorlar',
  'home.reviews': 'Bitiruvchilar fikri',
  'home.gallery': 'Bizning muhit',
  'home.faq': 'Ko‘p beriladigan savollar',
  'home.news': 'Yangiliklar',
  'home.allNews': 'Barcha yangiliklar',
  'home.contactUs': 'Biz bilan bog‘laning',
  'home.contactText': 'Savolingiz bormi yoki qaysi kursni tanlashni bilmayapsizmi? Qo‘ng‘iroq qiling yoki Telegram’da yozing — maslahat beramiz.',

  'course.weeks': '{n} hafta',
  'course.hoursPractical': '{n} soat amaliyot',
  'course.hoursTheory': '{n} soat nazariya',
  'course.hours': '{n} soat',
  'course.certificate': 'Sertifikat',
  'course.format.OFFLINE': 'Oflayn',
  'course.format.ONLINE': 'Onlayn',
  'course.format.HYBRID': 'Oflayn + onlayn',
  'course.status.OPEN': 'Qabul ochiq',
  'course.status.SOON': 'Tez orada',
  'course.status.CLOSED': 'Qabul yopiq',
  'course.price': 'Narx',
  'course.priceOnRequest': 'Narxini so‘rang',
  'course.perMonth': 'oyiga',
  'course.sum': 'so‘m',
  'course.program': 'Kurs dasturi',
  'course.topics': '{n} ta mavzu',
  'course.audience': 'Kimlar uchun',
  'course.outcomes': 'Kurs yakunida',
  'course.about': 'Kurs haqida',
  'course.mentors': 'Mentorlar',
  'course.faq': 'Savol-javob',
  'course.reviews': 'Bitiruvchilar fikri',
  'course.related': 'O‘xshash kurslar',
  'course.apply': 'Kursga yozilish',
  'form.title': 'Kursga ariza qoldiring',
  'form.text': 'Ma’lumotlaringizni qoldiring — menejerimiz 15 daqiqa ichida qo‘ng‘iroq qilib, savollaringizga javob beradi.',
  'form.name': 'Ismingiz',
  'form.phone': 'Telefon raqamingiz',
  'form.course': 'Kurs',
  'form.courseAny': 'Hali aniq emas — maslahat kerak',
  'form.module': 'Modul',
  'form.moduleAll': 'To‘liq kurs',
  'form.comment': 'Izoh (ixtiyoriy)',
  'form.send': 'Ariza yuborish',
  'form.sending': 'Yuborilmoqda…',
  'form.ok': 'Rahmat! Arizangiz qabul qilindi',
  'form.okText': 'Menejerimiz tez orada siz bilan bog‘lanadi. Shoshilinch bo‘lsa — qo‘ng‘iroq qiling.',
  'form.again': 'Yana ariza yuborish',
  'form.errName': 'Ismingizni yozing',
  'form.errPhone': 'Telefon raqamini to‘liq kiriting: +998 XX XXX XX XX',
  'form.errLimit': 'Juda ko‘p ariza yuborildi. Iltimos, qo‘ng‘iroq qiling yoki keyinroq urinib ko‘ring.',
  'form.errNet': 'Yuborib bo‘lmadi. Internetni tekshirib, qayta urinib ko‘ring yoki qo‘ng‘iroq qiling.',
  'form.privacy': 'Ma’lumotlaringiz faqat siz bilan bog‘lanish uchun ishlatiladi.',
  'form.telegram': 'Telegram orqali yozilish',
  'sv.title': 'So‘rovnoma',
  'sv.hello': 'Assalomu alaykum, {name}!',
  'sv.required': 'majburiy',
  'sv.npsLow': 'Umuman yo‘q',
  'sv.npsHigh': 'Albatta',
  'sv.publish': 'Fikrimni saytda (ism-familiyam bilan) e’lon qilishga roziman',
  'sv.submit': 'Yuborish',
  'sv.sending': 'Yuborilmoqda…',
  'sv.thanks': 'Rahmat!',
  'sv.thanksText': 'Javobingiz qabul qilindi. Fikringiz darslarni yaxshilashga yordam beradi.',
  'sv.already': 'Bu so‘rovnomaga allaqachon javob bergansiz. Rahmat!',
  'sv.closed': 'So‘rovnoma yopilgan.',
  'sv.notFound': 'Havola noto‘g‘ri yoki eskirgan.',
  'sv.fill': 'Iltimos, majburiy savollarga javob bering.',
  'sv.error': 'Yuborib bo‘lmadi. Birozdan so‘ng qayta urinib ko‘ring.',
  'course.call': 'Qo‘ng‘iroq qilish',
  'course.schedule': 'Jadval',
  'course.duration': 'Davomiyligi',
  'course.format': 'Format',
  'course.payment': 'To‘lov',
  'course.pay.full': 'Bir martada',
  'course.pay.monthly': 'Oyma-oy',
  'course.pay.installments': 'Bo‘lib to‘lash',
  'course.more': 'Batafsil',
  'course.all': 'Barchasi',
  'course.none': 'Bu yo‘nalishda hozircha kurs yo‘q',
  'course.listTitle': 'Kurslar',
  'course.listText': 'Kasbni noldan o‘rganing: amaliy darslar, tajribali mentorlar va sertifikat.',

  'mentor.experience': '{n} yillik tajriba',
  'mentor.courses': 'Kurslari',
  'mentor.listTitle': 'Mentorlar',
  'mentor.listText': 'Kurslarimizni o‘z sohasida ishlayotgan amaliyotchi mutaxassislar olib boradi.',

  'news.listTitle': 'Yangiliklar',
  'news.readMore': 'O‘qish',
  'news.prev': 'Oldingi',
  'news.next': 'Keyingi',
  'news.none': 'Hozircha yangilik yo‘q',
  'news.more': 'Boshqa yangiliklar',

  'about.title': 'Biz haqimizda',
  'about.courses': '{n} ta kurs',
  'about.mentors': '{n} ta mentor',
  'gallery.CLASSROOM': 'O‘quv xonalari',
  'gallery.CERTIFICATE': 'Sertifikatlar',
  'gallery.EVENT': 'Tadbirlar',

  'contacts.title': 'Kontaktlar',
  'contacts.address': 'Manzil',
  'contacts.phone': 'Telefon',
  'contacts.workHours': 'Ish vaqti',
  'contacts.email': 'Email',
  'contacts.socials': 'Ijtimoiy tarmoqlar',
  'contacts.telegram': 'Telegram’da yozish',
  'contacts.map': 'Xaritada',

  'mobile.call': 'Qo‘ng‘iroq',
  'mobile.telegram': 'Telegram',
  'mobile.apply': 'Ariza',

  'footer.rights': 'Barcha huquqlar himoyalangan.',
  'footer.courses': 'Kurslar',
  'footer.company': 'Markaz',

  'nf.title': 'Sahifa topilmadi',
  'nf.text': 'Bu sahifa o‘chirilgan yoki manzil xato kiritilgan. Kurslar ro‘yxatidan kerakli yo‘nalishni toping.',
  'err.title': 'Nimadir xato ketdi',
  'err.text': 'Sahifani yuklab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.',
  'err.retry': 'Qayta urinish',
} as const;

export type DictKey = keyof typeof uz;

const ru: Record<DictKey, string> = {
  'nav.courses': 'Курсы',
  'nav.mentors': 'Менторы',
  'nav.news': 'Новости',
  'nav.about': 'О нас',
  'nav.contacts': 'Контакты',
  'nav.login': 'Войти',
  'nav.menu': 'Меню',
  'nav.home': 'Главная',

  'home.heroTitle': 'Осваивайте современные профессии на практике',
  'home.heroSubtitle': 'Курсы по IT, дизайну, маркетингу, финансам и бухгалтерии. Опытные менторы, реальные проекты и сертификат.',
  'home.ctaCourses': 'Смотреть курсы',
  'home.ctaConsult': 'Бесплатная консультация',
  'home.whyUs': 'Почему мы',
  'home.ourCourses': 'Наши курсы',
  'home.allCourses': 'Все курсы',
  'home.ourMentors': 'Наши менторы',
  'home.allMentors': 'Все менторы',
  'home.reviews': 'Отзывы выпускников',
  'home.gallery': 'Наша атмосфера',
  'home.faq': 'Частые вопросы',
  'home.news': 'Новости',
  'home.allNews': 'Все новости',
  'home.contactUs': 'Свяжитесь с нами',
  'home.contactText': 'Есть вопросы или не знаете, какой курс выбрать? Позвоните или напишите в Telegram — подскажем.',

  'course.weeks': '{n} нед.',
  'course.hoursPractical': '{n} ч практики',
  'course.hoursTheory': '{n} ч теории',
  'course.hours': '{n} ч',
  'course.certificate': 'Сертификат',
  'course.format.OFFLINE': 'Офлайн',
  'course.format.ONLINE': 'Онлайн',
  'course.format.HYBRID': 'Офлайн + онлайн',
  'course.status.OPEN': 'Набор открыт',
  'course.status.SOON': 'Скоро',
  'course.status.CLOSED': 'Набор закрыт',
  'course.price': 'Цена',
  'course.priceOnRequest': 'Узнать цену',
  'course.perMonth': 'в месяц',
  'course.sum': 'сум',
  'course.program': 'Программа курса',
  'course.topics': 'Тем: {n}',
  'course.audience': 'Для кого',
  'course.outcomes': 'По итогам курса',
  'course.about': 'О курсе',
  'course.mentors': 'Менторы',
  'course.faq': 'Вопросы и ответы',
  'course.reviews': 'Отзывы выпускников',
  'course.related': 'Похожие курсы',
  'course.apply': 'Записаться',
  'form.title': 'Оставьте заявку на курс',
  'form.text': 'Оставьте контакты — менеджер перезвонит в течение 15 минут и ответит на вопросы.',
  'form.name': 'Ваше имя',
  'form.phone': 'Номер телефона',
  'form.course': 'Курс',
  'form.courseAny': 'Пока не знаю — нужна консультация',
  'form.module': 'Модуль',
  'form.moduleAll': 'Весь курс',
  'form.comment': 'Комментарий (необязательно)',
  'form.send': 'Отправить заявку',
  'form.sending': 'Отправляем…',
  'form.ok': 'Спасибо! Заявка принята',
  'form.okText': 'Менеджер скоро свяжется с вами. Если срочно — позвоните нам.',
  'form.again': 'Отправить ещё заявку',
  'form.errName': 'Напишите ваше имя',
  'form.errPhone': 'Введите номер полностью: +998 XX XXX XX XX',
  'form.errLimit': 'Слишком много заявок. Пожалуйста, позвоните или попробуйте позже.',
  'form.errNet': 'Не удалось отправить. Проверьте интернет и попробуйте снова или позвоните.',
  'form.privacy': 'Ваши данные используются только для связи с вами.',
  'form.telegram': 'Записаться через Telegram',
  'sv.title': 'Опрос',
  'sv.hello': 'Здравствуйте, {name}!',
  'sv.required': 'обязательно',
  'sv.npsLow': 'Точно нет',
  'sv.npsHigh': 'Обязательно',
  'sv.publish': 'Согласен(на) опубликовать мой отзыв на сайте (с именем и фамилией)',
  'sv.submit': 'Отправить',
  'sv.sending': 'Отправляем…',
  'sv.thanks': 'Спасибо!',
  'sv.thanksText': 'Ответ принят. Ваше мнение помогает нам делать занятия лучше.',
  'sv.already': 'Вы уже ответили на этот опрос. Спасибо!',
  'sv.closed': 'Опрос закрыт.',
  'sv.notFound': 'Ссылка неверная или устарела.',
  'sv.fill': 'Пожалуйста, ответьте на обязательные вопросы.',
  'sv.error': 'Не удалось отправить. Попробуйте чуть позже.',
  'course.call': 'Позвонить',
  'course.schedule': 'Расписание',
  'course.duration': 'Длительность',
  'course.format': 'Формат',
  'course.payment': 'Оплата',
  'course.pay.full': 'Сразу',
  'course.pay.monthly': 'Помесячно',
  'course.pay.installments': 'Рассрочка',
  'course.more': 'Подробнее',
  'course.all': 'Все',
  'course.none': 'В этом направлении пока нет курсов',
  'course.listTitle': 'Курсы',
  'course.listText': 'Освойте профессию с нуля: практические занятия, опытные менторы и сертификат.',

  'mentor.experience': 'Опыт {n} лет',
  'mentor.courses': 'Курсы',
  'mentor.listTitle': 'Менторы',
  'mentor.listText': 'Курсы ведут практикующие специалисты, которые работают в своей сфере.',

  'news.listTitle': 'Новости',
  'news.readMore': 'Читать',
  'news.prev': 'Назад',
  'news.next': 'Дальше',
  'news.none': 'Новостей пока нет',
  'news.more': 'Другие новости',

  'about.title': 'О нас',
  'about.courses': 'Курсов: {n}',
  'about.mentors': 'Менторов: {n}',
  'gallery.CLASSROOM': 'Аудитории',
  'gallery.CERTIFICATE': 'Сертификаты',
  'gallery.EVENT': 'Мероприятия',

  'contacts.title': 'Контакты',
  'contacts.address': 'Адрес',
  'contacts.phone': 'Телефон',
  'contacts.workHours': 'Часы работы',
  'contacts.email': 'Email',
  'contacts.socials': 'Соцсети',
  'contacts.telegram': 'Написать в Telegram',
  'contacts.map': 'На карте',

  'mobile.call': 'Позвонить',
  'mobile.telegram': 'Telegram',
  'mobile.apply': 'Заявка',

  'footer.rights': 'Все права защищены.',
  'footer.courses': 'Курсы',
  'footer.company': 'Центр',

  'nf.title': 'Страница не найдена',
  'nf.text': 'Страница удалена или адрес введён с ошибкой. Найдите нужное направление в списке курсов.',
  'err.title': 'Что-то пошло не так',
  'err.text': 'Не удалось загрузить страницу. Попробуйте ещё раз чуть позже.',
  'err.retry': 'Повторить',
};

function cyr(text: string): string {
  return text
    .split(/(\{\w+\})/)
    .map((part) => (/^\{\w+\}$/.test(part) ? part : latinToCyrillic(part)))
    .join('');
}

const cache: Partial<Record<PublicLang, Record<DictKey, string>>> = { uz, ru };

function dict(lang: PublicLang): Record<DictKey, string> {
  if (!cache[lang]) {
    cache[lang] = Object.fromEntries(Object.entries(uz).map(([k, v]) => [k, cyr(v)])) as Record<DictKey, string>;
  }
  return cache[lang]!;
}

/** t(lang)('course.weeks', { n: 12 }) */
export function getT(lang: PublicLang) {
  const d = dict(lang);
  return (key: DictKey, vars?: Record<string, string | number>) => {
    let s = d[key] ?? uz[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  };
}

export type T = ReturnType<typeof getT>;

export const HTML_LANG: Record<PublicLang, string> = { uz: 'uz-Latn', 'uz-cyrl': 'uz-Cyrl', ru: 'ru' };
export const OG_LOCALE: Record<PublicLang, string> = { uz: 'uz_UZ', 'uz-cyrl': 'uz_UZ', ru: 'ru_RU' };

export function formatSum(n: number, lang: PublicLang): string {
  const s = Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${s} ${getT(lang)('course.sum')}`;
}
