/**
 * Quiz questions typed by a mentor in the bot. One message may hold one or
 * several questions separated by an empty line:
 *
 *   1. Python'da ro'yxat qaysi qavsda yoziladi?
 *   A) ()
 *   B) [] *
 *   C) {}
 *
 * - option lines start with A)–F) / A.–F. (or 1)–6));
 * - the correct option ends with " *" (or "✅" / "+");
 * - 2–6 options, exactly one correct.
 */
export const MIN_QUESTIONS = 5;
export const MAX_QUESTIONS = 10;
export const MAX_OPTIONS = 6;
export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export interface ParsedQuestion {
  text: string;
  options: string[];
  correctIndex: number;
}

export interface ParseResult {
  questions: ParsedQuestion[];
  errors: string[];
}

const OPTION_RE = /^([A-Fa-f]|[1-6])\s*[).]\s*(.+)$/;
const CORRECT_RE = /\s*(\*|✅|\+)\s*$/;

function parseBlock(block: string, n: number): ParsedQuestion | string {
  const lines = block
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const questionLines: string[] = [];
  const options: string[] = [];
  let correctIndex = -1;
  let correctCount = 0;

  for (const line of lines) {
    const m = OPTION_RE.exec(line);
    if (m && (options.length > 0 || questionLines.length > 0)) {
      let opt = m[2]!.trim();
      if (CORRECT_RE.test(opt)) {
        opt = opt.replace(CORRECT_RE, '').trim();
        correctIndex = options.length;
        correctCount++;
      }
      options.push(opt);
    } else if (options.length === 0) {
      questionLines.push(line);
    } else {
      return `${n}-savol: variantlardan keyin ortiqcha qator bor: «${line.slice(0, 40)}»`;
    }
  }

  const text = questionLines.join(' ').replace(/^\d+\s*[).]\s*/, '').trim();
  if (!text) return `${n}-savol: savol matni yo'q`;
  if (text.length > 300) return `${n}-savol: savol juda uzun (300 belgigacha)`;
  if (options.length < 2) return `${n}-savol: kamida 2 ta variant kerak (A) …, B) …)`;
  if (options.length > MAX_OPTIONS) return `${n}-savol: ko'pi bilan ${MAX_OPTIONS} ta variant`;
  if (options.some((o) => !o || o.length > 150)) return `${n}-savol: variant bo'sh yoki juda uzun (150 belgigacha)`;
  if (correctCount === 0) return `${n}-savol: to'g'ri javobni « *» bilan belgilang`;
  if (correctCount > 1) return `${n}-savol: faqat bitta to'g'ri javob bo'lishi kerak`;
  return { text, options, correctIndex };
}

export function parseQuestions(input: string, startNumber = 1): ParseResult {
  const blocks = input
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const result: ParseResult = { questions: [], errors: [] };
  blocks.forEach((block, i) => {
    const parsed = parseBlock(block, startNumber + i);
    if (typeof parsed === 'string') result.errors.push(parsed);
    else result.questions.push(parsed);
  });
  return result;
}

/** Score an attempt: answers[i] is the chosen option index for question i. */
export function scoreAnswers(
  questions: { correctIndex: number }[],
  answers: number[],
  passPercent: number
): { score: number; total: number; percent: number; passed: boolean } {
  const total = questions.length;
  const score = questions.reduce((s, q, i) => s + (answers[i] === q.correctIndex ? 1 : 0), 0);
  const percent = total === 0 ? 0 : Math.round((score / total) * 100);
  return { score, total, percent, passed: percent >= passPercent };
}

/** Random order of `n` options (Fisher–Yates). */
export function shuffledOrder(n: number, random: () => number = Math.random): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
