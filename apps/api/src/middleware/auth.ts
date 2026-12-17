import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { verifyAccessToken } from '../lib/jwt';
import { organizationBlockReason, accessBlockedError } from '../lib/org-access';
import { UnauthorizedError, ForbiddenError } from '../lib/errors';
import { toAuthContext, hasPermission, AUTH_USER_INCLUDE } from '../types';
import type { Permission } from '@edu-crm/shared';

/** Reachable by a blocked centre's owner (expired demo / subscription). */
const BILLING_ONLY_PATHS = /^\/api\/(billing|auth\/me|auth\/account)(\/|\?|$)/;

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedError();
    }
    const payload = verifyAccessToken(header.slice('Bearer '.length));
    if (!payload) throw new UnauthorizedError('Session expired or invalid');

    // The session must still be alive: ending it (sessions list, password change, admin)
    // stops its access token at once instead of after the 15-minute lifetime.
    // Tokens issued before sessions existed have no `sid` and are left alone.
    if (payload.sid) {
      const live = await prisma.refreshToken.findFirst({
        where: { sessionId: payload.sid, userId: payload.sub, revokedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, lastUsedAt: true },
      });
      if (!live) throw new UnauthorizedError('Session ended');
      // "Last active" for the sessions list, at most once a minute.
      if (Date.now() - live.lastUsedAt.getTime() > 60_000) {
        void prisma.refreshToken.update({ where: { id: live.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
      }
    }

    // Load fresh user so role/status changes take effect immediately.
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: AUTH_USER_INCLUDE,
    });
    if (!user || user.deletedAt || user.status !== 'ACTIVE') {
      throw new UnauthorizedError('Account is inactive or no longer exists');
    }
    // Org users must belong to an organization; super admins are org-less.
    if (!user.organizationId && user.role !== 'SUPER_ADMIN') {
      throw new UnauthorizedError('Account is not linked to an organization');
    }
    const blocked = await organizationBlockReason(user.organizationId);
    if (blocked) {
      // The centre's owner may still pay: Billing and own session/account only.
      const canPay = user.role === 'ORG_ADMIN' && env.TARIFFS_ENABLED;
      if (!canPay || !BILLING_ONLY_PATHS.test(req.originalUrl)) throw accessBlockedError(blocked, canPay);
    }
    req.user = { ...toAuthContext(user), sessionId: payload.sid };
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!hasPermission(req.user, permission)) {
      next(new ForbiddenError(`Missing permission: ${permission}`));
      return;
    }
    next();
  };
}
