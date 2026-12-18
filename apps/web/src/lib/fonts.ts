import { Space_Grotesk } from 'next/font/google';

/** One font for the CRM and the public site (downloaded once at build time, self-hosted). */
export const sans = Space_Grotesk({
  subsets: ['latin', 'latin-ext'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});
