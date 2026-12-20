import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { finishEndedGroups, finishTrials } from './lib/trials';
import { scanOverduePayments } from './lib/notifications';
import { runPublisher } from './lib/post-publisher';
import { checkMetaToken } from './lib/meta';
import { startSystemSettings } from './lib/system-settings';
import { runEngagementJobs } from './lib/engagement';
import bcrypt from 'bcryptjs';

const ENV_ADMIN_ACTION = 'system.env_admin_applied';

/**
 * Admin login from environment variables (Railway-friendly).
 * SEED_ADMIN_EMAIL + SEED_ADMIN_PASSWORD (+ optional SEED_ADMIN_NAME,
 * SEED_ORG_SLUG / SEED_ORG_NAME):
 *  - applied ONCE: an ORG_ADMIN with these credentials is created (or, if the
 *    email already exists, left as is). After that the admin changes the
 *    email/password in Settings → My account and restarts don't undo it;
 *  - SEED_ADMIN_FORCE=true applies them on every boot: password reset,
 *    account re-activated, all sessions revoked (recovery). Remove it afterwards.
 * Organization for a new admin: SEED_ORG_SLUG, else the only existing
 * organization, else a new one named SEED_ORG_NAME.
 */
async function ensureEnvAdmin(): Promise<void> {
  const email = env.SEED_ADMIN_EMAIL;
  const password = env.SEED_ADMIN_PASSWORD;
  if (!email || !password) return;

  if (!env.SEED_ADMIN_FORCE) {
    const applied = await prisma.activityLog.findFirst({ where: { action: ENV_ADMIN_ACTION }, select: { id: true } });
    if (applied) {
      logger.info('Env admin already applied earlier — skipped (set SEED_ADMIN_FORCE=true to re-apply)');
      return;
    }
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (env.SEED_ADMIN_FORCE) {
      await prisma.$transaction([
        prisma.user.update({
          where: { id: existing.id },
          data: { passwordHash: await bcrypt.hash(password, 10), status: 'ACTIVE', deletedAt: null },
        }),
        prisma.refreshToken.updateMany({
          where: { userId: existing.id, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      logger.warn(`SEED_ADMIN_FORCE: password of ${email} reset from environment variables — remove SEED_ADMIN_FORCE now`);
    } else {
      logger.info(`SEED_ADMIN_EMAIL ${email} already exists — left unchanged`);
    }
    await markEnvAdminApplied(existing.organizationId, existing.id, email);
    return;
  }

  // Platform owner: no organization of its own, manages every centre (/platform).
  if (env.SEED_ADMIN_ROLE === 'SUPER_ADMIN') {
    const owner = await prisma.user.create({
      data: {
        organizationId: null,
        fullName: env.SEED_ADMIN_NAME || 'Platform admin',
        email,
        passwordHash: await bcrypt.hash(password, 10),
        role: 'SUPER_ADMIN',
      },
    });
    await markEnvAdminApplied(null, owner.id, email);
    logger.info(`Created platform admin ${owner.email} from environment variables`);
    return;
  }

  let orgId: string | null = null;
  if (env.SEED_ORG_SLUG) {
    const bySlug = await prisma.organization.findFirst({
      where: { slug: env.SEED_ORG_SLUG, deletedAt: null },
      select: { id: true },
    });
    if (!bySlug) {
      logger.error(`SEED_ORG_SLUG "${env.SEED_ORG_SLUG}" not found — env admin not created`);
      return;
    }
    orgId = bySlug.id;
  } else {
    const orgs = await prisma.organization.findMany({ where: { deletedAt: null }, select: { id: true }, take: 2 });
    if (orgs.length === 1) orgId = orgs[0].id;
  }
  if (!orgId) orgId = (await createOrganization()).id;

  const admin = await prisma.user.create({
    data: {
      organizationId: orgId,
      fullName: env.SEED_ADMIN_NAME || 'Administrator',
      email,
      passwordHash: await bcrypt.hash(password, 10),
      role: 'ORG_ADMIN',
    },
  });
  await markEnvAdminApplied(orgId, admin.id, email);
  logger.info(`Created admin ${admin.email} from environment variables`);
}

async function markEnvAdminApplied(organizationId: string | null, userId: string, email: string): Promise<void> {
  await prisma.activityLog.create({
    data: {
      organizationId,
      userId: null,
      action: ENV_ADMIN_ACTION,
      entityType: 'User',
      entityId: userId,
      meta: { email, force: env.SEED_ADMIN_FORCE },
    },
  });
}

async function createOrganization() {
  const orgName = env.SEED_ORG_NAME || 'My Education Center';
  const baseSlug =
    orgName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40) || 'org';
  let slug = baseSlug;
  let attempt = 1;
  while (await prisma.organization.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${baseSlug}-${attempt++}`;
  }

  const org = await prisma.organization.create({ data: { name: orgName, slug } });
  logger.info(`Created organization "${orgName}" (${slug}) for the env admin`);
  return org;
}

async function main(): Promise<void> {
  // Wait for the database instead of crash-looping when Postgres is still
  // starting up (fresh boot / restart on the same machine).
  const maxAttempts = 30;
  for (let attempt = 1; ; attempt++) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      break;
    } catch (err) {
      if (attempt >= maxAttempts) throw err;
      logger.warn(
        { err: (err as Error).message },
        `Database not ready (attempt ${attempt}/${maxAttempts}) — retrying in 1s`
      );
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  logger.info('Database connection OK');

  await ensureEnvAdmin();
  // Integration settings saved in CRM → Settings → Integrations override the Railway variables.
  await startSystemSettings();

  const app = createApp();
  const onListen = () => {
    logger.info(`API listening on http://${env.HOST ?? '[::]'}:${env.PORT} (${env.NODE_ENV})`);
  };
  const server = env.HOST ? app.listen(env.PORT, env.HOST, onListen) : app.listen(env.PORT, onListen);

  // Periodic debt/overdue scan (deduplicated per day inside the scan itself)
  const scan = async () => {
    try {
      await scanOverduePayments();
    } catch (err) {
      logger.error({ err }, 'Overdue payment scan failed');
    }
  };
  await scan();
  const scanTimer = setInterval(scan, 6 * 60 * 60 * 1000);
  scanTimer.unref?.();

  // Trial lessons: a collecting group goes live once its lessons have been held
  const trials = async () => {
    try {
      await finishTrials();
      await finishEndedGroups();
    } catch (err) {
      logger.error({ err }, 'Trial lessons check failed');
    }
  };
  await trials();
  const trialTimer = setInterval(trials, 5 * 60 * 1000);
  trialTimer.unref?.();

  // Scheduled posts + Telegram / Instagram copies (every minute)
  const publishTimer = setInterval(() => void runPublisher(), 60 * 1000);
  publishTimer.unref?.();
  void runPublisher();

  // Lead SLA (15 min), next-call reminders, absence notices, module / course end surveys
  const engageTimer = setInterval(() => void runEngagementJobs(), 60 * 1000);
  engageTimer.unref?.();

  // Instagram token: validity / expiry check twice a day, Admins warned 7 days ahead
  const metaCheck = () => void checkMetaToken().catch((err) => logger.error({ err }, 'Instagram token check failed'));
  const metaTimer = setInterval(metaCheck, 12 * 60 * 60 * 1000);
  metaTimer.unref?.();
  setTimeout(metaCheck, 30_000).unref();

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received — shutting down`);
    clearInterval(scanTimer);
    clearInterval(publishTimer);
    clearInterval(metaTimer);
    clearInterval(engageTimer);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err }, 'Fatal: failed to start API');
  process.exit(1);
});
