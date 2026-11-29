// Express wiring for /api/* (accounts). Kept apart from /waitlist so the waitlist behaves exactly as before.
import express from 'express';
import cors from 'cors';
import { createStore } from './store.js';
import { createMailer, createGoogleVerifier, createBunnyEmbed } from './providers.js';
import { parseAdmins, handleAdminSummary, handleAdminSignups, handleAdminUsers, handleAdminAccess } from './admin.js';
import { loadCatalog, loadVideos, handleLessonStream } from './lessons.js';
import { createRateLimiter } from '../lib.js';
import { SESSION_TTL_MS, handleEmailStart, handleEmailVerify, handleGoogle, handleMe, handleUpdateMe, handleSignOut, handleEnrollment } from './handlers.js';

export const COOKIE = 'bh_session';

/** Reads one cookie without a cookie-parser dependency. */
export function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    if (part.slice(0, i).trim() === name) { try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; } }
  }
  return null;
}

/**
 * Cookie attributes. HttpOnly (page scripts can't read it), Secure, 30 days.
 * SameSite: "None" while the API lives on onrender.com (a different site from bhoothaddam.in);
 * set COOKIE_SAMESITE=Lax once the API is on api.bhoothaddam.in (then Safari keeps the login too).
 */
export function sessionCookie(session, sameSite = process.env.COOKIE_SAMESITE || 'None') {
  const base = `${COOKIE}=${session.clear ? '' : encodeURIComponent(session.token)}; Path=/; HttpOnly; Secure; SameSite=${sameSite}`;
  return session.clear ? `${base}; Max-Age=0` : `${base}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

export function accountsRouter({ pool, allowed, log, deps: override }) {
  const deps = override ?? {
    store: createStore(pool), mailer: createMailer(), google: createGoogleVerifier(), log,
    admins: parseAdmins(), video: createBunnyEmbed(), catalog: loadCatalog(), videos: loadVideos(),
    limiters: { ip: createRateLimiter({ max: 20, windowMs: 15 * 60 * 1000 }), email: createRateLimiter({ max: 5, windowMs: 60 * 60 * 1000 }) },
  };
  if (!override) {
    setInterval(() => { deps.limiters.ip.prune(); deps.limiters.email.prune(); }, 10 * 60 * 1000).unref();
    log.info(`accounts: email sign-in ${deps.mailer.ready ? 'ON' : 'OFF (no RESEND_API_KEY/MAIL_FROM)'}, Google sign-in ${deps.google.ready ? 'ON' : 'OFF (no GOOGLE_CLIENT_ID)'}, admins ${deps.admins.size}, lesson video ${deps.video.ready ? 'ON' : 'OFF (no BUNNY_LIBRARY_ID/BUNNY_TOKEN_KEY)'} (${Object.keys(deps.videos).length} mapped)`);
  }

  const r = express.Router();
  r.use(cors({ origin: (o, cb) => cb(null, !!o && allowed.has(o)), credentials: true, methods: ['GET', 'POST', 'PATCH', 'OPTIONS'], allowedHeaders: ['Content-Type'], maxAge: 86400 }));
  r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // CSRF guard: anything that changes state must come from our own site, as JSON.
  r.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'OPTIONS') return next();
    if (!allowed.has(req.get('origin') || '')) return res.status(403).json({ ok: false, error: 'forbidden origin' });
    if (!req.is('application/json')) return res.status(415).json({ ok: false, error: 'send JSON' });
    next();
  });

  const send = (res, out) => { if (out.session) res.set('Set-Cookie', sessionCookie(out.session)); res.status(out.status).json(out.json); };
  const ctx = (req) => ({ body: req.body, ip: req.ip, userAgent: req.get('user-agent'), token: readCookie(req.headers.cookie, COOKIE) });

  r.post('/auth/email/start', async (req, res) => send(res, await handleEmailStart(ctx(req), deps)));
  r.post('/auth/email/verify', async (req, res) => send(res, await handleEmailVerify(ctx(req), deps)));
  r.post('/auth/google', async (req, res) => send(res, await handleGoogle(ctx(req), deps)));
  r.post('/auth/signout', async (req, res) => send(res, await handleSignOut(ctx(req), deps)));
  r.get('/me', async (req, res) => send(res, await handleMe(ctx(req), deps)));
  r.patch('/me', async (req, res) => send(res, await handleUpdateMe(ctx(req), deps)));
  r.get('/enrollment/:courseId', async (req, res) => send(res, await handleEnrollment({ ...ctx(req), courseId: req.params.courseId }, deps)));
  r.post('/lessons/:id/stream', async (req, res) => send(res, await handleLessonStream({ ...ctx(req), lessonId: req.params.id }, deps)));
  r.get('/admin/summary', async (req, res) => send(res, await handleAdminSummary(ctx(req), deps)));
  r.get('/admin/signups', async (req, res) => send(res, await handleAdminSignups(ctx(req), deps)));
  r.get('/admin/users', async (req, res) => send(res, await handleAdminUsers(ctx(req), deps)));
  r.post('/admin/access', async (req, res) => send(res, await handleAdminAccess(ctx(req), deps)));
  return r;
}
