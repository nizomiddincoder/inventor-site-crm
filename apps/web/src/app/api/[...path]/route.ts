import { proxyToApi } from '@/lib/api-proxy';

// Same-origin /api/* → Express API (API_URL read at runtime, see lib/api-proxy.ts).
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export {
  proxyToApi as GET,
  proxyToApi as POST,
  proxyToApi as PUT,
  proxyToApi as PATCH,
  proxyToApi as DELETE,
  proxyToApi as OPTIONS,
  proxyToApi as HEAD,
};
