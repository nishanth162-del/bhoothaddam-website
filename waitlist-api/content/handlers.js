// Course delivery endpoints: progress, lesson resources, admin content control.
import { currentUser } from '../accounts/handlers.js';
import { decide } from '../accounts/lessons.js';

const bad = (error, status = 400) => ({ status, json: { ok: false, error } });
const isAdmin = (user, deps) => !!(user && deps.admins?.has(user.email));

/**
 * GET /api/progress?course=c1 — the signed-in student's progress through a course, in syllabus order:
 * { lessons: { id: { position, completed } }, completed, total, next } where `next` = where to continue.
 */
export async function handleGetProgress({ token, courseId }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    const ids = [...deps.catalog.entries()].filter(([, l]) => l.courseId === (courseId || 'c1')).sort((a, b) => a[1].order - b[1].order).map(([id]) => id);
    if (!ids.length) return bad('unknown course', 404);
    const rows = await deps.content.progressFor(user.id);
    const lessons = {};
    for (const r of rows) if (ids.includes(r.lesson_id)) lessons[r.lesson_id] = { position: r.position_sec, completed: !!r.completed_at, updatedAt: r.updated_at };
    // Continue = the most recently watched unfinished lesson; else the first lesson not completed.
    const inProgress = Object.entries(lessons).filter(([, p]) => !p.completed && p.position > 0).sort((a, b) => new Date(b[1].updatedAt) - new Date(a[1].updatedAt))[0]?.[0];
    const next = inProgress ?? ids.find((id) => !lessons[id]?.completed) ?? null;
    return { status: 200, json: { ok: true, lessons, completed: ids.filter((id) => lessons[id]?.completed).length, total: ids.length, next } };
  } catch (e) { deps.log.error(`PROGRESS GET FAILED: ${e.message}`); return bad('server error', 500); }
}

/** POST /api/progress { lessonId, position, completed } — only for lessons the student may watch. */
export async function handleSaveProgress({ token, body, ip }, deps) {
  const lessonId = body?.lessonId; const position = Math.round(Number(body?.position));
  if (typeof lessonId !== 'string' || !deps.catalog.has(lessonId)) return bad('unknown lesson', 404);
  if (!Number.isFinite(position) || position < 0 || position > 6 * 3600) return bad('bad position');
  if (!deps.limiters.progress.hit(`progress:${ip}`)) return bad('slow down', 429);
  try {
    const d = await decide({ token, lessonId }, deps);
    if (!d.user) return bad('signed out', 401);
    if (d.verdict !== 'ok') return bad('not allowed', 403);
    const r = await deps.content.saveProgress({ userId: d.user.id, lessonId, positionSec: position, completed: body?.completed === true });
    return { status: 200, json: { ok: true, position: r.position_sec, completed: !!r.completed_at } };
  } catch (e) { deps.log.error(`PROGRESS SAVE FAILED: ${e.message}`); return bad('server error', 500); }
}

/** GET /api/lessons/:id/resources — files for a lesson as short-lived download links, same access rule as the video. */
export async function handleResources({ token, lessonId }, deps) {
  try {
    const d = await decide({ token, lessonId }, deps);
    if (d.verdict === 'unknown') return bad('unknown lesson', 404);
    const files = await deps.content.resourcesFor(lessonId);
    if (d.verdict !== 'ok') return { status: 200, json: { ok: true, locked: true, count: files.length, resources: [] } }; // show that files exist, not the links
    if (!deps.r2?.ready) return { status: 200, json: { ok: true, resources: [] } };
    return { status: 200, json: { ok: true, resources: files.map((f) => ({ id: f.id, title: f.title, size: f.size_bytes, url: deps.r2.presign(f.r2_key) })) } };
  } catch (e) { deps.log.error(`RESOURCES FAILED lesson=${lessonId}: ${e.message}`); return bad('server error', 500); }
}

/** GET /api/admin/content — every lesson in syllabus order with its video state, unlock date, resources and student counts. */
export async function handleAdminContent({ token }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    if (!isAdmin(user, deps)) return bad('not an admin', 403);
    const media = Object.fromEntries((await deps.content.allMedia()).map((m) => [m.lesson_id, m]));
    const stats = await deps.content.lessonStats();
    const legacy = deps.videos || {};
    const lessons = [...deps.catalog.entries()].sort((a, b) => a[1].order - b[1].order).map(([id, l]) => {
      const m = media[id];
      return {
        id, title: l.title, moduleTitle: l.moduleTitle, freePreview: l.freePreview,
        video: m ? { status: m.status, version: m.version, durationSec: m.duration_sec, releaseAt: m.release_at, updatedAt: m.updated_at } : legacy[id] ? { status: 'live', legacy: true } : null,
        resources: stats.resources[id] ?? 0, started: stats.progress[id]?.started ?? 0, completed: stats.progress[id]?.completed ?? 0,
      };
    });
    return { status: 200, json: { ok: true, storage: !!deps.r2?.ready, lessons } };
  } catch (e) { deps.log.error(`ADMIN CONTENT FAILED: ${e.message}`); return bad('server error', 500); }
}

/** POST /api/admin/content/:lessonId { status?: 'draft'|'live', releaseAt?: ISO string | null } */
export async function handleAdminSetContent({ token, lessonId, body }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    if (!isAdmin(user, deps)) return bad('not an admin', 403);
    if (!deps.catalog.has(lessonId)) return bad('unknown lesson', 404);
    const status = body?.status;
    if (status !== undefined && !['draft', 'live'].includes(status)) return bad('status must be draft or live');
    let releaseAt;
    if (body && 'releaseAt' in body) {
      if (body.releaseAt === null || body.releaseAt === '') releaseAt = null;
      else { const d = new Date(body.releaseAt); if (Number.isNaN(+d)) return bad('bad date'); releaseAt = d.toISOString(); }
    }
    if (status === undefined && releaseAt === undefined) return bad('nothing to change');
    const row = await deps.content.setMedia(lessonId, { status, releaseAt });
    if (!row) return bad('This lesson has no uploaded video yet. Encode it first.', 404);
    await deps.pay?.audit({ actor: `admin:${user.id}`, action: status ? `lesson_${status}` : 'lesson_release_date', details: { lessonId, status: row.status, releaseAt: row.release_at } });
    deps.log.info(`content ${lessonId} → ${row.status}${row.release_at ? ` (unlocks ${new Date(row.release_at).toISOString()})` : ''} by=${user.id}`);
    return { status: 200, json: { ok: true, status: row.status, releaseAt: row.release_at } };
  } catch (e) { deps.log.error(`ADMIN SET CONTENT FAILED: ${e.message}`); return bad('server error', 500); }
}


/* ---------------- Attachments: course-wide files, downloads page, admin upload ---------------- */
// A file belongs to a lesson (lesson id) or to the whole course ('course:c1'). Stored in the PRIVATE bucket under
// resources/<scope>/<file name>; students get short-lived links only if they may watch that lesson (or are enrolled).
const BLOCKED = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|jse?|wsf|hta|cpl|reg|lnk|dll|apk|app|dmg|pkg|sh)$/i; // things that run on a viewer's machine
const MAX_BYTES = 500 * 1024 * 1024;
export const safeName = (n) => String(n || '').split(/[\\/]/).pop().replace(/[^\w.\- ()]+/g, '_').replace(/^\.+/, '').slice(0, 120);
const scopeOk = (scope, deps) => (typeof scope === 'string' && (/^course:[\w-]+$/.test(scope) ? [...deps.catalog.values()].some((l) => `course:${l.courseId}` === scope) : deps.catalog.has(scope)));
const scopeDir = (scope) => scope.replace(':', '-');

/** GET /api/courses/:courseId/downloads — every file for the course, grouped: course-wide first, then by lesson in syllabus order. */
export async function handleCourseDownloads({ token, courseId }, deps) {
  try {
    const lessons = [...deps.catalog.entries()].filter(([, l]) => l.courseId === courseId).sort((a, b) => a[1].order - b[1].order);
    if (!lessons.length) return bad('unknown course', 404);
    const user = token ? await currentUser(token, deps) : null;
    const admin = isAdmin(user, deps);
    const enrolled = admin || (user ? await deps.store.hasEntitlement(user.id, courseId) : false);
    const scope = `course:${courseId}`;
    // A lesson's files appear only once its video is published and unlocked — files never leak ahead of release.
    const media = Object.fromEntries((await deps.content.allMedia()).map((m) => [m.lesson_id, m]));
    const released = (id) => { const m = media[id]; return !!m && m.status === 'live' && (!m.release_at || new Date(m.release_at) <= new Date()); };
    const rows = (await deps.content.resourcesIn([scope, ...lessons.map(([id]) => id)])).filter((r) => admin || r.lesson_id === scope || released(r.lesson_id));
    const canGet = (row) => enrolled || (row.lesson_id !== scope && deps.catalog.get(row.lesson_id)?.freePreview);
    const item = (r) => ({ id: r.id, title: r.title, size: r.size_bytes, ...(canGet(r) && deps.r2?.ready ? { url: deps.r2.presign(r.r2_key) } : { locked: true }) });
    const groups = [];
    const courseFiles = rows.filter((r) => r.lesson_id === scope);
    if (courseFiles.length) groups.push({ scope, title: 'Course files', files: courseFiles.map(item) });
    for (const [id, l] of lessons) {
      const files = rows.filter((r) => r.lesson_id === id);
      if (files.length) groups.push({ scope: id, title: l.title, moduleTitle: l.moduleTitle, files: files.map(item) });
    }
    return { status: 200, json: { ok: true, enrolled, signedIn: !!user, groups } };
  } catch (e) { deps.log.error(`DOWNLOADS FAILED: ${e.message}`); return bad('server error', 500); }
}

async function requireAdminUser(token, deps) {
  const user = await currentUser(token, deps);
  if (!user) return { fail: bad('signed out', 401) };
  if (!isAdmin(user, deps)) return { fail: bad('not an admin', 403) };
  return { user };
}

/**
 * POST /api/admin/resources/upload-url { target, fileName, size } → { key, url } — a 15-minute link the admin's
 * browser PUTs the file to (straight to the private bucket, not through this server). Then call /admin/resources.
 */
export async function handleAdminUploadUrl({ token, body }, deps) {
  try {
    const { fail } = await requireAdminUser(token, deps); if (fail) return fail;
    if (!deps.r2?.ready || !deps.r2.presignPut) return bad('File storage (R2) is not configured on the API.', 503);
    const target = body?.target; const name = safeName(body?.fileName); const size = Number(body?.size);
    if (!scopeOk(target, deps)) return bad('Choose the course or a lesson.');
    if (!name) return bad('Missing file name.');
    if (BLOCKED.test(name)) return bad('That file type can run programs on a viewer’s computer, so it isn’t allowed. Zip it or share a different format.');
    if (!(size > 0) || size > MAX_BYTES) return bad('Files must be between 1 byte and 500 MB.');
    const key = `resources/${scopeDir(target)}/${name}`;
    return { status: 200, json: { ok: true, key, url: deps.r2.presignPut(key, 900), method: 'PUT' } };
  } catch (e) { deps.log.error(`UPLOAD URL FAILED: ${e.message}`); return bad('server error', 500); }
}

/** POST /api/admin/resources { target, key, title } — record a file after the browser upload finished (checks it's really there). */
export async function handleAdminRecordResource({ token, body }, deps) {
  try {
    const { user, fail } = await requireAdminUser(token, deps); if (fail) return fail;
    const target = body?.target; const key = body?.key; const title = String(body?.title || '').trim().slice(0, 120);
    if (!scopeOk(target, deps)) return bad('Choose the course or a lesson.');
    if (typeof key !== 'string' || !key.startsWith(`resources/${scopeDir(target)}/`) || key.includes('..')) return bad('bad key');
    const size = await deps.r2.exists(key);
    if (size == null) return bad('The upload did not arrive. Try again.', 409);
    const row = await deps.content.addResource({ lessonId: target, title: title || key.split('/').pop(), r2Key: key, sizeBytes: size });
    await deps.pay?.audit({ actor: `admin:${user.id}`, action: 'resource_added', details: { target, key, size } });
    return { status: 200, json: { ok: true, id: row.id } };
  } catch (e) { deps.log.error(`RECORD RESOURCE FAILED: ${e.message}`); return bad('server error', 500); }
}

/** GET /api/admin/resources — every attachment (for the admin list). */
export async function handleAdminListResources({ token }, deps) {
  try {
    const { fail } = await requireAdminUser(token, deps); if (fail) return fail;
    const scopes = [...new Set([...deps.catalog.values()].map((l) => `course:${l.courseId}`)), ...deps.catalog.keys()];
    const rows = await deps.content.resourcesIn(scopes);
    return { status: 200, json: { ok: true, resources: rows.map((r) => ({ id: r.id, target: r.lesson_id, title: r.title, size: r.size_bytes, key: r.r2_key, createdAt: r.created_at })) } };
  } catch (e) { deps.log.error(`LIST RESOURCES FAILED: ${e.message}`); return bad('server error', 500); }
}

/** POST /api/admin/resources/:id/delete — remove the record and the file. */
export async function handleAdminDeleteResource({ token, id }, deps) {
  try {
    const { user, fail } = await requireAdminUser(token, deps); if (fail) return fail;
    if (!/^[0-9a-f-]{36}$/i.test(id || '') && !/^res-\d+$/.test(id || '')) return bad('bad id');
    const row = await deps.content.deleteResource(id);
    if (!row) return bad('not found', 404);
    try { await deps.r2?.remove?.(row.r2_key); } catch (e) { deps.log.warn(`R2 delete failed (record removed anyway): ${e.message}`); }
    await deps.pay?.audit({ actor: `admin:${user.id}`, action: 'resource_deleted', details: { key: row.r2_key } });
    return { status: 200, json: { ok: true } };
  } catch (e) { deps.log.error(`DELETE RESOURCE FAILED: ${e.message}`); return bad('server error', 500); }
}

/**
 * GET /api/courses/:courseId/published — public: which lessons have a PUBLISHED video, and their unlock date.
 * The site uses it so buttons only appear when they work (free-preview button, ▶ vs "coming soon" in the syllabus).
 */
export async function handlePublished({ courseId }, deps) {
  try {
    const ids = [...deps.catalog.entries()].filter(([, l]) => l.courseId === courseId).map(([id]) => id);
    if (!ids.length) return bad('unknown course', 404);
    const storageOk = !!deps.r2?.ready;
    const media = storageOk ? (await deps.content.allMedia()).filter((m) => m.status === 'live' && ids.includes(m.lesson_id)) : [];
    return { status: 200, json: { ok: true, lessons: Object.fromEntries(media.map((m) => [m.lesson_id, { releaseAt: m.release_at ?? null, durationSec: m.duration_sec ?? null }])) } };
  } catch (e) { deps.log.error(`PUBLISHED FAILED: ${e.message}`); return bad('server error', 500); }
}
