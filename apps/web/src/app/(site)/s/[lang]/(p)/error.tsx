'use client';

import { useParams } from 'next/navigation';
import { getT } from '@/lib/site/dict';
import { isPublicLang } from '@/lib/site/paths';

export default function SiteError({ reset }: { error: Error; reset: () => void }) {
  const params = useParams<{ lang?: string }>();
  const t = getT(params?.lang && isPublicLang(params.lang) ? params.lang : 'uz');
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 py-20 text-center">
      <h1 className="text-2xl font-extrabold text-gray-900">{t('err.title')}</h1>
      <p className="mt-3 text-gray-600">{t('err.text')}</p>
      <button type="button" onClick={reset} className="mt-6 min-h-[44px] rounded-xl bg-[color:var(--sp)] px-5 text-sm font-semibold text-white">
        {t('err.retry')}
      </button>
    </div>
  );
}
