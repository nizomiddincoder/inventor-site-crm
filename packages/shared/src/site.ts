/**
 * Public website helpers shared by the API (seed, public endpoints), the web app
 * (site pages, CRM editors) and the bot (course list in three languages).
 */

/** Site languages. `uz` = Uzbek Latin (base, no URL prefix). */
export type SiteLang = 'uz' | 'uz-cyrl' | 'ru';
export const SITE_LANGS: SiteLang[] = ['uz', 'uz-cyrl', 'ru'];
/** Languages stored in `translations` JSON (the base language lives in the normal columns). */
export const TRANSLATED_LANGS: Exclude<SiteLang, 'uz'>[] = ['uz-cyrl', 'ru'];
export const SITE_LANG_LABELS: Record<SiteLang, string> = { uz: "O'zbekcha", 'uz-cyrl': 'Ўзбекча', ru: 'Русский' };
/** BCP-47 tags for <html lang> and hreflang. */
export const SITE_LANG_HREFLANG: Record<SiteLang, string> = { uz: 'uz-Latn', 'uz-cyrl': 'uz-Cyrl', ru: 'ru' };

export function isSiteLang(v: unknown): v is SiteLang {
  return v === 'uz' || v === 'uz-cyrl' || v === 'ru';
}

/** URL prefix of a language: '' | '/uz-cyrl' | '/ru'. */
export function langPrefix(lang: SiteLang): string {
  return lang === 'uz' ? '' : `/${lang}`;
}

export type Translations = Partial<Record<Exclude<SiteLang, 'uz'>, Record<string, unknown>>>;

/**
 * Value of `field` in `lang`: the translation when it is filled in, else the base (Latin) value.
 * For uz-cyrl with no translation the Latin text is transliterated on the fly, so a page
 * is never half Latin.
 */
export function pickText<T extends Record<string, unknown>>(
  row: T & { translations?: unknown },
  field: keyof T & string,
  lang: SiteLang
): string | null {
  const base = row[field];
  const baseText = typeof base === 'string' && base.trim() ? base : null;
  if (lang === 'uz') return baseText;
  const tr = (row.translations ?? null) as Translations | null;
  const value = tr?.[lang]?.[field];
  if (typeof value === 'string' && value.trim()) return value;
  if (lang === 'uz-cyrl' && baseText) return latinToCyrillic(baseText);
  return baseText;
}

// ─────────────────────────── Course categories ───────────────────────────

export const SITE_CATEGORIES = ['IT', 'DESIGN', 'MARKETING', 'FINANCE', 'ACCOUNTING', 'BUSINESS_HR', 'LOGISTICS'] as const;
export type SiteCategory = (typeof SITE_CATEGORIES)[number];

export const SITE_CATEGORY_LABELS: Record<SiteCategory, Record<SiteLang, string>> = {
  IT: { uz: 'IT va dasturlash', 'uz-cyrl': 'IT ва дастурлаш', ru: 'IT и программирование' },
  DESIGN: { uz: 'Dizayn va kontent', 'uz-cyrl': 'Дизайн ва контент', ru: 'Дизайн и контент' },
  MARKETING: { uz: 'Marketing', 'uz-cyrl': 'Маркетинг', ru: 'Маркетинг' },
  FINANCE: { uz: 'Moliya va investitsiya', 'uz-cyrl': 'Молия ва инвестиция', ru: 'Финансы и инвестиции' },
  ACCOUNTING: { uz: 'Buxgalteriya', 'uz-cyrl': 'Бухгалтерия', ru: 'Бухгалтерия' },
  BUSINESS_HR: { uz: 'Biznes va HR', 'uz-cyrl': 'Бизнес ва HR', ru: 'Бизнес и HR' },
  LOGISTICS: { uz: 'Logistika', 'uz-cyrl': 'Логистика', ru: 'Логистика' },
};

/** URL slug of a category filter: /kurslar?kategoriya=it */
export function categorySlug(c: SiteCategory): string {
  return c.toLowerCase().replace(/_/g, '-');
}

export function categoryFromSlug(slug: string | null | undefined): SiteCategory | null {
  if (!slug) return null;
  const key = slug.toUpperCase().replace(/-/g, '_');
  return (SITE_CATEGORIES as readonly string[]).includes(key) ? (key as SiteCategory) : null;
}

// ─────────────────────────── Lead statuses (site wording) ───────────────────────────

export const LEAD_SOURCES_INBOUND = ['WEBSITE', 'TELEGRAM', 'INSTAGRAM', 'PHONE', 'WALK_IN'] as const;

// ─────────────────────────── Slugs ───────────────────────────

const APOSTROPHES = /[\u2018\u2019\u02BB\u02BC`']/g;
/** Same set without /g: safe for .test() (a /g regex keeps lastIndex between calls). */
const IS_APOS = /^[\u2018\u2019\u02BB\u02BC`']$/;

/** "Full Stack Buxgalteriya" → "full-stack-buxgalteriya"; "Grafik dizayn (o'quv)" → "grafik-dizayn-oquv". */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(APOSTROPHES, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

// ─────────────────────────── Uzbek Latin → Cyrillic ───────────────────────────

const SINGLE: Record<string, string> = {
  a: 'а', b: 'б', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н',
  o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з', c: 'с', w: 'в',
};

function matchCase(src: string, out: string): string {
  if (src === src.toLowerCase()) return out;
  // "SH" → "Ш", "Sh" → "Ш": the first letter decides; all-caps words stay caps.
  return out.charAt(0).toUpperCase() + (src.length > 1 && src === src.toUpperCase() ? out.slice(1).toUpperCase() : out.slice(1));
}

function translitWord(word: string): string {
  let out = '';
  let i = 0;
  const lower = word.toLowerCase();
  const isUpperWord = word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word);
  while (i < word.length) {
    const ch = word[i]!;
    const lc = lower[i]!;
    const next = lower[i + 1] ?? '';
    const atStart = i === 0;
    let piece: string | null = null;
    let len = 1;

    if ((lc === 'o' || lc === 'g') && IS_APOS.test(next)) {
      piece = lc === 'o' ? 'ў' : 'ғ';
      len = 2;
    } else if (lc === 's' && next === 'h') {
      piece = 'ш';
      len = 2;
    } else if (lc === 'c' && next === 'h') {
      piece = 'ч';
      len = 2;
    } else if (lc === 'y' && (next === 'o' || next === 'u' || next === 'a' || next === 'e')) {
      // "yo'" is "йў", not "ё" + apostrophe
      if (next === 'o' && IS_APOS.test(lower[i + 2] ?? '')) {
        piece = 'й';
      } else {
        piece = { o: 'ё', u: 'ю', a: 'я', e: 'е' }[next]!;
        len = 2;
      }
    } else if (lc === 'e' && (atStart || 'aeiou'.includes(lower[i - 1] ?? ''))) {
      // word-initial and after a vowel: "eshik" → "эшик", "poema" → "поэма"
      piece = 'э';
    } else if (IS_APOS.test(ch)) {
      piece = 'ъ';
    } else {
      piece = SINGLE[lc] ?? ch;
    }
    const src = word.slice(i, i + len);
    out += isUpperWord ? piece.toUpperCase() : matchCase(src, piece);
    i += len;
  }
  return out;
}

/**
 * Uzbek Latin → Cyrillic (o'→ў, g'→ғ, sh→ш, ch→ч, yo/yu/ya/ye→ё/ю/я/е, word-initial e→э, q→қ, h→ҳ).
 * HTML tags, URLs, e-mails and @handles are left untouched. The result is a draft: staff can fix it by hand.
 */
export function latinToCyrillic(text: string): string {
  if (!text) return text;
  // Split out things that must not change: tags, entities, URLs, e-mails, @handles.
  const keep = /(<[^>]*>|&[a-z#0-9]+;|https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.]+|@\w+)/gi;
  return text
    .split(keep)
    .map((part, idx) =>
      idx % 2 === 1 ? part : part.replace(/[A-Za-z\u2018\u2019\u02BB\u02BC`']+/g, (w) => translitWord(w))
    )
    .join('');
}

// ─────────────────────────── Old website addresses ───────────────────────────

/** Old inventor.uz pages (static .html) → course slug of the new site (seed + redirects). */
export const INVENTOR_LEGACY_PATHS: Record<string, string> = {
  '/Front_azapro.html': 'front-end',
  '/Back_end.html': 'back-end',
  '/Savodxonlik_mahmudaka.html': 'kompyuter-savodxonligi',
  '/Grafik_azapro.html': 'grafik-dizayn',
  '/mobilografiya.html': 'mobilografiya',
  '/smm_azapro.html': 'smm-marketing',
  '/trading.html': 'trading',
  '/Buxg_full.html': 'full-stack-buxgalteriya',
  '/moliya_audit.html': 'moliya-audit',
  '/moliyaviy_texnologiya.html': 'moliyaviy-texnologiyalar',
  '/biznes_tizim.html': 'biznes-tizimlashtirish',
  '/hr_menejment.html': 'hr-menejment',
  '/Model_azapro.html': 'modellashtirish',
  '/tarmoq_admin.html': 'tarmoq-administratori',
  '/Logistika.html': 'logistika-usa',
};

/** Site-wide fields CRM shows in the "not filled in" widget. */
export const COURSE_REQUIRED_SITE_FIELDS = [
  'price',
  'shortDescription',
  'imageUrl',
  'durationWeeks',
  'scheduleText',
  'curriculum',
  'mentor',
] as const;
