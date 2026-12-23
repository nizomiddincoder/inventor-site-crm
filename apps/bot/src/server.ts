import http from 'node:http';
import { env } from './config';
import { logger } from './db';
import type { BotManager } from './manager';
import { handleAiTest } from './ai/test-chat';

/**
 * Webhook receiver: POST /telegram/webhook/<bot id>. In production Telegram
 * calls https://<site>/api/telegram/webhook/<bot id>; the web app forwards it
 * here (BOT_URL). grammY's webhookCallback checks X-Telegram-Bot-Api-Secret-Token
 * against the bot's own secret. GET /health reports the running bots, and
 * POST /internal/ai-test serves the CRM's test chat (in polling mode too).
 */
export function startWebhookServer(manager: BotManager): http.Server {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, mode: env.MODE, bots: manager.instances().length }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/internal/ai-test') {
      void handleAiTest(req, res);
      return;
    }
    const m = /^\/telegram\/webhook\/(\d{1,20})$/.exec(url.pathname);
    if (req.method !== 'POST' || !m) {
      res.writeHead(404).end();
      return;
    }
    const inst = manager.findByBotId(m[1]!);
    if (!inst?.handle) {
      // Not (or no longer) ours: answer 200 so Telegram does not keep retrying.
      req.resume();
      res.writeHead(200).end();
      return;
    }
    inst.handle(req, res).catch((err) => {
      logger.error({ err, orgId: inst.orgId }, 'webhook update failed');
      if (!res.headersSent) res.writeHead(500).end();
    });
  });
  // "::" = IPv6 + IPv4 (Railway's private network may be IPv6-only).
  // a taken port must not stop the bots themselves (polling mode needs no incoming requests)
  server.on('error', (err) => logger.warn({ err: err.message }, 'Bot HTTP server not started'));
  server.listen(env.BOT_PORT, '::', () => logger.info(`Bot webhook server on :${env.BOT_PORT}`));
  return server;
}
