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
    revokeSession: (tokenHash) => pool.query(`update sessions set revoked_at = now() where token_hash = $1 and revoked_at is null`, [tokenHash]),

    /** Products this WhatsApp number joined the waitlist for (links old signups to the new account). */
    async waitlistProducts(whatsapp) {
      if (!whatsapp) return [];
      const r = await pool.query(`select product from waitlist_signups where whatsapp = $1`, [whatsapp]);
      return r.rows.map((x) => x.product);
    },
  };
}
