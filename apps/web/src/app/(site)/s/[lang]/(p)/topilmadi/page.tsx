import type { Metadata } from 'next';
import { getT } from '@/lib/site/dict';
import type { PublicLang } from '@/lib/site/paths';
import { NotFoundView } from '@/components/public/not-found-view';

/**
 * The site's 404 page. The middleware rewrites every unknown address here with status 404
 * (see isSitePath); the address in the browser stays what the visitor typed.
 */
export const revalidate = 3600;

type Props = { params: { lang: string } };

export function generateMetadata({ params }: Props): Metadata {
  return { title: getT(params.lang as PublicLang)('nf.title'), robots: { index: false, follow: true } };
}

export default function NotFoundPage({ params }: Props) {
  return <NotFoundView lang={params.lang as PublicLang} />;
}
