/**
 * New-visitor flow state: /start [payload] → name → contact → course.
 * Kept in memory (per Telegram user, 1 hour TTL): after a bot restart the
 * visitor simply presses /start again. Nothing here is a secret.
 */
export type OnboardingStage = 'lang' | 'name' | 'contact';

export interface OnboardingState {
  stage: OnboardingStage;
  name?: string;
  /** Deep-link payload from t.me/<bot>?start=<payload>, stored as Lead.campaign. */
  payload?: string;
  /** Chosen bot language (uz-latn | uz-cyrl | ru). */
  lang?: string;
  /** Course from the website deep link (?start=course_<slug>) — shown right after sign-up. */
  courseSlug?: string;
  /** Attendance QR scanned before the phone was shared — processed right after linking. */
  pendingQr?: string;
  expiresAt: number;
}

const TTL_MS = 60 * 60 * 1000;
const states = new Map<number, OnboardingState>();

export function getOnboarding(userId: number, now = Date.now()): OnboardingState | undefined {
  const s = states.get(userId);
  if (!s) return undefined;
  if (s.expiresAt <= now) {
    states.delete(userId);
    return undefined;
  }
  return s;
}

export function setOnboarding(userId: number, state: Omit<OnboardingState, 'expiresAt'>, now = Date.now()): void {
  states.set(userId, { ...state, expiresAt: now + TTL_MS });
  if (states.size > 10_000) {
    for (const [id, s] of states) if (s.expiresAt <= now) states.delete(id);
  }
}

export function clearOnboarding(userId: number): void {
  states.delete(userId);
}

/** ?start=course_<slug> (website course page) → slug, else null. */
export function coursePayload(payload: string | undefined): string | null {
  const m = /^course_([a-z0-9-]{1,57})$/i.exec(payload ?? '');
  return m ? m[1]!.toLowerCase() : null;
}

/** ?start=link_<token> (one-time CRM link for a student) → token, else null. */
export function linkPayload(raw: string | undefined | null): string | null {
  const m = /^link_([A-Za-z0-9_-]{20,59})$/.exec((raw ?? '').trim());
  return m ? m[1]! : null;
}

/**
 * Telegram deep-link payloads may contain only A-Z a-z 0-9 _ - (≤64 chars).
 * Anything else is ignored rather than stored.
 */
export function parseStartPayload(raw: string | undefined | null): string | undefined {
  const value = (raw ?? '').trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : undefined;
}

/** Person's name typed by the visitor: 2–60 chars, letters/spaces/'-. Returns cleaned name or null. */
export function cleanPersonName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 60) return null;
  if (name.startsWith('/')) return null;
  // Letters in any script + space, apostrophes (O'g'il, Oʻ), hyphen, dot.
  if (!/^[\p{L}][\p{L}\p{M} .'ʻʼ’`-]*$/u.test(name)) return null;
  return name;
}
