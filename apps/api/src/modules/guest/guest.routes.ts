import { Router } from 'express';
import { z } from 'zod';
import { NotificationType, Role } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError } from '../../lib/errors';
import { notifyOrgRoles } from '../../lib/notifications';
import { notifySalesTelegram, tgEscape } from '../../lib/telegram';

/**
 * Guest cabinet (role GUEST): a lead who registered in the centre's Telegram
 * bot. Sees the centre's courses, applies for one and follows the application.
 * Everything is scoped to the guest's own lead (User.leadId).
 */
export const guestRouter = Router();
guestRouter.use(requirePermission('portal.guest'));

async function ownLead(leadId: string | null | undefined, organizationId: string | null) {
  if (!leadId || !organizationId) throw new NotFoundError('Lead not found');
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: {
      id: true, fullName: true, phone: true, status: true, createdAt: true, organizationId: true,
      course: { select: { id: true, name: true } },
    },
  });
  if (!lead) throw new NotFoundError('Lead not found');
  return lead;
}

// GET /api/guest/overview — the guest's application, the centre's contacts and courses.
guestRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const lead = await ownLead(req.user!.leadId, req.user!.organizationId);
    const [org, courses] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: lead.organizationId },
        select: { name: true, logoUrl: true, phone: true, address: true, telegram: true, instagram: true, website: true, currency: true },
      }),
      prisma.course.findMany({
        where: { organizationId: lead.organizationId, deletedAt: null, status: 'ACTIVE' },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, description: true, category: true, price: true, durationMonths: true, lessonsCount: true, lessonDuration: true },
      }),
    ]);
    ok(res, {
      lead,
      organization: org,
      courses: courses.map((c) => ({ ...c, price: Number(c.price) })),
    });
  })
);

// POST /api/guest/apply { courseId, comment? } — apply for a course (updates the lead, alerts sales).
guestRouter.post(
  '/apply',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ courseId: z.string().min(1).max(64), comment: z.string().trim().max(500).optional() })
      .parse(req.body);
    const lead = await ownLead(req.user!.leadId, req.user!.organizationId);
    const course = await prisma.course.findFirst({
      where: { id: body.courseId, organizationId: lead.organizationId, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, name: true },
    });
    if (!course) throw new NotFoundError('Course not found');

    // A closed (lost) lead that applies again is back in the pipeline.
    const reopen = lead.status === 'LOST';
    await prisma.lead.update({
      where: { id: lead.id },
      data: {
        courseId: course.id,
        ...(reopen ? { status: 'NEW', lostReason: null } : {}),
        awaitingResponseSince: new Date(),
        slaAlertedAt: null,
        activities: {
          create: {
            organizationId: lead.organizationId,
            type: reopen ? 'STATUS_CHANGE' : 'NOTE',
            ...(reopen ? { fromStatus: 'LOST' as const, toStatus: 'NEW' as const } : {}),
            message: `Guest cabinet: applied for "${course.name}"` + (body.comment ? `. Comment: ${body.comment}` : ''),
          },
        },
      },
    });
    await notifyOrgRoles(lead.organizationId, [Role.ORG_ADMIN, Role.MANAGER, Role.OPERATOR], {
      type: NotificationType.NEW_LEAD,
      title: 'Course application',
      message: `${lead.fullName} applied for ${course.name}`,
      entityType: 'Lead',
      entityId: lead.id,
    });
    void notifySalesTelegram(
      lead.organizationId,
      [
        '📝 <b>Kursga ariza</b> (Telegram kabinet)',
        `${tgEscape(lead.fullName)} — ${tgEscape(lead.phone)}`,
        `Kurs: ${tgEscape(course.name)}`,
        ...(body.comment ? [`Izoh: ${tgEscape(body.comment)}`] : []),
      ].join('\n')
    );
    ok(res, { applied: true, course }, { message: 'Application sent' });
  })
);
