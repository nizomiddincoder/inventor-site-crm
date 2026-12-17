import { Role } from './enums';

/**
 * Permission keys used for backend authorization and frontend UI gating.
 * Backend is the single source of truth — the frontend only hides controls.
 *
 * Roles (2026-12-08 agreement):
 *  - ORG_ADMIN   "Super admin" — center owner, every branch, creates staff.
 *  - MANAGER     "Admin"       — branch administrator.
 *  - OPERATOR    reception / sales / calls: leads, inbox, registration, takes
 *                payments, debtors, absentees.
 *  - TEACHER     own groups only.
 *  - STUDENT     student cabinet (own data only, see `portal.self`).
 *  - CASHIER     legacy, same as OPERATOR.
 *  - CALL_CENTER legacy (merged into OPERATOR), same as OPERATOR.
 * Staff (except ORG_ADMIN / SUPER_ADMIN) are additionally limited to the
 * branches assigned to them (UserBranch) — see apps/api/src/lib/branch.ts.
 */
export const PERMISSIONS = {
  DASHBOARD_READ: 'dashboard.read',
  LEADS_READ: 'leads.read',
  LEADS_WRITE: 'leads.write',
  LEADS_DELETE: 'leads.delete',
  INBOX_READ: 'inbox.read',
  INBOX_WRITE: 'inbox.write',
  STUDENTS_READ: 'students.read',
  STUDENTS_WRITE: 'students.write',
  STUDENTS_DELETE: 'students.delete',
  STUDENTS_NOTES: 'students.notes',
  COURSES_READ: 'courses.read',
  COURSES_WRITE: 'courses.write',
  GROUPS_READ: 'groups.read',
  GROUPS_WRITE: 'groups.write',
  TEACHERS_READ: 'teachers.read',
  TEACHERS_WRITE: 'teachers.write',
  TEACHERS_SALARY: 'teachers.salary',
  SCHEDULE_READ: 'schedule.read',
  SCHEDULE_WRITE: 'schedule.write',
  ATTENDANCE_READ: 'attendance.read',
  ATTENDANCE_WRITE: 'attendance.write',
  PAYMENTS_READ: 'payments.read',
  /** Take (create) a payment. */
  PAYMENTS_WRITE: 'payments.write',
  /** Edit an existing payment. */
  PAYMENTS_EDIT: 'payments.edit',
  PAYMENTS_DELETE: 'payments.delete',
  /** Confirm / reject receipts students send from the bot. */
  PAYMENTS_CONFIRM: 'payments.confirm',
  DEBTS_READ: 'debts.read',
  /** Expenses (xarajatlar): see / add. Salary payouts additionally need teachers.salary. */
  EXPENSES_READ: 'expenses.read',
  EXPENSES_WRITE: 'expenses.write',
  /** Edit or delete any expense, manage expense categories. */
  EXPENSES_MANAGE: 'expenses.manage',
  REPORTS_READ: 'reports.read',
  NOTIFICATIONS_READ: 'notifications.read',
  /** Write lesson materials and quizzes (teachers: their own groups only). */
  MATERIALS_WRITE: 'materials.write',
  USERS_MANAGE: 'users.manage',
  /** See staff login passwords issued by admins (Super admin only). */
  USERS_PASSWORDS: 'users.passwords',
  SETTINGS_MANAGE: 'settings.manage',
  /** Add and edit rooms (an Admin: in their own branch). Deleting stays with settings.manage. */
  ROOMS_WRITE: 'rooms.write',
  ORGS_MANAGE: 'orgs.manage',
  ACTIVITY_READ: 'activity.read',
  /** Download data as files (CSV exports, report CSVs). Teachers and students never get it. */
  DATA_EXPORT: 'data.export',
  /** A teacher's own salary and KPIs (Mening maoshim va KPI). */
  TEACHER_SELF: 'teacher.self',
  /** In-platform chat (teachers, staff, students) with file sharing. */
  CHAT_USE: 'chat.use',
  /** Student cabinet: the signed-in student's own data. */
  PORTAL_SELF: 'portal.self',
  /** Guest cabinet: courses and applications of a lead signed in from the Telegram bot. */
  PORTAL_GUEST: 'portal.guest',
  /** Coins: students' balances and the leaderboard. */
  COINS_READ: 'coins.read',
  /** Coins: rules, gift shop, purchases, manual awards. */
  COINS_MANAGE: 'coins.manage',
  /** Closed Telegram channels: who is in them and who has to pay. */
  CHANNELS_READ: 'channels.read',
  /** Closed channels: take a payment at the desk and extend a subscription. */
  CHANNELS_MANAGE: 'channels.manage',
  /** Own centre's subscription: tariff, payments (Billing page). */
  BILLING_MANAGE: 'billing.manage',
  /**
   * See every lead of the branch. Without it (operators) only leads assigned to
   * the user plus new, not yet assigned ones are visible.
   */
  LEADS_ALL: 'leads.all',
  /** Public website: see the "Sayt" section of the CRM. */
  SITE_READ: 'site.read',
  /** Public website content: courses (site fields), modules, mentors, news, reviews, gallery, FAQ. */
  SITE_WRITE: 'site.write',
  /** Site settings: contacts, banner, SEO defaults, colours; Instagram/Meta connection. */
  SITE_SETTINGS: 'site.settings',
  /** Publish posts to the site, the Telegram channel and Instagram. */
  CONTENT_PUBLISH: 'content.publish',
  /** Surveys, reminder templates, mass messages, review moderation. */
  FEEDBACK_MANAGE: 'feedback.manage',
  /** Teacher: send a message / survey to their own groups. */
  FEEDBACK_GROUP: 'feedback.group',
  /** Student: answer surveys and leave a review. */
  FEEDBACK_RESPOND: 'feedback.respond',
  /** Teacher: edit own mentor profile and own courses' curriculum (an admin approves). */
  MENTOR_SELF: 'mentor.self',
  /** Marketing reports: leads by channel, conversion, operators, course interest, NPS. */
  REPORTS_MARKETING: 'reports.marketing',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;
const ALL: Permission[] = Object.values(PERMISSIONS);
/** Permissions that only make sense for one's own account (student / teacher / guest). */
const SELF_ONLY: Permission[] = [P.PORTAL_SELF, P.PORTAL_GUEST, P.TEACHER_SELF, P.FEEDBACK_RESPOND, P.MENTOR_SELF, P.FEEDBACK_GROUP];
const STAFF_ALL: Permission[] = ALL.filter((p) => !SELF_ONLY.includes(p));

/**
 * The Rahbar (centre owner) has neither the in-platform chat nor the Inbox
 * (Xabarlar): the Admins and reception talk to students, teachers and leads.
 * Website and marketing work is the Admin's too — the Rahbar sees the reports
 * (2026-12-17 agreement).
 */
const ORG_ADMIN_HIDDEN: Permission[] = [
  P.ORGS_MANAGE, P.CHAT_USE, P.INBOX_READ, P.INBOX_WRITE,
  P.SITE_READ, P.SITE_WRITE, P.SITE_SETTINGS, P.CONTENT_PUBLISH, P.FEEDBACK_MANAGE,
];
const ORG_ADMIN_PERMISSIONS: Permission[] = STAFF_ALL.filter((p) => !ORG_ADMIN_HIDDEN.includes(p));

/** "Admin" — runs a branch. No staff/settings management, no salaries, cannot delete payments. */
const MANAGER_PERMISSIONS: Permission[] = [
  P.DASHBOARD_READ,
  P.LEADS_READ, P.LEADS_WRITE, P.LEADS_DELETE,
  P.INBOX_READ, P.INBOX_WRITE,
  P.STUDENTS_READ, P.STUDENTS_WRITE, P.STUDENTS_DELETE, P.STUDENTS_NOTES,
  P.COURSES_READ, P.COURSES_WRITE,
  P.GROUPS_READ, P.GROUPS_WRITE,
  P.TEACHERS_READ, P.TEACHERS_WRITE,
  P.ROOMS_WRITE,
  P.SCHEDULE_READ, P.SCHEDULE_WRITE, P.MATERIALS_WRITE,
  // the Admin sees the attendance; taking it is the teacher's job
  P.ATTENDANCE_READ,
  P.PAYMENTS_READ, P.PAYMENTS_WRITE, P.PAYMENTS_EDIT, P.PAYMENTS_CONFIRM,
  P.DEBTS_READ,
  P.EXPENSES_READ, P.EXPENSES_WRITE,
  P.REPORTS_READ,
  P.NOTIFICATIONS_READ,
  P.CHAT_USE,
  P.DATA_EXPORT,
  P.COINS_READ, P.COINS_MANAGE,
  P.CHANNELS_READ, P.CHANNELS_MANAGE,
  // Website, content, feedback and marketing (2026-12-17): the Admin runs all of it.
  P.LEADS_ALL,
  P.SITE_READ, P.SITE_WRITE, P.SITE_SETTINGS,
  P.CONTENT_PUBLISH,
  P.FEEDBACK_MANAGE,
  P.REPORTS_MARKETING,
];

/** Reception / sales / calls: leads, inbox, registration, payments, debtors, absentees. */
const OPERATOR_PERMISSIONS: Permission[] = [
  P.DASHBOARD_READ,
  P.LEADS_READ, P.LEADS_WRITE,
  P.INBOX_READ, P.INBOX_WRITE,
  P.STUDENTS_READ, P.STUDENTS_WRITE, P.STUDENTS_NOTES,
  P.COURSES_READ,
  P.GROUPS_READ,
  P.SCHEDULE_READ,
  P.ATTENDANCE_READ,
  P.PAYMENTS_READ, P.PAYMENTS_WRITE,
  P.DEBTS_READ,
  P.NOTIFICATIONS_READ,
  P.CHAT_USE,
  P.DATA_EXPORT,
];

const TEACHER_PERMISSIONS: Permission[] = [
  P.STUDENTS_READ,
  P.GROUPS_READ,
  P.SCHEDULE_READ,
  P.ATTENDANCE_READ,
  P.ATTENDANCE_WRITE,
  P.MATERIALS_WRITE,
  P.NOTIFICATIONS_READ,
  P.CHAT_USE,
  P.TEACHER_SELF,
  P.MENTOR_SELF,
  P.FEEDBACK_GROUP,
];

const STUDENT_PERMISSIONS: Permission[] = [P.PORTAL_SELF, P.NOTIFICATIONS_READ, P.CHAT_USE, P.FEEDBACK_RESPOND];

const GUEST_PERMISSIONS: Permission[] = [P.PORTAL_GUEST];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  [Role.SUPER_ADMIN]: STAFF_ALL,
  [Role.ORG_ADMIN]: ORG_ADMIN_PERMISSIONS,
  [Role.MANAGER]: MANAGER_PERMISSIONS,
  [Role.OPERATOR]: OPERATOR_PERMISSIONS,
  [Role.CASHIER]: OPERATOR_PERMISSIONS,
  [Role.CALL_CENTER]: OPERATOR_PERMISSIONS,
  [Role.TEACHER]: TEACHER_PERMISSIONS,
  [Role.STUDENT]: STUDENT_PERMISSIONS,
  [Role.GUEST]: GUEST_PERMISSIONS,
};

/** Roles the Super admin can give to staff (CASHIER and CALL_CENTER are legacy, STUDENT is created from a student card). */
export const ASSIGNABLE_STAFF_ROLES: Role[] = [Role.ORG_ADMIN, Role.MANAGER, Role.OPERATOR, Role.TEACHER];

/** Roles that see every branch regardless of UserBranch assignments. */
export const ALL_BRANCH_ROLES: Role[] = [Role.SUPER_ADMIN, Role.ORG_ADMIN];

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function permissionsForRole(role: Role): Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

/** Permission grouped by domain — used by the Settings → Roles matrix page. */
export const PERMISSION_GROUPS: { domain: string; permissions: Permission[] }[] = [
  { domain: 'Dashboard', permissions: [P.DASHBOARD_READ] },
  { domain: 'Leads', permissions: [P.LEADS_READ, P.LEADS_WRITE, P.LEADS_DELETE, P.LEADS_ALL] },
  { domain: 'Website', permissions: [P.SITE_READ, P.SITE_WRITE, P.SITE_SETTINGS, P.CONTENT_PUBLISH, P.MENTOR_SELF] },
  { domain: 'Feedback', permissions: [P.FEEDBACK_MANAGE, P.FEEDBACK_GROUP, P.FEEDBACK_RESPOND] },
  { domain: 'Inbox', permissions: [P.INBOX_READ, P.INBOX_WRITE] },
  { domain: 'Students', permissions: [P.STUDENTS_READ, P.STUDENTS_WRITE, P.STUDENTS_DELETE, P.STUDENTS_NOTES] },
  { domain: 'Courses', permissions: [P.COURSES_READ, P.COURSES_WRITE] },
  { domain: 'Groups', permissions: [P.GROUPS_READ, P.GROUPS_WRITE] },
  { domain: 'Teachers', permissions: [P.TEACHERS_READ, P.TEACHERS_WRITE, P.TEACHERS_SALARY, P.TEACHER_SELF] },
  { domain: 'Schedule', permissions: [P.SCHEDULE_READ, P.SCHEDULE_WRITE] },
  { domain: 'Materials', permissions: [P.MATERIALS_WRITE] },
  { domain: 'Attendance', permissions: [P.ATTENDANCE_READ, P.ATTENDANCE_WRITE] },
  { domain: 'Payments', permissions: [P.PAYMENTS_READ, P.PAYMENTS_WRITE, P.PAYMENTS_EDIT, P.PAYMENTS_DELETE, P.PAYMENTS_CONFIRM] },
  { domain: 'Debts', permissions: [P.DEBTS_READ] },
  { domain: 'Expenses', permissions: [P.EXPENSES_READ, P.EXPENSES_WRITE, P.EXPENSES_MANAGE] },
  { domain: 'Reports', permissions: [P.REPORTS_READ, P.REPORTS_MARKETING] },
  { domain: 'Notifications', permissions: [P.NOTIFICATIONS_READ] },
  { domain: 'Chat', permissions: [P.CHAT_USE] },
  { domain: 'Users', permissions: [P.USERS_MANAGE, P.USERS_PASSWORDS] },
  { domain: 'Settings', permissions: [P.SETTINGS_MANAGE, P.BILLING_MANAGE] },
  { domain: 'Organizations', permissions: [P.ORGS_MANAGE] },
  { domain: 'Audit log', permissions: [P.ACTIVITY_READ] },
  { domain: 'Export', permissions: [P.DATA_EXPORT] },
  { domain: 'Student cabinet', permissions: [P.PORTAL_SELF] },
  { domain: 'Coins', permissions: [P.COINS_READ, P.COINS_MANAGE] },
  { domain: 'Channels', permissions: [P.CHANNELS_READ, P.CHANNELS_MANAGE] },
];
