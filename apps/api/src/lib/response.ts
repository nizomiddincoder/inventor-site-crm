import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ApiMeta } from '@edu-crm/shared';
import { BadRequestError } from './errors';

export function ok(
  res: Response,
  data: unknown,
  opts: { message?: string; meta?: ApiMeta; status?: number } = {}
) {
  res.status(opts.status ?? 200).json({
    success: true,
    data,
    ...(opts.message ? { message: opts.message } : {}),
    ...(opts.meta ? { meta: opts.meta } : {}),
  });
}

export function created(res: Response, data: unknown, message?: string) {
  ok(res, data, { status: 201, message: message ?? 'Created successfully' });
}

/** Wrap async route handlers so rejections reach the central error handler. */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

export interface PaginationParams {
  page: number;
  limit: number;
  skip: number;
  take: number;
}

export function parsePagination(query: Record<string, unknown>): PaginationParams {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limitRaw = Number.parseInt(String(query.limit ?? '20'), 10) || 20;
  const limit = Math.min(100, Math.max(1, limitRaw));
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

export function toMeta(total: number, page: number, limit: number): ApiMeta {
  return { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export function parseDate(value: unknown, fallback?: Date): Date {
  if (value === undefined || value === null || value === '') {
    if (fallback) return fallback;
    throw new BadRequestError('Date is required');
  }
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new BadRequestError(`Invalid date: ${value}`);
  return d;
}

export function optionalDate(value: unknown): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new BadRequestError(`Invalid date: ${value}`);
  return d;
}

/**
 * Org scope for reads: org users are pinned to their organization;
 * super admins get a global view (undefined = all organizations) unless
 * they explicitly pass ?organizationId=.
 */
export function resolveOrganizationId(
  user: { organizationId: string | null },
  queryOrganizationId?: unknown
): string | undefined {
  if (user.organizationId) return user.organizationId;
  if (typeof queryOrganizationId === 'string' && queryOrganizationId.length > 0) {
    return queryOrganizationId;
  }
  return undefined;
}

/** Org scope for creates/mutations: an organization is mandatory. */
export function requireOrgId(
  user: { organizationId: string | null },
  queryOrganizationId?: unknown
): string {
  const orgId = resolveOrganizationId(user, queryOrganizationId);
  if (!orgId) {
    throw new BadRequestError(
      'organizationId is required for this operation (super admins must pass ?organizationId=)'
    );
  }
  return orgId;
}
