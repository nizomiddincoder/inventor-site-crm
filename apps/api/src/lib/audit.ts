import { prisma } from './prisma';
import { logger } from './logger';
import type { AuthContext } from '../types';

interface AuditInput {
  action: string;
  entityType?: string;
  entityId?: string;
  meta?: Record<string, unknown>;
}

/**
 * Persist an audit trail entry. Never throws — auditing must not break
 * the main flow.
 */
export async function logActivity(
  ctx: AuthContext | null,
  input: AuditInput,
  ip?: string
): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        organizationId: ctx?.organizationId ?? null,
        userId: ctx?.id ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        meta: input.meta === undefined ? undefined : (input.meta as object),
        ip,
      },
    });
  } catch (err) {
    logger.error({ err }, 'logActivity failed');
  }
}
