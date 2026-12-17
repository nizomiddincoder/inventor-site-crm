import type { Metadata } from 'next';
import { LeadForm } from '@/components/public/lead-form';
import { Clock, Mail, MapPin, Phone, Send } from 'lucide-react';
import { getBootstrap } from '@/lib/site/data';
import { getT } from '@/lib/site/dict';
import { href, type PublicLang } from '@/lib/site/paths';
import { pageMetadata } from '@/lib/site/seo';
import { SocialLinks, telegramUrl } from '@/components/public/chrome';
import { ButtonA, Container, PageHero, telHref, tx } from '@/components/public/ui';

export const revalidate = 60;

type Props = { params: { lang: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = params.lang as PublicLang;
  const boot = await getBootstrap();
  return pageMetadata({ boot, lang, path: '/kontaktlar', title: getT(lang)('contacts.title'), description: boot?.organization.address ?? undefined });
}

/** Only map providers we know render an embeddable page. */
function safeMap(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)(yandex\.(uz|ru|com)|google\.com|openstreetmap\.org|2gis\.(uz|ru))$/.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

export default async function ContactsPage({ params }: Props) {
  const lang = params.lang as PublicLang;
  const t = getT(lang);
  const boot = await getBootstrap();
  if (!boot) return null;
  const s = boot.settings;
  const tg = telegramUrl(boot);
  const phones = [boot.organization.phone, ...(s.phones ?? [])].filter(Boolean) as string[];
  const address = tx({ address: boot.organization.address, translations: s.translations }, 'address', lang);
  const map = safeMap(s.mapEmbedUrl);
  const osm = !map && s.mapLat && s.mapLng ? `https://www.openstreetmap.org/export/embed.html?bbox=${s.mapLng - 0.005}%2C${s.mapLat - 0.003}%2C${s.mapLng + 0.005}%2C${s.mapLat + 0.003}&layer=mapnik&marker=${s.mapLat}%2C${s.mapLng}` : null;

  const rows = [
    address ? { icon: MapPin, label: t('contacts.address'), body: <span>{address}</span> } : null,
    phones.length
      ? {
          icon: Phone,
          label: t('contacts.phone'),
          body: (
            <span className="flex flex-col">
              {phones.map((p) => (
                <a key={p} href={telHref(p)} className="font-semibold text-gray-900 hover:text-[color:var(--sp)]">
                  {p}
                </a>
              ))}
            </span>
          ),
        }
      : null,
    tx(s, 'workHours', lang) ? { icon: Clock, label: t('contacts.workHours'), body: <span>{tx(s, 'workHours', lang)}</span> } : null,
    s.email
      ? {
          icon: Mail,
          label: t('contacts.email'),
          body: (
            <a href={`mailto:${s.email}`} className="hover:text-[color:var(--sp)]">
              {s.email}
            </a>
          ),
        }
      : null,
  ].filter(Boolean) as { icon: typeof Phone; label: string; body: React.ReactNode }[];

  return (
    <>
      <PageHero title={t('contacts.title')} crumbs={[{ label: t('nav.home'), href: href(lang, '/') }, { label: t('nav.contacts') }]} />
      <Container className="grid gap-10 py-10 sm:py-14 lg:grid-cols-2">
        <div>
          <dl className="space-y-5">
            {rows.map((r, i) => (
              <div key={i} className="flex gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sp-soft)]">
                  <r.icon className="h-5 w-5 text-[color:var(--sp)]" aria-hidden />
                </span>
                <div>
                  <dt className="text-sm text-gray-500">{r.label}</dt>
                  <dd className="text-gray-900">{r.body}</dd>
                </div>
              </div>
            ))}
          </dl>
          <div id="ariza" className="mt-10 scroll-mt-24 rounded-3xl bg-[color:var(--sp)] p-6 text-white sm:p-8">
            <h2 className="text-xl font-extrabold">{t('home.contactUs')}</h2>
            <p className="mt-2 text-white/85">{t('home.contactText')}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              {phones[0] ? (
                <ButtonA href={telHref(phones[0])!} variant="light">
                  <Phone className="h-4 w-4" aria-hidden /> {t('course.call')}
                </ButtonA>
              ) : null}
              {tg ? (
                <ButtonA href={tg} variant="light">
                  <Send className="h-4 w-4" aria-hidden /> {t('contacts.telegram')}
                </ButtonA>
              ) : null}
            </div>
            <SocialLinks boot={boot} className="mt-5" />
            <LeadForm className="mt-6" lang={lang} courses={boot.courses.map((c) => ({ slug: c.slug, name: tx(c, 'name', lang) ?? c.name }))} botUsername={boot.organization.botUsername} />
          </div>
        </div>
        {map || osm ? (
          <div className="relative min-h-[360px] overflow-hidden rounded-3xl border border-gray-200 bg-gray-100">
            <iframe src={(map ?? osm)!} title={t('contacts.map')} className="absolute inset-0 h-full w-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
          </div>
        ) : null}
      </Container>
    </>
  );
}
