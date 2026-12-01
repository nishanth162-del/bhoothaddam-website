// Lesson video access — the SERVER decides who may watch (ENROLLMENT-CONTRACT.md §5).
// Lesson facts (course, free preview) come from the same src/data/courses.json the site uses.
// Which video a lesson has comes from ../lesson-videos.json:
//   "m1-l1": { "hls": "lessons/m1-l1/v1", "v": 1 }   → our own AES-128 encrypted HLS in a PRIVATE R2 bucket (default)
//   "m1-l1": "bunny-video-guid"                       → Bunny Stream signed embed (optional, if ever used)
//
// Encrypted HLS flow (every step re-checks access):
//   POST /lessons/:id/stream            → { status:'ready', kind:'hls', url: <API>/lessons/:id/master.m3u8 }
//   GET  /lessons/:id/master.m3u8       → master playlist, variant links point back at this API
//   GET  /lessons/:id/:variant/index.m3u8 → piece list: each piece = presigned R2 link (expires), key URI = this API
//   GET  /lessons/:id/key               → the 16-byte AES key, only to people allowed to watch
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

/** 'ok' | 'needs_signin' | 'locked'. Free previews are open to everyone. */
async function access(lesson, token, deps) {
  if (lesson.freePreview) return 'ok';
  const user = await currentUser(token, deps);
  if (!user) return 'needs_signin';
  return (await deps.store.hasEntitlement(user.id, lesson.courseId)) ? 'ok' : 'locked';
}

const M3U8 = 'application/vnd.apple.mpegurl';
const fail = (status, error) => ({ status, json: { ok: false, error } });
const isHls = (v) => v && typeof v === 'object' && typeof v.hls === 'string';

/** Shared guard for the playlist/key endpoints: lesson exists, has an HLS video, storage ready, viewer allowed. */
async function gate({ token, lessonId }, deps) {
  const lesson = deps.catalog.get(lessonId); const entry = deps.videos[lessonId];
  if (!lesson || !isHls(entry)) return { out: fail(404, 'no video') };
  if (!deps.r2?.ready) return { out: fail(503, 'video storage not configured') };
  const a = await access(lesson, token, deps);
  if (a === 'needs_signin') return { out: fail(401, 'sign in to watch') };
  if (a === 'locked') return { out: fail(403, 'not enrolled') };
  return { entry };
}
const guarded = (name, fn) => async (ctx, deps) => {
  try { const g = await gate(ctx, deps); return g.out ?? (await fn(ctx, deps, g.entry)); }
  catch (e) { deps.log.error(`LESSON ${name} FAILED lesson=${ctx.lessonId}: ${e.message}`); return fail(500, 'server error'); }
};

/** POST /api/lessons/:id/stream — answers exactly the StreamResult shapes in src/core/stream.ts. */
export async function handleLessonStream({ token, lessonId, base }, deps) {
  const lesson = deps.catalog.get(lessonId);
  if (!lesson) return fail(404, 'unknown lesson');
  const entry = deps.videos[lessonId];
  const hls = isHls(entry);
  if (!entry || (hls && !deps.r2?.ready) || (!hls && !deps.video?.ready)) return { status: 200, json: { ok: true, status: 'coming' } };
  try {
    const a = await access(lesson, token, deps);
    if (a !== 'ok') return { status: 200, json: { ok: true, status: a } };
    if (hls) return { status: 200, json: { ok: true, status: 'ready', kind: 'hls', url: `${base}/api/lessons/${encodeURIComponent(lessonId)}/master.m3u8`, expiresAt: Date.now() + deps.r2.ttlSec * 1000 } };
    const { url, expiresAt } = deps.video.sign(entry);
    return { status: 200, json: { ok: true, status: 'ready', kind: 'embed', url, expiresAt } };
  } catch (e) {
    deps.log.error(`LESSON STREAM FAILED lesson=${lessonId}: ${e.message}`);
    return { status: 500, json: { ok: false, status: 'error' } };
  }
}

/** Master playlist: variant lines ("v0/index.m3u8") → this API, so each variant request is checked too. */
export function rewriteMaster(text, { base, lessonId }) {
  return text.split(/\r?\n/).map((line) => {
    const m = /^(v\d{1,2})[\\/]index\.m3u8$/.exec(line.trim()); // tolerate "v0\index.m3u8" from Windows ffmpeg
    return m ? `${base}/api/lessons/${encodeURIComponent(lessonId)}/${m[1]}/index.m3u8` : line;
  }).join('\n');
}
/** Variant playlist: key URI → this API; each piece → presigned R2 link. Anything unexpected is dropped. */
export function rewriteVariant(text, { base, lessonId, prefix, variant, presign }) {
  const keyUri = `${base}/api/lessons/${encodeURIComponent(lessonId)}/key`;
  return text.split(/\r?\n/).map((line) => {
    if (line.startsWith('#EXT-X-KEY')) return line.replace(/URI="[^"]*"/, `URI="${keyUri}"`);
    if (line.startsWith('#') || !line.trim()) return line;
    return /^[\w.-]+\.ts$/.test(line.trim()) ? presign(`${prefix}/${variant}/${line.trim()}`) : '';
  }).join('\n');
}

export const handleMaster = guarded('master', async ({ lessonId, base }, deps, entry) => {
  const text = await deps.r2.getText(`${entry.hls}/master.m3u8`);
  if (text == null) return fail(404, 'video files missing');
  return { status: 200, raw: rewriteMaster(text, { base, lessonId }), type: M3U8 };
});

export const handleVariant = async (ctx, deps) => {
  if (!/^v\d{1,2}$/.test(ctx.variant || '')) return fail(404, 'no such variant');
  return guarded('variant', async ({ lessonId, base, variant }, d, entry) => {
    const text = await d.r2.getText(`${entry.hls}/${variant}/index.m3u8`);
    if (text == null) return fail(404, 'video files missing');
    return { status: 200, raw: rewriteVariant(text, { base, lessonId, prefix: entry.hls, variant, presign: d.r2.presign }), type: M3U8 };
  })(ctx, deps);
};

export const handleKey = guarded('key', async ({ lessonId }, deps, entry) => {
  const key = await deps.store.getLessonKey(lessonId, entry.v ?? 1);
  if (!key) return fail(404, 'key missing');
  return { status: 200, raw: Buffer.from(key), type: 'application/octet-stream' };
});
