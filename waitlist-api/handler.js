import crypto from 'node:crypto';
// The whole signup flow as a framework-free function: easy to test, and server.js is just wiring.
import { validate, mask } from './lib.js';

/**
 * Order of operations (do not reorder):
 *  1. validate → 400          2. rate limit → 429
 *  3. INSERT into the database. ON CONFLICT (whatsapp) DO NOTHING makes the
 *     duplicate check atomic: no race between "check" and "insert". Failure → 500.
 *  4. duplicate → { ok:true, duplicate:true }, nothing inserted.
 */
export async function handleSignup({ body, ip }, { pool, limiter, log }) {
  const v = validate(body);
  if (v.error) return { status: 400, json: { ok: false, error: v.error } };
  const { name, whatsapp, product } = v.value;

  if (!limiter.hit(ip)) { log.warn(`rate limited ip=${ip}`); return { status: 429, json: { ok: false, error: 'Too many signups from this connection. Please try again later.' } }; }

  let row;
  try {
    const r = await pool.query(
      `insert into waitlist_signups (name, whatsapp, product) values ($1, $2, $3)
       on conflict (whatsapp) do nothing returning id, created_at, name, whatsapp, product`, [name, whatsapp, product]);
    row = r.rows[0];
  } catch (e) {
    log.error(`DATABASE INSERT FAILED product=${product} number=${mask(whatsapp)}: ${e.message}`);
    return { status: 500, json: { ok: false, error: 'Could not save your signup. Please try again.' } };
  }
  if (!row) { log.info(`duplicate ignored number=${mask(whatsapp)}`); return { status: 200, json: { ok: true, duplicate: true } }; }
  log.info(`signup id=${row.id} product=${product} number=${mask(whatsapp)}`);
  return { status: 200, json: { ok: true } };
}

/**
 * Token-gated read of all signups, newest first — so the Bhoothaddam team can check who has
 * joined without Supabase dashboard access. The token is the WAITLIST_TOKEN
 * env var (same one the old sync used). Read-only: no write, no delete.
 */
export async function handleListSignups({ token }, { pool, log }) {
  const expected = process.env.WAITLIST_TOKEN;
  const a = Buffer.from(String(token || '')); const b = Buffer.from(String(expected || ''));
  if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { status: 401, json: { ok: false, error: 'unauthorized' } };
  try {
    const r = await pool.query(`select id, created_at, name, whatsapp, product from waitlist_signups order by created_at desc limit 500`);
    return { status: 200, json: { ok: true, count: r.rows.length, signups: r.rows } };
  } catch (e) {
    log.error(`DATABASE LIST FAILED: ${e.message}`);
    return { status: 500, json: { ok: false, error: 'Could not load signups.' } };
  }
}
