import type { NextRequest } from 'next/server';

/**
 * Server-side proxy: browser → same-origin /api, /uploads, /health → Express API.
 *
 * This replaces next.config rewrites on purpose: rewrites are baked into the
 * build, so a web image built without API_URL (Railway, docker compose) kept
 * proxying to localhost:4000 forever and the browser got a plain-text
 * "Internal Server Error" → "Unexpected token 'I' … is not valid JSON" on login.
 * Here API_URL is read at RUNTIME, and an unreachable API yields a JSON error.
 */

const DROP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'content-length',
  'accept-encoding',
]);
const DROP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-length',
  // fetch() already decoded the body
  'content-encoding',
  'set-cookie',
]);

export const API_UNREACHABLE = 'API server is unreachable';

/** API_URL from the environment; tolerates a missing scheme and trailing slashes. */
export function apiBaseUrl(): string {
  const raw = (process.env.API_URL ?? '').trim() || 'http://localhost:4000';
  if (/^https?:\/\//i.test(raw)) return raw.replace(/\/+$/, '');
  // "api.railway.internal:4000" / "localhost:4000" → http, public domains → https
  const isPrivate = /^(localhost|127\.|\[::1\]|[^/:]+\.internal)(:|\/|$)/i.test(raw) || /^[a-z0-9-]+:\d+$/i.test(raw);
  return `${isPrivate ? 'http' : 'https'}://${raw}`.replace(/\/+$/, '');
}

function jsonError(status: number, message: string): Response {
  return Response.json({ success: false, message }, { status, headers: { 'cache-control': 'no-store' } });
}

export async function proxyToApi(req: NextRequest): Promise<Response> {
  const target = `${apiBaseUrl()}${req.nextUrl.pathname}${req.nextUrl.search}`;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!DROP_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  const host = req.headers.get('host');
  if (host) headers.set('x-forwarded-host', host);
  headers.set('x-forwarded-proto', req.nextUrl.protocol.replace(':', ''));

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  // Give up if the API has not answered (response headers) in time, so a wrong
  // API_URL / unreachable private network shows an error instead of an endless
  // spinner. Cleared once headers arrive — long downloads are not cut off.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), hasBody ? 120_000 : 30_000);
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? req.body : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: controller.signal,
      // Required by Node's fetch for a streamed request body.
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
  } catch (err) {
    const timedOut = controller.signal.aborted;
    console.error(
      `[proxy] ${req.method} ${target} ${timedOut ? 'timed out' : 'failed'} — is the API running and API_URL correct?`,
      err
    );
    return jsonError(timedOut ? 504 : 502, API_UNREACHABLE);
  } finally {
    clearTimeout(timer);
  }

  // A gateway/HTML error page from in front of the API (e.g. the API service is
  // down or restarting) — turn it into JSON the client can show.
  const contentType = upstream.headers.get('content-type') ?? '';
  if (upstream.status >= 500 && !contentType.includes('application/json')) {
    const preview = (await upstream.text().catch(() => '')).slice(0, 200);
    console.error(`[proxy] ${req.method} ${target} → ${upstream.status} (non-JSON): ${preview}`);
    return jsonError(502, API_UNREACHABLE);
  }

  const resHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROP_RESPONSE_HEADERS.has(key.toLowerCase())) resHeaders.set(key, value);
  });
  const cookies = (upstream.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  for (const cookie of cookies) resHeaders.append('set-cookie', cookie);

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: resHeaders,
  });
}
