import { Router } from 'express';
import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok, requireOrgId } from '../../lib/response';
import { AppError, NotFoundError } from '../../lib/errors';
import { requirePermission } from '../../middleware/auth';
import { env } from '../../config/env';

/**
 * POST /api/students/:id/telegram-link — one-time t.me/<bot>?start=link_<token> link.
 * The student opens it, the bot ties their Telegram to this CRM profile (no phone match
 * needed) and from then on sends reminders and surveys. Only the sha256 of the token is
 * stored; a new link replaces the unused old ones. Valid 7 days.
 */
export const studentTelegramLinkRouter = Router({ mergeParams: true });

const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashLinkToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

studentTelegramLinkRouter.post(
  '/',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const student = await prisma.student.findFirst({
      where: { id: String(req.params.id), organizationId: orgId, deletedAt: null },
      select: { id: true, fullName: true },
    });
    if (!student) throw new NotFoundError('Student not found');
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { botUsername: true } });
    const bot = (org?.botUsername ?? env.TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, '');
    if (!bot) throw new AppError('Connect the Telegram bot first (Settings → Telegram bot)', 409, undefined, 'BOT_NOT_CONNECTED');

    const token = crypto.randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + TTL_MS);
    await prisma.$transaction([
      prisma.telegramLinkToken.deleteMany({ where: { studentId: student.id, usedAt: null } }),
      prisma.telegramLinkToken.create({
        data: { organizationId: orgId, studentId: student.id, tokenHash: hashLinkToken(token), createdById: req.user!.id, expiresAt },
      }),
    ]);
    const linked = await prisma.telegramAccount.count({ where: { organizationId: orgId, studentId: student.id } });
    ok(res, { url: `https://t.me/${bot}?start=link_${token}`, expiresAt, alreadyLinked: linked > 0 }, { status: 201 });
  })
);
