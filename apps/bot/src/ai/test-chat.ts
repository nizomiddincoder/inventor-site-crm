import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { env } from '../config';
import { logger } from '../db';
import { loadOrganizationById } from '../identity';
import { aiConfig, answerMessages } from './assistant';

/**
 * POST /internal/ai-test — the CRM's test chat. The API asks the bot process, so the
 * test answers exactly as the bot would. Only the API can call it: the header is
 * derived from the secret both services share.
 */
export function internalKey(secret: string): string {
  return createHmac('sha256', secret).update('edu-crm:bot-internal:v1').digest('hex');
}

const bodySchema = z.object({
  organizationId: z.string().min(1).max(64),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })).min(1).max(20),
});

function authorised(req: IncomingMessage): boolean {
  const secret = env.BOT_TOKEN_KEY?.trim() || env.PASSWORD_VAULT_KEY?.trim() || env.JWT_SECRET;
  const given = req.headers['x-internal-key'];
  if (!secret || typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(internalKey(secret));
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handleAiTest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  try {
    if (!authorised(req)) return send(403, {});
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 200_000) return send(413, {});
    }
    const { organizationId, messages } = bodySchema.parse(JSON.parse(raw));
    const org = await loadOrganizationById(organizationId);
    const config = org ? await aiConfig(org.id, { evenIfOff: true }) : null;
    if (!org || !config) return send(400, { error: 'NO_KEY' });
    const answer = await answerMessages(config, org, messages);
    send(answer ? 200 : 502, answer ?? { error: 'NO_ANSWER' });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'AI test chat failed');
    send(400, {});
  }
}
