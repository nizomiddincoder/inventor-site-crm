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
    const all = Object.values(PERMISSIONS).filter(
      (p) => p !== PERMISSIONS.PORTAL_SELF && p !== PERMISSIONS.PORTAL_GUEST && p !== PERMISSIONS.TEACHER_SELF
    );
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

  it('student only has the cabinet (and chat)', () => {
    expect(permissionsForRole(Role.STUDENT)).toEqual([PERMISSIONS.PORTAL_SELF, PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.CHAT_USE]);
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
