'use client';

import { useEffect, useState } from 'react';

interface Question {
  id: string;
  type: 'nps' | 'rating' | 'text' | 'choice';
  text: string;
  options?: string[];
  required?: boolean;
}
interface SurveyData {
  title: string;
  description: string | null;
  questions: Question[];
  closed: boolean;
  submitted: boolean;
  name: string;
  organization: string;
}

type L = Record<string, string>;

/** One-time survey: NPS 0–10, rating 1–5, text, choice. Low scores reach the Admin at once. */
export function SurveyForm({ token, labels: l }: { token: string; labels: L }) {
  const [data, setData] = useState<SurveyData | null>(null);
  const [state, setState] = useState<'loading' | 'missing' | 'ready' | 'sending' | 'done'>('loading');
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [publish, setPublish] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/public/surveys/${encodeURIComponent(token)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const json = (await r.json()) as { data: SurveyData };
        setData(json.data);
        setState('ready');
      })
      .catch(() => setState('missing'));
  }, [token]);

  if (state === 'loading') return <div className="h-64 animate-pulse rounded-3xl bg-slate-100" aria-busy="true" />;
  if (state === 'missing' || !data) return <Notice text={l['sv.notFound']!} />;
  if (state === 'done') return <Notice title={l['sv.thanks']} text={l['sv.thanksText']!} ok />;
  if (data.submitted) return <Notice text={l['sv.already']!} ok />;
  if (data.closed) return <Notice text={l['sv.closed']!} />;

  const set = (id: string, v: string | number) => setAnswers({ ...answers, [id]: v });
  const npsQ = data.questions.find((q) => q.type === 'nps');
  const happy = npsQ ? Number(answers[npsQ.id] ?? -1) >= 9 : false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (data.questions.some((q) => q.required && (answers[q.id] === undefined || answers[q.id] === ''))) {
      setError(l['sv.fill']!);
      return;
    }
    setState('sending');
    try {
      const r = await fetch(`/api/public/surveys/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers, publish: happy && publish }),
      });
      if (r.status === 409) {
        setData({ ...data, submitted: true });
        setState('ready');
        return;
      }
      if (!r.ok) throw new Error();
      setState('done');
    } catch {
      setError(l['sv.error']!);
      setState('ready');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6 rounded-3xl border border-slate-100 bg-white p-6 shadow-sm sm:p-8" noValidate>
      <div>
        <p className="text-sm font-medium text-blue-600">{data.organization}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{data.title}</h1>
        <p className="mt-2 text-slate-600">{l['sv.hello']!.replace('{name}', data.name)}</p>
        {data.description ? <p className="mt-1 text-sm text-slate-500">{data.description}</p> : null}
      </div>
      {data.questions.map((q, i) => (
        <fieldset key={q.id} className="space-y-3">
          <legend className="font-semibold text-slate-900">
            {i + 1}. {q.text}
            {q.required ? <span className="ml-1 text-xs font-normal text-rose-500">({l['sv.required']})</span> : null}
          </legend>
          {q.type === 'nps' || q.type === 'rating' ? (
            <div>
              <div className="flex flex-wrap gap-1.5" role="radiogroup">
                {Array.from({ length: q.type === 'nps' ? 11 : 5 }, (_, k) => (q.type === 'nps' ? k : k + 1)).map((n) => {
                  const on = answers[q.id] === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => set(q.id, n)}
                      className={`h-11 w-11 rounded-xl border text-sm font-semibold transition-colors ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 text-slate-700 hover:border-blue-300'}`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
              {q.type === 'nps' ? (
                <div className="mt-1 flex max-w-[34rem] justify-between text-xs text-slate-400">
                  <span>{l['sv.npsLow']}</span>
                  <span>{l['sv.npsHigh']}</span>
                </div>
              ) : null}
            </div>
          ) : q.type === 'choice' ? (
            <div className="space-y-2">
              {(q.options ?? []).map((o) => (
                <label key={o} className="flex cursor-pointer items-center gap-2.5 text-slate-700">
                  <input type="radio" name={q.id} checked={answers[q.id] === o} onChange={() => set(q.id, o)} className="h-4 w-4 accent-blue-600" />
                  {o}
                </label>
              ))}
            </div>
          ) : (
            <textarea
              rows={3}
              maxLength={2000}
              value={String(answers[q.id] ?? '')}
              onChange={(e) => set(q.id, e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              aria-label={q.text}
            />
          )}
        </fieldset>
      ))}
      {happy ? (
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-600">
          <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} className="mt-0.5 h-4 w-4 accent-blue-600" />
          {l['sv.publish']}
        </label>
      ) : null}
      <p aria-live="polite" className="min-h-[1.25rem] text-sm text-rose-600">
        {error}
      </p>
      <button type="submit" disabled={state === 'sending'} className="w-full rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-60 sm:w-auto">
        {state === 'sending' ? l['sv.sending'] : l['sv.submit']}
      </button>
    </form>
  );
}

function Notice({ title, text, ok }: { title?: string; text: string; ok?: boolean }) {
  return (
    <div className={`rounded-3xl border p-8 text-center ${ok ? 'border-emerald-100 bg-emerald-50' : 'border-slate-100 bg-slate-50'}`}>
      {title ? <h1 className="text-2xl font-bold text-slate-900">{title}</h1> : null}
      <p className="mt-2 text-slate-600">{text}</p>
    </div>
  );
}
