import type { Config } from 'tailwindcss';
import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

/*
 * Theme system (light / dark).
 *
 * Every palette the app uses (gray, brand and the status colours) is backed by
 * CSS variables, so the existing `bg-gray-50`, `text-red-700`, `bg-brand-50`…
 * classes switch automatically when <html> gets the `dark` class. Light values
 * are the regular Tailwind colours; dark values are derived below:
 *   gray   → the scale is inverted onto a near-black neutral palette
 *   colour → light tints (50–300) become translucent-looking dark tints and
 *            dark text shades (600–950) become lighter ones.
 * `card` is the surface colour of panels (white / dark grey).
 */

type Scale = Record<number, string>;
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;

const brand: Scale = {
  50: '#eff3fc',
  100: '#e0e8f9',
  200: '#c4d3f3',
  300: '#a0b8ec',
  400: '#7e9ce0',
  500: '#5b7fd1',
  600: '#4868b8',
  700: '#3b5596',
  800: '#334779',
  900: '#2d3d63',
  950: '#1c2640',
};

// Dark mode's default accent is a violet-indigo.
const violetNight: Scale = {
  50: '#eeefff',
  100: '#e0e1fe',
  200: '#c7c8fd',
  300: '#a5a8fb',
  400: '#8185f8',
  500: '#6366f1',
  600: '#5b21e6',
  700: '#4c1bc4',
  800: '#3f189e',
  900: '#34167d',
  950: '#1f0d4d',
};

const grayLight: Scale = {
  50: '#f4f5f8',
  100: '#eceef2',
  200: '#dfe2e9',
  300: '#cbd0da',
  400: '#979eab',
  500: '#686f7d',
  600: '#4b515d',
  700: '#343944',
  800: '#1f222a',
  900: '#101116',
  950: '#07080b',
};

// Dark mode neutrals (inverted: 50 = page, 900 = primary text).
const grayDark: Scale = {
  50: '#171b2b',
  100: '#1c2133',
  200: '#252b40',
  300: '#343a52',
  400: '#6b7190',
  500: '#8b90ab',
  600: '#a7acc3',
  700: '#c6c9da',
  800: '#e1e3ee',
  900: '#f3f4f9',
  950: '#fafbfe',
};

// Status accents are muted: coral for red, cornflower for blue.
const coral: Scale = {
  50: '#fcf1f1',
  100: '#f9e1e1',
  200: '#f3c7c7',
  300: '#e9a1a2',
  400: '#de8081',
  500: '#d4686a',
  600: '#bd4d50',
  700: '#9e3c3f',
  800: '#843437',
  900: '#6f3032',
  950: '#3c1617',
};

const PAGE = { light: '#d6d9e3', dark: '#01030c' };
const CARD = { light: '#ffffff', dark: '#11152a' };

const TINTED = [
  'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan',
  'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose',
] as const;

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
const triple = (hex: string) => rgb(hex).join(' ');
function mix(fg: string, bg: string, amount: number): string {
  const a = rgb(fg);
  const b = rgb(bg);
  return a.map((v, i) => Math.round(v * amount + b[i] * (1 - amount))).join(' ');
}

function darkTint(p: Scale): Record<number, string> {
  return {
    50: mix(p[500], CARD.dark, 0.12),
    100: mix(p[500], CARD.dark, 0.18),
    200: mix(p[500], CARD.dark, 0.3),
    300: mix(p[500], CARD.dark, 0.5),
    400: triple(p[400]),
    500: triple(p[500]),
    600: triple(p[400]),
    700: triple(p[300]),
    800: triple(p[200]),
    900: triple(p[100]),
    950: triple(p[50]),
  };
}

const palettes: Record<string, { light: Scale; dark: Record<number, string> }> = {
  gray: {
    light: grayLight,
    dark: Object.fromEntries(SHADES.map((s) => [s, triple(grayDark[s])])),
  },
  brand: { light: brand, dark: darkTint(violetNight) },
};
for (const name of TINTED) {
  const p = name === 'red' ? coral : name === 'blue' ? brand : (colors[name] as Scale);
  palettes[name] = { light: p, dark: darkTint(p) };
}

const themeColors: Record<string, Record<number, string>> = {};
const lightVars: Record<string, string> = {
  '--page': triple(PAGE.light),
  '--card': triple(CARD.light),
};
const darkVars: Record<string, string> = {
  '--page': triple(PAGE.dark),
  '--card': triple(CARD.dark),
};
for (const [name, { light, dark }] of Object.entries(palettes)) {
  themeColors[name] = {};
  for (const s of SHADES) {
    themeColors[name][s] = `rgb(var(--c-${name}-${s}) / <alpha-value>)`;
    lightVars[`--c-${name}-${s}`] = triple(light[s]);
    darkVars[`--c-${name}-${s}`] = dark[s];
  }
}

// Decorative blues are the accent too, so they follow the centre's colour.
for (const name of ['sky', 'blue', 'cyan', 'indigo']) themeColors[name] = themeColors.brand;

const config: Config = {
  darkMode: 'class',
  content: [
    './src/app/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
    './src/hooks/**/*.{ts,tsx}',
    './src/lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        ...themeColors,
        slate: themeColors.gray,
        neutral: themeColors.gray,
        page: 'rgb(var(--page) / <alpha-value>)',
        card: 'rgb(var(--card) / <alpha-value>)',
        // main buttons, the open menu item, the logo: black until the centre picks its own colour
        primary: { DEFAULT: 'rgb(var(--primary) / <alpha-value>)', fg: 'rgb(var(--primary-fg) / <alpha-value>)' },
      },
      fontFamily: {
        sans: [
          'var(--font-sans)',
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Arial',
          'sans-serif',
        ],
      },
      // soft, generous corners
      borderRadius: {
        lg: '0.375rem',
        xl: '0.5rem',
        '2xl': '0.75rem',
        '3xl': '0.875rem',
        '4xl': '1.125rem',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        popover: 'var(--shadow-popover)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        'slide-in': { from: { opacity: '0', transform: 'translateX(16px)' }, to: { opacity: '1', transform: 'translateX(0)' } },
      },
      animation: {
        'fade-in': 'fade-in .18s ease-out',
        'slide-in': 'slide-in .22s ease-out',
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({
        ':root': {
          ...lightVars,
          '--primary': 'var(--c-gray-900)',
          '--primary-fg': 'var(--card)',
          // a faint lift behind the panels on the day sky
          '--shadow-card': '0 14px 30px -18px rgb(20 50 100 / 0.22), 0 2px 8px -4px rgb(20 50 100 / 0.1)',
          '--glow-a': '255 214 232',
          '--glow-b': '200 238 218',
          '--glow-c': '214 228 255',
          '--glow-alpha': '0.55',
          '--shadow-popover': '0 24px 48px -20px rgb(30 40 70 / 0.28), 0 4px 12px -6px rgb(30 40 70 / 0.12)',
          colorScheme: 'light',
        },
        '.dark': {
          ...darkVars,
          '--shadow-card': 'inset 0 1px 0 0 rgb(255 255 255 / 0.045), 0 14px 30px -20px rgb(0 0 0 / 0.9)',
          '--primary': '91 33 230',
          '--primary-fg': '255 255 255',
          '--glow-a': '120 60 90',
          '--glow-b': '30 120 80',
          '--glow-c': '50 70 130',
          '--glow-alpha': '0.18',
          '--shadow-popover': 'inset 0 1px 0 0 rgb(255 255 255 / 0.05), 0 28px 60px -18px rgb(0 0 0 / 0.85)',
          colorScheme: 'dark',
        },
      });
    }),
  ],
};

export default config;
