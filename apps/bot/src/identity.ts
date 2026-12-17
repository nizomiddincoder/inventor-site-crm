import { Prisma, type TelegramAccount } from '@prisma/client';
import { prisma, logger } from './db';
import { phoneKey } from './phone';
import { upsertInboundLead } from './leads';
import type { BotRole } from './menu';

export interface OrgInfo {
  id: string;
  slug?: string;
  name: string;
  phone: string | null;
  address: string | null;
  telegram: string | null;
  instagram: string | null;
  website: string | null;
  timezone: string;
  currency: string;
}

const ORG_INFO_SELECT = {
  id: true, slug: true, name: true, phone: true, address: true, telegram: true,
  instagram: true, website: true, timezone: true, currency: true, deletedAt: true,
} as const;

export async function loadOrganization(slug: string): Promise<OrgInfo> {
  const org = await prisma.organization.findUnique({ where: { slug }, select: ORG_INFO_SELECT });
  if (!org || org.deletedAt) {
    throw new Error(`Organization with slug "${slug}" not found — check BOT_ORG_SLUG`);
  }
  const { deletedAt: _deleted, ...info } = org;
  return info;
}

export async function loadOrganizationById(id: string): Promise<OrgInfo | null> {
  const org = await prisma.organization.findUnique({ where: { id }, select: ORG_INFO_SELECT });
  if (!org || org.deletedAt) return null;
  const { deletedAt: _deleted, ...info } = org;
  return info;
}

export type Identity =
  | { role: 'ADMIN'; userId: string }
  | { role: 'MENTOR'; teacherId: string }
  | { role: 'STUDENT'; studentId: string }
  | { role: 'LEAD'; leadId: string | null };

type PhoneTable = 'User' | 'Teacher' | 'Student' | 'Lead';

/** Newest non-deleted row of `table` in the org whose phone ends with the same 9 digits. */
async function findIdByPhone(
  table: PhoneTable,
  organizationId: string,
  key: string,
  extra: Prisma.Sql
): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM ${Prisma.raw(`"${table}"`)}
    WHERE "organizationId" = ${organizationId}
      AND "deletedAt" IS NULL
      ${extra}
      AND right(regexp_replace(coalesce("phone", ''), '[^0-9]', '', 'g'), 9) = ${key}
    ORDER BY "createdAt" DESC
    LIMIT 1`;
  return rows[0]?.id ?? null;
}

/**
 * Role priority: staff admin/manager → mentor (teacher) → student → lead.
 * Only the person's own phone is matched (parent phones are not, on purpose).
 */
export async function resolveIdentity(organizationId: string, phone: string): Promise<Identity> {
  const key = phoneKey(phone);
  if (!key) return { role: 'LEAD', leadId: null };

  const userId = await findIdByPhone(
    'User',
    organizationId,
    key,
    Prisma.sql`AND "status" = 'ACTIVE' AND "role" IN ('ORG_ADMIN', 'MANAGER')`
  );
  if (userId) return { role: 'ADMIN', userId };

  const teacherId = await findIdByPhone('Teacher', organizationId, key, Prisma.sql`AND "status" = 'ACTIVE'`);
  if (teacherId) return { role: 'MENTOR', teacherId };

  const studentId = await findIdByPhone(
    'Student',
    organizationId,
    key,
    Prisma.sql`AND "status" IN ('ACTIVE', 'FROZEN')`
  );
  if (studentId) return { role: 'STUDENT', studentId };

  const leadId = await findIdByPhone('Lead', organizationId, key, Prisma.sql`AND "convertedStudentId" IS NULL`);
  return { role: 'LEAD', leadId };
}

function identityColumns(identity: Identity) {
  return {
    role: identity.role,
    userId: identity.role === 'ADMIN' ? identity.userId : null,
    teacherId: identity.role === 'MENTOR' ? identity.teacherId : null,
    studentId: identity.role === 'STUDENT' ? identity.studentId : null,
    leadId: identity.role === 'LEAD' ? identity.leadId : null,
  };
}

export function identityOf(account: TelegramAccount): Identity {
  switch (account.role as BotRole) {
    case 'ADMIN':
      return { role: 'ADMIN', userId: account.userId! };
    case 'MENTOR':
      return { role: 'MENTOR', teacherId: account.teacherId! };
    case 'STUDENT':
      return { role: 'STUDENT', studentId: account.studentId! };
    default:
      return { role: 'LEAD', leadId: account.leadId };
  }
}

/** Notify ORG_ADMIN + MANAGER users (same as apps/api/src/lib/notifications.ts). */
export async function notifyManagers(
  organizationId: string,
  input: { type: 'NEW_LEAD' | 'SYSTEM'; title: string; message: string; entityType?: string; entityId?: string }
): Promise<void> {
  try {
    const users = await prisma.user.findMany({
      where: { organizationId, status: 'ACTIVE', deletedAt: null, role: { in: ['ORG_ADMIN', 'MANAGER'] } },
      select: { id: true },
    });
    if (users.length === 0) return;
    await prisma.notification.createMany({
      data: users.map((u) => ({ organizationId, userId: u.id, ...input })),
    });
  } catch (err) {
    logger.error({ err }, 'notifyManagers failed');
  }
}

export interface TelegramProfile {
  telegramUserId: number;
  chatId: number;
  username?: string;
  firstName: string;
  lastName?: string;
}

export interface LeadExtras {
  /** Name typed by the visitor; falls back to the Telegram profile name. */
  fullName?: string;
  /** Deep-link payload (?start=reklama1) → Lead.campaign. */
  campaign?: string;
  /** Don't open a lead for an unknown phone (e.g. someone scanning an attendance QR). */
  skipLead?: boolean;
}

function profileName(profile: TelegramProfile): string {
  return [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() || 'Telegram foydalanuvchi';
}

/**
 * Record an inbound Telegram lead with phone de-duplication (see leads.ts).
 * Creates or updates, starts the response SLA, audits, notifies in-app.
 */
export async function recordTelegramLead(
  org: OrgInfo,
  profile: TelegramProfile,
  phone: string,
  extras: LeadExtras = {}
): Promise<{ leadId: string; created: boolean }> {
  const { lead, created, reopened } = await upsertInboundLead(org.id, {
    fullName: extras.fullName ?? profileName(profile),
    phone,
    source: 'TELEGRAM',
    campaign: extras.campaign,
    telegramUsername: profile.username ? `@${profile.username}`.slice(0, 60) : undefined,
    channel: 'Telegram bot',
  });
  await prisma.activityLog
    .create({
      data: {
        organizationId: org.id,
        action: created ? 'lead.created' : 'lead.updated',
        entityType: 'Lead',
        entityId: lead.id,
        meta: { via: 'telegram-bot', campaign: extras.campaign ?? null, reopened },
      },
    })
    .catch((err) => logger.error({ err }, 'lead audit failed'));
  if (created) {
    await notifyManagers(org.id, {
      type: 'NEW_LEAD',
      title: 'New lead',
      message: `${lead.fullName} was added to the pipeline (Telegram bot)`,
      entityType: 'Lead',
      entityId: lead.id,
    });
  }
  return { leadId: lead.id, created };
}

/**
 * Contact shared: resolve the role from the phone and store the link.
 * Staff/mentors/students just get linked. Everyone else is an inbound lead:
 * recorded (or de-duplicated) in the CRM every time they share their contact.
 */
export async function linkAccount(
  org: OrgInfo,
  profile: TelegramProfile,
  phone: string,
  extras: LeadExtras = {}
): Promise<{ account: TelegramAccount; leadCreated: boolean }> {
  let identity = await resolveIdentity(org.id, phone);
  let leadCreated = false;
  if (identity.role === 'LEAD' && !extras.skipLead) {
    const recorded = await recordTelegramLead(org, profile, phone, extras);
    identity = { role: 'LEAD', leadId: recorded.leadId };
    leadCreated = recorded.created;
  }
  const data = {
    organizationId: org.id,
    chatId: BigInt(profile.chatId),
    username: profile.username ?? null,
    firstName: profile.firstName,
    phone,
    ...identityColumns(identity),
  };
  const account = await prisma.telegramAccount.upsert({
    where: { organizationId_telegramUserId: { organizationId: org.id, telegramUserId: BigInt(profile.telegramUserId) } },
    create: { telegramUserId: BigInt(profile.telegramUserId), ...data },
    update: data,
  });
  return { account, leadCreated };
}

/**
 * Placeholder phone of an account tied by a one-time CRM link (?start=link_<token>) to a
 * student who has no phone in the CRM. Such an account follows the student row, not a phone.
 */
export const LINKED_PHONE_PREFIX = 'link:';

async function resolveLinkedIdentity(account: TelegramAccount): Promise<Identity> {
  if (!account.phone.startsWith(LINKED_PHONE_PREFIX)) return resolveIdentity(account.organizationId, account.phone);
  const studentId = account.phone.slice(LINKED_PHONE_PREFIX.length);
  const student = await prisma.student.findFirst({
    where: { id: studentId, organizationId: account.organizationId, deletedAt: null, status: { in: ['ACTIVE', 'FROZEN'] } },
    select: { id: true },
  });
  return student ? { role: 'STUDENT', studentId: student.id } : { role: 'LEAD', leadId: null };
}

/**
 * Re-check the role on every update so CRM changes (lead converted, staff
 * deactivated, teacher removed…) apply immediately. Never creates leads.
 */
export async function refreshAccount(account: TelegramAccount): Promise<TelegramAccount> {
  const identity = await resolveLinkedIdentity(account);
  const next = identityColumns(identity);
  const changed =
    next.role !== account.role ||
    next.userId !== account.userId ||
    next.teacherId !== account.teacherId ||
    next.studentId !== account.studentId ||
    next.leadId !== account.leadId;
  if (!changed) return account;
  logger.info({ telegramUserId: String(account.telegramUserId), from: account.role, to: next.role }, 'bot role changed');
  return prisma.telegramAccount.update({ where: { id: account.id }, data: next });
}
