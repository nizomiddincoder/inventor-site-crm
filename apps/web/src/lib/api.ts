'use client';

import type { ApiError, ApiMeta, AuthUser } from '@edu-crm/shared';

/**
 * API client. The browser talks to same-origin /api/* which the Next.js
 * server proxies to the Express API — no CORS, no cross-site cookies.
 * The short-lived access token lives in memory; the refresh token is an
 * httpOnly cookie handled by the backend.
 */

let accessToken: string | null = null;
let refreshTokenPromise: Promise<AuthUser | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Branch (filial) picked in the top bar; sent as X-Branch-Id on every request. null = all branches. */
let branchId: string | null = null;

export function setBranchHeader(id: string | null): void {
  branchId = id;
}

function authHeaders(token: string | null): Record<string, string> {
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(branchId ? { 'X-Branch-Id': branchId } : {}),
  };
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly errors?: { field?: string; message: string }[]
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

async function rawRequest<T>(path: string, opts: RequestOptions, token: string | null): Promise<Response> {
  return fetch(`/api${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: opts.signal,
    cache: 'no-store',
  });
}

async function refreshSession(): Promise<AuthUser | null> {
  if (!refreshTokenPromise) {
    refreshTokenPromise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
        });
        if (res.status === 402) rememberAccessBlocked(await res.json().catch(() => null));
        if (!res.ok) return null;
        const json = (await res.json()) as { data: { user: AuthUser; accessToken: string } };
        accessToken = json.data.accessToken;
        return json.data.user;
      } catch {
        return null;
      } finally {
        refreshTokenPromise = null;
      }
    })();
  }
  return refreshTokenPromise;
}

/** Demo ended / centre suspended (HTTP 402): keep the server's reason for the login page. */
export const ACCESS_BLOCKED_KEY = 'edu_access_blocked';
function rememberAccessBlocked(body: { message?: string } | null): void {
  try {
    window.sessionStorage.setItem(ACCESS_BLOCKED_KEY, body?.message || 'Trial period has ended. Please activate a subscription.');
  } catch {
    /* private mode */
  }
}

function redirectToLogin(): void {
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
  }
}

async function request<T>(
  path: string,
  opts: RequestOptions = {},
  retried = false
): Promise<{ data: T; message?: string; meta?: ApiMeta }> {
  const res = await rawRequest<T>(path, opts, accessToken);
  // Clone so we can still read the raw body if JSON parsing fails.
  const resClone = res.clone ? res.clone() : null;

  // /auth/account is a normal bearer-protected endpoint, the rest of /auth is not.
  const refreshable = !path.startsWith('/auth/') || path.startsWith('/auth/account');
  if (res.status === 401 && !retried && refreshable) {
    const user = await refreshSession();
    if (user) {
      return request<T>(path, opts, true);
    }
    redirectToLogin();
    throw new ApiRequestError('Session expired', 401);
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    // Non-JSON body (e.g. a proxy/gateway "Internal Server Error" page while
    // the API is down or restarting). Keep the raw detail in the console for
    // developers — never show the parse error itself to the user.
    let bodyPreview = '';
    try {
      bodyPreview = (await (resClone ?? res).text()).slice(0, 300);
    } catch {
      /* body already consumed */
    }
    console.error('[API] Non-JSON response:', {
      path,
      method: opts.method ?? 'GET',
      status: res.status,
      statusText: res.statusText,
      contentType: res.headers.get('content-type'),
      body: bodyPreview,
    });
    throw new ApiRequestError(
      res.status >= 500
        ? 'Server bilan bog\u2018lanishda xatolik yuz berdi. Bir necha soniyadan so\u2018ng qayta urinib ko\u2018ring.'
        : `Server xatosi (${res.status})`,
      res.status
    );
  }

  if (!res.ok) {
    const err = json as ApiError;
    if (res.status >= 500) {
      console.error('[API] Server error:', { path, status: res.status, message: err?.message });
    }
    if (res.status === 401) redirectToLogin();
    if (res.status === 402) {
      if ((err as { code?: string }).code === 'BILLING_REQUIRED') {
        // Centre's owner: the session stays, only Billing works until it is paid.
        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/billing')) window.location.href = '/billing';
      } else {
        rememberAccessBlocked(err);
        accessToken = null;
        redirectToLogin();
      }
    }
    throw new ApiRequestError(err.message ?? `Request failed (${res.status})`, res.status, err.errors);
  }
  return json as { data: T; message?: string; meta?: ApiMeta };
}

export const api = {
  async get<T>(path: string, signal?: AbortSignal): Promise<{ data: T; message?: string; meta?: ApiMeta }> {
    return request<T>(path, { signal });
  },
  async post<T>(path: string, body?: unknown): Promise<{ data: T; message?: string; meta?: ApiMeta }> {
    return request<T>(path, { method: 'POST', body });
  },
  async patch<T>(path: string, body?: unknown): Promise<{ data: T; message?: string; meta?: ApiMeta }> {
    return request<T>(path, { method: 'PATCH', body });
  },
  async put<T>(path: string, body?: unknown): Promise<{ data: T; message?: string; meta?: ApiMeta }> {
    return request<T>(path, { method: 'PUT', body });
  },
  async delete<T>(path: string): Promise<{ data: T; message?: string; meta?: ApiMeta }> {
    return request<T>(path, { method: 'DELETE' });
  },
  auth: {
    login(email: string, password: string, remember = false): Promise<AuthUser | MfaChallenge> {
      return loginPost('/api/auth/login', { email, password, remember });
    },
    /** Second step of a two-factor sign-in. */
    loginMfa(mfaToken: string, code: string): Promise<AuthUser> {
      return authPost('/api/auth/login/2fa', { mfaToken, code });
    },
    /** Password recovery: emails / Telegrams a one-time code. */
    forgotPassword(login: string): Promise<{ resetId: string; expiresInMinutes: number }> {
      return publicPost('/api/auth/forgot-password', { login });
    },
    resetPassword(input: { resetId: string; code: string; newPassword: string; twoFactorCode?: string }): Promise<{ reset: boolean }> {
      return publicPost('/api/auth/reset-password', input);
    },
    /** Mini App opened from a centre's Telegram bot: Telegram-signed initData instead of a password. */
    telegramWebApp(botId: string, initData: string): Promise<AuthUser> {
      return authPost('/api/auth/telegram-webapp', { botId, initData });
    },
    /**
     * Self-signup. With email verification on, the server only emails a code
     * (step 'verify'); otherwise the centre is created and the user signed in.
     */
    register(input: RegisterInput): Promise<RegisterResult> {
      return registerPost('/api/auth/register', input);
    },
    verifyRegistration(verificationId: string, code: string): Promise<RegisterResult> {
      return registerPost('/api/auth/register/verify', { verificationId, code });
    },
    resendRegistrationCode(verificationId: string): Promise<RegisterResult> {
      return registerPost('/api/auth/register/resend', { verificationId });
    },
    /** "Sign in with Telegram" step 1: the centre's bot asks the person to confirm. */
    async telegramLoginStart(phone: string, organizationId?: string): Promise<TelegramLoginStart> {
      return publicPost<TelegramLoginStart>('/api/auth/telegram-login/start', { phone, organizationId });
    },
    /** Step 2 (polled): 'pending' until confirmed in Telegram, then signs in. */
    async telegramLoginPoll(requestId: string, secret: string): Promise<{ status: 'pending' } | { status: 'done'; user: AuthUser }> {
      const d = await publicPost<{ status: 'pending' } | { status: 'done'; user: AuthUser; accessToken: string }>(
        '/api/auth/telegram-login/poll',
        { requestId, secret }
      );
      if (d.status === 'done') {
        accessToken = d.accessToken;
        return { status: 'done', user: d.user };
      }
      return d;
    },
    /** Silent session restore on app boot. Returns null when not logged in. */
    async bootstrap(): Promise<AuthUser | null> {
      return refreshSession();
    },
    async logout(): Promise<void> {
      try {
        await fetch('/api/auth/logout', { method: 'POST', cache: 'no-store' });
      } finally {
        accessToken = null;
      }
    },
  },
};

export type TelegramLoginStart =
  | { step: 'choose'; centres: { id: string; name: string; logoUrl: string | null }[] }
  | { step: 'sent'; requestId: string; secret: string; expiresAt: string; centre: string; botUsername: string | null };

/** POST to a public endpoint; returns data or throws ApiRequestError with the server message. */
async function publicPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => null)) as { data?: T; message?: string; errors?: { field?: string; message: string }[] } | null;
  if (!res.ok || !json?.data) throw new ApiRequestError(json?.message ?? `Server xatosi (${res.status})`, res.status, json?.errors);
  return json.data;
}

export interface RegisterInput {
  centerName: string;
  fullName: string;
  phone: string;
  email: string;
  password: string;
  tariffCode?: string | null;
}

export type RegisterResult =
  | { step: 'verify'; verificationId: string; email: string; expiresInMinutes: number }
  | { step: 'done'; user: AuthUser };

async function registerPost(path: string, body: unknown): Promise<RegisterResult> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => null)) as
    | { data?: { step?: string; verificationId?: string; email?: string; expiresInMinutes?: number; user?: AuthUser; accessToken?: string }; message?: string; errors?: { field?: string; message: string }[] }
    | null;
  if (!res.ok || !json?.data) {
    throw new ApiRequestError(json?.message ?? `Server xatosi (${res.status})`, res.status, json?.errors);
  }
  const d = json.data;
  if (d.step === 'verify' && d.verificationId) {
    return { step: 'verify', verificationId: d.verificationId, email: d.email ?? '', expiresInMinutes: d.expiresInMinutes ?? 15 };
  }
  if (!d.user || !d.accessToken) throw new ApiRequestError('Unexpected server response', 502);
  accessToken = d.accessToken;
  return { step: 'done', user: d.user };
}

/** Password accepted but the account has two-factor on: the code is still needed. */
export interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
}

export function isMfaChallenge(r: AuthUser | MfaChallenge): r is MfaChallenge {
  return (r as MfaChallenge).mfaRequired === true;
}

/** Like authPost, but the server may answer with a two-factor challenge instead of a session. */
async function loginPost(path: string, body: unknown): Promise<AuthUser | MfaChallenge> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => null)) as
    | { data?: { user?: AuthUser; accessToken?: string; mfaRequired?: boolean; mfaToken?: string }; message?: string }
    | null;
  if (!res.ok || !json?.data) {
    throw new ApiRequestError(json?.message ?? 'Login amalga oshmadi. Email va parolni tekshiring.', res.status);
  }
  if (json.data.mfaRequired && json.data.mfaToken) return { mfaRequired: true, mfaToken: json.data.mfaToken };
  if (!json.data.user || !json.data.accessToken) throw new ApiRequestError('Unexpected server response', 502);
  accessToken = json.data.accessToken;
  return json.data.user;
}

/** POST to a public auth endpoint that answers { user, accessToken } and keep the token. */
async function authPost(path: string, body: unknown): Promise<AuthUser> {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
      });
      const resClone = res.clone ? res.clone() : null;
      let json: { data?: { user: AuthUser; accessToken: string }; message?: string } | undefined;
      try {
        json = await res.json();
      } catch {
        let bodyPreview = '';
        try {
          bodyPreview = (await (resClone ?? res).text()).slice(0, 300);
        } catch {
          /* body already consumed */
        }
        console.error('[AUTH] Non-JSON login response:', {
          status: res.status,
          statusText: res.statusText,
          contentType: res.headers.get('content-type'),
          body: bodyPreview,
        });
        throw new ApiRequestError(
          'Server bilan bog\u2018lanishda xatolik yuz berdi. Bir necha soniyadan so\u2018ng qayta urinib ko\u2018ring.',
          502
        );
      }
      if (!res.ok || !json?.data?.user) {
        throw new ApiRequestError(
          json?.message ?? 'Login amalga oshmadi. Email va parolni tekshiring.',
          res.status
        );
      }
      accessToken = json.data.accessToken;
      return json.data.user;
}

/**
 * Upload one image (multipart field `file`). Default endpoint `/uploads` → `{ url }`;
 * other endpoints (e.g. `/auth/account/avatar`) return their own data.
 */
export async function uploadFile<T = { url: string }>(
  file: File,
  path = '/uploads',
  fields: Record<string, string> = {}
): Promise<{ data: T; message?: string }> {
  const send = () => {
    const fd = new FormData();
    fd.append('file', file);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fetch(`/api${path}`, { method: 'POST', headers: authHeaders(accessToken), body: fd, cache: 'no-store' });
  };
  let res = await send();
  if (res.status === 401 && (await refreshSession())) res = await send();
  const body = (await res.json().catch(() => ({}))) as { data?: T; message?: string };
  if (!res.ok || body.data === undefined) {
    throw new ApiRequestError(body.message ?? `Upload failed (${res.status})`, res.status);
  }
  return { data: body.data, message: body.message };
}

/** Fetch an authenticated file (e.g. a payment receipt) and return an object URL for <img>/new tab. */
export async function fetchBlobUrl(path: string): Promise<string> {
  let res = await fetch(`/api${path}`, {
    headers: authHeaders(accessToken),
    cache: 'no-store',
  });
  if (res.status === 401 && (await refreshSession())) {
    res = await fetch(`/api${path}`, { headers: authHeaders(accessToken), cache: 'no-store' });
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ApiRequestError(body.message ?? `Request failed (${res.status})`, res.status);
  }
  return URL.createObjectURL(await res.blob());
}

/** Download a protected file (the request needs the access token, so no plain link). */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const send = () => fetch(`/api${path}`, { headers: authHeaders(accessToken), cache: 'no-store' });
  let res = await send();
  if (res.status === 401 && (await refreshSession())) res = await send();
  if (!res.ok) throw new ApiRequestError('Download failed', res.status);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Trigger a CSV download from an export endpoint. */
export async function downloadCsv(path: string, filename: string): Promise<void> {
  const res = await fetch(`/api${path}`, {
    headers: authHeaders(accessToken),
    cache: 'no-store',
  });
  if (!res.ok) throw new ApiRequestError('Export failed', res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
