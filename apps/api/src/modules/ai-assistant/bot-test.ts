import { createHmac } from 'node:crypto';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';

/** Calls the bot process (apps/bot/src/ai/test-chat.ts), which holds the prompt and the Claude client. */
export async function askBot(organizationId: string, messages: { role: 'user' | 'assistant'; content: string }[]) {
  const base = process.env.BOT_URL?.trim() || `http://127.0.0.1:${process.env.BOT_PORT?.trim() || 4100}`;
  const secret = process.env.BOT_TOKEN_KEY?.trim() || process.env.PASSWORD_VAULT_KEY?.trim() || env.JWT_SECRET;
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/+$/, '')}/internal/ai-test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': createHmac('sha256', secret).update('edu-crm:bot-internal:v1').digest('hex') },
      body: JSON.stringify({ organizationId, messages }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'bot service not reachable');
    throw new AppError('Bot xizmati ishlamayapti', 502);
  }
  if (!res.ok) throw new AppError('AI javob bera olmadi — API kaliti, hisobdagi mablag‘ va modelni tekshiring', 502);
  return (await res.json()) as { reply: string; handoff: boolean };
}
