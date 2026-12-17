export type QuizListState = 'NONE' | 'LOCKED' | 'AVAILABLE' | 'IN_PROGRESS' | 'DONE' | 'CLOSED';

export interface PortalLessonRow {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  topic: string | null;
  number: number | null;
  planTitle: string | null;
  group: { id: string; name: string; color: string | null; course: string };
  open: boolean;
  materials: number;
  attendance: string | null;
  quiz: { state: QuizListState; closesAt: string | null; questions: number; result: { percent: number; passed: boolean } | null } | null;
}

export interface PortalMaterial {
  id: string;
  kind: 'TEXT' | 'VIDEO' | 'DOCUMENT';
  text: string | null;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  url: string | null;
  botOnly: boolean;
}

export type AttemptView =
  | {
      attemptId: string;
      status: 'IN_PROGRESS';
      total: number;
      index: number;
      closesAt: string | null;
      question: { text: string; options: string[] } | null;
    }
  | {
      attemptId: string;
      status: 'FINISHED';
      total: number;
      index: number;
      closesAt: string | null;
      result: { score: number; total: number; percent: number; passed: boolean };
      coins: number | null;
    };

export interface PortalLessonDetail {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  topic: string | null;
  number: number | null;
  plan: { title: string; description: string | null } | null;
  group: { id: string; name: string; color: string | null; course: string; teacher: string | null };
  open: boolean;
  opensAt: string | null;
  materials: PortalMaterial[];
  quiz: {
    questions: number;
    passPercent: number;
    closesAt: string | null;
    closed: boolean;
    attempt: AttemptView | null;
  } | null;
}

export interface CoinHistoryRow {
  id: string;
  amount: number;
  kind: 'ATTENDANCE' | 'QUIZ' | 'MANUAL' | 'PURCHASE' | 'REFUND';
  note: string | null;
  createdAt: string;
}

export interface CoinReward {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  stock: number | null;
}

export interface CoinRedemptionRow {
  id: string;
  rewardName: string;
  price: number;
  status: 'PENDING' | 'DELIVERED' | 'CANCELLED';
  note: string | null;
  createdAt: string;
  handledAt: string | null;
}

export interface CoinQuarter {
  index: number;
  to: string;
  earned: number;
  base: number;
  target: number;
  reached: boolean;
  bonus: number;
}

export interface CoinCourse {
  enrollmentId: string;
  course: string;
  group: string | null;
  level: number;
  multiplier: number;
  current: CoinQuarter | null;
  quarters: CoinQuarter[];
}

export interface CoinDiscountOption {
  enrollmentId: string;
  course: string;
  group?: string | null;
  debt: number;
  cap: number;
  used: number;
  coins: number;
  value: number;
}

export interface PortalCoins {
  enabled: boolean;
  expiring: { amount: number; at: string } | null;
  courses: CoinCourse[];
  discounts: CoinDiscountOption[];
  rules: { present: number; late: number; excused: number; quizPassed: number; quizPerfect: number };
  balance: number;
  earnedThisMonth: number;
  history: CoinHistoryRow[];
  rewards: CoinReward[];
  redemptions: CoinRedemptionRow[];
  leaderboards: {
    group: { id: string; name: string; color: string | null };
    myRank: number | null;
    size: number;
    top: { rank: number; name: string; earned: number; me: boolean }[];
  }[];
}

export interface CoinSettings {
  enabled: boolean;
  targetPercent: number;
  bonusPercent: number;
  stepPercent: number;
  maxLevel: number;
  graceDays: number;
  coinValue: number;
  maxDiscountPercent: number;
  startDate: string | null;
  present: number;
  late: number;
  excused: number;
  quizPassed: number;
  quizPerfect: number;
}

/** Date-only value (lesson date) → "dd.mm.yyyy" without a time-zone shift. */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}
