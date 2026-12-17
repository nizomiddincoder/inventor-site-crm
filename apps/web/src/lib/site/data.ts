import { apiBaseUrl } from '@/lib/api-proxy';

/**
 * Server-side reads of /api/public/site/*. Cached by Next (ISR, 60 s) and dropped at once
 * when the CRM saves something (tags: site, course:<slug>, post:<slug> — app/api/site-revalidate).
 */
export const SITE_REVALIDATE = 60;

type Tr = Record<string, Record<string, string>> | null;

export interface Organization {
  name: string;
  logoUrl: string | null;
  phone: string | null;
  address: string | null;
  telegram: string | null;
  instagram: string | null;
  brandColor: string | null;
  botUsername?: string | null;
}

export interface Settings {
  siteName?: string | null;
  tagline?: string | null;
  heroTitle?: string | null;
  heroSubtitle?: string | null;
  heroCta?: string | null;
  phones: string[];
  email?: string | null;
  workHours?: string | null;
  mapEmbedUrl?: string | null;
  mapLat?: number | null;
  mapLng?: number | null;
  socials?: Record<string, string> | null;
  primaryColor?: string | null;
  accentColor?: string | null;
  aboutText?: string | null;
  legalName?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ogImageUrl?: string | null;
  heroImageUrl?: string | null;
  translations?: Tr;
}

export interface Bootstrap {
  organization: Organization;
  settings: Settings;
  courses: { slug: string; name: string; siteCategory: string | null; translations: Tr }[];
}

export interface CourseCard {
  id: string;
  slug: string;
  name: string;
  shortDescription: string | null;
  imageUrl: string | null;
  siteCategory: string | null;
  siteStatus: 'OPEN' | 'CLOSED' | 'SOON';
  durationWeeks: number | null;
  hoursPractical: number | null;
  hoursTheory: number | null;
  format: 'OFFLINE' | 'ONLINE' | 'HYBRID' | null;
  price: number | null;
  hasCertificate: boolean;
  discountText: string | null;
  translations: Tr;
  updatedAt: string;
}

export interface Mentor {
  id: string;
  slug: string | null;
  fullName: string;
  photoUrl: string | null;
  title: string | null;
  experienceYears: number | null;
  bio: string | null;
  socials: Record<string, string> | null;
  translations: Tr;
}

export interface Testimonial {
  id: string;
  authorName: string;
  text: string;
  rating: number | null;
  photoUrl: string | null;
  videoUrl: string | null;
  workplace: string | null;
  translations: Tr;
  course: { name: string; slug: string | null; translations: Tr } | null;
}

export interface GalleryItem {
  id: string;
  kind: string;
  imageUrl: string;
  caption: string | null;
  translations: Tr;
}

export interface Faq {
  id: string;
  question: string;
  answer: string;
  translations: Tr;
}

export interface PostCard {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  images: string[];
  category: string | null;
  publishedAt: string | null;
  translations: Tr;
}

export interface Stat {
  value: string;
  label: string;
  translations: Tr;
}

export interface HomeData {
  courses: CourseCard[];
  stats: Stat[];
  mentors: Mentor[];
  testimonials: Testimonial[];
  gallery: GalleryItem[];
  faqs: Faq[];
  posts: PostCard[];
}

export interface CourseModule {
  id: string;
  name: string;
  description: string | null;
  hoursPractical: number | null;
  hoursTheory: number | null;
  durationWeeks: number | null;
  price: number | null;
  translations: Tr;
}

export interface CourseDetail extends CourseCard {
  hidden?: false;
  fullDescription: string | null;
  scheduleText: string | null;
  paymentOptions: { full?: boolean; monthly?: boolean; installments?: boolean; monthlyPrice?: number | null; note?: string | null } | null;
  audience: string | null;
  outcomes: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImageUrl: string | null;
  modules: CourseModule[];
  topics: { moduleId: string | null; title: string; details: string | null; translations: Tr }[];
  mentors: Mentor[];
  faqs: Faq[];
  testimonials: Testimonial[];
  related: CourseCard[];
}

export interface PostDetail extends PostCard {
  body: string;
  videoUrl: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: string;
  more: PostCard[];
}

/** null = 404 from the API (not configured / not found). Other failures throw (→ error page, stale page kept). */
async function siteFetch<T>(path: string, tags: string[] = []): Promise<T | null> {
  const res = await fetch(`${apiBaseUrl()}/api/public/site${path}`, {
    next: { revalidate: SITE_REVALIDATE, tags: ['site', ...tags] },
    headers: { accept: 'application/json' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Site API ${path}: ${res.status}`);
  const body = (await res.json()) as { data: T };
  return body.data;
}

export const getBootstrap = () => siteFetch<Bootstrap>('/bootstrap');
export const getHome = () => siteFetch<HomeData>('/home');
export const getCourses = () => siteFetch<CourseCard[]>('/courses');
export const getCourse = (slug: string) => siteFetch<CourseDetail | { hidden: true; slug: string }>(`/courses/${encodeURIComponent(slug)}`, [`course:${slug}`]);
export const getMentors = () => siteFetch<(Mentor & { courses: { name: string; slug: string; translations: Tr }[] })[]>('/mentors');
export const getMentor = (slug: string) => siteFetch<Mentor & { courses: CourseCard[] }>(`/mentors/${encodeURIComponent(slug)}`);
export const getPosts = (page = 1) => siteFetch<{ items: PostCard[]; page: number; pages: number }>(`/posts?page=${page}`);
export const getPost = (slug: string) => siteFetch<PostDetail>(`/posts/${encodeURIComponent(slug)}`, [`post:${slug}`]);
export const getAbout = () => siteFetch<{ stats: Stat[]; gallery: GalleryItem[]; mentorsCount: number; coursesCount: number }>('/about');
export const getSitemap = () =>
  siteFetch<{ courses: { slug: string; updatedAt: string }[]; mentors: { slug: string; updatedAt: string }[]; posts: { slug: string; updatedAt: string }[] }>('/sitemap');

/** Absolute public address of the site (canonical links, sitemap, Open Graph). */
export function siteOrigin(): string {
  const fromEnv = process.env.SITE_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  if (process.env.RAILWAY_PUBLIC_DOMAIN) return `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;
  return 'http://localhost:3000';
}

/** Where the "Kirish" (sign in) button leads: the CRM sign-in page, which sends a signed-in user to their own cabinet. */
export function loginUrl(): string {
  const crm = process.env.CRM_PUBLIC_URL?.trim().replace(/\/+$/, '');
  return `${crm ?? ''}/login`;
}

/** Absolute URL of an image (uploads are served by this same app). */
export function absUrl(src: string | null | undefined): string | undefined {
  if (!src) return undefined;
  return src.startsWith('/') ? `${siteOrigin()}${src}` : src;
}
