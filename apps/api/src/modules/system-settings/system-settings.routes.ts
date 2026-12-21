import { Router, type Request } from 'express';
import { Role, SYSTEM_SETTING_KEYS, systemSettingDef } from '@edu-crm/shared';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok } from '../../lib/response';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { requirePermission } from '../../middleware/auth';
import { logActivity } from '../../lib/audit';
import {
  clearSystemSetting,
  generateSecret,
  listSystemSettings,
  revealSystemSetting,
  setSystemSetting,
  SystemSettingError,
} from '../../lib/system-settings';

/**
 * CRM → Settings → Integrations. These values are shared by the whole installation (the
 * Instagram account, mail provider, webhook secrets …), so only the platform owner or the
 * Admin of the main centre may read or change them — a centre that signed up on its own
 * must not be able to touch them. The main centre is the one named in SITE_ORG_SLUG,
 * otherwise the oldest centre (the one this installation was made for).
 */
export const systemSettingsRouter = Router();

/** SITE_ORG_SLUG's centre when it exists, otherwise the oldest active centre. */
async function mainOrganizationId(): Promise<string | null> {
  if (env.SITE_ORG_SLUG) {
    const named = await prisma.organization.findUnique({ where: { slug: env.SITE_ORG_SLUG }, select: { id: true, deletedAt: true } });
    if (named && !named.deletedAt) return named.id;
  }
  const first = await prisma.organization.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  return first?.id ?? null;
}

async function assertPlatformAdmin(req: Request): Promise<void> {
  const user = req.user!;
  if (user.role === Role.SUPER_ADMIN) return;
  if (!user.organizationId) throw new ForbiddenError();
  if ((await mainOrganizationId()) === user.organizationId) return;
  throw new ForbiddenError('Bu sozlamalarni faqat asosiy markaz admini o‘zgartira oladi');
}

systemSettingsRouter.use(requirePermission('settings.manage'));
systemSettingsRouter.use(asyncHandler(async (req, _res, next) => {
  await assertPlatformAdmin(req);
  next();
}));

function keyOf(req: Request): string {
  const key = String(req.params.key ?? '');
  if (!SYSTEM_SETTING_KEYS.has(key)) throw new NotFoundError('Sozlama topilmadi');
  return key;
}

/** Every setting with where its value comes from (db | env | default | none). Secrets are never returned. */
systemSettingsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    ok(res, await listSystemSettings());
  })
);

/** Groups and channels the bot has been added to — choices for "arizalar guruhi" / "yangiliklar kanali". */
systemSettingsRouter.get(
  '/telegram-chats',
  asyncHandler(async (req, res) => {
    const orgId = req.user!.organizationId;
    const rows = await prisma.broadcastChannel.findMany({
      where: { active: true, ...(orgId ? { organizationId: orgId } : {}) },
      orderBy: { title: 'asc' },
      select: { chatId: true, title: true, type: true },
    });
    ok(res, rows.map((r) => ({ chatId: r.chatId.toString(), title: r.title, type: r.type })));
  })
);

systemSettingsRouter.put(
  '/:key',
  asyncHandler(async (req, res) => {
    const key = keyOf(req);
    try {
      await setSystemSetting(key, (req.body as { value?: unknown })?.value, req.user!.id);
    } catch (err) {
      if (err instanceof SystemSettingError) throw new BadRequestError(err.message);
      throw err;
    }
    await logActivity(req.user!, { action: 'SYSTEM_SETTING_UPDATE', entityType: 'SystemSetting', entityId: key }, req.ip);
    ok(res, { key }, { message: 'Saqlandi' });
  })
);

/** Random secret (webhook secrets). The new value is returned once so it can be copied into ManyChat / Meta. */
systemSettingsRouter.post(
  '/:key/generate',
  asyncHandler(async (req, res) => {
    const key = keyOf(req);
    const def = systemSettingDef(key)!;
    if (!def.generate) throw new BadRequestError('Bu sozlama uchun tasodifiy qiymat yaratib bo‘lmaydi');
    const value = generateSecret();
    await setSystemSetting(key, value, req.user!.id);
    await logActivity(req.user!, { action: 'SYSTEM_SETTING_GENERATE', entityType: 'SystemSetting', entityId: key }, req.ip);
    ok(res, { key, value }, { message: 'Yangi sir yaratildi — nusxalab oling' });
  })
);

/** Only webhook-type secrets (def.revealable) can be read back; tokens and passwords are write-only. */
systemSettingsRouter.get(
  '/:key/reveal',
  asyncHandler(async (req, res) => {
    const key = keyOf(req);
    const value = await revealSystemSetting(key);
    if (value === null) throw new NotFoundError('Qiymat yo‘q yoki ko‘rsatib bo‘lmaydi');
    ok(res, { key, value });
  })
);

systemSettingsRouter.delete(
  '/:key',
  asyncHandler(async (req, res) => {
    const key = keyOf(req);
    await clearSystemSetting(key);
    await logActivity(req.user!, { action: 'SYSTEM_SETTING_CLEAR', entityType: 'SystemSetting', entityId: key }, req.ip);
    ok(res, { key }, { message: 'Tozalandi — Railway o‘zgaruvchisi (bo‘lsa) ishlatiladi' });
  })
);
