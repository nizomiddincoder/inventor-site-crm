/**
 * Quiz scoring / option shuffling — the same rules as the bot
 * (apps/bot/src/materials/quiz-parse.ts); keep both in step.
 */
export const MIN_QUESTIONS = 5;

export function scoreAnswers(questions: { correctIndex: number }[], answers: number[], passPercent: number) {
  const total = questions.length;
  const score = questions.reduce((s, q, i) => s + (answers[i] === q.correctIndex ? 1 : 0), 0);
  const percent = total === 0 ? 0 : Math.round((score / total) * 100);
  return { score, total, percent, passed: percent >= passPercent };
}

export function shuffledOrder(n: number, random = Math.random): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** QuizAttempt.optionOrder JSON → number[][] (missing / broken = original order). */
export function optionOrderOf(value: unknown): number[][] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => (Array.isArray(row) && row.every((x) => Number.isInteger(x)) ? (row as number[]) : []));
}
