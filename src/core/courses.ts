// Course data access. All course/lesson metadata lives in src/data/courses.json (nothing hardcoded in components).
import { useLang, site, type L } from '../lib';
import raw from '../data/courses.json';
import { useAuth } from './auth';
import { useEnrollment, type EnrollmentState } from './enrollment';

export type PL = { en: string; te?: string };               // partial: Telugu falls back to English
export type Lesson = { id: string; title: PL; durationMin: number; freePreview: boolean; locked: boolean };
export type Module = { id: string; title: PL; status: string; lessons: Lesson[] };
export type Course = { id: string; slug: string; pricingKey: string; status: string; title: L; tagline: L; modules: Module[] };
export type Product = { id: string; slug: string; kind: 'course' | 'session' | 'bundle'; pricingKey: string; title: L; blurb: L };

export const courses = raw.courses as Course[];
export const products = raw.products as Product[];
export const getCourse = (slug: string) => courses.find((c) => c.slug === slug);
export const getProduct = (slug: string) => products.find((p) => p.slug === slug);
export function findLesson(id: string) {
  for (const course of courses) {
    const all = course.modules.flatMap((m) => m.lessons.map((lesson) => ({ lesson, module: m })));
    const i = all.findIndex((x) => x.lesson.id === id);
    if (i >= 0) return { course, module: all[i].module, lesson: all[i].lesson, prev: all[i - 1]?.lesson, next: all[i + 1]?.lesson };
  }
  return undefined;
}
export const lp = (lang: 'te' | 'en', o: PL) => o[lang] || o.en;

/** Prices come from site.json only. */
export const money = (n: number) => `${site.pricing.currency}${n.toLocaleString('en-IN')}`;
export const priceOf = (key: string) => (site.pricing as unknown as Record<string, number>)[key];

/** Bundle price range (20% off course + 1-on-1), from the founding tier to the final tier. Whole rupees. */
export const bundleRange = () => {
  const p = site.pricing;
  const at = (coursePrice: number) => Math.round((coursePrice + p.oneOnOne) * 0.8);
  return { low: at(p.founding), high: at(p.courseActual), fullLow: p.founding + p.oneOnOne, fullHigh: p.courseActual + p.oneOnOne };
};

export type Access = 'free_preview' | 'needs_signin' | 'needs_enroll' | 'granted';
/**
 * UI-level access hint ONLY. The real decision is made by the server inside getLessonStream().
 * Never treat this as security — it just picks which message/lock to show.
 */
export function useLessonAccess(lessonId: string) {
  const found = findLesson(lessonId);
  const { user } = useAuth();
  const { state } = useEnrollment(found?.course.id ?? '');
  let access: Access = 'needs_signin';
  if (found?.lesson.freePreview) access = 'free_preview';
  else if (user) access = state === 'enrolled' ? 'granted' : 'needs_enroll';
  return { found, access, state: state as EnrollmentState, user };
}
export { useLang };
/** Which enrollment record a product's state lives under (the course and the bundle both unlock course c1). */
export const stateKeyFor = (p: Product) => (p.kind === 'session' ? p.id : 'c1');
