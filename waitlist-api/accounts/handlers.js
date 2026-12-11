// Accounts: email-code sign-in, Google sign-in, "who am I", profile, sign-out, enrollment state.
// Framework-free like ../handler.js: each function returns { status, json, session? } and server.js
// turns `session` into a Set-Cookie header. `session: { token }` = sign in, `session: { clear: true }` = sign out.
import crypto from 'node:crypto';

export const CODE_TTL_MS = 10 * 60 * 1000;          // a login code works for 10 minutes
export const MAX_CODE_ATTEMPTS = 5;                  // then the code is burned and they ask for a new one
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000; // signed in for 30 days (sliding)
export const MAX_DEVICES = 4;                        // more than this -> the least recently used device is signed out

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const hashToken = (token) => sha256(token);
const hashCode = (code, salt) => sha256(`${salt}:${code}`);
const sameHex = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

export const normEmail = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
export const validEmail = (e) => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const cleanName = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '');
const normWhatsapp = (v) => (typeof v === 'string' ? v.replace(/[\s-]/g, '') : '');
/** Logs never carry an email: a short one-way tag is enough to match lines for the same person. */
const maskEmail = (e) => `email#${crypto.createHash('sha256').update(String(e)).digest('hex').slice(0, 8)}`;

/** What the browser is allowed to see about a user. */
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name ?? '', whatsapp: u.whatsapp ?? '', google: !!u.google_sub });
const bad = (error, status = 400) => ({ status, json: { ok: false, error } });

async function startSession(store, user, userAgent) {
  const token = crypto.randomBytes(32).toString('base64url');
  await store.createSession({ userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_TTL_MS), userAgent });
  if (store.enforceDeviceLimit) await store.enforceDeviceLimit(user.id, MAX_DEVICES); // newest stays; oldest beyond the limit is signed out
  return token;
}

/**
 * Step 1 of email sign-in: send a 6-digit code.
 * Always answers the same way for valid emails (never reveals whether an account exists).
 */
export async function handleEmailStart({ body, ip }, { store, mailer, limiters, log }) {
  const email = normEmail(body?.email);
  if (!validEmail(email)) return bad('Enter a valid email address.');
  if (!limiters.ip.hit(`start:${ip}`) || !limiters.email.hit(`start:${email}`))
    return bad('Too many codes requested. Please wait a bit and try again.', 429);
  if (!mailer.ready) { log.error('email sign-in requested but no mailer is configured (RESEND_API_KEY / MAIL_FROM)'); return bad('Email sign-in is not available yet.', 503); }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const salt = crypto.randomBytes(16).toString('hex');
  try {
    await store.createLoginCode({ email, codeHash: hashCode(code, salt), salt, expiresAt: new Date(Date.now() + CODE_TTL_MS) });
    await mailer.sendLoginCode({ to: email, code });
  } catch (e) {
    log.error(`LOGIN CODE FAILED ${maskEmail(email)}: ${e.message}`);
    return bad('Could not send the code. Please try again.', 500);
  }
  log.info(`login code sent ${maskEmail(email)}`);
  return { status: 200, json: { ok: true } };
}

/** Step 2 of email sign-in: check the code, create/find the user, start a session. */
export async function handleEmailVerify({ body, ip, userAgent }, deps) {
  const { store, limiters, log } = deps;
  const email = normEmail(body?.email);
  const code = typeof body?.code === 'string' ? body.code.replace(/\s/g, '') : '';
  if (!validEmail(email) || !/^\d{6}$/.test(code)) return bad('Enter the 6-digit code from the email.');
  if (!limiters.ip.hit(`verify:${ip}`) || (limiters.verify && !limiters.verify.hit(`verify:${email}`))) return bad('Too many tries. Please wait a bit and try again.', 429);
  const name = cleanName(body?.name).slice(0, 100) || null;

  try {
    const row = await store.getActiveCode(email);
    if (!row || row.attempts >= MAX_CODE_ATTEMPTS) return bad('That code has expired. Ask for a new one.', 401);
    // Reserve the try BEFORE comparing (one atomic UPDATE … WHERE attempts < max), so many guesses sent at the same
    // moment can't all read attempts=0 and each get a free try.
    const slot = await store.bumpAttempt(row.id, MAX_CODE_ATTEMPTS);
    if (!slot) return bad('Too many wrong tries. Ask for a new code.', 401);
    if (!sameHex(hashCode(code, row.salt), row.code_hash)) {
      return bad(slot.attempts >= MAX_CODE_ATTEMPTS ? 'Too many wrong tries. Ask for a new code.' : 'That code is not right. Check the email and try again.', 401);
    }
    if (!(await store.useCode(row.id))) return bad('That code was already used. Ask for a new one.', 401);
    const user = await store.upsertUserByEmail({ email, name });
    const token = await startSession(store, user, userAgent);
    log.info(`signed in (email) user=${user.id}`);
    return { status: 200, json: { ok: true, user: { ...publicUser(user), admin: !!deps.admins?.has(user.email) } }, session: { token } };
  } catch (e) {
    log.error(`EMAIL VERIFY FAILED ${maskEmail(email)}: ${e.message}`);
    return bad('Could not sign you in. Please try again.', 500);
  }
}

/** Google sign-in: the browser sends Google's ID token; we verify it with Google's keys, never trust it as-is. */
export async function handleGoogle({ body, ip, userAgent }, deps) {
  const { store, google, limiters, log } = deps;
  if (!google.ready) return bad('Google sign-in is not available yet.', 503);
  const credential = typeof body?.credential === 'string' ? body.credential : '';
  if (!credential || credential.length > 4096) return bad('Missing Google sign-in token.');
  if (!limiters.ip.hit(`google:${ip}`)) return bad('Too many tries. Please wait a bit and try again.', 429);

  let p;
  try { p = await google.verify(credential); } catch (e) { log.warn(`google token rejected: ${e.message}`); return bad('Google sign-in failed. Please try again.', 401); }
  const email = normEmail(p?.email);
  if (!p?.sub || !validEmail(email) || p.email_verified !== true) return bad('Your Google account email is not verified.', 401);
  try {
    const user = await store.upsertUserByGoogle({ sub: String(p.sub), email, name: cleanName(p.name).slice(0, 100) || null });
    const token = await startSession(store, user, userAgent);
    log.info(`signed in (google) user=${user.id}`);
    return { status: 200, json: { ok: true, user: { ...publicUser(user), admin: !!deps.admins?.has(user.email) } }, session: { token } };
  } catch (e) {
    log.error(`GOOGLE SIGN-IN FAILED ${maskEmail(email)}: ${e.message}`);
    return bad('Could not sign you in. Please try again.', 500);
  }
}

/** Resolves the session cookie to a user (or null). Used by every signed-in endpoint. */
export async function currentUser(token, { store }) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  return store.getSessionUser(hashToken(token));
}

export async function handleMe({ token }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    // Sliding session: an active person stays signed in. The cookie is re-issued with a fresh 30 days when the DB row is extended.
    const extended = deps.store.touchSession ? await deps.store.touchSession(hashToken(token), Math.floor(SESSION_TTL_MS / 1000)) : false;
    return { status: 200, json: { ok: true, user: { ...publicUser(user), admin: !!deps.admins?.has(user.email) } }, ...(extended ? { session: { token } } : {}) };
  } catch (e) { deps.log.error(`ME FAILED: ${e.message}`); return bad('server error', 500); }
}

/** Update name and/or WhatsApp. Adding the WhatsApp number links any earlier waitlist signup to the account. */
export async function handleUpdateMe({ token, body, ip }, deps) {
  const name = body?.name === undefined ? undefined : cleanName(body.name);
  const whatsapp = body?.whatsapp === undefined ? undefined : normWhatsapp(body.whatsapp);
  if (name !== undefined && (name.length < 2 || name.length > 100)) return bad('Name must be 2–100 characters.');
  if (whatsapp !== undefined && !/^\+?\d{10,15}$/.test(whatsapp)) return bad('Enter a valid WhatsApp number.');
  if (name === undefined && whatsapp === undefined) return bad('Nothing to update.');
  // Each WhatsApp change reveals (via enrollment state) whether that number joined the waitlist, so cap how often.
  if (deps.limiters?.profile && !deps.limiters.profile.hit(`me:${ip}`)) return bad('Too many changes. Please wait a bit and try again.', 429);
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    const u = await deps.store.updateUser(user.id, { name, whatsapp });
    return { status: 200, json: { ok: true, user: { ...publicUser(u), admin: !!deps.admins?.has(u.email) } } };
  } catch (e) { deps.log.error(`UPDATE ME FAILED: ${e.message}`); return bad('Could not save. Please try again.', 500); }
}

/** Short, non-identifying device label from the user agent: "Chrome on Android". */
export function deviceLabel(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'device';
  return `${b} on ${os}`;
}

/** GET /api/sessions - the signed-in person's devices (no tokens, just a label and dates). */
export async function handleListSessions({ token }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    const rows = await deps.store.listSessions(user.id, hashToken(token));
    return { status: 200, json: { ok: true, max: MAX_DEVICES, sessions: rows.map((r) => ({ id: r.id, device: deviceLabel(r.user_agent || ''), signedInAt: r.created_at, current: !!r.current })) } };
  } catch (e) { deps.log.error(`SESSIONS FAILED: ${e.message}`); return bad('server error', 500); }
}

/** POST /api/sessions/:id/revoke - sign out one of your own devices. */
export async function handleRevokeSession({ token, sessionId }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    if (!/^[0-9a-f-]{36}$/i.test(sessionId || '')) return bad('bad id');
    await deps.store.revokeSessionById(user.id, sessionId);
    return { status: 200, json: { ok: true } };
  } catch (e) { deps.log.error(`REVOKE FAILED: ${e.message}`); return bad('server error', 500); }
}

/** POST /api/auth/signout-all - end every session of this account (this device included). */
export async function handleSignOutAll({ token }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (user) { const n = await deps.store.revokeAllSessions(user.id); deps.log.info(`signed out everywhere user=${user.id} (${n})`); }
  } catch (e) { deps.log.error(`SIGN OUT ALL FAILED: ${e.message}`); }
  return { status: 200, json: { ok: true }, session: { clear: true } };
}

export async function handleSignOut({ token }, { store, log }) {
  try { if (token) await store.revokeSession(hashToken(token)); } catch (e) { log.error(`SIGN OUT FAILED: ${e.message}`); }
  return { status: 200, json: { ok: true }, session: { clear: true } }; // always clear the cookie, even if the DB call failed
}

/** Which waitlist products unlock (as "waitlisted") which state key. Matches stateKeyFor() in src/core/courses.ts. */
export const WAITLIST_KEYS = { c1: ['course', 'bundle'], 'one-on-one': ['one-on-one', 'bundle'] };

/**
 * GET /api/enrollment/:courseId — the server-owned state (ENROLLMENT-CONTRACT.md §2):
 *   active entitlement → enrolled · unpaid order < 30 min old → payment_pending · failed order < 24 h → payment_failed
 *   · on the waitlist → waitlisted · else not_enrolled. The browser polls this after checkout; it never decides.
 */
export async function handleEnrollment({ token, courseId }, deps) {
  if (!Object.prototype.hasOwnProperty.call(WAITLIST_KEYS, courseId)) return bad('unknown course', 404);
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    if (await deps.store.hasEntitlement(user.id, courseId)) return { status: 200, json: { ok: true, state: 'enrolled' } };
    const o = deps.pay ? await deps.pay.latestOrderFor(user.id, courseId) : null;
    if (o && (o.status === 'created' || o.status === 'creating') && o.fresh) return { status: 200, json: { ok: true, state: 'payment_pending' } };
    if (o && o.status === 'failed' && o.recent) return { status: 200, json: { ok: true, state: 'payment_failed' } };
    const products = await deps.store.waitlistProducts(user.whatsapp);
    const state = products.some((p) => WAITLIST_KEYS[courseId].includes(p)) ? 'waitlisted' : 'not_enrolled';
    return { status: 200, json: { ok: true, state } };
  } catch (e) { deps.log.error(`ENROLLMENT FAILED: ${e.message}`); return bad('server error', 500); }
}
