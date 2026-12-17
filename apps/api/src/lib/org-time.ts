import { DEFAULT_TIMEZONE, calendarDay } from '@edu-crm/shared';
import { prisma } from './prisma';

const cache = new Map<string, { tz: string; at: number }>();
const TTL_MS = 5 * 60 * 1000;

/** Organization timezone (Organization.timezone), cached 5 min. Super-admin/global → default. */
export async function orgTimezone(organizationId: string | null | undefined): Promise<string> {
  if (!organizationId) return DEFAULT_TIMEZONE;
  const hit = cache.get(organizationId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.tz;
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
  const tz = org?.timezone || DEFAULT_TIMEZONE;
  cache.set(organizationId, { tz, at: Date.now() });
  return tz;
}

/** Today's calendar day for the organization, as a `@db.Date` value (UTC midnight). */
export async function orgToday(organizationId: string | null | undefined, offsetDays = 0): Promise<Date> {
  return calendarDay(await orgTimezone(organizationId), offsetDays);
}
