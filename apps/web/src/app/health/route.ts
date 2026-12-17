import { proxyToApi } from '@/lib/api-proxy';

// /health shows the API status through the web domain (handy for checking API_URL).
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export { proxyToApi as GET };
