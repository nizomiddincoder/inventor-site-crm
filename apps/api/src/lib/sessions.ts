import { prisma } from './prisma';
import { hashToken } from './jwt';
import { describeDevice } from './device';

/**
 * Active sessions. A session = one device sign-in: its refresh token is rotated
 * on every refresh but keeps the same `sessionId`, so the list shows one row per
 * device. Ending a session revokes its token(s); the access token carries the
 * `sid` and stops working at once (middleware/auth.ts).
 */
export interface SessionView {
  id: string;
  device: string;
  ip: string | null;
  via: string | null;
  startedAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  current: boolean;
}

export async function sessionIdOfCookie(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(token) }, select: { sessionId: true } });
  return row?.sessionId ?? null;
}

export async function listSessions(userId: string, currentSessionId: string | null): Promise<SessionView[]> {
  const rows = await prisma.refreshToken.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: 'desc' },
  });
  const seen = new Set<string>();
  const out: SessionView[] = [];
  for (const r of rows) {
    if (seen.has(r.sessionId)) continue;
    seen.add(r.sessionId);
    out.push({
      id: r.sessionId,
      device: describeDevice(r.userAgent),
      ip: r.ip,
      via: r.via,
      startedAt: r.startedAt,
      lastUsedAt: r.lastUsedAt,
      expiresAt: r.expiresAt,
      current: r.sessionId === currentSessionId,
    });
  }
  return out;
}

/** Ends one session of the user. Returns false when it does not exist / is already over. */
export async function revokeSession(userId: string, sessionId: string): Promise<boolean> {
  const res = await prisma.refreshToken.updateMany({ where: { userId, sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  return res.count > 0;
}

/** Ends every session of the user except `keepSessionId`. */
export async function revokeOtherSessions(userId: string, keepSessionId: string | null): Promise<number> {
  const res = await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null, ...(keepSessionId ? { NOT: { sessionId: keepSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
  return res.count;
}
