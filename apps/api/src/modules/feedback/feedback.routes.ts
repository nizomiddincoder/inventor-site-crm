import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { asyncHandler, created, ok, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { cleanText } from '../../lib/text';
import { rateLimit } from '../../lib/rate-limit';
import {
  DEFAULT_TEMPLATES,
  NPS_TEMPLATE,
  alertLowScore,
  answersSchema,
  groupTargets,
  hashSurveyToken,
  inviteToSurvey,
  npsScore,
  questionsSchema,
  type InviteTarget,
  type SurveyQuestion,
  type TemplateCode,
} from '../../lib/feedback';

/**
 * CRM «Fikr-mulohaza» (feedback.manage — the Admin): surveys / NPS, message templates,
 * mass messages through the bot. Public survey answers: /api/public/surveys/:token.
 */
export const feedbackRouter = Router();
feedbackRouter.use(requirePermission('feedback.manage'));

const plain = (max: number) => z.string().max(max * 2).transform((v) => (cleanText(v) ?? '').slice(0, max));

// ─────────────── templates ───────────────

feedbackRouter.get(
  '/templates',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const own = await prisma.messageTemplate.findMany({ where: { organizationId: orgId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
    const system = (Object.keys(DEFAULT_TEMPLATES) as TemplateCode[]).map((code) => {
      const row = own.find((t) => t.code === code);
      const def = DEFAULT_TEMPLATES[code];
      const ru = (row?.translations as { ru?: { body?: string } } | null)?.ru?.body;
      return {
        code,
        id: row?.id ?? null,
        name: def.name,
        body: row?.body ?? def.body,
        bodyRu: ru ?? def.ru,
        // IG auto-reply is opt-in; the others are on until switched off
        active: row ? row.active : code !== 'IG_COMMENT_AUTOREPLY',
        custom: Boolean(row),
        vars: def.vars,
      };
    });
    const custom = own.filter((t) => !t.code).map((t) => ({ id: t.id, name: t.name, body: t.body, active: t.active }));
    ok(res, { system, custom });
  })
);

const templateSchema = z.object({
  body: plain(2000).refine((v) => v.length >= 2, 'Text is required'),
  bodyRu: plain(2000).nullish(),
  active: z.boolean().optional(),
});

feedbackRouter.put(
  '/templates/:code',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const code = req.params.code as TemplateCode;
    if (!DEFAULT_TEMPLATES[code]) throw new NotFoundError('Template not found');
    const input = templateSchema.parse(req.body);
    const translations = input.bodyRu ? ({ ru: { body: input.bodyRu } } as Prisma.InputJsonValue) : undefined;
    const row = await prisma.messageTemplate.upsert({
      where: { organizationId_code: { organizationId: orgId, code } },
      create: { organizationId: orgId, code, name: DEFAULT_TEMPLATES[code].name, body: input.body, active: input.active ?? true, translations },
      update: { body: input.body, active: input.active ?? undefined, translations, deletedAt: null },
    });
    await logActivity(req.user!, { action: 'feedback.template.saved', entityType: 'MessageTemplate', entityId: row.id }, req.ip);
    ok(res, row, { message: 'Saved' });
  })
);

/** Back to the built-in text. */
feedbackRouter.delete(
  '/templates/:code',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    await prisma.messageTemplate.deleteMany({ where: { organizationId: orgId, code: req.params.code } });
    ok(res, { code: req.params.code });
  })
);

// Custom snippets for mass messages
feedbackRouter.post(
  '/templates',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = z.object({ name: plain(120).refine((v) => v.length >= 2), body: plain(3500).refine((v) => v.length >= 2) }).parse(req.body);
    created(res, await prisma.messageTemplate.create({ data: { organizationId: orgId, name: input.name, body: input.body } }), 'Saved');
  })
);
feedbackRouter.delete(
  '/templates/custom/:id',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    await prisma.messageTemplate.updateMany({ where: { id: req.params.id, organizationId: orgId, code: null }, data: { deletedAt: new Date() } });
    ok(res, { id: req.params.id });
  })
);

// ─────────────── surveys ───────────────

const surveySchema = z.object({
  title: plain(200).refine((v) => v.length >= 2, 'Title is required'),
  description: plain(1000).nullish(),
  questions: questionsSchema,
  trigger: z.enum(['MANUAL', 'MODULE_END', 'COURSE_END']).default('MANUAL'),
  courseId: z.string().cuid().nullish(),
  groupId: z.string().cuid().nullish(),
  status: z.enum(['DRAFT', 'ACTIVE', 'CLOSED']).optional(),
});

async function assertRefs(orgId: string, input: { courseId?: string | null; groupId?: string | null }) {
  if (input.courseId && !(await prisma.course.findFirst({ where: { id: input.courseId, organizationId: orgId }, select: { id: true } }))) throw new BadRequestError('Course not found');
  if (input.groupId && !(await prisma.group.findFirst({ where: { id: input.groupId, organizationId: orgId }, select: { id: true } }))) throw new BadRequestError('Group not found');
}

feedbackRouter.get('/surveys/nps-template', (_req, res) => {
  ok(res, NPS_TEMPLATE);
});

feedbackRouter.get(
  '/surveys',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const surveys = await prisma.survey.findMany({
      where: { organizationId: orgId, deletedAt: null },
      include: { course: { select: { name: true } }, group: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const stats = await prisma.surveyResponse.groupBy({
      by: ['surveyId'],
      where: { organizationId: orgId, surveyId: { in: surveys.map((s) => s.id) } },
      _count: { _all: true, submittedAt: true },
    });
    const npsRows = await prisma.surveyResponse.findMany({
      where: { organizationId: orgId, surveyId: { in: surveys.map((s) => s.id) }, nps: { not: null } },
      select: { surveyId: true, nps: true },
    });
    ok(
      res,
      surveys.map((s) => {
        const st = stats.find((x) => x.surveyId === s.id);
        const scores = npsRows.filter((r) => r.surveyId === s.id).map((r) => r.nps!);
        return { ...s, invited: st?._count._all ?? 0, answered: st?._count.submittedAt ?? 0, nps: npsScore(scores) };
      })
    );
  })
);

feedbackRouter.get(
  '/surveys/:id',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const s = await prisma.survey.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
      include: {
        course: { select: { name: true } },
        group: { select: { name: true } },
        responses: {
          include: { student: { select: { id: true, fullName: true, phone: true } }, group: { select: { name: true } } },
          orderBy: [{ submittedAt: { sort: 'desc', nulls: 'last' } }, { invitedAt: 'desc' }],
          take: 1000,
        },
      },
    });
    if (!s) throw new NotFoundError('Survey not found');
    const scores = s.responses.filter((r) => r.nps !== null).map((r) => r.nps!);
    // answers to each rating / choice question, for the summary
    const summary = (s.questions as SurveyQuestion[]).map((q) => {
      const values = s.responses.filter((r) => r.submittedAt).map((r) => (r.answers as Record<string, unknown> | null)?.[q.id]).filter((v) => v !== undefined && v !== null && v !== '');
      if (q.type === 'nps' || q.type === 'rating') {
        const nums = values.map(Number).filter((n) => !Number.isNaN(n));
        return { id: q.id, count: nums.length, avg: nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null };
      }
      if (q.type === 'choice') {
        const counts: Record<string, number> = {};
        for (const v of values) counts[String(v)] = (counts[String(v)] ?? 0) + 1;
        return { id: q.id, count: values.length, counts };
      }
      return { id: q.id, count: values.length };
    });
    const { responses, ...rest } = s;
    ok(res, {
      ...rest,
      nps: npsScore(scores),
      promoters: scores.filter((x) => x >= 9).length,
      passives: scores.filter((x) => x >= 7 && x <= 8).length,
      detractors: scores.filter((x) => x <= 6).length,
      summary,
      responses: responses.map(({ tokenHash: _t, ...r }) => r),
    });
  })
);

feedbackRouter.post(
  '/surveys',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = surveySchema.parse(req.body);
    await assertRefs(orgId, input);
    const s = await prisma.survey.create({
      data: { ...input, questions: input.questions as Prisma.InputJsonValue, organizationId: orgId, createdById: req.user!.id, status: input.status ?? 'DRAFT' },
    });
    await logActivity(req.user!, { action: 'feedback.survey.created', entityType: 'Survey', entityId: s.id }, req.ip);
    created(res, s, 'Saved');
  })
);

feedbackRouter.patch(
  '/surveys/:id',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const s = await prisma.survey.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!s) throw new NotFoundError('Survey not found');
    const input = surveySchema.partial().parse(req.body);
    await assertRefs(orgId, input);
    if (input.questions) {
      // answered questions keep their ids: removing one would orphan the answers
      const answered = await prisma.surveyResponse.count({ where: { surveyId: s.id, submittedAt: { not: null } } });
      const kept = new Set(input.questions.map((q) => q.id));
      if (answered && (s.questions as SurveyQuestion[]).some((q) => !kept.has(q.id))) {
        throw new ConflictError('The survey already has answers: questions can be edited or added, not removed');
      }
    }
    const updated = await prisma.survey.update({
      where: { id: s.id },
      data: { ...input, questions: input.questions ? (input.questions as Prisma.InputJsonValue) : undefined },
    });
    ok(res, updated, { message: 'Saved' });
  })
);

feedbackRouter.delete(
  '/surveys/:id',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const n = await prisma.survey.updateMany({ where: { id: req.params.id, organizationId: orgId, deletedAt: null }, data: { deletedAt: new Date(), status: 'CLOSED' } });
    if (!n.count) throw new NotFoundError('Survey not found');
    ok(res, { id: req.params.id }, { message: 'Deleted' });
  })
);

/** Send now: to groups, a whole course, or every active student. */
feedbackRouter.post(
  '/surveys/:id/send',
  rateLimit({ windowMs: 60_000, limit: 10 }),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const s = await prisma.survey.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!s) throw new NotFoundError('Survey not found');
    if (s.status === 'CLOSED') throw new ConflictError('The survey is closed');
    const input = z
      .object({ groupIds: z.array(z.string().cuid()).max(100).default([]), courseId: z.string().cuid().nullish(), allActive: z.boolean().default(false) })
      .parse(req.body);
    let targets: InviteTarget[] = [];
    if (input.allActive) {
      targets = await prisma.enrollment
        .findMany({ where: { organizationId: orgId, status: 'ACTIVE', student: { deletedAt: null } }, select: { studentId: true, groupId: true } })
        .then((rows) => rows.map((r) => ({ studentId: r.studentId, groupId: r.groupId })));
    } else {
      const groupIds = new Set(input.groupIds);
      if (input.courseId) {
        for (const g of await prisma.group.findMany({ where: { organizationId: orgId, courseId: input.courseId, status: 'ACTIVE', deletedAt: null }, select: { id: true } })) groupIds.add(g.id);
      }
      const valid = await prisma.group.findMany({ where: { organizationId: orgId, id: { in: [...groupIds] } }, select: { id: true } });
      targets = await groupTargets(orgId, valid.map((g) => g.id));
    }
    if (!targets.length) throw new BadRequestError('No students to invite');
    if (s.status === 'DRAFT') await prisma.survey.update({ where: { id: s.id }, data: { status: 'ACTIVE' } });
    const result = await inviteToSurvey(s, targets);
    await logActivity(req.user!, { action: 'feedback.survey.sent', entityType: 'Survey', entityId: s.id, meta: { invited: result.invited, delivered: result.delivered } }, req.ip);
    ok(res, result);
  })
);

// ─────────────── mass messages (sent by the bot's broadcast worker) ───────────────

feedbackRouter.get(
  '/broadcasts',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    ok(res, await prisma.broadcast.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, text: true, status: true, scheduledAt: true, startedAt: true, finishedAt: true, totalCount: true, sentCount: true, failedCount: true, audience: true, createdAt: true } }));
  })
);

feedbackRouter.post(
  '/broadcasts',
  rateLimit({ windowMs: 60_000, limit: 5 }),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = z
      .object({
        text: plain(3500).refine((v) => v.length >= 2, 'Text is required'),
        allStudents: z.boolean().default(false),
        groupIds: z.array(z.string().cuid()).max(100).default([]),
        channelIds: z.array(z.string().cuid()).max(20).default([]),
        scheduledAt: z.coerce.date().nullish(),
      })
      .parse(req.body);
    if (!input.allStudents && !input.groupIds.length && !input.channelIds.length) throw new BadRequestError('Choose who gets the message');
    const groups = await prisma.group.count({ where: { organizationId: orgId, id: { in: input.groupIds } } });
    const channels = await prisma.broadcastChannel.count({ where: { organizationId: orgId, id: { in: input.channelIds } } });
    if (groups !== input.groupIds.length || channels !== input.channelIds.length) throw new BadRequestError('Unknown group or channel');
    // the delivery report goes to the author's Telegram (else another Admin's)
    const reportTo =
      (await prisma.telegramAccount.findFirst({ where: { organizationId: orgId, userId: req.user!.id }, select: { chatId: true } })) ??
      (await prisma.telegramAccount.findFirst({ where: { organizationId: orgId, role: 'ADMIN', user: { role: { in: ['MANAGER', 'ORG_ADMIN'] }, status: 'ACTIVE' } }, select: { chatId: true } }));
    if (!reportTo) throw new ConflictError('Link your Telegram to the bot first: the delivery report is sent there');
    const b = await prisma.broadcast.create({
      data: {
        organizationId: orgId,
        createdByUserId: req.user!.id,
        adminChatId: reportTo.chatId,
        contentType: 'TEXT',
        text: input.text,
        audience: { allStudents: input.allStudents, groupIds: input.groupIds, channelIds: input.channelIds },
        status: 'SCHEDULED',
        scheduledAt: input.scheduledAt && input.scheduledAt > new Date() ? input.scheduledAt : new Date(),
      },
    });
    await logActivity(req.user!, { action: 'feedback.broadcast.created', entityType: 'Broadcast', entityId: b.id }, req.ip);
    created(res, b, 'Queued');
  })
);

feedbackRouter.post(
  '/broadcasts/:id/cancel',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const n = await prisma.broadcast.updateMany({ where: { id: req.params.id, organizationId: orgId, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } });
    if (!n.count) throw new ConflictError('Already sent');
    ok(res, { id: req.params.id });
  })
);

// ─────────────── public: answering by the one-time link ───────────────

export const publicSurveysRouter = Router();
publicSurveysRouter.use(rateLimit({ windowMs: 10 * 60_000, limit: 60 }));

async function byToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return prisma.surveyResponse.findUnique({
    where: { tokenHash: hashSurveyToken(token) },
    include: {
      survey: { select: { title: true, description: true, questions: true, status: true, deletedAt: true, courseId: true } },
      student: { select: { fullName: true } },
      group: { select: { courseId: true, course: { select: { name: true } } } },
      organization: { select: { name: true } },
    },
  });
}

publicSurveysRouter.get(
  '/:token',
  asyncHandler(async (req, res) => {
    const r = await byToken(req.params.token);
    if (!r || r.survey.deletedAt) throw new NotFoundError('Survey not found');
    ok(res, {
      title: r.survey.title,
      description: r.survey.description,
      questions: r.survey.questions,
      closed: r.survey.status === 'CLOSED',
      submitted: Boolean(r.submittedAt),
      name: r.student.fullName.split(' ')[0],
      organization: r.organization.name,
    });
  })
);

publicSurveysRouter.post(
  '/:token',
  rateLimit({ windowMs: 10 * 60_000, limit: 10 }),
  asyncHandler(async (req, res) => {
    const r = await byToken(req.params.token);
    if (!r || r.survey.deletedAt) throw new NotFoundError('Survey not found');
    if (r.survey.status === 'CLOSED') throw new ConflictError('The survey is closed');
    const questions = r.survey.questions as SurveyQuestion[];
    const body = z.object({ answers: z.record(z.unknown()), publish: z.boolean().optional() }).parse(req.body);
    const answers = answersSchema(questions).parse(body.answers) as Record<string, unknown>;
    const npsQ = questions.find((q) => q.type === 'nps');
    const nps = npsQ && typeof answers[npsQ.id] === 'number' ? (answers[npsQ.id] as number) : null;
    // one answer per link (atomic)
    const saved = await prisma.surveyResponse.updateMany({
      where: { id: r.id, submittedAt: null },
      data: { answers: answers as Prisma.InputJsonValue, nps, submittedAt: new Date() },
    });
    if (!saved.count) throw new ConflictError('Already answered');
    if (nps !== null && nps <= 6) await alertLowScore(r.id);
    // a happy student who agreed: their words become a review waiting for moderation
    const words = questions.filter((q) => q.type === 'text').map((q) => answers[q.id]).find((v) => typeof v === 'string' && v.length >= 15) as string | undefined;
    if (body.publish && nps !== null && nps >= 9 && words) {
      const ratingQ = questions.find((q) => q.type === 'rating');
      await prisma.testimonial.create({
        data: {
          organizationId: r.organizationId,
          authorName: r.student.fullName,
          studentId: r.studentId,
          courseId: r.group?.courseId ?? r.survey.courseId ?? null,
          text: words.slice(0, 3000),
          rating: ratingQ && typeof answers[ratingQ.id] === 'number' ? (answers[ratingQ.id] as number) : 5,
          source: 'STUDENT',
          status: 'PENDING',
        },
      });
    }
    ok(res, { submitted: true }, { message: 'Thank you!' });
  })
);
