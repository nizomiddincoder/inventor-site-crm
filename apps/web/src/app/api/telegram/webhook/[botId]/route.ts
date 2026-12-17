import type { NextRequest } from 'next/server';

// Telegram → https://<site>/api/telegram/webhook/<bot id> → bot manager (BOT_URL, read at runtime).
// The bot process checks X-Telegram-Bot-Api-Secret-Token per bot; this route only forwards.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function botBaseUrl(): string {
  const raw = (process.env.BOT_URL ?? '').trim() || 'http://127.0.0.1:4100';
  return (/^https?:\/\//i.test(raw) ? raw : `http://${raw}`).replace(/\/+$/, '');
}

export async function POST(req: NextRequest, { params }: { params: { botId: string } }): Promise<Response> {
  if (!/^\d{1,20}$/.test(params.botId)) return new Response(null, { status: 404 });
  const headers = new Headers({ 'content-type': 'application/json' });
  const secret = req.headers.get('x-telegram-bot-api-secret-token');
  if (secret) headers.set('x-telegram-bot-api-secret-token', secret);
  try {
    const upstream = await fetch(`${botBaseUrl()}/telegram/webhook/${params.botId}`, {
      method: 'POST',
      headers,
      body: await req.text(),
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
    });
  } catch (err) {
    // Non-2xx → Telegram keeps the update and retries later (e.g. while the bot restarts).
    console.error('[telegram-webhook] bot service unreachable — is BOT_URL right?', err);
    return new Response(null, { status: 502 });
  }
}
