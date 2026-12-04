// Every database query the accounts code makes, in one place. Handlers only call these functions,
// so tests can swap in the in-memory store (test/memory-store.js) with the same shape.

const USER_COLS = 'id, email, name, whatsapp, google_sub, created_at';

export function createStore(pool) {
  const one = async (sql, args) => (await pool.query(sql, args)).rows[0] ?? null;
  return {
    /** New code for this email; any older unused codes for it stop working. */
    async createLoginCode({ email, codeHash, salt, expiresAt }) {
      const c = await pool.connect();
      try {
        await c.query('begin');
        await c.query(`update login_codes set used_at = now() where email = $1 and used_at is null`, [email]);
        await c.query(`insert into login_codes (email, code_hash, salt, expires_at) values ($1, $2, $3, $4)`, [email, codeHash, salt, expiresAt]);
        await c.query('commit');
      } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
    },
    /** Latest unused, unexpired code for this email (or null). */
    getActiveCode: (email) => one(
      `select id, code_hash, salt, attempts from login_codes
       where email = $1 and used_at is null and expires_at > now() order by created_at desc limit 1`, [email]),
    bumpAttempt: (id) => one(`update login_codes set attempts = attempts + 1 where id = $1 returning attempts`, [id]),
    /** Marks the code used. Returns false if another request used it first (so a code works exactly once). */
    async useCode(id) { return !!(await one(`update login_codes set used_at = now() where id = $1 and used_at is null returning id`, [id])); },

    /** Find-or-create by email. A name is only filled in if the user has none yet. */
    upsertUserByEmail: ({ email, name }) => one(
      `insert into users (email, name, last_login_at) values ($1, $2, now())
       on conflict (email) do update set last_login_at = now(), name = coalesce(users.name, excluded.name)
       returning ${USER_COLS}`, [email, name ?? null]),
    /** Google sign-in: match on Google id first, then on (verified) email, else create. */
    async upsertUserByGoogle({ sub, email, name }) {
      const bySub = await one(`update users set last_login_at = now() where google_sub = $1 returning ${USER_COLS}`, [sub]);
      if (bySub) return bySub;
      return one(
        `insert into users (email, name, google_sub, last_login_at) values ($1, $2, $3, now())
         on conflict (email) do update set google_sub = coalesce(users.google_sub, excluded.google_sub),
           name = coalesce(users.name, excluded.name), last_login_at = now()
         returning ${USER_COLS}`, [email, name ?? null, sub]);
    },
    updateUser: (id, { name, whatsapp }) => one(
      `update users set name = coalesce($2, name), whatsapp = coalesce($3, whatsapp) where id = $1 returning ${USER_COLS}`,
      [id, name ?? null, whatsapp ?? null]),

    createSession: ({ userId, tokenHash, expiresAt, userAgent }) => pool.query(
      `insert into sessions (user_id, token_hash, expires_at, user_agent) values ($1, $2, $3, $4)`,
      [userId, tokenHash, expiresAt, userAgent ? String(userAgent).slice(0, 300) : null]),
    getSessionUser: (tokenHash) => one(
      `select u.id, u.email, u.name, u.whatsapp, u.google_sub, u.created_at from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()`, [tokenHash]),
    /**
     * Sliding session: push expiry back to now + ttl, at most once a day (only when < ttl - 1 day remains),
     * never for a revoked/expired session, and never past 180 days from sign-in. Returns true if extended.
     */
    async touchSession(tokenHash, ttlSec) {
      return !!(await one(
        `update sessions set expires_at = now() + make_interval(secs => $2)
         where token_hash = $1 and revoked_at is null and expires_at > now()
           and expires_at < now() + make_interval(secs => $2) - interval '1 day'
           and created_at > now() - interval '180 days'
         returning id`, [tokenHash, ttlSec]));
    },
    /** Active sessions ("devices") for a user, most recently active first. `current` marks the caller's own session. */
    async listSessions(userId, currentHash) {
      return (await pool.query(
        `select id, created_at, expires_at, user_agent, (token_hash = $2) as current from sessions
         where user_id = $1 and revoked_at is null and expires_at > now() order by expires_at desc, created_at desc`, [userId, currentHash ?? ''])).rows;
    },
    /** Keep at most `max` active sessions: the least recently active ones beyond that are signed out. Returns how many. */
    async enforceDeviceLimit(userId, max) {
      return (await pool.query(
        `update sessions set revoked_at = now() where id in (
           select id from sessions where user_id = $1 and revoked_at is null and expires_at > now()
           order by expires_at desc, created_at desc offset $2)`, [userId, max])).rowCount;
    },
    revokeAllSessions: async (userId) => (await pool.query(`update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [userId])).rowCount,
    revokeSessionById: async (userId, id) => (await pool.query(`update sessions set revoked_at = now() where user_id = $1 and id = $2 and revoked_at is null`, [userId, id])).rowCount,
    revokeSession: (tokenHash) => pool.query(`update sessions set revoked_at = now() where token_hash = $1 and revoked_at is null`, [tokenHash]),

    /** Does this user have an active (not revoked) entitlement for the course? */
    async hasEntitlement(userId, courseId) {
      return !!(await one(`select 1 as ok from entitlements where user_id = $1 and course_id = $2 and revoked_at is null`, [userId, courseId]));
    },

    /** 16-byte AES key for a lesson video version (Buffer) or null. */
    async getLessonKey(lessonId, version) {
      const r = await one(`select key from lesson_keys where lesson_id = $1 and version = $2`, [lessonId, version]);
      return r ? r.key : null;
    },

    // ---- admin ----
    findUserByEmail: (email) => one(`select ${USER_COLS} from users where email = $1`, [email]),
    async adminSummary() {
      return one(`select (select count(*)::int from waitlist_signups) as signups,
        (select count(*)::int from users) as users,
        (select count(*)::int from entitlements where revoked_at is null) as enrolled,
        (select count(*)::int from waitlist_signups where created_at > now() - interval '7 days') as signups_7d`);
    },
    async listSignups(limit = 500) {
      return (await pool.query(`select id, created_at, name, whatsapp, product, source from waitlist_signups order by created_at desc limit $1`, [limit])).rows;
    },
    /** Users, newest first, with the courses they're enrolled in. */
    async listUsers(limit = 500) {
      return (await pool.query(
        `select u.id, u.created_at, u.last_login_at, u.email, u.name, u.whatsapp, (u.google_sub is not null) as google,
           coalesce(array_agg(e.course_id order by e.course_id) filter (where e.id is not null), '{}') as courses
         from users u left join entitlements e on e.user_id = u.id and e.revoked_at is null
         group by u.id order by u.created_at desc limit $1`, [limit])).rows;
    },
    /** Manual grant. Idempotent: granting twice keeps one active row. */
    async grantEntitlement({ userId, courseId, grantedBy, note }) {
      return one(
        `insert into entitlements (user_id, course_id, source, granted_by, note) values ($1, $2, 'manual', $3, $4)
         on conflict (user_id, course_id) where revoked_at is null do nothing returning id`, [userId, courseId, grantedBy, note ?? null]);
    },
    /** Returns how many active grants were revoked (0 or 1). */
    async revokeEntitlement({ userId, courseId }) {
      return (await pool.query(`update entitlements set revoked_at = now() where user_id = $1 and course_id = $2 and revoked_at is null`, [userId, courseId])).rowCount;
    },

    /** Products this WhatsApp number joined the waitlist for (links old signups to the new account). */
    async waitlistProducts(whatsapp) {
      if (!whatsapp) return [];
      const r = await pool.query(`select product from waitlist_signups where whatsapp = $1`, [whatsapp]);
      return r.rows.map((x) => x.product);
    },
  };
}
