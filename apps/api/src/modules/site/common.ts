import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { Permission } from '@edu-crm/shared';
import { ForbiddenError, UnauthorizedError } from '../../lib/errors';
import { hasPermission } from '../../types';
import { cleanText, cleanTranslations, safeUrl } from '../../lib/text';

/** Passes when the user has at least one of the permissions. */
export function requireAny(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(new UnauthorizedError());
    if (!permissions.some((p) => hasPermission(req.user!, p))) {
      return next(new ForbiddenError(`Missing permission: ${permissions.join(' | ')}`));
    }
    next();
  };
}

/** Optional plain text (tags stripped); '' → null. */
export const text = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : cleanText(v)));

/** Required one-line text. */
export const line = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .transform((v) => cleanText(v) ?? '');

export const url = z
  .string()
  .max(1000)
  .nullish()
  .transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === null || v.trim() === '') return null;
    const safe = safeUrl(v);
    if (!safe) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Must be an https:// link or an uploaded file' });
      return z.NEVER;
    }
    return safe;
  });

export const translations = z
  .record(z.string(), z.record(z.string(), z.string().max(20000)))
  .nullish()
  .transform((v) => (v === undefined ? undefined : cleanTranslations(v)));

export const intOrNull = (max: number) => z.coerce.number().int().min(0).max(max).nullish();

export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Only latin letters, digits and dashes')
  .max(80);

/** Social links object { telegram: url, … } — only http(s) values are kept. */
export const socials = z
  .record(z.string().max(30), z.string().max(300))
  .nullish()
  .transform((v) => {
    if (!v) return v ?? undefined;
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v)) {
      const s = safeUrl(val);
      if (s) out[k] = s;
    }
    return out;
  });

/** Prisma JSON input: null → DbNull handled by callers via `jsonOrNull`. */
export function jsonOrUndefined<T>(v: T | null | undefined) {
  return v === undefined ? undefined : (v ?? undefined);
}
