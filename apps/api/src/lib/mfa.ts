import { prisma } from './prisma';
import { AppError } from './errors';
import { decryptPassword, encryptPassword } from './password-vault';
import { hashRecoveryCode, looksLikeRecoveryCode, verifyTotp, generateRecoveryCodes } from './totp';

/**
 * Second-factor checks shared by sign-in, password reset and the security settings.
 * A code is either a 6-digit authenticator code or a one-time recovery code.
 */
const MAX_FAILURES = 6;
const LOCK_MS = 10 * 60 * 1000;
const failures = new Map<string, { count: number; resetAt: number }>();

function assertNotLocked(userId: string): void {
  const e = failures.get(userId);
  if (e && e.resetAt > Date.now() && e.count >= MAX_FAILURES) {
    throw new AppError('Too many wrong codes. Try again in 10 minutes.', 429);
  }
}

function recordFailure(userId: string): void {
  const now = Date.now();
  const e = failures.get(userId);
  if (!e || e.resetAt <= now) failures.set(userId, { count: 1, resetAt: now + LOCK_MS });
  else e.count++;
  if (failures.size > 5000) for (const [k, v] of failures) if (v.resetAt <= now) failures.delete(k);
}

export interface MfaUser {
  id: string;
  totpSecretEnc: string | null;
  totpEnabledAt: Date | null;
  totpLastStep: number | null;
}

export const isMfaEnabled = (u: { totpEnabledAt: Date | null }) => u.totpEnabledAt !== null;

/** Verifies (and consumes) an authenticator or recovery code. Throws 429 after too many wrong tries. */
export async function checkSecondFactor(user: MfaUser, code: string): Promise<boolean> {
  assertNotLocked(user.id);
  const secret = decryptPassword(user.totpSecretEnc);
  if (!secret) return false;
  const trimmed = code.trim();

  if (looksLikeRecoveryCode(trimmed) && !/^\d{6}$/.test(trimmed.replace(/\s+/g, ''))) {
    const hit = await prisma.recoveryCode.findFirst({
      where: { userId: user.id, usedAt: null, codeHash: hashRecoveryCode(trimmed) },
      select: { id: true },
    });
    if (hit) {
      // Atomic claim: one recovery code works exactly once.
      const claimed = await prisma.recoveryCode.updateMany({ where: { id: hit.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count === 1) {
        failures.delete(user.id);
        return true;
      }
    }
    recordFailure(user.id);
    return false;
  }

  const step = verifyTotp(secret, trimmed, user.totpLastStep);
  if (step === null) {
    recordFailure(user.id);
    return false;
  }
  // Atomic: the same step cannot be accepted twice, even by two parallel requests.
  const claimed = await prisma.user.updateMany({
    where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
    data: { totpLastStep: step },
  });
  if (claimed.count !== 1) {
    recordFailure(user.id);
    return false;
  }
  failures.delete(user.id);
  return true;
}

/** Replaces all recovery codes with a fresh set; returns the plain codes (shown once). */
export async function issueRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes(10);
  await prisma.$transaction([
    prisma.recoveryCode.deleteMany({ where: { userId } }),
    prisma.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })) }),
  ]);
  return codes;
}

export const sealSecret = encryptPassword;
