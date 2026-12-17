import { Manrope } from 'next/font/google';

/** One font for the CRM and the public site (downloaded once at build time, self-hosted). */
export const sans = Manrope({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});
