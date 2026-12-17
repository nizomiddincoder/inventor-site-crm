import type { PaymentMethod } from '@edu-crm/shared';

export type PayeeType = 'TEACHER' | 'STAFF' | 'VENDOR' | 'OTHER';
export const PAYEE_TYPES: PayeeType[] = ['VENDOR', 'OTHER', 'TEACHER', 'STAFF'];
export const SALARY_PAYEES: PayeeType[] = ['TEACHER', 'STAFF'];

export interface ExpenseCategory {
  id: string;
  name: string;
  color?: string | null;
  isSalary: boolean;
  isActive: boolean;
  position: number;
}

export interface ExpenseRow {
  id: string;
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  description: string;
  payeeType: PayeeType;
  payeeName: string;
  teacherId?: string | null;
  payeeUserId?: string | null;
  branchId?: string | null;
  receiptNo?: string | null;
  note?: string | null;
  createdAt: string;
  category: { id: string; name: string; color?: string | null; isSalary: boolean };
  branch?: { id: string; name: string } | null;
  createdBy: { id: string; fullName: string };
  canEdit: boolean;
  canDelete: boolean;
}

export interface ExpenseSummary {
  total: number;
  count: number;
  income: number | null;
  profit: number | null;
  byCategory: { categoryId: string; name: string; color?: string | null; amount: number; count: number }[];
  byBranch: { branchId: string | null; name: string | null; amount: number; count: number }[];
  topPayees: { name: string; type: PayeeType; amount: number; count: number }[];
  byMonth: { month: string; expenses: number; income: number | null }[];
}

export type ExpenseUnit = 'day' | 'week' | 'month';

export interface ExpenseDynamics {
  unit: ExpenseUnit;
  buckets: { key: string; from: string; to: string; count: number; amounts: Record<string, number>; previous: Record<string, number> }[];
  categories: { categoryId: string; name: string; color?: string | null; amount: number }[];
}

export const FALLBACK_COLOR = '#94a3b8';
