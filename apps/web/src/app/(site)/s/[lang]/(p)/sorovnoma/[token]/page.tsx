import type { Metadata } from 'next';
import { getT } from '@/lib/site/dict';
import type { PublicLang } from '@/lib/site/paths';
import { SurveyForm } from '@/components/public/survey-form';

/** Student survey by the one-time link from the bot (/sorovnoma/<token>). Never indexed. */
type Props = { params: { lang: string; token: string } };

export const dynamic = 'force-dynamic';

export function generateMetadata({ params }: Props): Metadata {
  return { title: getT(params.lang as PublicLang)('sv.title'), robots: { index: false, follow: false } };
}

const KEYS = ['sv.title', 'sv.hello', 'sv.required', 'sv.npsLow', 'sv.npsHigh', 'sv.publish', 'sv.submit', 'sv.sending', 'sv.thanks', 'sv.thanksText', 'sv.already', 'sv.closed', 'sv.notFound', 'sv.fill', 'sv.error'] as const;

export default function SurveyPage({ params }: Props) {
  const t = getT(params.lang as PublicLang);
  const labels = Object.fromEntries(KEYS.map((k) => [k, t(k)])) as Record<(typeof KEYS)[number], string>;
  return (
    <section className="mx-auto max-w-2xl px-4 py-12 sm:py-16">
      <SurveyForm token={params.token} labels={labels} />
    </section>
  );
}
