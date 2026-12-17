/** /api, /uploads and /health are proxied to the Express API by route handlers
 *  (src/app/api/[...path], src/app/uploads/[...path], src/app/health) which read
 *  API_URL at runtime — no rewrites here, those would be frozen at build time. */

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  transpilePackages: ['@edu-crm/shared'],
};

export default nextConfig;
