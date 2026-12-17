/**
 * Site texts are stored as PLAIN TEXT with a tiny markup (blank line = paragraph,
 * "- " = list item, **bold**). The site escapes everything before rendering, so no
 * HTML from the CRM ever reaches a page as markup. As defence in depth, anything
 * that looks like an HTML tag is stripped when it is saved.
 */
export function cleanText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = value
    .replace(/\r\n?/g, '\n')
    // drop tags (incl. <script>…</script> bodies) and HTML comments
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    // control characters other than \n and \t
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  return text.length ? text : null;
}

/** Same for every string inside a translations object { lang: { field: text } }. */
export function cleanTranslations(value: unknown): Record<string, Record<string, string>> | null {
  if (!value || typeof value !== 'object') return null;
  const out: Record<string, Record<string, string>> = {};
  for (const [lang, fields] of Object.entries(value as Record<string, unknown>)) {
    if (lang !== 'uz-cyrl' && lang !== 'ru') continue;
    if (!fields || typeof fields !== 'object') continue;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
      if (typeof v !== 'string') continue;
      const c = cleanText(v);
      if (c) clean[k] = c;
    }
    if (Object.keys(clean).length) out[lang] = clean;
  }
  return Object.keys(out).length ? out : null;
}

/** A URL the site may link to / load: http(s) or a local /uploads path. */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (/^\/uploads\/[\w./-]+$/.test(v) && !v.includes('..')) return v;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}
