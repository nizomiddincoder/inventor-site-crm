import type { User } from '@prisma/client';
import { ALL_BRANCH_ROLES, Role, permissionsForRole, type Permission } from '@edu-crm/shared';

/** Authenticated request context attached by the auth middleware. */
export interface AuthContext {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  organizationId: string | null;
  status: string;
  teacherId: string | null;
  /** STUDENT role: the linked student (student cabinet). */
  studentId?: string | null;
  /** GUEST role: the linked lead (guest cabinet). */
  leadId?: string | null;
  /**
   * Branches this user is limited to. null = every branch (Super admin, or a
   * staff member with no branch assigned).
   */
  branchIds?: string[] | null;
  /** Session of the access token in use (undefined for tokens issued before sessions existed). */
  sessionId?: string;
}

export function toRole(value: string): Role {
  return value as Role;
}

/** Prisma include that toAuthContext needs — use it wherever a user is loaded for auth. */
export const AUTH_USER_INCLUDE = {
  teacherProfile: { select: { id: true } },
  branches: { select: { branchId: true } },
} as const;

type AuthUserRow = Pick<User, 'id' | 'email' | 'fullName' | 'role' | 'organizationId' | 'status'> & {
  studentId?: string | null;
  leadId?: string | null;
  teacherProfile?: { id: string } | null;
  branches?: { branchId: string }[];
};

export function toAuthContext(user: AuthUserRow): AuthContext {
  const role = toRole(user.role);
  const assigned = user.branches?.map((b) => b.branchId) ?? [];
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role,
    organizationId: user.organizationId,
    status: user.status,
    teacherId: user.teacherProfile?.id ?? null,
    studentId: user.studentId ?? null,
    leadId: user.leadId ?? null,
    branchIds: ALL_BRANCH_ROLES.includes(role) || assigned.length === 0 ? null : assigned,
  };
}

export function authUserPayload(ctx: AuthContext) {
  return {
    id: ctx.id,
    fullName: ctx.fullName,
    email: ctx.email,
    role: ctx.role,
    organizationId: ctx.organizationId,
    permissions: permissionsForRole(ctx.role),
    teacherId: ctx.teacherId,
    studentId: ctx.studentId ?? null,
    branchIds: ctx.branchIds ?? null,
  };
}

export function hasPermission(ctx: AuthContext, permission: Permission): boolean {
  return permissionsForRole(ctx.role).includes(permission);
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthContext;
    }
  }
}
