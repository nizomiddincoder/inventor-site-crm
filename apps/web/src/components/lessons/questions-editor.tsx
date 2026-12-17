'use client';

import { Plus, Trash2, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Card, Input } from '@/components/ui';
import { MAX_OPTIONS, MAX_QUESTIONS, type QuizQuestionRow } from './types';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const blankQuestion = (): QuizQuestionRow => ({ text: '', options: ['', ''], correctIndex: 0 });

/** Questions that are fully filled in (text + every option). */
export function isComplete(q: QuizQuestionRow): boolean {
  return q.text.trim() !== '' && q.options.length >= 2 && q.options.every((o) => o.trim() !== '');
}

/** Only complete questions, trimmed — what the API receives. */
export function questionsPayload(questions: QuizQuestionRow[]) {
  return questions
    .filter(isComplete)
    .map((q) => ({ text: q.text.trim(), options: q.options.map((o) => o.trim()), correctIndex: q.correctIndex }));
}

/**
 * Quiz question cards (text, options, correct answer). `onEdit` receives a
 * mutator over a deep copy of the list.
 */
export function QuestionsEditor({
  questions,
  locked = false,
  onEdit,
}: {
  questions: QuizQuestionRow[];
  locked?: boolean;
  onEdit: (fn: (qs: QuizQuestionRow[]) => QuizQuestionRow[]) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {questions.map((q, qi) => (
        <Card key={qi}>
          <div className="space-y-3 px-5 py-4">
            <div className="flex items-start gap-2">
              <span className="mt-2 text-sm font-semibold text-gray-500">{qi + 1}.</span>
              <textarea
                value={q.text}
                disabled={locked}
                maxLength={300}
                rows={2}
                placeholder={t('lessons.quiz.questionPh')}
                onChange={(e) => onEdit((qs) => ((qs[qi]!.text = e.target.value), qs))}
                className="w-full rounded-lg border border-gray-300 bg-card px-3 py-2 text-sm text-gray-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-70"
              />
              {!locked && questions.length > 1 ? (
                <button
                  type="button"
                  onClick={() => onEdit((qs) => qs.filter((_, i) => i !== qi))}
                  className="mt-1 rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500"
                  title={t('lessons.quiz.removeQuestion')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            <div className="space-y-2 pl-6">
              {q.options.map((o, oi) => (
                <div key={oi} className="flex items-center gap-2">
                  <label className="flex shrink-0 cursor-pointer items-center gap-1.5" title={t('lessons.quiz.correct')}>
                    <input
                      type="radio"
                      name={`correct-${qi}`}
                      checked={q.correctIndex === oi}
                      disabled={locked}
                      onChange={() => onEdit((qs) => ((qs[qi]!.correctIndex = oi), qs))}
                      className="h-4 w-4 accent-brand-600"
                    />
                    <span className="w-4 text-xs font-semibold text-gray-500">{LETTERS[oi]}</span>
                  </label>
                  <Input
                    value={o}
                    disabled={locked}
                    maxLength={150}
                    placeholder={t('lessons.quiz.optionPh')}
                    onChange={(e) => onEdit((qs) => ((qs[qi]!.options[oi] = e.target.value), qs))}
                    className={q.correctIndex === oi ? 'border-brand-400' : undefined}
                  />
                  {!locked && q.options.length > 2 ? (
                    <button
                      type="button"
                      onClick={() =>
                        onEdit((qs) => {
                          const cur = qs[qi]!;
                          cur.options.splice(oi, 1);
                          if (cur.correctIndex === oi) cur.correctIndex = 0;
                          else if (cur.correctIndex > oi) cur.correctIndex -= 1;
                          return qs;
                        })
                      }
                      className="rounded p-1 text-gray-400 hover:text-red-500"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              ))}
              {!locked && q.options.length < MAX_OPTIONS ? (
                <button
                  type="button"
                  onClick={() => onEdit((qs) => (qs[qi]!.options.push(''), qs))}
                  className="text-xs font-medium text-brand-600 hover:text-brand-700"
                >
                  + {t('lessons.quiz.addOption')}
                </button>
              ) : null}
            </div>
          </div>
        </Card>
      ))}

      {!locked && questions.length < MAX_QUESTIONS ? (
        <button
          type="button"
          onClick={() => onEdit((qs) => [...qs, blankQuestion()])}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 px-3 py-3 text-sm font-medium text-gray-600 hover:border-brand-400 hover:text-brand-600"
        >
          <Plus className="h-4 w-4" /> {t('lessons.quiz.addQuestion')}
        </button>
      ) : null}
    </>
  );
}
