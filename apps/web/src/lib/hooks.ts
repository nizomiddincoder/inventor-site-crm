'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiMeta } from '@edu-crm/shared';
import { api, ApiRequestError } from './api';

/** Small data-fetching hook with loading/error state and manual refetch. */
export function useApiQuery<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [meta, setMeta] = useState<ApiMeta | undefined>(undefined);
  const [loading, setLoading] = useState(Boolean(path));
  const [error, setError] = useState<string | null>(null);
  const versionRef = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const version = ++versionRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<T>(path);
      if (version !== versionRef.current) return;
      setData(result.data);
      setMeta(result.meta);
    } catch (err) {
      if (version !== versionRef.current) return;
      if ((err as ApiRequestError).status === 401) return; // redirecting to login
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      if (version === versionRef.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, meta, loading, error, refetch: load, setData };
}

export function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Query-string builder that skips empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}
