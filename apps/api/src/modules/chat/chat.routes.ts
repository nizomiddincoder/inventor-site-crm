import { Router, type Request } from 'express';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import multer from 'multer';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { env } from '../../config/env';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import type { AuthContext } from '../../types';

/**
 * In-platform one-to-one chat with file sharing.
 *
 * Who may talk to whom (checked when a chat is opened AND on every message):
 *  - staff ↔ staff (any role except STUDENT) of the same organization;
 *  - TEACHER ↔ STUDENT when the student has an ACTIVE enrollment in one of the
 *    teacher's groups;
 *  - ORG_ADMIN / MANAGER ↔ any STUDENT with a cabinet login.
 * Students reach their teachers and the administrators only.
 *
 * Group chats (type GROUP, one per study group): the group's current teacher
 * and its students with an ACTIVE enrollment take part — computed on every
 * request, not stored. ORG_ADMIN / MANAGER may open any group's chat.
 *
 * Attachments are private: stored under PRIVATE_DIR (not the public /uploads)
 * and served only to the conversation's members. Messages are not written to
 * the audit log (private, high volume) — only opening a chat is.
 * The web polls (no websockets): `?after=` returns only new messages.
 */
export const chatRouter = Router();
chatRouter.use(requirePermission('chat.use'));

// Only the branch Admin (MANAGER) runs chats: talks to students and teachers and creates groups.
// The Rahbar (ORG_ADMIN) has no chat at all (no `chat.use`).
const ADMIN_ROLES = ['MANAGER'] as const;
const isAdmin = (role: string) => (ADMIN_ROLES as readonly string[]).includes(role);

type ContactRow = { id: string; fullName: string; role: string; avatarUrl: string | null };
const contactSelect = { id: true, fullName: true, role: true, avatarUrl: true } as const;

function orgOf(ctx: AuthContext): string {
  // A platform admin has no organization and no chat.
  return requireOrgId(ctx);
}

/** WHERE for users `ctx` may chat with (excluding ctx itself). */
function contactsWhere(ctx: AuthContext, orgId: string): Prisma.UserWhereInput {
  const base: Prisma.UserWhereInput = { organizationId: orgId, status: 'ACTIVE', deletedAt: null, NOT: { id: ctx.id } };
  const staff: Prisma.UserWhereInput = { role: { notIn: ['STUDENT', 'GUEST', 'SUPER_ADMIN', 'ORG_ADMIN'] } };

  if (ctx.role === 'STUDENT') {
    if (!ctx.studentId) return { id: '__none__' };
    return {
      ...base,
      OR: [
        { role: { in: [...ADMIN_ROLES] } },
        {
          role: 'TEACHER',
          teacherProfile: {
            deletedAt: null,
            groups: { some: { deletedAt: null, enrollments: { some: { studentId: ctx.studentId, status: 'ACTIVE' } } } },
          },
        },
      ],
    };
  }

  const students: Prisma.UserWhereInput[] = [];
  if (isAdmin(ctx.role)) {
    students.push({ role: 'STUDENT', student: { deletedAt: null } });
  } else if (ctx.role === 'TEACHER' && ctx.teacherId) {
    students.push({
      role: 'STUDENT',
      student: {
        deletedAt: null,
        enrollments: { some: { status: 'ACTIVE', group: { teacherId: ctx.teacherId, deletedAt: null } } },
      },
    });
  }
  return { ...base, OR: [staff, ...students] };
}

async function canChatWith(ctx: AuthContext, orgId: string, userId: string): Promise<boolean> {
  const hit = await prisma.user.findFirst({ where: { AND: [contactsWhere(ctx, orgId), { id: userId }] }, select: { id: true } });
  return Boolean(hit);
}

// ─────────────── Group chats ───────────────
//
// A group chat belongs to a study group; who is in it is computed from the
// group *now* (current teacher + students with an ACTIVE enrollment), so a new
// teacher or student gets access and a leaver loses it automatically.
// ORG_ADMIN / MANAGER may open any group's chat; it then appears in their list.

/** Groups whose chat the caller is in by role (not admins). null = none. */
function groupScope(ctx: AuthContext): Prisma.GroupWhereInput | null {
  if (ctx.role === 'TEACHER') return ctx.teacherId ? { deletedAt: null, teacherId: ctx.teacherId } : null;
  if (ctx.role === 'STUDENT') {
    return ctx.studentId ? { deletedAt: null, enrollments: { some: { studentId: ctx.studentId, status: 'ACTIVE' } } } : null;
  }
  return null;
}

/** May the caller open / read / write the chat of this group? */
async function canUseGroup(ctx: AuthContext, orgId: string, groupId: string): Promise<boolean> {
  const scope = isAdmin(ctx.role) ? { deletedAt: null } : groupScope(ctx);
  if (!scope) return false;
  const hit = await prisma.group.findFirst({ where: { AND: [scope, { id: groupId, organizationId: orgId }] }, select: { id: true } });
  return Boolean(hit);
}

/** Every conversation visible to the caller. */
function conversationsWhere(ctx: AuthContext, orgId: string): Prisma.ChatConversationWhereInput {
  const or: Prisma.ChatConversationWhereInput[] = [
    { type: 'DIRECT', members: { some: { userId: ctx.id } } },
    // Groups an Admin made by hand: only the people added to them.
    { type: 'CUSTOM', members: { some: { userId: ctx.id } } },
  ];
  if (isAdmin(ctx.role)) {
    or.push({ type: 'GROUP', group: { deletedAt: null }, members: { some: { userId: ctx.id } } });
  } else {
    const scope = groupScope(ctx);
    if (scope) or.push({ type: 'GROUP', group: scope });
  }
  return { organizationId: orgId, OR: or };
}

/** Users who currently take part in a group chat (teacher + students with a cabinet login). */
function groupParticipantsWhere(orgId: string, groupId: string): Prisma.UserWhereInput {
  return {
    organizationId: orgId,
    status: 'ACTIVE',
    deletedAt: null,
    OR: [
      { teacherProfile: { groups: { some: { id: groupId } } } },
      { role: 'STUDENT', student: { deletedAt: null, enrollments: { some: { groupId, status: 'ACTIVE' } } } },
    ],
  };
}

const groupSelect = { id: true, name: true, color: true } as const;

/** Conversation visible to the caller. 404 otherwise. Ensures a member row (read state) for group chats. */
async function myConversation(ctx: AuthContext, id: string) {
  const orgId = orgOf(ctx);
  const conv = await prisma.chatConversation.findFirst({
    where: { AND: [{ id }, conversationsWhere(ctx, orgId)] },
    include: { members: { include: { user: { select: contactSelect } } }, group: { select: groupSelect } },
  });
  if (!conv) throw new NotFoundError('Conversation not found');
  let me = conv.members.find((m) => m.userId === ctx.id);
  if (!me) {
    me = await prisma.chatMember.upsert({
      where: { conversationId_userId: { conversationId: conv.id, userId: ctx.id } },
      create: { conversationId: conv.id, userId: ctx.id },
      update: {},
      include: { user: { select: contactSelect } },
    });
  }
  const other = conv.type === 'DIRECT' ? (conv.members.find((m) => m.userId !== ctx.id)?.user ?? null) : null;
  return { conv, other, me, orgId };
}

/** Can the caller still write here? DIRECT: the pair rule; GROUP: still in the group. */
async function canWriteIn(ctx: AuthContext, orgId: string, conv: { id?: string; type: string; groupId: string | null }, otherId: string | null) {
  if (conv.type === 'CUSTOM') {
    // Visible (member) = may write; removed members no longer see the chat at all.
    return Boolean(conv.id) && Boolean(await prisma.chatMember.findFirst({ where: { conversationId: conv.id, userId: ctx.id }, select: { id: true } }));
  }
  if (conv.type === 'GROUP') return conv.groupId ? canUseGroup(ctx, orgId, conv.groupId) : false;
  return otherId ? canChatWith(ctx, orgId, otherId) : false;
}

// ─────────────── Files ───────────────

type FileType = { ext: string; image?: boolean; magic: (b: Buffer) => boolean };
const hex = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString('hex');
const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString('ascii');
const zip = (b: Buffer) => hex(b, 0, 4) === '504b0304';
const ole = (b: Buffer) => hex(b, 0, 8) === 'd0cf11e0a1b11ae1';
const ftyp = (b: Buffer) => ascii(b, 4, 8) === 'ftyp';

const CHAT_TYPES: Record<string, FileType> = {
  'image/jpeg': { ext: '.jpg', image: true, magic: (b) => hex(b, 0, 3) === 'ffd8ff' },
  'image/png': { ext: '.png', image: true, magic: (b) => hex(b, 0, 4) === '89504e47' },
  'image/gif': { ext: '.gif', image: true, magic: (b) => ascii(b, 0, 4) === 'GIF8' },
  'image/webp': { ext: '.webp', image: true, magic: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  'application/pdf': { ext: '.pdf', magic: (b) => ascii(b, 0, 4) === '%PDF' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: '.docx', magic: zip },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: '.xlsx', magic: zip },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { ext: '.pptx', magic: zip },
  'application/msword': { ext: '.doc', magic: ole },
  'application/vnd.ms-excel': { ext: '.xls', magic: ole },
  'application/vnd.ms-powerpoint': { ext: '.ppt', magic: ole },
  'application/zip': { ext: '.zip', magic: zip },
  'text/plain': { ext: '.txt', magic: () => true },
  'video/mp4': { ext: '.mp4', magic: ftyp },
  'audio/mpeg': { ext: '.mp3', magic: (b) => ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) },
  'audio/ogg': { ext: '.ogg', magic: (b) => ascii(b, 0, 4) === 'OggS' },
  'audio/mp4': { ext: '.m4a', magic: ftyp },
};
const ALLOWED_MSG = 'Allowed: images, PDF, Word, Excel, PowerPoint, TXT, ZIP, MP4, MP3, OGG, M4A';

/** By MIME, else by extension (browsers send '' / octet-stream for some files). */
function chatTypeOf(file: { mimetype: string; originalname: string }): (FileType & { mime: string }) | null {
  const byMime = CHAT_TYPES[file.mimetype];
  if (byMime) return { mime: file.mimetype, ...byMime };
  const ext = path.extname(file.originalname).toLowerCase();
  const alias = ext === '.jpeg' ? '.jpg' : ext;
  const entry = Object.entries(CHAT_TYPES).find(([, t]) => t.ext === alias);
  return entry ? { mime: entry[0], ...entry[1] } : null;
}

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.CHAT_FILE_MAX_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (chatTypeOf(file)) cb(null, true);
    else cb(new BadRequestError(ALLOWED_MSG));
  },
});

function chatDir(): string {
  return path.resolve(env.PRIVATE_DIR, 'chat');
}

function safeName(original: string): string {
  // multer reads multipart file names as latin1; recover UTF-8 (Cyrillic, ʻ …).
  const decoded = Buffer.from(original, 'latin1').toString('utf8');
  const name = decoded.includes('�') ? original : decoded;
  return path.basename(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120) || 'file';
}

// ─────────────── Views ───────────────

type MessageRow = {
  id: string;
  senderId: string;
  text: string | null;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  storagePath: string | null;
  createdAt: Date;
  deletedAt: Date | null;
  sender?: ContactRow | null;
};

/** Messages are always loaded with their sender (needed to show names in group chats). */
const withSender = { sender: { select: contactSelect } } as const;

function messageView(m: MessageRow) {
  const deleted = m.deletedAt !== null;
  return {
    id: m.id,
    senderId: m.senderId,
    sender: m.sender ? { id: m.sender.id, fullName: m.sender.fullName, avatarUrl: m.sender.avatarUrl, role: m.sender.role } : null,
    text: deleted ? null : m.text,
    file:
      !deleted && m.storagePath
        ? { name: m.fileName ?? 'file', size: m.fileSize, mimeType: m.mimeType, image: Boolean(m.mimeType?.startsWith('image/')) }
        : null,
    deleted,
    createdAt: m.createdAt,
  };
}

/**
 * Unread messages per visible conversation. A group chat the user never opened
 * has no member row yet — then everything in it counts as unread.
 */
async function unreadByConversation(ctx: AuthContext, orgId: string): Promise<Map<string, number>> {
  const ids = (await prisma.chatConversation.findMany({ where: conversationsWhere(ctx, orgId), select: { id: true } })).map((c) => c.id);
  if (ids.length === 0) return new Map();
  const userId = ctx.id;
  const rows = await prisma.$queryRaw<{ conversationId: string; count: bigint }[]>`
    SELECT m."conversationId", COUNT(*)::bigint AS count
    FROM "ChatMessage" m
    LEFT JOIN "ChatMember" cm ON cm."conversationId" = m."conversationId" AND cm."userId" = ${userId}
    WHERE m."conversationId" IN (${Prisma.join(ids)})
      AND m."senderId" <> ${userId}
      AND m."deletedAt" IS NULL
      AND (cm."lastReadAt" IS NULL OR m."createdAt" > cm."lastReadAt")
    GROUP BY m."conversationId"`;
  return new Map(rows.map((r) => [r.conversationId, Number(r.count)]));
}

// ─────────────── Routes ───────────────

// GET /api/chat/contacts?q= — people the caller may start a chat with
chatRouter.get(
  '/contacts',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = orgOf(ctx);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const users: ContactRow[] = await prisma.user.findMany({
      where: { AND: [contactsWhere(ctx, orgId), q ? { fullName: { contains: q, mode: 'insensitive' } } : {}] },
      select: contactSelect,
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
      take: 200,
    });
    ok(res, users);
  })
);

// GET /api/chat/unread-count — total unread messages (top bar / sidebar badge)
chatRouter.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const map = await unreadByConversation(ctx, orgOf(ctx));
    ok(res, { count: [...map.values()].reduce((s, n) => s + n, 0) });
  })
);

// GET /api/chat/conversations — my chats, newest first
chatRouter.get(
  '/conversations',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = orgOf(ctx);
    const [convs, unread] = await Promise.all([
      prisma.chatConversation.findMany({
        where: conversationsWhere(ctx, orgId),
        include: {
          members: { include: { user: { select: { ...contactSelect, status: true, deletedAt: true } } } },
          messages: { orderBy: { createdAt: 'desc' }, take: 1, include: withSender },
          group: { select: groupSelect },
        },
        orderBy: { lastMessageAt: 'desc' },
        take: 200,
      }),
      unreadByConversation(ctx, orgId),
    ]);
    ok(
      res,
      convs.map((c) => {
        const other = c.type === 'DIRECT' ? c.members.find((m) => m.userId !== ctx.id)?.user : undefined;
        const last = c.messages[0];
        return {
          id: c.id,
          type: c.type,
          group: c.group,
          title: c.title,
          participants: c.type === 'CUSTOM' ? c.members.length : undefined,
          other: other
            ? { id: other.id, fullName: other.fullName, role: other.role, avatarUrl: other.avatarUrl, active: other.status === 'ACTIVE' && !other.deletedAt }
            : null,
          lastMessage: last ? { ...messageView(last), mine: last.senderId === ctx.id } : null,
          lastMessageAt: c.lastMessageAt,
          unread: unread.get(c.id) ?? 0,
        };
      })
    );
  })
);

// POST /api/chat/conversations { userId } — open (or reuse) a chat with someone
chatRouter.post(
  '/conversations',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = orgOf(ctx);
    const { userId } = z.object({ userId: z.string().min(1).max(64) }).parse(req.body);
    if (!(await canChatWith(ctx, orgId, userId))) throw new ForbiddenError('You cannot message this person');

    const directKey = [ctx.id, userId].sort().join(':');
    const existing = await prisma.chatConversation.findUnique({ where: { organizationId_directKey: { organizationId: orgId, directKey } } });
    if (existing) {
      ok(res, { id: existing.id });
      return;
    }
    try {
      const conv = await prisma.chatConversation.create({
        data: { organizationId: orgId, directKey, members: { create: [{ userId: ctx.id, lastReadAt: new Date() }, { userId }] } },
      });
      await logActivity(ctx, { action: 'chat.opened', entityType: 'ChatConversation', entityId: conv.id, meta: { withUserId: userId } }, req.ip ?? undefined);
      created(res, { id: conv.id });
    } catch (err) {
      // Both sides opened the chat at the same moment.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const conv = await prisma.chatConversation.findUniqueOrThrow({ where: { organizationId_directKey: { organizationId: orgId, directKey } } });
        ok(res, { id: conv.id });
        return;
      }
      throw err;
    }
  })
);

// GET /api/chat/groups — study groups whose chat the caller may open (+ the chat id if it exists)
chatRouter.get(
  '/groups',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = orgOf(ctx);
    // Admins see every active group and may open (create) its chat; teachers and students
    // only see groups whose chat an Admin has already created.
    const base = isAdmin(ctx.role) ? { deletedAt: null, status: { in: ['RECRUITING', 'ACTIVE'] as ('RECRUITING' | 'ACTIVE')[] } } : groupScope(ctx);
    const scope = base && !isAdmin(ctx.role) ? { ...base, chatConversation: { isNot: null } } : base;
    if (!scope) {
      ok(res, []);
      return;
    }
    const groups = await prisma.group.findMany({
      where: { AND: [scope, { organizationId: orgId }] },
      select: { ...groupSelect, chatConversation: { select: { id: true } } },
      orderBy: { name: 'asc' },
      take: 200,
    });
    ok(
      res,
      groups.map((g) => ({ id: g.id, name: g.name, color: g.color, conversationId: g.chatConversation?.id ?? null }))
    );
  })
);

// POST /api/chat/groups/:groupId — open (create on first use) the chat of a study group
chatRouter.post(
  '/groups/:groupId',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = orgOf(ctx);
    const groupId = req.params.groupId;
    if (!(await canUseGroup(ctx, orgId, groupId))) throw new ForbiddenError('You cannot open this group chat');

    let conv = await prisma.chatConversation.findUnique({ where: { groupId } });
    let isNew = false;
    if (!conv) {
      // Only an Admin creates a group chat.
      if (!isAdmin(ctx.role)) throw new ForbiddenError('Only an Admin can create a group chat');
      try {
        conv = await prisma.chatConversation.create({ data: { organizationId: orgId, type: 'GROUP', groupId } });
        isNew = true;
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        conv = await prisma.chatConversation.findUniqueOrThrow({ where: { groupId } });
      }
    }
    // Member row = read state; for admins it is also what puts the chat in their list.
    await prisma.chatMember.upsert({
      where: { conversationId_userId: { conversationId: conv.id, userId: ctx.id } },
      create: { conversationId: conv.id, userId: ctx.id, lastReadAt: new Date() },
      update: {},
    });
    if (isNew) {
      await logActivity(ctx, { action: 'chat.group_opened', entityType: 'ChatConversation', entityId: conv.id, meta: { groupId } }, req.ip ?? undefined);
    }
    ok(res, { id: conv.id }, { status: isNew ? 201 : 200 });
  })
);

// ─────────────── Custom groups (Admin only) ───────────────
//
// An Admin gathers any students and teachers into a named group chat. Only an
// Admin creates such a group or changes who is in it.

function requireAdmin(ctx: AuthContext): void {
  if (!isAdmin(ctx.role)) throw new ForbiddenError('Only an Admin can manage group chats');
}

/** Ids must be active students / teachers of the organization the Admin may chat with. */
async function assertGroupMembers(ctx: AuthContext, orgId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const found = await prisma.user.count({
    where: { AND: [contactsWhere(ctx, orgId), { id: { in: ids } }, { role: { in: ['STUDENT', 'TEACHER'] } }] },
  });
  if (found !== ids.length) throw new BadRequestError('Only students and teachers can be added to a group');
}

const customGroupSchema = z.object({
  title: z.string().trim().min(2, 'Group name is too short').max(80),
  memberIds: z.array(z.string().min(1).max(64)).min(1, 'Add at least one person').max(300),
});

// POST /api/chat/custom { title, memberIds }
chatRouter.post(
  '/custom',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    requireAdmin(ctx);
    const orgId = orgOf(ctx);
    const input = customGroupSchema.parse(req.body);
    const ids = [...new Set(input.memberIds)].filter((id) => id !== ctx.id);
    await assertGroupMembers(ctx, orgId, ids);
    const conv = await prisma.chatConversation.create({
      data: {
        organizationId: orgId,
        type: 'CUSTOM',
        title: input.title,
        createdById: ctx.id,
        members: { create: [{ userId: ctx.id, lastReadAt: new Date() }, ...ids.map((userId) => ({ userId }))] },
      },
    });
    await logActivity(ctx, { action: 'chat.custom_created', entityType: 'ChatConversation', entityId: conv.id, meta: { title: input.title, members: ids.length } }, req.ip ?? undefined);
    created(res, { id: conv.id });
  })
);

async function customConversation(ctx: AuthContext, id: string) {
  requireAdmin(ctx);
  const orgId = orgOf(ctx);
  const conv = await prisma.chatConversation.findFirst({ where: { id, organizationId: orgId, type: 'CUSTOM' }, select: { id: true } });
  if (!conv) throw new NotFoundError('Conversation not found');
  return { conv, orgId };
}

// PATCH /api/chat/custom/:id { title?, addIds?, removeIds? }
chatRouter.patch(
  '/custom/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const { conv, orgId } = await customConversation(ctx, req.params.id);
    const input = z
      .object({
        title: z.string().trim().min(2).max(80).optional(),
        addIds: z.array(z.string().min(1).max(64)).max(300).optional(),
        removeIds: z.array(z.string().min(1).max(64)).max(300).optional(),
      })
      .parse(req.body);
    const add = [...new Set(input.addIds ?? [])].filter((id) => id !== ctx.id);
    await assertGroupMembers(ctx, orgId, add);
    // The Admin who manages the group always stays in it.
    const remove = [...new Set(input.removeIds ?? [])].filter((id) => id !== ctx.id);
    await prisma.$transaction([
      ...(input.title ? [prisma.chatConversation.update({ where: { id: conv.id }, data: { title: input.title } })] : []),
      ...(add.length
        ? [prisma.chatMember.createMany({ data: add.map((userId) => ({ conversationId: conv.id, userId })), skipDuplicates: true })]
        : []),
      ...(remove.length ? [prisma.chatMember.deleteMany({ where: { conversationId: conv.id, userId: { in: remove } } })] : []),
    ]);
    await logActivity(ctx, { action: 'chat.custom_updated', entityType: 'ChatConversation', entityId: conv.id, meta: { added: add.length, removed: remove.length } }, req.ip ?? undefined);
    ok(res, { updated: true }, { message: 'Group updated' });
  })
);

// DELETE /api/chat/custom/:id — remove the group and its messages
chatRouter.delete(
  '/custom/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const { conv } = await customConversation(ctx, req.params.id);
    const files = await prisma.chatMessage.findMany({ where: { conversationId: conv.id, storagePath: { not: null } }, select: { storagePath: true } });
    await prisma.chatConversation.delete({ where: { id: conv.id } });
    await Promise.all(files.map((f) => unlink(path.join(chatDir(), path.basename(f.storagePath!))).catch(() => undefined)));
    await logActivity(ctx, { action: 'chat.custom_deleted', entityType: 'ChatConversation', entityId: conv.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Group deleted' });
  })
);

// GET /api/chat/conversations/:id/messages?after=<ISO>|before=<messageId>
chatRouter.get(
  '/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const { conv, other, orgId } = await myConversation(ctx, req.params.id);
    const where: Prisma.ChatMessageWhereInput = { conversationId: conv.id };
    const limit = 50;
    let rows: MessageRow[];

    if (typeof req.query.after === 'string' && req.query.after) {
      const after = new Date(req.query.after);
      if (Number.isNaN(after.getTime())) throw new BadRequestError('Invalid date');
      rows = await prisma.chatMessage.findMany({
        where: { ...where, createdAt: { gt: after } },
        orderBy: { createdAt: 'asc' },
        take: 200,
        include: withSender,
      });
    } else {
      let before: Date | undefined;
      if (typeof req.query.before === 'string' && req.query.before) {
        const ref = await prisma.chatMessage.findFirst({ where: { id: req.query.before, conversationId: conv.id }, select: { createdAt: true } });
        before = ref?.createdAt;
      }
      rows = (
        await prisma.chatMessage.findMany({
          where: { ...where, ...(before ? { createdAt: { lt: before } } : {}) },
          orderBy: { createdAt: 'desc' },
          take: limit,
          include: withSender,
        })
      ).reverse();
    }

    const isGroup = conv.type === 'GROUP';
    const isCustom = conv.type === 'CUSTOM';
    const otherMember = isGroup || isCustom ? undefined : conv.members.find((m) => m.userId !== ctx.id);
    ok(res, {
      conversation: {
        id: conv.id,
        type: conv.type,
        group: conv.group,
        title: conv.title,
        other,
        // Custom groups: the member list (an Admin manages it).
        members: isCustom ? conv.members.map((m) => ({ id: m.user.id, fullName: m.user.fullName, role: m.user.role, avatarUrl: m.user.avatarUrl })) : undefined,
        canManage: isCustom && isAdmin(ctx.role),
        participants: isCustom ? conv.members.length : isGroup && conv.groupId ? await prisma.user.count({ where: groupParticipantsWhere(orgId, conv.groupId) }) : 2,
        // Can I still write here? (e.g. the student left the teacher's group)
        canWrite: await canWriteIn(ctx, orgId, conv, other?.id ?? null),
        // Read receipts only for one-to-one chats.
        otherLastReadAt: otherMember?.lastReadAt ?? null,
      },
      messages: rows.map(messageView),
      hasMore: !req.query.after && rows.length === limit,
    });
  })
);

const textSchema = z.object({ text: z.string().trim().min(1, 'Message is empty').max(4000) });

// POST /api/chat/conversations/:id/messages — JSON { text } or multipart `file` (+ optional `text`)
chatRouter.post(
  '/conversations/:id/messages',
  chatUpload.single('file'),
  asyncHandler(async (req: Request, res) => {
    const ctx = req.user!;
    const { conv, other, orgId } = await myConversation(ctx, req.params.id);
    if (!(await canWriteIn(ctx, orgId, conv, other?.id ?? null))) throw new ForbiddenError('You cannot message this person');

    const file = req.file;
    let data: Prisma.ChatMessageUncheckedCreateInput;
    if (file) {
      const type = chatTypeOf(file);
      if (!type || !type.magic(file.buffer)) throw new BadRequestError('File content does not match its type');
      const name = `${Date.now()}-${randomBytes(12).toString('hex')}${type.ext}`;
      await mkdir(chatDir(), { recursive: true });
      await writeFile(path.join(chatDir(), name), file.buffer);
      const caption = typeof req.body?.text === 'string' && req.body.text.trim() ? req.body.text.trim().slice(0, 4000) : null;
      data = {
        conversationId: conv.id,
        senderId: ctx.id,
        text: caption,
        fileName: safeName(file.originalname),
        fileSize: file.size,
        mimeType: type.mime,
        storagePath: name,
      };
    } else {
      const { text } = textSchema.parse(req.body);
      data = { conversationId: conv.id, senderId: ctx.id, text };
    }

    const now = new Date();
    const [message] = await prisma.$transaction([
      prisma.chatMessage.create({ data: { ...data, createdAt: now }, include: withSender }),
      prisma.chatConversation.update({ where: { id: conv.id }, data: { lastMessageAt: now } }),
      prisma.chatMember.updateMany({ where: { conversationId: conv.id, userId: ctx.id }, data: { lastReadAt: now } }),
    ]);
    created(res, messageView(message), 'Message sent');
  })
);

// POST /api/chat/conversations/:id/read — mark everything as read
chatRouter.post(
  '/conversations/:id/read',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const { me } = await myConversation(ctx, req.params.id);
    await prisma.chatMember.update({ where: { id: me.id }, data: { lastReadAt: new Date() } });
    ok(res, { read: true });
  })
);

// DELETE /api/chat/messages/:id — delete my own message (its file too)
chatRouter.delete(
  '/messages/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = orgOf(ctx);
    const msg = await prisma.chatMessage.findFirst({
      where: { id: req.params.id, deletedAt: null, conversation: conversationsWhere(ctx, orgId) },
    });
    if (!msg) throw new NotFoundError('Message not found');
    if (msg.senderId !== ctx.id) throw new ForbiddenError('You can delete only your own messages');
    await prisma.chatMessage.update({ where: { id: msg.id }, data: { deletedAt: new Date() } });
    if (msg.storagePath) await unlink(path.join(chatDir(), path.basename(msg.storagePath))).catch(() => undefined);
    ok(res, { deleted: true }, { message: 'Message deleted' });
  })
);

// GET /api/chat/messages/:id/file — attachment, members only
chatRouter.get(
  '/messages/:id/file',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = orgOf(ctx);
    const msg = await prisma.chatMessage.findFirst({
      where: {
        id: req.params.id,
        deletedAt: null,
        storagePath: { not: null },
        conversation: conversationsWhere(ctx, orgId),
      },
    });
    if (!msg?.storagePath) throw new NotFoundError('File not found');
    const abs = path.join(chatDir(), path.basename(msg.storagePath));
    if (!existsSync(abs)) throw new NotFoundError('File not found');
    const name = msg.fileName ?? 'file';
    const inline = Boolean(msg.mimeType?.startsWith('image/'));
    res.setHeader('Content-Type', msg.mimeType ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`
    );
    res.sendFile(abs);
  })
);
