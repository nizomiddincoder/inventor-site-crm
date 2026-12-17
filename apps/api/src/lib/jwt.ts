import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import type { Role } from '@prisma/client';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: Role;
  organizationId: string | null;
  /** Session (device sign-in) this token belongs to — ending the session ends the token. */
  sid?: string;
}

/** Short-lived proof that the password step passed; exchanged for a session after the 2FA code. */
export function signMfaToken(userId: string, remember: boolean): string {
  return jwt.sign({ sub: userId, remember, purpose: 'mfa' }, env.JWT_SECRET, { expiresIn: '5m', issuer: 'edu-crm', algorithm: 'HS256' });
}

export function verifyMfaToken(token: string): { userId: string; remember: boolean } | null {
  try {
    const d = jwt.verify(token, env.JWT_SECRET, { issuer: 'edu-crm', algorithms: ['HS256'] });
    if (typeof d === 'string' || d.purpose !== 'mfa' || !d.sub) return null;
    return { userId: d.sub, remember: Boolean(d.remember) };
  } catch {
    return null;
  }
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const opts: SignOptions = {
    expiresIn: env.JWT_ACCESS_TTL as SignOptions['expiresIn'],
    issuer: 'edu-crm',
    algorithm: 'HS256',
  };
  return jwt.sign(payload, env.JWT_SECRET, opts);
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { issuer: 'edu-crm', algorithms: ['HS256'] });
    if (typeof decoded === 'string') return null;
    if (!decoded.sub || !decoded.role) return null;
    return decoded as unknown as AccessTokenPayload;
  } catch {
    return null;
  }
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function refreshExpiry(remember: boolean): Date {
  const days = remember ? env.JWT_REFRESH_TTL_REMEMBER_DAYS : env.JWT_REFRESH_TTL_DAYS;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}
