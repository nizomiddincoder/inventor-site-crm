/** Common API contract types shared between API and Web. */

export interface ApiMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type ApiResult<T> = {
  success: true;
  data: T;
  message?: string;
  meta?: ApiMeta;
};

export type ApiError = {
  success: false;
  message: string;
  errors?: { field?: string; message: string }[];
};

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  /** Own profile photo (/uploads/...). */
  avatarUrl?: string | null;
  role: string;
  status: string;
  /** false = tariffs/billing switched off on the server (TARIFFS_ENABLED): hide pricing and Billing. */
  tariffsEnabled?: boolean;
  organizationId: string | null;
  organization?: {
    id: string;
    name: string;
    logoUrl?: string | null;
    brandColor?: string | null;
    /** ACTIVE | TRIAL | SUSPENDED */
    planStatus?: string;
    /** End of the free demo (TRIAL), ISO. */
    trialEndsAt?: string | null;
    /** End of the paid period (ACTIVE); null = no end (lifetime). */
    subscriptionEndsAt?: string | null;
    tariffCode?: string | null;
    tariffName?: string | null;
    /** Tariff features (PLAN_FEATURES); null = everything (demo / no tariff). */
    features?: string[] | null;
    /** Set when the centre is blocked (demo/subscription ended): only Billing works. */
    accessBlocked?: string | null;
  } | null;
  permissions: string[];
  teacherId?: string | null;
  /** STUDENT role: linked student (student cabinet). */
  studentId?: string | null;
  /** Branches the user is limited to; null = every branch. */
  branchIds?: string[] | null;
}

export interface Paginated<T> {
  items: T[];
  meta: ApiMeta;
}
