import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { TelegramAccount } from '@prisma/client';
import { prisma } from './prisma';
import { AppError } from './errors';

/**
 * The CRM login a Telegram bot account signs in as (Mini App / "Sign in with
 * Telegram"). The bot already matched the phone to a role in this centre:
 *  - ADMIN   → the staff member's own user;
 *  - MENTOR  → the teacher's user (created on first sign-in);
 *  - STUDENT → the student cabinet login (created on first sign-in);
 *  - LEAD    → a GUEST login for the guest cabinet (created on first sign-in);
 *    once the lead is converted, that same login becomes the student's.
 * Logins created here have a random password nobody knows: they are used only
 * through Telegram. A login the centre blocked (INACTIVE) stays blocked.
 */

export const REGISTER_IN_BOT = 'Register in the bot first: press /start and share your phone number.';
export const ACCOUNT_INACTIVE = 'Your account in this centre is inactive. Contact the centre.';

async function unusablePassword(): Promise<string> {
  return bcrypt.hash(randomBytes(24).toString('base64url'), 10);
}

function assertUsable(user: { status: string; deletedAt: Date | null }): void {
  if (user.deletedAt || user.status !== 'ACTIVE') throw new AppError(ACCOUNT_INACTIVE, 403);
}

type Login = { id: string; role: string; status: string; deletedAt: Date | null };

async function studentLogin(organizationId: string, studentId: string, guest: Login | null): Promise<string> {
  const student = await prisma.student.findFirst({
    where: { id: studentId, organizationId, deletedAt: null },
    select: { id: true, fullName: true, phone: true, login: { select: { id: true, role: true, status: true, deletedAt: true } } },
  });
  if (!student) throw new AppError(REGISTER_IN_BOT, 404);
  if (student.login) {
    assertUsable(student.login);
    return student.login.id;
  }
  // The guest login of the lead this student was converted from becomes the student's.
  if (guest && guest.role === 'GUEST') {
    assertUsable(guest);
    await prisma.user.update({
      where: { id: guest.id },
      data: { role: 'STUDENT', studentId: student.id, leadId: null, fullName: student.fullName, phone: student.phone },
    });
    return guest.id;
  }
  const user = await prisma.user.create({
    data: {
      organizationId,
      fullName: student.fullName,
      email: `student-${student.id}@portal.local`,
      phone: student.phone,
      role: 'STUDENT',
      passwordHash: await unusablePassword(),
      studentId: student.id,
    },
  });
  return user.id;
}

export async function ensurePortalUser(account: TelegramAccount): Promise<string> {
  const organizationId = account.organizationId;
  switch (account.role) {
    case 'ADMIN': {
      const user = account.userId
        ? await prisma.user.findFirst({ where: { id: account.userId, organizationId }, select: { id: true, status: true, deletedAt: true } })
        : null;
      if (!user) throw new AppError(REGISTER_IN_BOT, 404);
      assertUsable(user);
      return user.id;
    }
    case 'MENTOR': {
      const teacher = account.teacherId
        ? await prisma.teacher.findFirst({
            where: { id: account.teacherId, organizationId, deletedAt: null },
            select: { id: true, status: true, fullName: true, phone: true, user: { select: { id: true, status: true, deletedAt: true } } },
          })
        : null;
      if (!teacher) throw new AppError(REGISTER_IN_BOT, 404);
      if (teacher.status !== 'ACTIVE') throw new AppError(ACCOUNT_INACTIVE, 403);
      if (teacher.user) {
        assertUsable(teacher.user);
        return teacher.user.id;
      }
      const passwordHash = await unusablePassword();
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            organizationId,
            fullName: teacher.fullName,
            email: `teacher-${teacher.id}@portal.local`,
            phone: teacher.phone,
            role: 'TEACHER',
            passwordHash,
          },
        });
        await tx.teacher.update({ where: { id: teacher.id }, data: { userId: user.id } });
        return user.id;
      });
    }
    case 'STUDENT': {
      if (!account.studentId) throw new AppError(REGISTER_IN_BOT, 404);
      return studentLogin(organizationId, account.studentId, null);
    }
    default: {
      const lead = account.leadId
        ? await prisma.lead.findFirst({
            where: { id: account.leadId, organizationId, deletedAt: null },
            select: {
              id: true,
              fullName: true,
              phone: true,
              convertedStudentId: true,
              login: { select: { id: true, role: true, status: true, deletedAt: true } },
            },
          })
        : null;
      if (!lead) throw new AppError(REGISTER_IN_BOT, 404);
      if (lead.convertedStudentId) return studentLogin(organizationId, lead.convertedStudentId, lead.login);
      if (lead.login) {
        assertUsable(lead.login);
        return lead.login.id;
      }
      const user = await prisma.user.create({
        data: {
          organizationId,
          fullName: lead.fullName,
          email: `guest-${lead.id}@portal.local`,
          phone: lead.phone,
          role: 'GUEST',
          passwordHash: await unusablePassword(),
          leadId: lead.id,
        },
      });
      return user.id;
    }
  }
}
