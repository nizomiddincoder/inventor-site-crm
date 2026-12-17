export type MaterialKind = 'TEXT' | 'VIDEO' | 'DOCUMENT';

export interface LessonMaterialRow {
  id: string;
  kind: MaterialKind;
  text: string | null;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  url: string | null;
  createdAt: string;
}

export interface QuizQuestionRow {
  text: string;
  options: string[];
  correctIndex: number;
}

export interface LessonQuiz {
  id: string;
  status: 'DRAFT' | 'PUBLISHED';
  passPercent: number;
  deliveredAt: string | null;
  closesAt: string | null;
  attempts: number;
  questions: QuizQuestionRow[];
}

export interface LessonDetail {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  topic: string | null;
  status: string;
  group: { id: string; name: string; teacherId: string | null };
  materials: LessonMaterialRow[];
  quiz: LessonQuiz | null;
  contentSentAt: string | null;
  /** Course plan: this lesson is plan item `number` of its course (item null = not written yet). */
  plan: {
    number: number;
    courseId: string;
    item: { id: string; title: string; description: string | null; passPercent: number; questions: number; materials: LessonMaterialRow[] } | null;
  } | null;
}

export const MAX_QUESTIONS = 10;
export const MIN_QUESTIONS = 5;
export const MAX_OPTIONS = 6;

/** Accepted upload types — the server checks the file content too. */
export const MATERIAL_ACCEPT =
  'video/mp4,video/webm,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain';
