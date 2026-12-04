// SQL for course delivery: lesson media (video + draft/live + unlock date), progress, resources.
// test/memory-content-store.js mirrors this interface.

const MEDIA_COLS = 'lesson_id, hls_prefix, version, duration_sec, status, release_at, updated_at';

export function createContentStore(pool) {
  const one = async (sql, args) => (await pool.query(sql, args)).rows[0] ?? null;
  return {
    getMedia: (lessonId) => one(`select ${MEDIA_COLS} from lesson_media where lesson_id = $1`, [lessonId]),
    async allMedia() { return (await pool.query(`select ${MEDIA_COLS} from lesson_media`)).rows; },

    /** Encode script: a new version replaces the old one and goes back to draft (re-check before publishing). */
    upsertMedia: ({ lessonId, prefix, version, durationSec }) => one(
      `insert into lesson_media (lesson_id, hls_prefix, version, duration_sec, status) values ($1, $2, $3, $4, 'draft')
       on conflict (lesson_id) do update set hls_prefix = excluded.hls_prefix, version = excluded.version,
         duration_sec = excluded.duration_sec, status = 'draft', updated_at = now()
       returning ${MEDIA_COLS}`, [lessonId, prefix, version, durationSec ?? null]),

    /** Admin: publish / unpublish / set or clear the unlock date. Only fields passed are changed. */
    setMedia: (lessonId, { status, releaseAt }) => one(
      `update lesson_media set status = coalesce($2, status),
         release_at = case when $3::boolean then $4::timestamptz else release_at end, updated_at = now()
       where lesson_id = $1 returning ${MEDIA_COLS}`, [lessonId, status ?? null, releaseAt !== undefined, releaseAt ?? null]),

    async progressFor(userId) {
      return (await pool.query(`select lesson_id, position_sec, completed_at, updated_at from lesson_progress where user_id = $1`, [userId])).rows;
    },
    /** Latest position wins; once completed, it stays completed (re-watching never "un-completes"). */
    saveProgress: ({ userId, lessonId, positionSec, completed }) => one(
      `insert into lesson_progress (user_id, lesson_id, position_sec, completed_at) values ($1, $2, $3, case when $4 then now() end)
       on conflict (user_id, lesson_id) do update set position_sec = excluded.position_sec,
         completed_at = coalesce(lesson_progress.completed_at, excluded.completed_at), updated_at = now()
       returning lesson_id, position_sec, completed_at`, [userId, lessonId, positionSec, !!completed]),

    async resourcesFor(lessonId) {
      return (await pool.query(`select id, title, r2_key, size_bytes from lesson_resources where lesson_id = $1 order by created_at`, [lessonId])).rows;
    },
    addResource: ({ lessonId, title, r2Key, sizeBytes }) => one(
      `insert into lesson_resources (lesson_id, title, r2_key, size_bytes) values ($1, $2, $3, $4)
       on conflict (r2_key) do update set title = excluded.title, size_bytes = excluded.size_bytes returning id`, [lessonId, title, r2Key, sizeBytes ?? null]),

    /** All files for a set of scopes (lesson ids and/or 'course:<id>'). */
    async resourcesIn(scopes) {
      return (await pool.query(`select id, lesson_id, title, r2_key, size_bytes, created_at from lesson_resources where lesson_id = any($1) order by created_at`, [scopes])).rows;
    },
    resourceById: (id) => one(`select id, lesson_id, title, r2_key, size_bytes from lesson_resources where id = $1`, [id]),
    deleteResource: (id) => one(`delete from lesson_resources where id = $1 returning r2_key`, [id]),

    /** Admin: how many students started / finished each lesson, and resource counts. */
    async lessonStats() {
      const p = (await pool.query(`select lesson_id, count(*)::int started, count(completed_at)::int completed from lesson_progress group by lesson_id`)).rows;
      const r = (await pool.query(`select lesson_id, count(*)::int n from lesson_resources group by lesson_id`)).rows;
      return { progress: Object.fromEntries(p.map((x) => [x.lesson_id, x])), resources: Object.fromEntries(r.map((x) => [x.lesson_id, x.n])) };
    },
  };
}
