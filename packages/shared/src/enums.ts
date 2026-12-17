/** Domain enums shared between API and Web. Values match Prisma enum values. */

export enum Role {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ORG_ADMIN = 'ORG_ADMIN',
  MANAGER = 'MANAGER',
  TEACHER = 'TEACHER',
  /** Legacy role: same rights as OPERATOR, no longer assignable. */
  CASHIER = 'CASHIER',
  OPERATOR = 'OPERATOR',
  /** Legacy role: merged into OPERATOR, no longer assignable. */
  CALL_CENTER = 'CALL_CENTER',
  /** Student cabinet login (User.studentId). */
  STUDENT = 'STUDENT',
  /** Guest cabinet: a lead signed in from the centre's Telegram bot (User.leadId). */
  GUEST = 'GUEST',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum LeadStatus {
  NEW = 'NEW',
  CONTACTED = 'CONTACTED',
  INTERESTED = 'INTERESTED',
  TRIAL = 'TRIAL',
  NEGOTIATION = 'NEGOTIATION',
  ENROLLED = 'ENROLLED',
  LOST = 'LOST',
}

export enum LeadSource {
  INSTAGRAM = 'INSTAGRAM',
  TELEGRAM = 'TELEGRAM',
  WEBSITE = 'WEBSITE',
  REFERRAL = 'REFERRAL',
  WALK_IN = 'WALK_IN',
  PHONE = 'PHONE',
  ADVERTISEMENT = 'ADVERTISEMENT',
  OTHER = 'OTHER',
}

export enum LeadActivityType {
  CREATED = 'CREATED',
  NOTE = 'NOTE',
  CALL = 'CALL',
  STATUS_CHANGE = 'STATUS_CHANGE',
  CONVERTED = 'CONVERTED',
}

export enum StudentStatus {
  ACTIVE = 'ACTIVE',
  FROZEN = 'FROZEN',
  GRADUATED = 'GRADUATED',
  LEFT = 'LEFT',
}

export enum Gender {
  MALE = 'MALE',
  FEMALE = 'FEMALE',
}

export enum CourseStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum GroupStatus {
  RECRUITING = 'RECRUITING',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum EnrollmentStatus {
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  FROZEN = 'FROZEN',
}

export type PaymentStatus = 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';

export enum TeacherStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum SalaryType {
  FIXED = 'FIXED',
  HOURLY = 'HOURLY',
  PERCENT = 'PERCENT',
}

export enum LessonStatus {
  PLANNED = 'PLANNED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum AttendanceStatus {
  PRESENT = 'PRESENT',
  ABSENT = 'ABSENT',
  LATE = 'LATE',
  EXCUSED = 'EXCUSED',
}

export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  TRANSFER = 'TRANSFER',
  OTHER = 'OTHER',
}

export enum NotificationType {
  NEW_LEAD = 'NEW_LEAD',
  NEW_STUDENT = 'NEW_STUDENT',
  PAYMENT_RECEIVED = 'PAYMENT_RECEIVED',
  PAYMENT_OVERDUE = 'PAYMENT_OVERDUE',
  UPCOMING_PAYMENT = 'UPCOMING_PAYMENT',
  NEW_GROUP = 'NEW_GROUP',
  ATTENDANCE_ISSUE = 'ATTENDANCE_ISSUE',
  SYSTEM = 'SYSTEM',
}

export enum Plan {
  FREE = 'FREE',
  BASIC = 'BASIC',
  PRO = 'PRO',
  ENTERPRISE = 'ENTERPRISE',
}

export enum OrgStatus {
  ACTIVE = 'ACTIVE',
  TRIAL = 'TRIAL',
  SUSPENDED = 'SUSPENDED',
}

/** Human-readable labels (UI). Keys are enum values. */
export const LABELS = {
  LeadStatus: {
    NEW: 'New',
    CONTACTED: 'Contacted',
    INTERESTED: 'Interested',
    TRIAL: 'Trial lesson',
    NEGOTIATION: 'Negotiation',
    ENROLLED: 'Enrolled',
    LOST: 'Lost',
  } as Record<string, string>,
  LeadSource: {
    INSTAGRAM: 'Instagram',
    TELEGRAM: 'Telegram',
    WEBSITE: 'Website',
    REFERRAL: 'Referral',
    WALK_IN: 'Walk-in',
    PHONE: 'Phone',
    ADVERTISEMENT: 'Advertisement',
    OTHER: 'Other',
  } as Record<string, string>,
  StudentStatus: {
    ACTIVE: 'Active',
    FROZEN: 'Frozen',
    GRADUATED: 'Graduated',
    LEFT: 'Left',
  } as Record<string, string>,
  GroupStatus: {
    RECRUITING: 'Recruiting',
    ACTIVE: 'Active',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
  } as Record<string, string>,
  EnrollmentStatus: {
    ACTIVE: 'Active',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
    FROZEN: 'Frozen',
  } as Record<string, string>,
  AttendanceStatus: {
    PRESENT: 'Present',
    ABSENT: 'Absent',
    LATE: 'Late',
    EXCUSED: 'Excused',
  } as Record<string, string>,
  PaymentMethod: {
    CASH: 'Cash',
    CARD: 'Card',
    TRANSFER: 'Transfer',
    OTHER: 'Other',
  } as Record<string, string>,
  PaymentStatus: {
    PAID: 'Paid',
    PARTIALLY_PAID: 'Partially paid',
    UNPAID: 'Debt',
  } as Record<string, string>,
  Role: {
    SUPER_ADMIN: 'Platform admin',
    ORG_ADMIN: 'Rahbar',
    MANAGER: 'Admin',
    TEACHER: 'Teacher',
    CASHIER: 'Operator (cashier)',
    OPERATOR: 'Operator',
    CALL_CENTER: 'Operator',
    STUDENT: 'Student',
    GUEST: 'Guest',
  } as Record<string, string>,
  LessonStatus: {
    PLANNED: 'Planned',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
  } as Record<string, string>,
  CourseStatus: {
    ACTIVE: 'Active',
    INACTIVE: 'Inactive',
  } as Record<string, string>,
  Plan: {
    FREE: 'Free',
    BASIC: 'Basic',
    PRO: 'Pro',
    ENTERPRISE: 'Enterprise',
  } as Record<string, string>,
} as const;

/** Ordered lead pipeline used by the Kanban board (left → right). */
export const LEAD_PIPELINE: LeadStatus[] = [
  LeadStatus.NEW,
  LeadStatus.CONTACTED,
  LeadStatus.INTERESTED,
  LeadStatus.TRIAL,
  LeadStatus.NEGOTIATION,
  LeadStatus.ENROLLED,
  LeadStatus.LOST,
];

/** Weekday numbers matching JS Date.getDay(): 0=Sunday … 6=Saturday. */
export const WEEKDAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
] as const;
