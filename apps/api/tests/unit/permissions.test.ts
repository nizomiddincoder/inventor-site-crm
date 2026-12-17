import { describe, expect, it } from 'vitest';
import {
  Role,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  roleHasPermission,
  permissionsForRole,
} from '@edu-crm/shared';

describe('role & permission matrix', () => {
  it('gives the platform admin every staff permission (not the student/guest cabinets or teacher self-view)', () => {
    // Own-account permissions (cabinets, teacher self-view, mentor profile, surveys) are not staff ones.
    const selfOnly: string[] = [
      PERMISSIONS.PORTAL_SELF, PERMISSIONS.PORTAL_GUEST, PERMISSIONS.TEACHER_SELF,
      PERMISSIONS.FEEDBACK_RESPOND, PERMISSIONS.MENTOR_SELF, PERMISSIONS.FEEDBACK_GROUP,
    ];
    const all = Object.values(PERMISSIONS).filter((p) => !selfOnly.includes(p));
    expect(permissionsForRole(Role.SUPER_ADMIN)).toEqual(all);
  });

  it('a guest (lead from the Telegram bot) only reaches the guest cabinet', () => {
    expect(permissionsForRole(Role.GUEST)).toEqual([PERMISSIONS.PORTAL_GUEST]);
  });

  it('super admin (ORG_ADMIN) manages staff, settings, salaries and deletes payments', () => {
    for (const p of [PERMISSIONS.USERS_MANAGE, PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.TEACHERS_SALARY, PERMISSIONS.PAYMENTS_DELETE]) {
      expect(roleHasPermission(Role.ORG_ADMIN, p)).toBe(true);
    }
    expect(roleHasPermission(Role.ORG_ADMIN, PERMISSIONS.ORGS_MANAGE)).toBe(false);
  });

  it('the Rahbar (ORG_ADMIN) has no chat and no inbox; the Admin keeps both', () => {
    for (const p of [PERMISSIONS.CHAT_USE, PERMISSIONS.INBOX_READ, PERMISSIONS.INBOX_WRITE]) {
      expect(roleHasPermission(Role.ORG_ADMIN, p)).toBe(false);
      expect(roleHasPermission(Role.MANAGER, p)).toBe(true);
    }
  });

  it('admin (MANAGER) runs a branch but cannot manage staff, salaries or delete payments', () => {
    for (const p of [PERMISSIONS.LEADS_WRITE, PERMISSIONS.STUDENTS_WRITE, PERMISSIONS.PAYMENTS_EDIT, PERMISSIONS.PAYMENTS_CONFIRM, PERMISSIONS.REPORTS_READ]) {
      expect(roleHasPermission(Role.MANAGER, p)).toBe(true);
    }
    for (const p of [PERMISSIONS.USERS_MANAGE, PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.TEACHERS_SALARY, PERMISSIONS.PAYMENTS_DELETE]) {
      expect(roleHasPermission(Role.MANAGER, p)).toBe(false);
    }
  });

  it('operator takes payments but cannot edit/delete them or see reports', () => {
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.PAYMENTS_WRITE)).toBe(true);
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.INBOX_WRITE)).toBe(true);
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.PAYMENTS_EDIT)).toBe(false);
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.LEADS_DELETE)).toBe(false);
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.REPORTS_READ)).toBe(false);
    expect(permissionsForRole(Role.CASHIER)).toEqual(permissionsForRole(Role.OPERATOR));
  });

  it('operator covers the former call center: debtors, notes, attendance', () => {
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.DEBTS_READ)).toBe(true);
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.STUDENTS_NOTES)).toBe(true);
    expect(roleHasPermission(Role.OPERATOR, PERMISSIONS.ATTENDANCE_READ)).toBe(true);
    expect(permissionsForRole(Role.CALL_CENTER)).toEqual(permissionsForRole(Role.OPERATOR));
  });

  it('teacher can mark attendance but cannot touch payments', () => {
    expect(roleHasPermission(Role.TEACHER, PERMISSIONS.ATTENDANCE_WRITE)).toBe(true);
    expect(roleHasPermission(Role.TEACHER, PERMISSIONS.PAYMENTS_READ)).toBe(false);
    expect(roleHasPermission(Role.TEACHER, PERMISSIONS.LEADS_READ)).toBe(false);
  });

  it('student only has the cabinet (and chat, surveys / reviews)', () => {
    expect(permissionsForRole(Role.STUDENT)).toEqual([
      PERMISSIONS.PORTAL_SELF, PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.CHAT_USE, PERMISSIONS.FEEDBACK_RESPOND,
    ]);
  });

  // 2026-12-17: website & marketing — the Admin runs it, the Rahbar only sees the reports,
  // operators see their own + unassigned leads.
  it('website: Admin edits everything, Rahbar only sees the marketing reports', () => {
    for (const p of ['site.read', 'site.write', 'site.settings', 'content.publish', 'feedback.manage', 'reports.marketing', 'leads.all'] as const) {
      expect(roleHasPermission(Role.MANAGER, p)).toBe(true);
    }
    for (const p of ['site.read', 'site.write', 'site.settings', 'content.publish', 'feedback.manage', 'inbox.read', 'chat.use'] as const) {
      expect(roleHasPermission(Role.ORG_ADMIN, p)).toBe(false);
    }
    expect(roleHasPermission(Role.ORG_ADMIN, 'reports.marketing')).toBe(true);
    expect(roleHasPermission(Role.ORG_ADMIN, 'leads.all')).toBe(true);
  });

  it('operators cannot touch the website and see only their own leads', () => {
    for (const role of [Role.OPERATOR, Role.CASHIER, Role.CALL_CENTER]) {
      expect(roleHasPermission(role, 'leads.read')).toBe(true);
      expect(roleHasPermission(role, 'inbox.write')).toBe(true);
      for (const p of ['leads.all', 'site.read', 'site.write', 'content.publish', 'feedback.manage'] as const) {
        expect(roleHasPermission(role, p)).toBe(false);
      }
    }
  });

  it('teacher edits own mentor profile and messages own groups, nothing else of the site', () => {
    expect(roleHasPermission(Role.TEACHER, 'mentor.self')).toBe(true);
    expect(roleHasPermission(Role.TEACHER, 'feedback.group')).toBe(true);
    expect(roleHasPermission(Role.TEACHER, 'site.write')).toBe(false);
    expect(roleHasPermission(Role.TEACHER, 'feedback.manage')).toBe(false);
  });

  it('expenses: Super admin manages, Admin reads/adds, front line sees nothing', () => {
    expect(roleHasPermission(Role.ORG_ADMIN, 'expenses.manage')).toBe(true);
    expect(roleHasPermission(Role.MANAGER, 'expenses.read')).toBe(true);
    expect(roleHasPermission(Role.MANAGER, 'expenses.write')).toBe(true);
    expect(roleHasPermission(Role.MANAGER, 'expenses.manage')).toBe(false);
    expect(roleHasPermission(Role.MANAGER, 'teachers.salary')).toBe(false);
    for (const role of [Role.OPERATOR, Role.CALL_CENTER, Role.TEACHER, Role.STUDENT, Role.CASHIER]) {
      expect(roleHasPermission(role, 'expenses.read')).toBe(false);
    }
  });

  it('every role has at least one permission', () => {
    for (const role of Object.values(Role)) {
      expect(ROLE_PERMISSIONS[role].length).toBeGreaterThan(0);
    }
  });
});
