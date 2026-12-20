import type { IncomingMessage, ServerResponse } from 'node:http';
import { Bot, GrammyError, webhookCallback } from 'grammy';
import { env } from './config';
import { prisma, logger } from './db';
import type { BotContext } from './context';
import { loadOrganization, loadOrganizationById, type OrgInfo } from './identity';
import { ALLOWED_UPDATES, createBot } from './create-bot';
import { RateLimiter } from './broadcast/rate-limit';
import { BroadcastWorker } from './broadcast/worker';
import { sendContent } from './broadcast/content';
import { reportText } from './features/broadcast';
import { botIdOf, decryptBotToken, webhookSecretFor } from './bot-token';
import { loadSystemSettings } from './system-settings';
import { webAppUrl } from './webapp';

/**
 * Bot manager: runs one grammY bot per centre that connected its own bot in
 * CRM → Settings → Telegram bot (Organization.botToken), plus the optional
 * legacy BOT_TOKEN/BOT_ORG_SLUG bot. Every BOT_SYNC_SECONDS it re-reads the
 * database and starts / restarts / stops bots to match. A failing bot (token
 * revoked, used elsewhere) is marked botStatus=ERROR with the reason, shown in
 * the CRM; the other centres are not affected.
 */

const ORG_CACHE_MS = 5 * 60 * 1000;

export interface BotInstance {
  orgId: string;
  botId: string;
  username: string;
  token: string;
  legacy: boolean;
  bot: Bot<BotContext>;
  limiter: RateLimiter;
  worker: BroadcastWorker;
  getOrg: () => Promise<OrgInfo>;
  /** Webhook mode: handles one update (Node http request/response). */
  handle?: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  webhookSecret: string;
}

interface Desired {
  orgId: string;
  token: string;
  legacy: boolean;
}

/** Reasons stored in Organization.botError — English, translated in the CRM. */
export const BOT_ERRORS = {
  DECRYPT: 'The saved token could not be read. Enter the bot token again.',
  REJECTED: 'Telegram rejected the token (it was revoked or changed in @BotFather). Enter the new token.',
  CONFLICT: 'This bot is used by another program or server. Stop it there, then save the token again.',
} as const;

function orgGetter(orgId: string, first: OrgInfo): () => Promise<OrgInfo> {
  let org = first;
  let loadedAt = Date.now();
  return async () => {
    if (Date.now() - loadedAt > ORG_CACHE_MS) {
      org = (await loadOrganizationById(orgId)) ?? org;
      loadedAt = Date.now();
    }
    return org;
  };
}

export class BotManager {
  private readonly byOrg = new Map<string, BotInstance>();
  private readonly byBotId = new Map<string, BotInstance>();
  /** Orgs whose last start failed for a network reason — retried on the next sync. */
  private syncing = false;
  private timer: NodeJS.Timeout | null = null;

  instances(): BotInstance[] {
    return [...this.byOrg.values()];
  }

  findByBotId(botId: string): BotInstance | undefined {
    return this.byBotId.get(botId);
  }

  start(): void {
    void this.sync();
    this.timer = setInterval(() => void this.sync(), env.BOT_SYNC_SECONDS * 1000);
    this.timer.unref?.();
  }

  async stopAll(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await Promise.all(this.instances().map((i) => this.stopInstance(i, false)));
  }

  /** Bring the running bots in line with the database. Never throws. */
  async sync(): Promise<void> {
    if (this.syncing) return;
    this.syncing = true;
    try {
      await loadSystemSettings();
      const desired = await this.desired();
      const wanted = new Map(desired.map((d) => [d.orgId, d]));

      // Stop bots that were disconnected or whose token changed.
      for (const inst of this.instances()) {
        const d = wanted.get(inst.orgId);
        if (!d || d.token !== inst.token) await this.stopInstance(inst, !d);
      }
      // Start the missing ones (sequentially: keeps Telegram calls gentle at boot).
      for (const d of desired) {
        if (!this.byOrg.has(d.orgId)) await this.startInstance(d);
      }
    } catch (err) {
      logger.error({ err }, 'bot sync failed');
    } finally {
      this.syncing = false;
    }
  }

  private async desired(): Promise<Desired[]> {
    const rows = await prisma.organization.findMany({
      where: { deletedAt: null, botStatus: 'ACTIVE', botToken: { not: null } },
      select: { id: true, botToken: true },
    });
    const out: Desired[] = [];
    const usedBotIds = new Set<string>();
    for (const r of rows) {
      const token = decryptBotToken(r.botToken);
      if (!token) {
        await this.markError(r.id, BOT_ERRORS.DECRYPT);
        continue;
      }
      out.push({ orgId: r.id, token, legacy: false });
      usedBotIds.add(botIdOf(token));
    }
    // Legacy env bot, for its centre only if that centre has no bot of its own.
    if (env.BOT_TOKEN && env.BOT_ORG_SLUG) {
      try {
        const org = await loadOrganization(env.BOT_ORG_SLUG);
        if (!out.some((d) => d.orgId === org.id) && !usedBotIds.has(botIdOf(env.BOT_TOKEN))) {
          out.push({ orgId: org.id, token: env.BOT_TOKEN, legacy: true });
        }
      } catch (err) {
        logger.warn({ err: (err as Error).message }, 'legacy BOT_TOKEN ignored');
      }
    }
    return out;
  }

  private async markError(orgId: string, reason: string): Promise<void> {
    await prisma.organization
      .updateMany({ where: { id: orgId, botStatus: 'ACTIVE' }, data: { botStatus: 'ERROR', botError: reason } })
      .catch((err) => logger.error({ err }, 'could not save bot error'));
  }

  private async startInstance(d: Desired): Promise<void> {
    const first = await loadOrganizationById(d.orgId);
    if (!first) return;
    const getOrg = orgGetter(d.orgId, first);
    // Telegram's limit is per bot, so every bot gets its own limiter.
    const limiter = new RateLimiter(env.BROADCAST_RATE_PER_SECOND);
    let worker: BroadcastWorker | null = null;
    const bot = createBot(d.token, getOrg, { limiter, onBroadcastQueued: () => worker?.poke(), apiRoot: env.BOT_API_ROOT });

    try {
      await bot.init(); // getMe
    } catch (err) {
      if (err instanceof GrammyError && (err.error_code === 401 || err.error_code === 404)) {
        if (!d.legacy) await this.markError(d.orgId, BOT_ERRORS.REJECTED);
        logger.warn({ orgId: d.orgId }, 'bot token rejected by Telegram');
      } else {
        logger.warn({ orgId: d.orgId, err: (err as Error).message }, 'bot start failed — retrying on next sync');
      }
      return;
    }
    const me = bot.botInfo;
    const webhookSecret = webhookSecretFor(d.token);

    worker = new BroadcastWorker(async () => d.orgId, {
      limiter,
      send: (content, chatId) => sendContent(bot.api, chatId, content),
      report: async (b, stats) => {
        await bot.api.sendMessage(String(b.adminChatId), reportText(b, stats, (await getOrg()).timezone), { parse_mode: 'HTML' });
      },
    });

    const inst: BotInstance = {
      orgId: d.orgId,
      botId: String(me.id),
      username: me.username,
      token: d.token,
      legacy: d.legacy,
      bot,
      limiter,
      worker,
      getOrg,
      webhookSecret,
    };

    try {
      await bot.api.setMyCommands([
        { command: 'start', description: 'Boshlash' },
        { command: 'menu', description: 'Menyuni yangilash' },
        { command: 'logout', description: 'Hisobni botdan uzish' },
      ]);
      // Menu button next to the message box: opens the person's page (Mini App).
      const url = webAppUrl(me.id);
      if (url) {
        await bot.api
          .setChatMenuButton({ menu_button: { type: 'web_app', text: 'Sahifam', web_app: { url } } })
          .catch((err) => logger.warn({ orgId: d.orgId, err: (err as Error).message }, 'menu button not set'));
      }
      if (env.MODE === 'webhook') {
        const cb = webhookCallback(bot, 'http', {
          secretToken: webhookSecret,
          // Long handlers (sending materials) must not make Telegram retry the update.
          onTimeout: 'return',
          timeoutMilliseconds: 9_000,
        });
        inst.handle = async (req, res) => {
          await cb(req, res);
        };
        await bot.api.setWebhook(`${env.WEBHOOK_BASE}/api/telegram/webhook/${me.id}`, {
          secret_token: webhookSecret,
          allowed_updates: [...ALLOWED_UPDATES],
          max_connections: 20,
        });
      } else {
        await bot.api.deleteWebhook();
        void bot
          .start({ allowed_updates: [...ALLOWED_UPDATES], drop_pending_updates: false })
          .catch(async (err) => {
            if (err instanceof GrammyError && err.error_code === 409) {
              logger.warn({ orgId: d.orgId, bot: me.username }, 'bot is polled elsewhere (409)');
              if (!d.legacy) await this.markError(d.orgId, BOT_ERRORS.CONFLICT);
            } else {
              logger.error({ orgId: d.orgId, err: (err as Error).message }, 'polling stopped');
            }
            if (this.byOrg.get(d.orgId) === inst) await this.stopInstance(inst, false);
          });
      }
    } catch (err) {
      logger.warn({ orgId: d.orgId, err: (err as Error).message }, 'bot setup failed — retrying on next sync');
      return;
    }

    worker.start();
    this.byOrg.set(d.orgId, inst);
    this.byBotId.set(inst.botId, inst);

    if (!d.legacy) {
      await prisma.organization
        .updateMany({
          where: { id: d.orgId, botStatus: 'ACTIVE' },
          data: { botUsername: me.username, botTelegramId: String(me.id), botError: null },
        })
        .catch(() => undefined);
    }
    logger.info({ orgId: d.orgId, bot: `@${me.username}`, mode: env.MODE, legacy: d.legacy }, 'bot started');
  }

  private async stopInstance(inst: BotInstance, disconnected: boolean): Promise<void> {
    this.byOrg.delete(inst.orgId);
    if (this.byBotId.get(inst.botId) === inst) this.byBotId.delete(inst.botId);
    inst.worker.stop(); // a sending broadcast resumes from its PENDING rows later
    try {
      if (inst.bot.isRunning()) await inst.bot.stop();
      // The centre removed the bot: stop Telegram from pushing updates to us.
      if (disconnected && env.MODE === 'webhook') await inst.bot.api.deleteWebhook();
    } catch (err) {
      logger.warn({ orgId: inst.orgId, err: (err as Error).message }, 'bot stop failed');
    }
    logger.info({ orgId: inst.orgId, bot: `@${inst.username}`, disconnected }, 'bot stopped');
  }
}
