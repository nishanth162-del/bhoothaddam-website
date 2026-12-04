// Student progress: where each lesson was left, which are done, and where to continue.
// The server stores it (GET/POST /api/progress); this file only caches it for the page and throttles saves.
import { useCallback, useEffect, useState } from 'react';
import { auth, api } from './auth';

export type LessonProgress = { position: number; completed: boolean };
export type CourseProgress = { lessons: Record<string, LessonProgress>; completed: number; total: number; next: string | null };

let cache: CourseProgress | null = null;
const emit = () => window.dispatchEvent(new Event('bh-progress'));

export async function loadProgress(courseId = 'c1'): Promise<CourseProgress | null> {
  if (!auth.live || !auth.getUser()) return null;
  try {
    const r = await api<CourseProgress>(`/progress?course=${encodeURIComponent(courseId)}`);
    if (r.status === 200 && r.json) { cache = { lessons: r.json.lessons, completed: r.json.completed, total: r.json.total, next: r.json.next }; emit(); }
  } catch { /* offline: keep the old cache */ }
  return cache;
}

let lastSent = 0; let pending: ReturnType<typeof setTimeout> | null = null;
/** Save the position (throttled to one call per ~15 s unless `now`), or mark the lesson complete. */
export function saveProgress(lessonId: string, position: number, opts: { completed?: boolean; now?: boolean } = {}) {
  if (!auth.live || !auth.getUser()) return;
  const send = () => {
    lastSent = Date.now(); pending = null;
    void api<{ completed: boolean; position: number }>('/progress', { method: 'POST', body: { lessonId, position: Math.max(0, Math.floor(position)), completed: !!opts.completed } })
      .then((r) => {
        if (r.status !== 200 || !r.json || !cache) return;
        cache.lessons[lessonId] = { position: r.json.position, completed: r.json.completed };
        cache.completed = Object.values(cache.lessons).filter((l) => l.completed).length; emit();
      }).catch(() => {});
  };
  if (opts.completed || opts.now) { if (pending) clearTimeout(pending); send(); return; }
  if (Date.now() - lastSent > 15000) send(); else if (!pending) pending = setTimeout(send, 15000 - (Date.now() - lastSent));
}

export function useProgress(courseId = 'c1') {
  const [p, setP] = useState<CourseProgress | null>(cache);
  const refresh = useCallback(() => { void loadProgress(courseId).then(setP); }, [courseId]);
  useEffect(() => {
    refresh();
    const f = () => setP(cache ? { ...cache } : null);
    addEventListener('bh-progress', f); addEventListener('bh-enroll', refresh);
    return () => { removeEventListener('bh-progress', f); removeEventListener('bh-enroll', refresh); };
  }, [refresh]);
  return p;
}
