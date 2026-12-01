// In-memory stand-in for accounts/store.js (same function names, same behaviour) for tests.
let n = 0; const id = () => `id${++n}`;

export function createMemoryStore({ waitlist = {}, lessonKeys = {} } = {}) {
  const codes = []; const users = []; const sessions = []; const ents = [];
  const now = () => Date.now();
  return {
    _codes: codes, _users: users, _sessions: sessions,
    async getLessonKey(lessonId, version) { return lessonKeys[`${lessonId}:${version}`] ?? null; },
    async createLoginCode({ email, codeHash, salt, expiresAt }) {
      codes.filter((c) => c.email === email && !c.used_at).forEach((c) => { c.used_at = now(); });
      codes.push({ id: id(), email, code_hash: codeHash, salt, expires_at: +expiresAt, attempts: 0, used_at: null, created_at: now() + codes.length });
    },
    async getActiveCode(email) {
      return codes.filter((c) => c.email === email && !c.used_at && c.expires_at > now()).sort((a, b) => b.created_at - a.created_at)[0] ?? null;
    },
    async bumpAttempt(cid) { const c = codes.find((x) => x.id === cid); c.attempts++; return { attempts: c.attempts }; },
    async useCode(cid) { const c = codes.find((x) => x.id === cid); if (c.used_at) return false; c.used_at = now(); return true; },
    async upsertUserByEmail({ email, name }) {
      let u = users.find((x) => x.email === email);
      if (!u) { u = { id: id(), email, name: name ?? null, whatsapp: null, google_sub: null }; users.push(u); } else if (!u.name) u.name = name ?? null;
      return { ...u };
    },
    async upsertUserByGoogle({ sub, email, name }) {
      let u = users.find((x) => x.google_sub === sub) ?? users.find((x) => x.email === email);
      if (!u) { u = { id: id(), email, name: name ?? null, whatsapp: null, google_sub: sub }; users.push(u); }
      else { u.google_sub ??= sub; u.name ??= name ?? null; }
      return { ...u };
    },
    async updateUser(uid, { name, whatsapp }) { const u = users.find((x) => x.id === uid); if (name != null) u.name = name; if (whatsapp != null) u.whatsapp = whatsapp; return { ...u }; },
    async createSession({ userId, tokenHash, expiresAt }) { sessions.push({ user_id: userId, token_hash: tokenHash, expires_at: +expiresAt, revoked_at: null }); },
    async getSessionUser(tokenHash) {
      const s = sessions.find((x) => x.token_hash === tokenHash && !x.revoked_at && x.expires_at > now());
      return s ? { ...users.find((u) => u.id === s.user_id) } : null;
    },
    async revokeSession(tokenHash) { sessions.filter((s) => s.token_hash === tokenHash).forEach((s) => { s.revoked_at = now(); }); },
    async waitlistProducts(whatsapp) { return whatsapp && waitlist[whatsapp] ? [waitlist[whatsapp]] : []; },
    _ents: ents,
    async hasEntitlement(userId, courseId) { return ents.some((e) => e.user_id === userId && e.course_id === courseId && !e.revoked_at); },
    async findUserByEmail(email) { const u = users.find((x) => x.email === email); return u ? { ...u } : null; },
    async adminSummary() { return { signups: Object.keys(waitlist).length, users: users.length, enrolled: ents.filter((e) => !e.revoked_at).length, signups_7d: 0 }; },
    async listSignups() { return Object.entries(waitlist).map(([whatsapp, product]) => ({ whatsapp, product })); },
    async listUsers() { return users.map((u) => ({ ...u, courses: ents.filter((e) => e.user_id === u.id && !e.revoked_at).map((e) => e.course_id) })); },
    async grantEntitlement({ userId, courseId, grantedBy }) {
      if (ents.some((e) => e.user_id === userId && e.course_id === courseId && !e.revoked_at)) return null;
      const row = { id: id(), user_id: userId, course_id: courseId, granted_by: grantedBy, revoked_at: null }; ents.push(row); return { id: row.id };
    },
    async revokeEntitlement({ userId, courseId }) {
      const act = ents.filter((e) => e.user_id === userId && e.course_id === courseId && !e.revoked_at); act.forEach((e) => { e.revoked_at = now(); }); return act.length;
    },
  };
}
