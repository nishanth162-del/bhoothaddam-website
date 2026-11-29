// POST /api/lessons/:id/stream — the SERVER decides who may watch (ENROLLMENT-CONTRACT.md §5).
// Lesson facts (which course, free preview or not) come from the same src/data/courses.json the site uses,
// so the two can never disagree. Video ids come from ../lesson-videos.json (server side only).
import fs from 'node:fs';
import { currentUser } from './handlers.js';

/** lessonId → { courseId, freePreview } from the site's course data. */
export function loadCatalog(file = new URL('../../src/data/courses.json', import.meta.url)) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const map = new Map();
  for (const c of data.courses) for (const m of c.modules) for (const l of m.lessons) map.set(l.id, { courseId: c.id, freePreview: !!l.freePreview });
  return map;
}
export function loadVideos(file = new URL('../lesson-videos.json', import.meta.url)) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).videos || {}; } catch { return {}; }
}

/**
 * Answers (exactly the StreamResult shapes in src/core/stream.ts):
 *   unknown lesson → 404 · no video yet / video host not set up → coming
 *   free preview → ready (no sign-in) · signed out → needs_signin · not enrolled → locked · enrolled → ready
 * `ready` carries a short-lived signed embed URL; nothing permanent is ever sent.
 */
export async function handleLessonStream({ token, lessonId }, deps) {
  const lesson = deps.catalog.get(lessonId);
  if (!lesson) return { status: 404, json: { ok: false, error: 'unknown lesson' } };
  const videoId = deps.videos[lessonId];
  if (!videoId || !deps.video.ready) return { status: 200, json: { ok: true, status: 'coming' } };
  try {
    if (!lesson.freePreview) {
      const user = await currentUser(token, deps);
      if (!user) return { status: 200, json: { ok: true, status: 'needs_signin' } };
      if (!(await deps.store.hasEntitlement(user.id, lesson.courseId))) return { status: 200, json: { ok: true, status: 'locked' } };
    }
    const { url, expiresAt } = deps.video.sign(videoId);
    return { status: 200, json: { ok: true, status: 'ready', kind: 'embed', url, expiresAt } };
  } catch (e) {
    deps.log.error(`LESSON STREAM FAILED lesson=${lessonId}: ${e.message}`);
    return { status: 500, json: { ok: false, status: 'error' } };
  }
}
