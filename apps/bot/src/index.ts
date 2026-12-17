import { env } from './config';
import { prisma, logger } from './db';
import { BotManager } from './manager';
import { startScheduler } from './jobs';
import { startWebhookServer } from './server';
import { canDecryptBotTokens } from './bot-token';

export { createBot } from './create-bot';

async function waitForDatabase(): Promise<void> {
  const maxAttempts = 30;
  for (let attempt = 1; ; attempt++) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return;
    } catch (err) {
      if (attempt >= maxAttempts) throw err;
      logger.warn({ err: (err as Error).message }, `Database not ready (attempt ${attempt}/${maxAttempts}) — retrying in 2s`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

async function main(): Promise<void> {
  await waitForDatabase();
  if (!canDecryptBotTokens()) {
    logger.warn('JWT_SECRET (or BOT_TOKEN_KEY) is not set — centre bots saved in the CRM cannot be started, only BOT_TOKEN');
  }
  if (env.BOT_API_ROOT) logger.info(`Using Local Bot API Server at ${env.BOT_API_ROOT}`);

  const manager = new BotManager();
  // Webhook server first, so Telegram's first pushes after setWebhook find us listening.
  const server = env.MODE === 'webhook' ? startWebhookServer(manager) : null;
  manager.start();
  const stopJobs = startScheduler(manager);
  logger.info(`Bot manager started (${env.MODE}${env.MODE === 'webhook' ? `, ${env.WEBHOOK_BASE}` : ''})`);

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received — stopping bots`);
    stopJobs();
    server?.close();
    await manager.stopAll();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err }, 'Fatal: bot manager failed to start');
  process.exit(1);
});
