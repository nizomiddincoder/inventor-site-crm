'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setBranchHeader } from './api';
import { useApiQuery } from './hooks';

export interface Branch {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  isActive: boolean;
  studentsCount?: number;
  groupsCount?: number;
  leadsCount?: number;
  roomsCount?: number;
}

interface BranchContextValue {
  branches: Branch[];
  /** Branch picked in the top bar; null = all branches. */
  branchId: string | null;
  branch: Branch | null;
  setBranchId: (id: string | null) => void;
  reload: () => Promise<void>;
}

const STORAGE_KEY = 'edu_branch';
const BranchContext = createContext<BranchContextValue | null>(null);

function readStored(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

/**
 * Branch (filial) selection. The chosen id is sent as `X-Branch-Id` on every
 * API request (see lib/api.ts), so lists, dashboard, payments, debts and the
 * schedule show only that branch. Must sit inside RequireAuth.
 */
export function BranchProvider({ children }: { children: ReactNode }) {
  const [branchId, setBranchIdState] = useState<string | null>(() => {
    const stored = readStored();
    setBranchHeader(stored); // before the first page request goes out
    return stored;
  });
  const { data, refetch } = useApiQuery<Branch[]>('/branches');
  const branches = useMemo(() => data ?? [], [data]);

  const setBranchId = useCallback((id: string | null) => {
    setBranchHeader(id);
    setBranchIdState(id);
    try {
      if (id) window.localStorage.setItem(STORAGE_KEY, id);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // A stored branch that was deleted (or belongs to another org) falls back to "all".
  useEffect(() => {
    if (data && branchId && !data.some((b) => b.id === branchId)) setBranchId(null);
  }, [data, branchId, setBranchId]);

  const value = useMemo<BranchContextValue>(
    () => ({
      branches,
      branchId,
      branch: branches.find((b) => b.id === branchId) ?? null,
      setBranchId,
      reload: refetch,
    }),
    [branches, branchId, setBranchId, refetch]
  );

  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}

export function useBranch(): BranchContextValue {
  const ctx = useContext(BranchContext);
  if (!ctx) throw new Error('useBranch must be used inside BranchProvider');
  return ctx;
}
