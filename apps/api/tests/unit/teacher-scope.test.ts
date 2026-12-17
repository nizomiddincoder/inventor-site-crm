import { describe, expect, it } from 'vitest';
import { ownsGroup, teacherGroupWhere } from '../../src/lib/teacher-scope';
import type { AuthContext } from '../../src/types';
import { Role } from '@edu-crm/shared';

const base: AuthContext = {
  id: 'u1',
  email: 'x@y.uz',
  fullName: 'X',
  role: Role.TEACHER,
  organizationId: 'org1',
  status: 'ACTIVE',
  teacherId: 't1',
};

describe('teacher scope', () => {
  it('teacher owns only their own groups', () => {
    expect(ownsGroup(base, 't1')).toBe(true);
    expect(ownsGroup(base, 't2')).toBe(false);
    expect(ownsGroup(base, null)).toBe(false);
  });

  it('teacher without a profile owns nothing (no bypass via null === null)', () => {
    const noProfile = { ...base, teacherId: null };
    expect(ownsGroup(noProfile, null)).toBe(false);
    expect(ownsGroup(noProfile, 't1')).toBe(false);
    expect(teacherGroupWhere(noProfile)).toEqual({ teacherId: '__none__' });
  });

  it('other roles are not restricted', () => {
    const manager = { ...base, role: Role.MANAGER, teacherId: null };
    expect(ownsGroup(manager, 't9')).toBe(true);
    expect(teacherGroupWhere(manager)).toEqual({});
  });
});
