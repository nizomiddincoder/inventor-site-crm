import type { BroadcastTarget } from '@prisma/client';
import { prisma } from '../db';

/** Who gets the announcement. Any combination (multi-select); recipients are de-duplicated by chat. */
export interface Audience {
  allStudents: boolean;
  groupIds: string[];
  channelIds: string[]; // BroadcastChannel.id
}

export const EMPTY_AUDIENCE: Audience = { allStudents: false, groupIds: [], channelIds: [] };

export function parseAudience(json: unknown): Audience {
  const a = (json ?? {}) as Partial<Audience>;
  return {
    allStudents: Boolean(a.allStudents),
    groupIds: Array.isArray(a.groupIds) ? a.groupIds.filter((x): x is string => typeof x === 'string') : [],
    channelIds: Array.isArray(a.channelIds) ? a.channelIds.filter((x): x is string => typeof x === 'string') : [],
  };
}

export function toggleAudience(a: Audience, item: { kind: 'all' } | { kind: 'group' | 'channel'; id: string }): Audience {
  if (item.kind === 'all') return { ...a, allStudents: !a.allStudents };
  const key = item.kind === 'group' ? 'groupIds' : 'channelIds';
  const list = a[key];
  return { ...a, [key]: list.includes(item.id) ? list.filter((x) => x !== item.id) : [...list, item.id] };
}

export function isAudienceEmpty(a: Audience): boolean {
  return !a.allStudents && a.groupIds.length === 0 && a.channelIds.length === 0;
}

export interface Target {
  chatId: bigint;
  kind: BroadcastTarget;
}

/**
 * Students = bot-linked STUDENT accounts of the organization ("all"), or those
 * with an ACTIVE enrollment in a selected group. Channels = active
 * BroadcastChannel rows of the organization. Students who never opened the
 * bot cannot be messaged (Telegram rule) and are not counted.
 */
export async function resolveAudience(organizationId: string, a: Audience): Promise<Target[]> {
  const out = new Map<string, Target>();

  if (a.allStudents || a.groupIds.length) {
    const students = await prisma.telegramAccount.findMany({
      where: {
        organizationId,
        role: 'STUDENT',
        ...(a.allStudents
          ? {}
          : {
              student: {
                enrollments: { some: { organizationId, groupId: { in: a.groupIds }, status: 'ACTIVE' } },
              },
            }),
      },
      select: { chatId: true },
    });
    for (const s of students) out.set(s.chatId.toString(), { chatId: s.chatId, kind: 'STUDENT' });
  }

  if (a.channelIds.length) {
    const channels = await prisma.broadcastChannel.findMany({
      where: { organizationId, id: { in: a.channelIds }, active: true },
      select: { chatId: true },
    });
    for (const c of channels) out.set(c.chatId.toString(), { chatId: c.chatId, kind: 'CHANNEL' });
  }

  return [...out.values()];
}
