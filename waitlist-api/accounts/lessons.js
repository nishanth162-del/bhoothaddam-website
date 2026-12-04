// Lesson video access — the SERVER decides who may watch (ENROLLMENT-CONTRACT.md §5).
// Lesson STRUCTURE (course, module, title, free preview, order) comes from src/data/courses.json, like the site.
// Which video a lesson has, and whether it's published, comes from the database table lesson_media
// (written by scripts/encode-lesson.mjs as 'draft', published from /admin → Content). Publishing needs no deploy.
// ../lesson-videos.json is a legacy fallback (entries there count as live):
//   "m1-l1": { "hls": "lessons/m1-l1/v1", "v": 1 }   → AES-128 encrypted HLS in a PRIVATE R2 bucket
//   "m1-l1": "bunny-video-guid"                       → Bunny Stream signed embed (optional)
//
// Encrypted HLS flow (every step re-checks access):
//   POST /lessons/:id/stream            → { status:'ready', kind:'hls', url: <API>/lessons/:id/master.m3u8 }
//   GET  /lessons/:id/master.m3u8       → master playlist, variant links point back at this API
//   GET  /lessons/:id/:variant/index.m3u8 → piece list: each piece = presigned R2 link (expires), key URI = this API
//   GET  /lessons/:id/key               → the 16-byte AES key, only to people allowed to watch
import fs from 'node:fs';
import { currentUser } from './handlers.js';

/** lessonId → { courseId, freePreview, title, moduleId, moduleTitle, order } from the site's course data. */
export function loadCatalog(file = new URL('../../src/data/courses.json', import.meta.url)) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const map = new Map(); let order = 0;
  for (const c of data.courses) for (const m of c.modules) for (const l of m.lessons) {
    map.set(l.id, { courseId: c.id, freePreview: !!l.freePreview, title: l.title?.en ?? l.id, moduleId: m.id, moduleTitle: m.title?.en ?? m.id, order: order++ });
  }
  return map;
}
export function loadVideos(file = new URL('../lesson-videos.json', import.meta.url)) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).videos || {}; } catch { return {}; }
}

/** The lesson's video: DB row first (with draft/live + unlock date), else the legacy JSON entry (treated as live). */
export async function mediaFor(lessonId, deps) {
  const row = deps.content ? await deps.content.getMedia(lessonId) : null;
  if (row) return { kind: 'hls', hls: row.hls_prefix, v: row.version, status: row.status, releaseAt: row.release_at ? new Date(row.release_at) : null, durationSec: row.duration_sec };
  const e = deps.videos?.[lessonId];
  if (e && typeof e === 'object' && typeof e.hls === 'string') return { kind: 'hls', hls: e.hls, v: e.v ?? 1, status: 'live', releaseAt: null };
  if (typeof e === 'string' && e) return { kind: 'embed', guid: e, status: 'live', releaseAt: null };
  return null;
}

/**
 * The one access decision used by the stream, playlist, key, resources and progress endpoints.
 * verdict: 'ok' | 'needs_signin' | 'locked' | 'coming' (no video / draft / storage off) | 'scheduled' (live, unlock date ahead)
 * Admins can watch drafts and scheduled lessons (to check them before students see them).
 */
export async function decide({ token, lessonId }, deps) {
  const lesson = deps.catalog.get(lessonId);
  if (!lesson) return { verdict: 'unknown' };
  const media = await mediaFor(lessonId, deps);
  const user = token ? await currentUser(token, deps) : null;
  const admin = !!(user && deps.admins?.has(user.email));
  const storageOk = media && (media.kind === 'hls' ? deps.r2?.ready : deps.video?.ready);
  if (!media || !storageOk || (!admin && media.status !== 'live')) return { verdict: 'coming', lesson, media: null, user };
  if (!admin && media.releaseAt && media.releaseAt > new Date()) return { verdict: 'scheduled', releaseAt: media.releaseAt, lesson, media, user };
  if (lesson.freePreview || admin) return { verdict: 'ok', lesson, media, user };
  if (!user) return { verdict: 'needs_signin', lesson, media, user };
  return { verdict: (await deps.store.hasEntitlement(user.id, lesson.courseId)) ? 'ok' : 'locked', lesson, media, user };
}

const M3U8 = 'application/vnd.apple.mpegurl';
const fail = (status, error) => ({ status, json: { ok: false, error } });
const GATE_FAIL = { unknown: [404, 'unknown lesson'], coming: [404, 'no video'], scheduled: [423, 'not unlocked yet'], needs_signin: [401, 'sign in to watch'], locked: [403, 'not enrolled'] };

/** Shared guard for the playlist/key endpoints. */
const guarded = (name, fn) => async (ctx, deps) => {
  try {
    const d = await decide(ctx, deps);
    if (d.verdict !== 'ok') { const [s, e] = GATE_FAIL[d.verdict]; return fail(s, e); }
    if (d.media.kind !== 'hls') return fail(404, 'no video');
    return await fn(ctx, deps, d.media);
  } catch (e) { deps.log.error(`LESSON ${name} FAILED lesson=${ctx.lessonId}: ${e.message}`); return fail(500, 'server error'); }
};

/** POST /api/lessons/:id/stream — answers exactly the StreamResult shapes in src/core/stream.ts. */
export async function handleLessonStream({ token, lessonId, base }, deps) {
  try {
    const d = await decide({ token, lessonId }, deps);
    if (d.verdict === 'unknown') return fail(404, 'unknown lesson');
    if (d.verdict === 'scheduled') return { status: 200, json: { ok: true, status: 'scheduled', releaseAt: d.releaseAt.toISOString() } };
    if (d.verdict !== 'ok') return { status: 200, json: { ok: true, status: d.verdict } };
    if (d.media.kind === 'hls') return { status: 200, json: { ok: true, status: 'ready', kind: 'hls', url: `${base}/api/lessons/${encodeURIComponent(lessonId)}/master.m3u8`, expiresAt: Date.now() + deps.r2.ttlSec * 1000, durationSec: d.media.durationSec ?? null, draft: d.media.status !== 'live' } };
    const { url, expiresAt } = deps.video.sign(d.media.guid);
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

export const handleMaster = guarded('master', async ({ lessonId, base }, deps, media) => {
  const text = await deps.r2.getText(`${media.hls}/master.m3u8`);
  if (text == null) return fail(404, 'video files missing');
  return { status: 200, raw: rewriteMaster(text, { base, lessonId }), type: M3U8 };
});

export const handleVariant = async (ctx, deps) => {
  if (!/^v\d{1,2}$/.test(ctx.variant || '')) return fail(404, 'no such variant');
  return guarded('variant', async ({ lessonId, base, variant }, d, media) => {
    const text = await d.r2.getText(`${media.hls}/${variant}/index.m3u8`);
    if (text == null) return fail(404, 'video files missing');
    return { status: 200, raw: rewriteVariant(text, { base, lessonId, prefix: media.hls, variant, presign: d.r2.presign }), type: M3U8 };
  })(ctx, deps);
};

export const handleKey = guarded('key', async ({ lessonId }, deps, media) => {
  const key = await deps.store.getLessonKey(lessonId, media.v ?? 1);
  if (!key) return fail(404, 'key missing');
  return { status: 200, raw: Buffer.from(key), type: 'application/octet-stream' };
});
