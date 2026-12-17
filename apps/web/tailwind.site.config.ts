import type { Config } from 'tailwindcss';
import base from './tailwind.config';

/**
 * The public website compiles its own, much smaller stylesheet (src/app/(site)/site.css → @config):
 * same theme, but only the classes the site's files use — the CRM's classes stay out of it.
 */
const config: Config = {
  ...base,
  content: [
    './src/app/(site)/**/*.{ts,tsx}',
    './src/app/legacy-redirect/**/*.{ts,tsx}',
    './src/components/public/**/*.{ts,tsx}',
    './src/lib/site/**/*.{ts,tsx}',
  ],
};

export default config;
