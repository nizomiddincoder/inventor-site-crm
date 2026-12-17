import { proxyToApi } from '@/lib/api-proxy';

// Uploaded files (logos, avatars) are served by the API.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export { proxyToApi as GET, proxyToApi as HEAD };
