import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, requireOrgId, resolveOrganizationId } from '../../lib/response';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { env } from '../../config/env';
import { hasPermission } from '../../types';

/**
 * PDF questionnaires of employees. Personal data: only those who may hire
 * (teachers.write for teachers, users.manage for other staff) can see them.
 */
export const staffDocumentsRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });

const ownerSchema = z
  .object({ teacherId: z.string().cuid().optional(), userId: z.string().cuid().optional() })
  .refine((o) => Boolean(o.teacherId) !== Boolean(o.userId), 'Choose one employee');

const listSelect = { id: true, fileName: true, size: true, createdAt: true, teacherId: true, userId: true } as const;

type Ctx = NonNullable<import('express').Request['user']>;

function assertMayManage(ctx: Ctx, owner: { teacherId?: string | null; userId?: string | null }) {
  const allowed = hasPermission(ctx, 'users.manage') || (Boolean(owner.teacherId) && hasPermission(ctx, 'teachers.write'));
  if (!allowed) throw new ForbiddenError('Missing permission: users.manage');
}

/** The employee must exist in the organization. Returns the ids their files may hang on. */
async function ownerIds(orgId: string | undefined, owner: z.infer<typeof ownerSchema>) {
  if (owner.teacherId) {
    const teacher = await prisma.teacher.findFirst({ where: { id: owner.teacherId, organizationId: orgId, deletedAt: null }, select: { id: true, userId: true } });
    if (!teacher) throw new NotFoundError('Teacher not found');
    return { teacherId: teacher.id, userId: teacher.userId };
  }
  const user = await prisma.user.findFirst({
    where: { id: owner.userId, organizationId: orgId, deletedAt: null },
    select: { id: true, teacherProfile: { select: { id: true } } },
  });
  if (!user) throw new NotFoundError('User not found');
  return { userId: user.id, teacherId: user.teacherProfile?.id ?? null };
}

staffDocumentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const owner = ownerSchema.parse(req.query);
    assertMayManage(req.user!, owner);
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const ids = await ownerIds(orgId, owner);
    const items = await prisma.staffDocument.findMany({
      where: {
        organizationId: orgId,
        OR: [...(ids.teacherId ? [{ teacherId: ids.teacherId }] : []), ...(ids.userId ? [{ userId: ids.userId }] : [])],
      },
      select: listSelect,
      orderBy: { createdAt: 'desc' },
    });
    ok(res, items);
  })
);

staffDocumentsRouter.post(
  '/',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const owner = ownerSchema.parse(req.body);
    assertMayManage(req.user!, owner);
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const ids = await ownerIds(orgId, owner);
    const file = req.file;
    if (!file) throw new BadRequestError('No file uploaded');
    // Check the content, not the name or the declared type.
    if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') throw new BadRequestError('Only PDF files are allowed');
    // multer reads the file name as latin1; restore UTF-8 names.
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(-160) || 'anketa.pdf';
    const doc = await prisma.staffDocument.create({
      data: {
        organizationId: orgId,
        teacherId: ids.teacherId,
        userId: ids.userId,
        fileName,
        size: file.size,
        data: new Uint8Array(file.buffer),
        uploadedById: req.user!.id,
      },
      select: listSelect,
    });
    await logActivity(req.user!, { action: 'staff_document.uploaded', entityType: 'StaffDocument', entityId: doc.id }, req.ip ?? undefined);
    created(res, doc, 'File uploaded');
  })
);

async function getDocument(req: import('express').Request) {
  const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
  const doc = await prisma.staffDocument.findFirst({ where: { id: req.params.id, organizationId: orgId } });
  if (!doc) throw new NotFoundError('File not found');
  assertMayManage(req.user!, doc);
  return doc;
}

staffDocumentsRouter.get(
  '/:id/file',
  asyncHandler(async (req, res) => {
    const doc = await getDocument(req);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(doc.data));
  })
);

staffDocumentsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const doc = await getDocument(req);
    await prisma.staffDocument.delete({ where: { id: doc.id } });
    await logActivity(req.user!, { action: 'staff_document.deleted', entityType: 'StaffDocument', entityId: doc.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'File deleted' });
  })
);
