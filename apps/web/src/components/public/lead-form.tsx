'use client';

import { useEffect, useId, useState } from 'react';
import { CheckCircle2, Send } from 'lucide-react';
import { getT } from '@/lib/site/dict';
import type { PublicLang } from '@/lib/site/paths';

/**
 * Website application form → POST /api/public/leads (lead in the CRM, Telegram alert to sales).
 * Hidden "website" field = honeypot. UTM tags and the referring site of the first visit are
 * remembered (UtmCapture) and sent with the application.
 */
const FT_KEY = 'inv_ft';
const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const;

interface FirstTouch {
  utm?: Record<string, string>;
  referrer?: string;
  landing?: string;
  at: number;
}

function readFirstTouch(): FirstTouch | null {
  try {
    const raw = window.localStorage.getItem(FT_KEY);
    const ft = raw ? (JSON.parse(raw) as FirstTouch) : null;
    // first touch is kept for 30 days
    return ft && Date.now() - ft.at < 30 * 864e5 ? ft : null;
  } catch {
    return null;
  }
}

/** Remembers where the visitor came from (UTM tags, referrer) — mounted once in the site layout. */
export function UtmCapture() {
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const utm: Record<string, string> = {};
      for (const k of UTM) {
        const v = params.get(`utm_${k}`);
        if (v) utm[k] = v.slice(0, 120);
      }
      const hasUtm = Object.keys(utm).length > 0;
      if (!hasUtm && readFirstTouch()) return;
      const ref = document.referrer && !document.referrer.startsWith(window.location.origin) ? document.referrer.slice(0, 300) : undefined;
      const ft: FirstTouch = { utm: hasUtm ? utm : undefined, referrer: ref, landing: window.location.pathname.slice(0, 300), at: Date.now() };
      window.localStorage.setItem(FT_KEY, JSON.stringify(ft));
    } catch {
      /* private mode — nothing to remember */
    }
  }, []);
  return null;
}

/** "901234567" → "90 123 45 67" */
function formatLocal(digits: string): string {
  const d = digits.slice(0, 9);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ');
}

function localDigits(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('998') && d.length > 9) d = d.slice(3);
  return d.slice(0, 9);
}

export interface LeadFormProps {
  lang: PublicLang;
  courses: { slug: string; name: string }[];
  defaultCourse?: string;
  modules?: { id: string; name: string }[];
  /** Bot username → "apply via Telegram" link with ?start=course_<slug>. */
  botUsername?: string | null;
  title?: string;
  className?: string;
}

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'ok' } | { kind: 'error'; message: string; field?: 'name' | 'phone' };

export function LeadForm({ lang, courses, defaultCourse, modules, botUsername, title, className }: LeadFormProps) {
  const t = getT(lang);
  const id = useId();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [course, setCourse] = useState(defaultCourse ?? '');
  const [moduleId, setModuleId] = useState('');
  const [comment, setComment] = useState('');
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setState({ kind: 'error', field: 'name', message: t('form.errName') });
    if (phone.length !== 9) return setState({ kind: 'error', field: 'phone', message: t('form.errPhone') });
    setState({ kind: 'sending' });
    const ft = readFirstTouch();
    try {
      const res = await fetch('/api/public/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: name,
          phone: `+998${phone}`,
          courseSlug: course || null,
          moduleId: moduleId || null,
          comment: comment || null,
          utm: ft?.utm ?? null,
          referrer: ft?.referrer ?? null,
          landingPage: window.location.pathname,
          lang,
          website: trap,
        }),
      });
      if (res.ok) {
        setState({ kind: 'ok' });
        return;
      }
      if (res.status === 429) return setState({ kind: 'error', message: t('form.errLimit') });
      if (res.status === 422) {
        const body = (await res.json().catch(() => ({}))) as { errors?: { field?: string }[] };
        const field = body.errors?.[0]?.field === 'fullName' ? 'name' : 'phone';
        return setState({ kind: 'error', field, message: field === 'name' ? t('form.errName') : t('form.errPhone') });
      }
      setState({ kind: 'error', message: t('form.errNet') });
    } catch {
      setState({ kind: 'error', message: t('form.errNet') });
    }
  };

  const tg = botUsername ? `https://t.me/${botUsername.replace(/^@/, '')}${course ? `?start=course_${course}` : ''}` : null;
  const input =
    'mt-1 block min-h-[48px] w-full rounded-xl border border-gray-300 bg-white px-4 text-base text-gray-900 placeholder:text-gray-400 focus:border-[color:var(--sp)] focus:outline-none focus:ring-2 focus:ring-[color:var(--sp-soft)]';
  const label = 'block text-sm font-medium text-gray-700';

  if (state.kind === 'ok') {
    return (
      <div className={`rounded-3xl bg-white p-6 text-center shadow-lg sm:p-8 ${className ?? ''}`} role="status" aria-live="polite">
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" aria-hidden />
        <p className="mt-4 text-xl font-extrabold text-gray-900">{t('form.ok')}</p>
        <p className="mt-2 text-gray-600">{t('form.okText')}</p>
        <button type="button" onClick={() => { setState({ kind: 'idle' }); setComment(''); }} className="mt-6 text-sm font-semibold text-[color:var(--sp)] underline">
          {t('form.again')}
        </button>
      </div>
    );
  }

  const err = state.kind === 'error' ? state : null;
  return (
    <form onSubmit={submit} noValidate className={`rounded-3xl bg-white p-6 shadow-lg sm:p-8 ${className ?? ''}`}>
      <h2 className="text-xl font-extrabold text-gray-900 sm:text-2xl">{title ?? t('form.title')}</h2>
      <p className="mt-2 text-sm text-gray-600">{t('form.text')}</p>
      <div className="mt-6 space-y-4">
        <div>
          <label htmlFor={`${id}-name`} className={label}>{t('form.name')}</label>
          <input
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            maxLength={80}
            required
            aria-invalid={err?.field === 'name' || undefined}
            className={input}
          />
        </div>
        <div>
          <label htmlFor={`${id}-phone`} className={label}>{t('form.phone')}</label>
          <div className="relative">
            <span className="pointer-events-none absolute left-4 top-1/2 mt-0.5 -translate-y-1/2 text-base text-gray-500">+998</span>
            <input
              id={`${id}-phone`}
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="90 123 45 67"
              value={formatLocal(phone)}
              onChange={(e) => setPhone(localDigits(e.target.value))}
              required
              aria-invalid={err?.field === 'phone' || undefined}
              className={`${input} pl-16`}
            />
          </div>
        </div>
        {courses.length ? (
          <div>
            <label htmlFor={`${id}-course`} className={label}>{t('form.course')}</label>
            <select id={`${id}-course`} value={course} onChange={(e) => { setCourse(e.target.value); setModuleId(''); }} className={input}>
              <option value="">{t('form.courseAny')}</option>
              {courses.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
          </div>
        ) : null}
        {modules?.length && course === defaultCourse ? (
          <div>
            <label htmlFor={`${id}-module`} className={label}>{t('form.module')}</label>
            <select id={`${id}-module`} value={moduleId} onChange={(e) => setModuleId(e.target.value)} className={input}>
              <option value="">{t('form.moduleAll')}</option>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <label htmlFor={`${id}-comment`} className={label}>{t('form.comment')}</label>
          <textarea id={`${id}-comment`} value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={1000} className={`${input} py-3`} />
        </div>
        {/* honeypot: invisible to people and screen readers */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor={`${id}-website`}>Website</label>
          <input id={`${id}-website`} tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
        </div>
      </div>
      <p className="mt-4 min-h-[1.25rem] text-sm font-medium text-red-600" role="alert" aria-live="assertive">
        {err?.message ?? ''}
      </p>
      <button
        type="submit"
        disabled={state.kind === 'sending'}
        className="mt-2 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[color:var(--sp)] px-6 text-base font-bold text-white transition hover:opacity-90 disabled:opacity-60"
      >
        {state.kind === 'sending' ? t('form.sending') : t('form.send')}
      </button>
      {tg ? (
        <a href={tg} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-800 hover:border-gray-400">
          <Send className="h-4 w-4" aria-hidden /> {t('form.telegram')}
        </a>
      ) : null}
      <p className="mt-3 text-center text-xs text-gray-500">{t('form.privacy')}</p>
    </form>
  );
}
