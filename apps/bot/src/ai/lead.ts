import { prisma, logger } from '../db';
import { notifyManagers } from '../identity';

/** A person who showed interest in a course while chatting with the assistant. */
export interface Person {
  telegramUserId: number;
  name: string | null;
  username: string | null;
}

export interface Interest {
  course: string;
  phone: string;
  note: string;
}

function cleanPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 15 ? raw.trim().slice(0, 30) : '';
}

/**
 * Puts the interested person into the CRM's leads once (found again by Telegram id,
 * @username or phone). Only a short summary is saved, never the chat itself.
 * Returns the lead id, or null when it could not be saved.
 */
export async function captureInterest(organizationId: string, person: Person, interest: Interest): Promise<string | null> {
  try {
    const phone = cleanPhone(interest.phone);
    const username = person.username;
    // the line break keeps id 12 from matching id 123
    const marker = `Telegram ID: ${person.telegramUserId}\n`;
    const existing = await prisma.lead.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        OR: [{ notes: { contains: marker } }, ...(username ? [{ telegramUsername: username }] : []), ...(phone ? [{ phone }] : [])],
      },
      select: { id: true, phone: true },
    });
    if (existing) {
      if (phone && !existing.phone) await prisma.lead.update({ where: { id: existing.id }, data: { phone } });
      return existing.id;
    }

    const wanted = interest.course.trim().toLowerCase();
    const courses = wanted ? await prisma.course.findMany({ where: { organizationId, deletedAt: null }, select: { id: true, name: true } }) : [];
    const course = courses.find((c) => c.name.toLowerCase() === wanted) ?? courses.find((c) => c.name.toLowerCase().includes(wanted));
    const name = person.name || username || 'Telegram mijoz';
    const note = interest.note.trim().slice(0, 500);
    const lead = await prisma.lead.create({
      data: {
        organizationId,
        fullName: name,
        phone,
        telegramUsername: username,
        courseId: course?.id,
        source: 'TELEGRAM',
        notes: `${marker}AI yordamchi: ${note || 'kursga qiziqdi'}`,
        lastContactAt: new Date(),
        activities: { create: { organizationId, type: 'CREATED', message: 'Lid AI yordamchi suhbatidan yaratildi' } },
      },
    });
    await notifyManagers(organizationId, {
      type: 'NEW_LEAD',
      title: 'Yangi lid (AI yordamchi)',
      message: `${name}${interest.course ? ` — ${interest.course}` : ''}`,
      entityType: 'Lead',
      entityId: lead.id,
    });
    return lead.id;
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'AI lead not saved');
    return null;
  }
}
