import { prisma } from './prisma';
import { logger } from './logger';
import { NotificationType, Role } from '@edu-crm/shared';

interface NotifyInput {
  type: NotificationType;
  title: string;
  message?: string;
  entityType?: string;
  entityId?: string;
}

/** Notify all ACTIVE users with the given roles in an organization. */
export async function notifyOrgRoles(
  organizationId: string,
  roles: Role[],
  input: NotifyInput
): Promise<void> {
  try {
    const users = await prisma.user.findMany({
      where: { organizationId, status: 'ACTIVE', deletedAt: null, role: { in: roles } },
      select: { id: true },
    });
    if (users.length === 0) return;
    await prisma.notification.createMany({
      data: users.map((u) => ({
        organizationId,
        userId: u.id,
        type: input.type,
        title: input.title,
        message: input.message,
        entityType: input.entityType,
        entityId: input.entityId,
      })),
    });
  } catch (err) {
    logger.error({ err }, 'notifyOrgRoles failed');
  }
}

/** Notify a single user. */
export async function notifyUser(
  organizationId: string,
  userId: string,
  input: NotifyInput
): Promise<void> {
  try {
    await prisma.notification.create({
      data: {
        organizationId,
        userId,
        type: input.type,
        title: input.title,
        message: input.message,
        entityType: input.entityType,
        entityId: input.entityId,
      },
    });
  } catch (err) {
    logger.error({ err }, 'notifyUser failed');
  }
}

export const ORG_MANAGER_ROLES: Role[] = [Role.ORG_ADMIN, Role.MANAGER, Role.OPERATOR];

export function notifyNewLead(organizationId: string, leadName: string, leadId: string) {
  return notifyOrgRoles(organizationId, ORG_MANAGER_ROLES, {
    type: NotificationType.NEW_LEAD,
    title: 'New lead',
    message: `${leadName} was added to the pipeline`,
    entityType: 'Lead',
    entityId: leadId,
  });
}

export function notifyNewStudent(organizationId: string, studentName: string, studentId: string) {
  return notifyOrgRoles(organizationId, ORG_MANAGER_ROLES, {
    type: NotificationType.NEW_STUDENT,
    title: 'New student',
    message: `${studentName} was enrolled`,
    entityType: 'Student',
    entityId: studentId,
  });
}

export function notifyPaymentReceived(
  organizationId: string,
  studentName: string,
  amount: number,
  paymentId: string
) {
  return notifyOrgRoles(organizationId, ORG_MANAGER_ROLES, {
    type: NotificationType.PAYMENT_RECEIVED,
    title: 'Payment received',
    message: `${studentName} paid ${formatSum(amount)} so‘m`,
    entityType: 'Payment',
    entityId: paymentId,
  });
}

export function notifyNewGroup(organizationId: string, groupName: string, groupId: string) {
  return notifyOrgRoles(organizationId, ORG_MANAGER_ROLES, {
    type: NotificationType.NEW_GROUP,
    title: 'New group',
    message: `Group ${groupName} was created`,
    entityType: 'Group',
    entityId: groupId,
  });
}

function formatSum(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Overdue/upcoming payment scan. Runs periodically: creates
 * PAYMENT_OVERDUE / UPCOMING_PAYMENT notifications, deduplicated per
 * enrollment + type + day so users are not spammed.
 */
export async function scanOverduePayments(): Promise<void> {
  const today = new Date();
  const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  const inDebt = await prisma.enrollment.findMany({
    where: { status: 'ACTIVE', finalPrice: { gt: 0 }, endDate: { not: null } },
    select: {
      id: true,
      organizationId: true,
      studentId: true,
      endDate: true,
      finalPrice: true,
      paidAmount: true,
    },
  });

  const debtRows = inDebt.filter((e) => Number(e.finalPrice) - Number(e.paidAmount) > 0);

  const overdue = debtRows.filter((e) => e.endDate && e.endDate < startOfDay);
  const upcoming = debtRows.filter(
    (e) =>
      e.endDate &&
      e.endDate >= startOfDay &&
      e.endDate.getTime() - startOfDay.getTime() <= 3 * 24 * 60 * 60 * 1000
  );

  for (const [type, rows] of [
    [NotificationType.PAYMENT_OVERDUE, overdue],
    [NotificationType.UPCOMING_PAYMENT, upcoming],
  ] as const) {
    for (const row of rows) {
      const existing = await prisma.notification.findFirst({
        where: {
          organizationId: row.organizationId,
          type,
          entityType: 'Enrollment',
          entityId: row.id,
          createdAt: { gte: startOfDay },
        },
        select: { id: true },
      });
      if (existing) continue;
      const student = await prisma.student.findUnique({
        where: { id: row.studentId },
        select: { fullName: true },
      });
      await notifyOrgRoles(row.organizationId, ORG_MANAGER_ROLES, {
        type,
        title: type === NotificationType.PAYMENT_OVERDUE ? 'Payment overdue' : 'Payment due soon',
        message: `${student?.fullName ?? 'Student'} has an outstanding debt${
          type === NotificationType.PAYMENT_OVERDUE ? ' (past due date)' : ' (due within 3 days)'
        }`,
        entityType: 'Enrollment',
        entityId: row.id,
      });
    }
  }
  logger.info(
    { overdue: overdue.length, upcoming: upcoming.length },
    'Overdue payment scan finished'
  );
}
