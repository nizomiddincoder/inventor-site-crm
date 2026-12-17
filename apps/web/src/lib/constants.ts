import type { Permission, PlanFeature } from '@edu-crm/shared';
import {
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  CreditCard,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  LineChart,
  Megaphone,
  Settings,
  UserRound,
  Users,
  Wallet,
  Bell,
  MessagesSquare,
  House,
  Receipt,
  MessageCircle,
  BadgeDollarSign,
  BookOpenCheck,
  ListChecks,
  Coins,
  BookOpen,
  Building2,
  WalletCards, Lock, Globe, Star, PieChart,
} from 'lucide-react';
import type { ComponentType } from 'react';

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  permission: Permission;
  /** Sidebar group the item is listed under (see NAV_SECTIONS). */
  section: NavSection;
  /** Tariff feature the page needs (hidden when the centre's tariff lacks it). */
  feature?: PlanFeature;
}

/** Sidebar groups, in display order; labels are i18n keys `nav.section.<id>`. */
export const NAV_SECTIONS = ['main', 'sales', 'study', 'finance', 'system'] as const;
export type NavSection = (typeof NAV_SECTIONS)[number];

export const NAV_ITEMS: NavItem[] = [
  { href: '/me', label: 'My cabinet', icon: House, permission: 'portal.self', section: 'main' },
  { href: '/guest', label: 'My page', icon: House, permission: 'portal.guest', section: 'main' },
  { href: '/me/lessons', label: 'Lessons & quizzes', icon: BookOpen, permission: 'portal.self', section: 'main', feature: 'materials' },
  { href: '/me/coins', label: 'Coins & shop', icon: Coins, permission: 'portal.self', section: 'main', feature: 'coins' },
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard.read', section: 'main' },
  { href: '/leads', label: 'Leads', icon: Megaphone, permission: 'leads.read', section: 'main' },
  { href: '/chat', label: 'Chat', icon: MessageCircle, permission: 'chat.use', section: 'main' },
  { href: '/my-stats', label: 'My salary & KPI', icon: BadgeDollarSign, permission: 'teacher.self', section: 'main', feature: 'teacher_kpi' },
  { href: '/inbox', label: 'Inbox', icon: MessagesSquare, permission: 'inbox.read', section: 'sales' },
  { href: '/teachers', label: 'Teachers', icon: UserRound, permission: 'teachers.read', section: 'study' },
  { href: '/courses', label: 'Courses', icon: FolderOpen, permission: 'courses.read', section: 'study' },
  { href: '/groups', label: 'Groups', icon: Users, permission: 'groups.read', section: 'study' },
  { href: '/students', label: 'Students', icon: GraduationCap, permission: 'students.read', section: 'study' },
  { href: '/schedule', label: 'Schedule', icon: CalendarDays, permission: 'schedule.read', section: 'study' },
  // Teacher's own workspace: shown only to teachers (admins open lessons from the schedule / teacher card).
  { href: '/lessons', label: 'My lessons', icon: BookOpenCheck, permission: 'teacher.self', section: 'study', feature: 'materials' },
  { href: '/course-plans', label: 'Lesson plan', icon: ListChecks, permission: 'teacher.self', section: 'study', feature: 'materials' },
  { href: '/attendance', label: 'Attendance', icon: CalendarCheck, permission: 'attendance.read', section: 'study' },
  { href: '/quizzes', label: 'Quizzes', icon: ClipboardCheck, permission: 'attendance.read', section: 'study', feature: 'materials' },
  { href: '/coins', label: 'Coins', icon: Coins, permission: 'coins.read', section: 'study', feature: 'coins' },
  { href: '/channels', label: 'Closed channels', icon: Lock, permission: 'channels.read', section: 'sales', feature: 'broadcasts' },
  { href: '/site', label: 'Website', icon: Globe, permission: 'site.read', section: 'sales', feature: 'website' },
  { href: '/feedback', label: 'Feedback', icon: Star, permission: 'feedback.manage', section: 'sales' },
  { href: '/marketing', label: 'Marketing', icon: PieChart, permission: 'reports.marketing', section: 'sales' },
  { href: '/site/my', label: 'My site profile', icon: Globe, permission: 'mentor.self', section: 'study', feature: 'website' },
  { href: '/payments', label: 'Payments', icon: CreditCard, permission: 'payments.read', section: 'finance' },
  { href: '/debts', label: 'Debts', icon: Wallet, permission: 'debts.read', section: 'finance' },
  { href: '/expenses', label: 'Expenses', icon: Receipt, permission: 'expenses.read', section: 'finance', feature: 'finance' },
  { href: '/reports', label: 'Reports', icon: LineChart, permission: 'reports.read', section: 'finance', feature: 'reports' },
  { href: '/platform', label: 'Centres', icon: Building2, permission: 'orgs.manage', section: 'system' },
  { href: '/billing', label: 'Billing', icon: WalletCards, permission: 'billing.manage', section: 'system' },
  { href: '/notifications', label: 'Notifications', icon: Bell, permission: 'notifications.read', section: 'system' },
  { href: '/settings/organization', label: 'Settings', icon: Settings, permission: 'settings.manage', section: 'system' },
];

/**
 * Page → permission needed to open it (longest prefix wins). The sidebar hides
 * what a role can't use; this also stops opening such a page by URL.
 */
export const ROUTE_PERMISSIONS: [string, Permission | null][] = [
  ['/me', 'portal.self'],
  ['/guest', 'portal.guest'],
  ['/dashboard', 'dashboard.read'],
  ['/chat', 'chat.use'],
  ['/my-stats', 'teacher.self'],
  ['/leads', 'leads.read'],
  ['/inbox', 'inbox.read'],
  ['/students', 'students.read'],
  ['/courses', 'courses.read'],
  ['/groups', 'groups.read'],
  ['/teachers', 'teachers.read'],
  ['/schedule', 'schedule.read'],
  ['/attendance', 'attendance.read'],
  ['/quizzes', 'attendance.read'],
  ['/coins', 'coins.read'],
  ['/channels', 'channels.read'],
  ['/feedback', 'feedback.manage'],
  ['/marketing', 'reports.marketing'],
  ['/site/my', 'mentor.self'],
  ['/site', 'site.read'],
  ['/lessons', 'materials.write'],
  ['/course-plans', 'materials.write'],
  ['/payments', 'payments.read'],
  ['/debts', 'debts.read'],
  ['/expenses', 'expenses.read'],
  ['/reports', 'reports.read'],
  ['/platform', 'orgs.manage'],
  ['/billing', 'billing.manage'],
  ['/notifications', 'notifications.read'],
  ['/settings/account', null],
  ['/settings/users', 'users.manage'],
  ['/settings/activity', 'activity.read'],
  ['/settings', 'settings.manage'],
];

/** Page → tariff feature (longest prefix wins). */
export const ROUTE_FEATURES: [string, PlanFeature][] = [
  ['/me/lessons', 'materials'],
  ['/me/coins', 'coins'],
  ['/me', 'student_portal'],
  ['/my-stats', 'teacher_kpi'],
  ['/lessons', 'materials'],
  ['/course-plans', 'materials'],
  ['/quizzes', 'materials'],
  ['/coins', 'coins'],
  ['/channels', 'broadcasts'],
  ['/site', 'website'],
  ['/expenses', 'finance'],
  ['/incomes', 'finance'],
  ['/reports', 'reports'],
];

export function requiredFeature(pathname: string): PlanFeature | undefined {
  const match = ROUTE_FEATURES.filter(([p]) => pathname === p || pathname.startsWith(p + '/')).sort((a, b) => b[0].length - a[0].length)[0];
  return match?.[1];
}

/**
 * Pages a role has no use for although it may read their data (the lists on a
 * group or a student page use the same data). The Rahbar (centre owner) leaves
 * the daily teaching work and taking payments to the Admins and teachers.
 */
const HIDDEN_PAGES: Partial<Record<string, string[]>> = {
  ORG_ADMIN: ['/schedule', '/attendance', '/quizzes', '/coins', '/payments', '/debts', '/expenses'],
  // the Admin does not work in the inbox; its figures are on their dashboard
  MANAGER: ['/inbox'],
};

/** Pages a role finds in another sidebar group than everybody else. */
const MOVED_PAGES: Partial<Record<string, Partial<Record<string, NavSection>>>> = {
  // with the money pages gone, the Rahbar's reports belong beside the overview
  ORG_ADMIN: { '/reports': 'main' },
};

export const navSectionFor = (role: string | undefined, item: NavItem): NavSection => MOVED_PAGES[role ?? '']?.[item.href] ?? item.section;

export function isHiddenPage(role: string | undefined, pathname: string): boolean {
  return (HIDDEN_PAGES[role ?? ''] ?? []).some((page) => pathname === page || pathname.startsWith(page + '/'));
}

export function requiredPermission(pathname: string): Permission | null | undefined {
  const match = ROUTE_PERMISSIONS.filter(([p]) => pathname === p || pathname.startsWith(p + '/')).sort((a, b) => b[0].length - a[0].length)[0];
  return match ? match[1] : undefined;
}

/** Status → badge color mapping used across tables. */
export const STATUS_BADGE_COLORS: Record<string, 'gray' | 'green' | 'red' | 'amber' | 'blue' | 'violet' | 'sky'> = {
  // leads
  NEW: 'blue',
  CONTACTED: 'sky',
  INTERESTED: 'violet',
  TRIAL: 'amber',
  NEGOTIATION: 'amber',
  ENROLLED: 'green',
  LOST: 'red',
  // students
  ACTIVE: 'green',
  FROZEN: 'sky',
  GRADUATED: 'violet',
  LEFT: 'gray',
  // groups
  RECRUITING: 'amber',
  COMPLETED: 'violet',
  CANCELLED: 'red',
  // payments
  PAID: 'green',
  PARTIALLY_PAID: 'amber',
  UNPAID: 'red',
  // courses
  INACTIVE: 'gray',
  // lessons
  PLANNED: 'sky',
  // quizzes
  PASSED: 'green',
  FAILED: 'red',
  NOT_TAKEN: 'gray',
  IN_PROGRESS: 'amber',
  // coin shop orders
  PENDING: 'amber',
  DELIVERED: 'green',
  // attendance
  PRESENT: 'green',
  ABSENT: 'red',
  LATE: 'amber',
  EXCUSED: 'sky',
};

/** One colour per pipeline stage (cards, donut, kanban column tops). */
export const LEAD_STAGE_HEX: Record<string, string> = {
  NEW: '#5b7fd1',
  CONTACTED: '#4f9eab',
  INTERESTED: '#8b7cc8',
  TRIAL: '#cf9a45',
  NEGOTIATION: '#c9759f',
  ENROLLED: '#4a9d7f',
  LOST: '#d4686a',
};

export const KANBAN_COLUMN_COLORS: Record<string, string> = {
  NEW: 'border-t-blue-400',
  CONTACTED: 'border-t-sky-400',
  INTERESTED: 'border-t-violet-400',
  TRIAL: 'border-t-amber-400',
  NEGOTIATION: 'border-t-orange-400',
  ENROLLED: 'border-t-brand-400',
  LOST: 'border-t-red-400',
};
