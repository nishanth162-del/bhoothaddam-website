// Express wiring for /api/* (accounts). Kept apart from /waitlist so the waitlist behaves exactly as before.
import express from 'express';
import cors from 'cors';
import { createStore } from './store.js';
import { createMailer, createGoogleVerifier, createBunnyEmbed, createR2Video } from './providers.js';
import { parseAdmins, handleAdminSummary, handleAdminSignups, handleAdminUsers, handleAdminAccess, handleAdminOrders } from './admin.js';
import { loadCatalog, loadVideos, handleLessonStream, handleMaster, handleVariant, handleKey } from './lessons.js';
import { createRateLimiter } from '../lib.js';
import { createPayStore } from '../payments/store.js';
import { createContentStore } from '../content/store.js';
import { createStatsProvider, handleStats } from '../social/stats.js';
import { handleGetProgress, handleSaveProgress, handleResources, handleAdminContent, handleAdminSetContent, handleCourseDownloads, handleAdminUploadUrl, handleAdminRecordResource, handleAdminListResources, handleAdminDeleteResource, handlePublished } from '../content/handlers.js';
import { createRazorpay } from '../payments/razorpay.js';
import { loadPricing } from '../payments/pricing.js';
import { handleCreateOrder, handleCancelOrder, handleWebhook, handleRestore, handleVerifyPayment } from '../payments/handlers.js';
import { SESSION_TTL_MS, handleEmailStart, handleEmailVerify, handleGoogle, handleMe, handleUpdateMe, handleSignOut, handleSignOutAll, handleListSessions, handleRevokeSession, handleEnrollment } from './handlers.js';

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
 * SameSite comes from COOKIE_SAMESITE (live: Lax). api.bhoothaddam.in and bhoothaddam.in are the SAME site
 * (same registrable domain), so Lax cookies ARE sent on the site's fetch() calls; "None" was only needed while
 * the API lived on onrender.com.
 */
export function sessionCookie(session, sameSite = process.env.COOKIE_SAMESITE || 'None') {
  const base = `${COOKIE}=${session.clear ? '' : encodeURIComponent(session.token)}; Path=/; HttpOnly; Secure; SameSite=${sameSite}`;
  return session.clear ? `${base}; Max-Age=0` : `${base}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

/** Real dependencies for production. Tests pass their own in-memory ones. */
export function createDeps({ pool, log }) {
  const deps = {
    store: createStore(pool), pay: createPayStore(pool), content: createContentStore(pool), stats: createStatsProvider({ log }), razorpay: createRazorpay(), pricing: loadPricing(),
    paymentsOpen: /^(1|true|yes|on)$/i.test(process.env.PAYMENTS_OPEN || ''), // server-side go-live switch (default OFF)
    // Google-only (owner, 5 Dec): the email-code sign-in stays OFF on the server unless EMAIL_SIGNIN=1, even if a mail key exists.
    mailer: /^(1|true|yes|on)$/i.test(process.env.EMAIL_SIGNIN || '') ? createMailer() : { ready: false }, google: createGoogleVerifier(), log,
    admins: parseAdmins(), video: createBunnyEmbed(), r2: createR2Video({ ttlSec: 3600 }), catalog: loadCatalog(), videos: loadVideos(),
    limiters: {
      ip: createRateLimiter({ max: 20, windowMs: 15 * 60 * 1000 }),       // per IP: sign-in, orders, restore
      email: createRateLimiter({ max: 5, windowMs: 60 * 60 * 1000 }),     // per email: login codes
      restore: createRateLimiter({ max: 5, windowMs: 60 * 60 * 1000 }),   // per payment reference
      webhook: createRateLimiter({ max: 600, windowMs: 60 * 1000 }),      // generous: Razorpay retries
      progress: createRateLimiter({ max: 400, windowMs: 15 * 60 * 1000 }), // player saves every ~15 s
    },
  };
  setInterval(() => Object.values(deps.limiters).forEach((l) => l.prune()), 10 * 60 * 1000).unref();
  // Check the Razorpay keys at startup and every 30 min: wrong/revoked keys → Pay buttons hidden (never a broken button).
  const checkRzp = () => deps.razorpay.ready && deps.razorpay.checkKeys?.().then((ok) => { if (ok === false) log.error('Razorpay keys rejected (401): payments hidden until RAZORPAY_KEY_ID/SECRET are fixed'); });
  checkRzp(); setInterval(checkRzp, 30 * 60 * 1000).unref();
  log.info(`accounts: email sign-in ${deps.mailer.ready ? 'ON' : 'OFF (needs EMAIL_SIGNIN=1 + RESEND_API_KEY/MAIL_FROM)'}, Google sign-in ${deps.google.ready ? 'ON' : 'OFF (no GOOGLE_CLIENT_ID)'}, admins ${deps.admins.size}, lesson video R2 ${deps.r2.ready ? 'ON' : 'OFF (no R2_* env)'}${deps.video.ready ? ' + Bunny ON' : ''} (${Object.keys(deps.videos).length} mapped), stats ${Object.entries(deps.stats.configured).filter(([,v])=>v).map(([k])=>k).join('+') || 'OFF'}, payments ${deps.razorpay.ready ? `keys ${deps.razorpay.mode}, orders ${deps.paymentsOpen ? 'OPEN' : 'CLOSED (PAYMENTS_OPEN off)'}${deps.razorpay.webhookReady ? '' : ', webhook OFF (no RAZORPAY_WEBHOOK_SECRET)'}` : 'OFF (no RAZORPAY_KEY_ID/SECRET)'}`);
  return deps;
}

/**
 * POST /api/webhooks/razorpay. Mount BEFORE any JSON body parser: the signature is checked on the raw bytes.
 * Not behind the CSRF origin check (Razorpay's servers send no Origin) — the HMAC signature is the guard.
 */
export function razorpayWebhook(deps) {
  return [express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    const out = await handleWebhook({ raw: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), signature: req.get('x-razorpay-signature'), ip: req.ip }, deps);
    res.set('Cache-Control', 'no-store').status(out.status).json(out.json);
  }];
}

export function accountsRouter({ pool, allowed, log, deps: given }) {
  const deps = given ?? createDeps({ pool, log });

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

  const send = (res, out) => {
    if (out.session) res.set('Set-Cookie', sessionCookie(out.session));
    if (out.raw !== undefined) return res.status(out.status).type(out.type).send(out.raw); // playlists / key bytes
    res.status(out.status).json(out.json);
  };
  const ctx = (req) => ({ body: req.body, ip: req.ip, userAgent: req.get('user-agent'), token: readCookie(req.headers.cookie, COOKIE), base: `${req.protocol}://${req.get('host')}` });

  r.post('/auth/email/start', async (req, res) => send(res, await handleEmailStart(ctx(req), deps)));
  r.post('/auth/email/verify', async (req, res) => send(res, await handleEmailVerify(ctx(req), deps)));
  r.post('/auth/google', async (req, res) => send(res, await handleGoogle(ctx(req), deps)));
  r.post('/auth/signout', async (req, res) => send(res, await handleSignOut(ctx(req), deps)));
  r.post('/auth/signout-all', async (req, res) => send(res, await handleSignOutAll(ctx(req), deps)));
  r.get('/sessions', async (req, res) => send(res, await handleListSessions(ctx(req), deps)));
  r.post('/sessions/:id/revoke', async (req, res) => send(res, await handleRevokeSession({ ...ctx(req), sessionId: req.params.id }, deps)));
  r.get('/me', async (req, res) => send(res, await handleMe(ctx(req), deps)));
  // Live follower counts (public, cached 1 h). Browsers may cache it for 10 min.
  r.get('/stats', async (req, res) => { const out = deps.stats ? await handleStats(ctx(req), deps) : { status: 200, json: { ok: true, updatedAt: {} } }; res.set('Cache-Control', 'public, max-age=600'); res.status(out.status).json(out.json); });
  // What the site may show. No secrets: just which features are switched on server-side.
  r.get('/config', (_req, res) => res.json({ ok: true, paymentsOpen: !!(deps.paymentsOpen && deps.razorpay?.ready && deps.razorpay?.authOk !== false), emailSignIn: !!deps.mailer?.ready, googleSignIn: !!deps.google?.ready }));
  r.patch('/me', async (req, res) => send(res, await handleUpdateMe(ctx(req), deps)));
  r.get('/enrollment/:courseId', async (req, res) => send(res, await handleEnrollment({ ...ctx(req), courseId: req.params.courseId }, deps)));
  r.post('/lessons/:id/stream', async (req, res) => send(res, await handleLessonStream({ ...ctx(req), lessonId: req.params.id }, deps)));
  r.get('/lessons/:id/master.m3u8', async (req, res) => send(res, await handleMaster({ ...ctx(req), lessonId: req.params.id }, deps)));
  r.get('/lessons/:id/:variant/index.m3u8', async (req, res) => send(res, await handleVariant({ ...ctx(req), lessonId: req.params.id, variant: req.params.variant }, deps)));
  r.get('/lessons/:id/key', async (req, res) => send(res, await handleKey({ ...ctx(req), lessonId: req.params.id }, deps)));
  r.post('/orders', async (req, res) => send(res, await handleCreateOrder(ctx(req), deps)));
  r.post('/create-order', async (req, res) => send(res, await handleCreateOrder(ctx(req), deps))); // same handler, Razorpay-guide name
  r.post('/verify-payment', async (req, res) => send(res, await handleVerifyPayment(ctx(req), deps)));
  r.post('/orders/:id/cancel', async (req, res) => send(res, await handleCancelOrder({ ...ctx(req), orderId: req.params.id }, deps)));
  r.post('/restore-access', async (req, res) => send(res, await handleRestore(ctx(req), deps)));
  r.get('/progress', async (req, res) => send(res, await handleGetProgress({ ...ctx(req), courseId: String(req.query.course || 'c1') }, deps)));
  r.post('/progress', async (req, res) => send(res, await handleSaveProgress(ctx(req), deps)));
  r.get('/lessons/:id/resources', async (req, res) => send(res, await handleResources({ ...ctx(req), lessonId: req.params.id }, deps)));
  r.get('/courses/:courseId/published', async (req, res) => send(res, await handlePublished({ ...ctx(req), courseId: req.params.courseId }, deps)));
  r.get('/courses/:courseId/downloads', async (req, res) => send(res, await handleCourseDownloads({ ...ctx(req), courseId: req.params.courseId }, deps)));
  r.post('/admin/resources/upload-url', async (req, res) => send(res, await handleAdminUploadUrl(ctx(req), deps)));
  r.post('/admin/resources', async (req, res) => send(res, await handleAdminRecordResource(ctx(req), deps)));
  r.get('/admin/resources', async (req, res) => send(res, await handleAdminListResources(ctx(req), deps)));
  r.post('/admin/resources/:id/delete', async (req, res) => send(res, await handleAdminDeleteResource({ ...ctx(req), id: req.params.id }, deps)));
  r.get('/admin/content', async (req, res) => send(res, await handleAdminContent(ctx(req), deps)));
  r.post('/admin/content/:lessonId', async (req, res) => send(res, await handleAdminSetContent({ ...ctx(req), lessonId: req.params.lessonId }, deps)));
  r.get('/admin/summary', async (req, res) => send(res, await handleAdminSummary(ctx(req), deps)));
  r.get('/admin/signups', async (req, res) => send(res, await handleAdminSignups(ctx(req), deps)));
  r.get('/admin/users', async (req, res) => send(res, await handleAdminUsers(ctx(req), deps)));
  r.get('/admin/orders', async (req, res) => send(res, await handleAdminOrders(ctx(req), deps)));
  r.post('/admin/access', async (req, res) => send(res, await handleAdminAccess(ctx(req), deps)));
  return r;
}
