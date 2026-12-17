import type { Metadata } from 'next';
import { getBootstrap, getMentors } from '@/lib/site/data';
import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata } from '@/lib/site/seo';
import { Container, MentorCard, PageHero } from '@/components/public/ui';

export const revalidate = 60;

type Props = { params: { lang: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  return pageMetadata({ boot: await getBootstrap(), lang, path: '/mentorlar', title: t('mentor.listTitle'), description: t('mentor.listText') });
}

export default async function MentorsPage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const mentors = (await getMentors()) ?? [];
  return (
    <>
      <PageHero title={t('mentor.listTitle')} text={t('mentor.listText')} crumbs={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.mentors') }]} />
      <Container className="py-10 sm:py-14">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {mentors.map((m) => (
            <MentorCard key={m.id} mentor={m} lang={lang} t={t} heading="h2" />
          ))}
        </div>
      </Container>
    </>
  );
}
