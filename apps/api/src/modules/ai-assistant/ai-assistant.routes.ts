import { Router, type Request } from 'express';
import { z } from 'zod';
import { AI_DEFAULT_MODEL, AI_DOCUMENT_MAX_CHARS, AI_KNOWLEDGE_MAX_CHARS, AI_MODELS } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok } from '../../lib/response';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { requirePermission } from '../../middleware/auth';
import { logActivity } from '../../lib/audit';
import { encryptSetting } from '../../lib/system-settings';
import { askBot } from './bot-test';
import multer from 'multer';
import { pdfText } from './pdf';

/**
 * CRM → Settings → AI yordamchi: the centre's own Claude API key, model and the .md
 * knowledge base the bot answers from. The bot reads the same tables (apps/bot/src/ai).
 * The key is write-only: it is stored encrypted and never returned.
 */
export const aiAssistantRouter = Router();

aiAssistantRouter.use(requirePermission('settings.manage'));

function orgOf(req: Request): string {
  const id = req.user!.organizationId;
  if (!id) throw new ForbiddenError();
  return id;
}

async function state(organizationId: string) {
  const [settings, documents, accounts, organization] = await Promise.all([
    prisma.aiAssistantSettings.findUnique({ where: { organizationId } }),
    prisma.knowledgeDocument.findMany({ where: { organizationId }, orderBy: { title: 'asc' } }),
    prisma.businessAccount.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, username: true, mode: true, instructions: true },
    }),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { botUsername: true } }),
  ]);
  const docsOf = (scope: string) =>
    documents.filter((d) => (d.scope ?? '') === scope).map((d) => ({ id: d.id, title: d.title, content: d.content, updatedAt: d.updatedAt }));
  return {
    accounts: accounts.map((a) => ({ ...a, documents: docsOf(a.id) })),
    botUsername: organization?.botUsername ?? null,
    enabled: settings?.enabled ?? false,
    businessEnabled: settings?.businessEnabled ?? false,
    model: settings?.model ?? AI_DEFAULT_MODEL,
    dailyLimit: settings?.dailyLimit ?? 300,
    hasApiKey: Boolean(settings?.apiKey),
    documents: docsOf(''),
  };
}

aiAssistantRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    ok(res, await state(orgOf(req)));
  })
);

const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  businessEnabled: z.boolean().optional(),
  model: z.enum(AI_MODELS.map((m) => m.id) as [string, ...string[]]).optional(),
  dailyLimit: z.number().int().min(1).max(10_000).optional(),
  /** A new key; null removes the saved one. */
  apiKey: z.string().trim().min(20).max(500).nullable().optional(),
});

aiAssistantRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    const organizationId = orgOf(req);
    const { apiKey, ...rest } = settingsSchema.parse(req.body);
    const data = { ...rest, ...(apiKey === undefined ? {} : { apiKey: apiKey === null ? null : encryptSetting(apiKey) }) };
    const current = await prisma.aiAssistantSettings.findUnique({ where: { organizationId } });
    const keyAfter = data.apiKey === undefined ? current?.apiKey : data.apiKey;
    if (data.enabled && !keyAfter) throw new BadRequestError('Avval Claude API kalitini kiriting');
    await prisma.aiAssistantSettings.upsert({
      where: { organizationId },
      create: { organizationId, ...data },
      update: data,
    });
    await logActivity(req.user!, { action: 'AI_SETTINGS_UPDATE', entityType: 'AiAssistantSettings', entityId: organizationId }, req.ip);
    ok(res, await state(organizationId), { message: 'Saqlandi' });
  })
);

const accountSchema = z.object({
  mode: z.enum(['OFF', 'CENTRE', 'PERSONAL']).optional(),
  instructions: z.string().trim().max(2000).optional(),
});

/** Which connected Telegram accounts the bot may work on, and how. */
aiAssistantRouter.patch(
  '/accounts/:id',
  asyncHandler(async (req, res) => {
    const organizationId = orgOf(req);
    const id = String(req.params.id);
    const done = await prisma.businessAccount.updateMany({ where: { id, organizationId }, data: accountSchema.parse(req.body) });
    if (!done.count) throw new NotFoundError('Akkaunt topilmadi');
    await logActivity(req.user!, { action: 'AI_ACCOUNT_UPDATE', entityType: 'BusinessAccount', entityId: id }, req.ip);
    ok(res, { id }, { message: 'Saqlandi' });
  })
);

/** Removes the row; the account shows up again (not approved) if it is still connected. */
aiAssistantRouter.delete(
  '/accounts/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const organizationId = orgOf(req);
    const done = await prisma.businessAccount.deleteMany({ where: { id, organizationId } });
    if (!done.count) throw new NotFoundError('Akkaunt topilmadi');
    await prisma.knowledgeDocument.deleteMany({ where: { organizationId, scope: id } });
    await logActivity(req.user!, { action: 'AI_ACCOUNT_DELETE', entityType: 'BusinessAccount', entityId: id }, req.ip);
    ok(res, { id }, { message: 'O‘chirildi' });
  })
);

const documentSchema = z.object({
  title: z.string().trim().min(1).max(150),
  content: z.string().trim().min(1).max(AI_DOCUMENT_MAX_CHARS),
  accountId: z.string().max(40).default(''),
});

/** `scope`: "" for every chat, or the connected account the document belongs to. */
async function saveDocument(organizationId: string, title: string, content: string, scope = '') {
  if (scope && !(await prisma.businessAccount.findFirst({ where: { id: scope, organizationId }, select: { id: true } }))) {
    throw new NotFoundError('Akkaunt topilmadi');
  }
  // what one prompt holds: the shared documents plus this account's
  const others = await prisma.knowledgeDocument.findMany({
    where: { organizationId, scope: { in: ['', scope] }, NOT: { scope, title } },
    select: { content: true },
  });
  const total = others.reduce((n, d) => n + d.content.length, content.length);
  if (content.length > AI_DOCUMENT_MAX_CHARS || total > AI_KNOWLEDGE_MAX_CHARS) {
    throw new BadRequestError('Bilimlar bazasi juda katta — ortiqcha fayllarni o‘chiring');
  }
  return prisma.knowledgeDocument.upsert({
    where: { organizationId_scope_title: { organizationId, scope, title } },
    create: { organizationId, title, content, scope },
    update: { content },
  });
}

/** Creates the document, or replaces the one with the same title (re-uploading a file). */
aiAssistantRouter.post(
  '/documents',
  asyncHandler(async (req, res) => {
    const organizationId = orgOf(req);
    const { title, content, accountId } = documentSchema.parse(req.body);
    const doc = await saveDocument(organizationId, title, content, accountId);
    await logActivity(req.user!, { action: 'AI_DOCUMENT_SAVE', entityType: 'KnowledgeDocument', entityId: doc.id }, req.ip);
    ok(res, { id: doc.id }, { status: 201, message: 'Saqlandi' });
  })
);

const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

/** A PDF is stored as its text, like any other document. */
aiAssistantRouter.post(
  '/documents/pdf',
  pdfUpload.single('file'),
  asyncHandler(async (req, res) => {
    const organizationId = orgOf(req);
    if (!req.file) throw new BadRequestError('PDF faylni tanlang');
    // multer reads the file name as latin1; restore UTF-8 names
    const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const title = (name.includes('\uFFFD') ? req.file.originalname : name).slice(0, 150);
    const accountId = z.string().max(40).default('').parse(req.body?.accountId);
    const doc = await saveDocument(organizationId, title, await pdfText(req.file.buffer), accountId);
    await logActivity(req.user!, { action: 'AI_DOCUMENT_SAVE', entityType: 'KnowledgeDocument', entityId: doc.id }, req.ip);
    ok(res, { id: doc.id }, { status: 201, message: 'Saqlandi' });
  })
);

aiAssistantRouter.delete(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const done = await prisma.knowledgeDocument.deleteMany({ where: { id, organizationId: orgOf(req) } });
    if (!done.count) throw new NotFoundError('Fayl topilmadi');
    await logActivity(req.user!, { action: 'AI_DOCUMENT_DELETE', entityType: 'KnowledgeDocument', entityId: id }, req.ip);
    ok(res, { id }, { message: 'O‘chirildi' });
  })
);

/** Questions and answers the admin taught the bot, kept as one knowledge document. */
const QA_TITLE = 'Savol-javoblar.md';

const qaSchema = z.object({ question: z.string().trim().min(2).max(1000), answer: z.string().trim().min(2).max(3000) });

aiAssistantRouter.post(
  '/qa',
  asyncHandler(async (req, res) => {
    const organizationId = orgOf(req);
    const { question, answer } = qaSchema.parse(req.body);
    const current = await prisma.knowledgeDocument.findUnique({ where: { organizationId_scope_title: { organizationId, scope: '', title: QA_TITLE } } });
    const doc = await saveDocument(organizationId, QA_TITLE, `${current ? `${current.content}\n\n` : ''}Savol: ${question}\nJavob: ${answer}`);
    await logActivity(req.user!, { action: 'AI_QA_ADD', entityType: 'KnowledgeDocument', entityId: doc.id }, req.ip);
    ok(res, { id: doc.id }, { status: 201, message: 'Bot o‘rgandi' });
  })
);

/** What clients asked lately and what they were told — to correct weak answers. */
aiAssistantRouter.get(
  '/questions',
  asyncHandler(async (req, res) => {
    const organizationId = orgOf(req);
    const rows = await prisma.conversationMessage.findMany({
      where: { organizationId, conversation: { channel: 'TELEGRAM' } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { id: true, conversationId: true, direction: true, text: true, ai: true, createdAt: true },
    });
    // newest first: the reply to a question is the OUT message met just before it
    const answered = new Map<string, { text: string | null; ai: boolean }>();
    const items: { id: string; question: string; answer: string | null; ai: boolean; createdAt: Date }[] = [];
    for (const m of rows) {
      if (m.direction === 'OUT') answered.set(m.conversationId, m);
      else if (m.text && !m.text.startsWith('/')) {
        const reply = answered.get(m.conversationId);
        items.push({ id: m.id, question: m.text, answer: reply?.text ?? null, ai: reply?.ai ?? false, createdAt: m.createdAt });
        answered.delete(m.conversationId);
      }
    }
    ok(res, items.slice(0, 30));
  })
);

const testSchema = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) })).min(1).max(20),
});

/** Test chat: the bot process answers, exactly as it would on Telegram. */
aiAssistantRouter.post(
  '/test',
  asyncHandler(async (req, res) => {
    const organizationId = orgOf(req);
    const { messages } = testSchema.parse(req.body);
    const settings = await prisma.aiAssistantSettings.findUnique({ where: { organizationId }, select: { apiKey: true } });
    if (!settings?.apiKey) throw new BadRequestError('Avval Claude API kalitini kiriting');
    ok(res, await askBot(organizationId, messages));
  })
);
