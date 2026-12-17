/**
 * Organization brand colour → the `--c-brand-*` CSS variables that every
 * `bg-brand-500`, `text-brand-700`… class reads (see tailwind.config.ts).
 *
 * From one "#rrggbb" we derive the 50–950 scale (mixing with white/black) and
 * the dark-mode tints exactly like `darkTint()` in tailwind.config.ts. The
 * generated CSS is cached in localStorage so the inline <head> script can
 * apply it before the first paint (no green flash on reload).
 */

export const DEFAULT_BRAND = '#5b7fd1';
const STYLE_ID = 'brand-theme';
const STORAGE_KEY = 'edu_brand_css_v5';
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
type Rgb = [number, number, number];

/** Ready-made palettes offered in settings (all readable with white text). */
export const BRAND_PRESETS: { key: string; color: string }[] = [
  { key: 'standard', color: '#5b7fd1' },
  { key: 'mint', color: '#00b96b' },
  { key: 'emerald', color: '#00a651' },
  { key: 'teal', color: '#00a99d' },
  { key: 'sky', color: '#0095ff' },
  { key: 'blue', color: '#1e5bff' },
  { key: 'indigo', color: '#4f3cff' },
  { key: 'violet', color: '#7a2cff' },
  { key: 'purple', color: '#a21cff' },
  { key: 'pink', color: '#ff2d92' },
  { key: 'rose', color: '#ff1f5a' },
  { key: 'orange', color: '#ff6a00' },
  { key: 'amber', color: '#e68a00' },
  { key: 'brown', color: '#b4561b' },
  { key: 'slate', color: '#00a3c4' },
];

const HEX_RE = /^#[0-9a-f]{6}$/i;
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX_RE.test(v);

function toRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (fg: Rgb, bg: Rgb, amount: number): Rgb => fg.map((v, i) => v * amount + bg[i] * (1 - amount)) as Rgb;
const triple = (c: Rgb) => c.map((v) => Math.round(v)).join(' ');

function luminance([r, g, b]: Rgb): number {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
/** Contrast ratio of white text on this colour. */
export const whiteContrast = (hex: string) => 1.05 / (luminance(toRgb(hex)) + 0.05);

/**
 * Buttons use white text on brand-500, so a very light pick (yellow, pastel)
 * is darkened just enough to stay readable (contrast ≥ 2.5:1 — the default mint is ~2.6).
 */
export function readableBase(hex: string): string {
  let c = toRgb(hex);
  for (let i = 0; i < 20 && 1.05 / (luminance(c) + 0.05) < 2.5; i++) c = mix(c, [0, 0, 0], 0.93);
  return toHex(c);
}

export function brandScale(hex: string): Record<(typeof SHADES)[number], Rgb> {
  const base = toRgb(readableBase(hex));
  const W: Rgb = [255, 255, 255];
  const K: Rgb = [0, 0, 0];
  return {
    50: mix(base, W, 0.08),
    100: mix(base, W, 0.18),
    200: mix(base, W, 0.35),
    300: mix(base, W, 0.56),
    400: mix(base, W, 0.8),
    500: base,
    600: mix(base, K, 0.83),
    700: mix(base, K, 0.67),
    800: mix(base, K, 0.54),
    900: mix(base, K, 0.43),
    950: mix(base, K, 0.24),
  };
}

/** Hue in degrees and saturation 0–1 of a colour. */
function hueOf([r, g, b]: Rgb): [number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (!d) return [0, 0];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / max];
}

/** Neutral night greys (50–600) that the centre's colour is mixed into. */
const NIGHT_GREYS: [number, string][] = [
  [50, '#1c1c1c'],
  [100, '#222222'],
  [200, '#2b2b2b'],
  [300, '#393939'],
  [400, '#727272'],
  [500, '#909090'],
  [600, '#ababab'],
];

/** The sky pictures, the page and the night boxes, turned to the centre's colour. */
function surroundings(base: Rgb): { light: string; dark: string; card: Rgb } {
  const [hue, sat] = hueOf(base);
  const turn = (from: number) => `${Math.round(((hue - from + 540) % 360) - 180)}deg`;
  const card = mix(base, toRgb('#0f0f12'), 0.11);
  const greys = NIGHT_GREYS.map(([s, grey]) => `--c-gray-${s}:${triple(mix(base, toRgb(grey), 0.12))}`).join(';');
  const shared = `--sky-turn:${turn(208)};--sky-night-turn:${turn(228)};--sky-sat:${sat < 0.2 ? 0.15 : 1}`;
  return {
    light: `${shared};--page:${triple(mix(base, toRgb('#d8d9de'), 0.12))}`,
    dark: `${greys};--page:${triple(mix(base, toRgb('#040406'), 0.05))};--card:${triple(card)};--edge:${triple(mix(base, [255, 255, 255], 0.55))};--tint:${triple(base)}`,
    card,
  };
}

export function brandCss(hex: string): string {
  const p = brandScale(hex);
  const around = surroundings(p[500]);
  const card = around.card;
  const dark: Record<number, Rgb> = {
    50: mix(p[500], card, 0.12),
    100: mix(p[500], card, 0.18),
    200: mix(p[500], card, 0.3),
    300: mix(p[500], card, 0.5),
    400: p[400],
    500: p[500],
    600: p[400],
    700: p[300],
    800: p[200],
    900: p[100],
    950: p[50],
  };
  // the centre's colour also takes over the main buttons, the open menu item and the logo
  const primary = `--primary:${triple(p[500])};--primary-fg:255 255 255`;
  const light = SHADES.map((s) => `--c-brand-${s}:${triple(p[s])}`).join(';') + ';' + primary + ';' + around.light;
  const darkVars = SHADES.map((s) => `--c-brand-${s}:${triple(dark[s])}`).join(';') + ';' + primary + ';' + around.dark;
  // html:root / html.dark beat Tailwind's :root / .dark; dark comes last so it wins in dark mode.
  return `html:root{${light}}html.dark{${darkVars}}`;
}

/** Apply (or with null — reset to the default green) and remember for the next page load. */
export function applyBrandColor(hex: string | null | undefined, persist = true): void {
  if (typeof document === 'undefined') return;
  const custom = isHexColor(hex) && hex.toLowerCase() !== DEFAULT_BRAND;
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!custom) {
    el?.remove();
    if (persist) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* private mode */
      }
    }
    return;
  }
  const css = brandCss(hex);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  if (el.textContent !== css) el.textContent = css;
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, css);
    } catch {
      /* private mode */
    }
  }
}

/** Inline <head> script: re-applies the cached brand CSS before React hydrates. */
export const brandInitScript = `(function(){try{var c=localStorage.getItem('${STORAGE_KEY}');if(c&&c.indexOf('<')<0){var s=document.createElement('style');s.id='${STYLE_ID}';s.textContent=c;document.head.appendChild(s)}}catch(e){}})();`;
