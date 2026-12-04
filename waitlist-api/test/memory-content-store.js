// In-memory stand-in for content/store.js (same interface) for tests.
export function createMemoryContentStore() {
  const media = new Map(); const progress = new Map(); const resources = [];
  const k = (u, l) => `${u}|${l}`;
  return {
    _media: media,
    async getMedia(id) { return media.get(id) ?? null; },
    async allMedia() { return [...media.values()]; },
    async upsertMedia({ lessonId, prefix, version, durationSec }) {
      const row = { lesson_id: lessonId, hls_prefix: prefix, version, duration_sec: durationSec ?? null, status: 'draft', release_at: null, updated_at: new Date() };
      media.set(lessonId, row); return row;
    },
    async setMedia(id, { status, releaseAt }) {
      const m = media.get(id); if (!m) return null;
      if (status) m.status = status; if (releaseAt !== undefined) m.release_at = releaseAt; m.updated_at = new Date(); return { ...m };
    },
    async progressFor(userId) { return [...progress.values()].filter((p) => p.user_id === userId); },
    async saveProgress({ userId, lessonId, positionSec, completed }) {
      const old = progress.get(k(userId, lessonId));
      const row = { user_id: userId, lesson_id: lessonId, position_sec: positionSec, completed_at: old?.completed_at ?? (completed ? new Date() : null), updated_at: new Date(Date.now() + progress.size) };
      progress.set(k(userId, lessonId), row); return row;
    },
    async resourcesFor(id) { return resources.filter((r) => r.lesson_id === id); },
    async addResource({ lessonId, title, r2Key, sizeBytes }) { const r = { id: `res-${resources.length + 1}`, lesson_id: lessonId, title, r2_key: r2Key, size_bytes: sizeBytes ?? null }; resources.push(r); return { id: r.id }; },
    async resourcesIn(scopes) { return resources.filter((r) => scopes.includes(r.lesson_id)); },
    async resourceById(id) { return resources.find((r) => r.id === id) ?? null; },
    async deleteResource(id) { const i = resources.findIndex((r) => r.id === id); if (i < 0) return null; const [r] = resources.splice(i, 1); return { r2_key: r.r2_key }; },
    async lessonStats() {
      const p = {}; for (const r of progress.values()) { p[r.lesson_id] ??= { started: 0, completed: 0 }; p[r.lesson_id].started++; if (r.completed_at) p[r.lesson_id].completed++; }
      const rs = {}; for (const r of resources) rs[r.lesson_id] = (rs[r.lesson_id] ?? 0) + 1;
      return { progress: p, resources: rs };
    },
  };
}
