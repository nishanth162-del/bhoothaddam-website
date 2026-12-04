import express from 'express';
import cors from 'cors';
import pg from 'pg';
import { handleSignup, handleListSignups } from './handler.js';
import { createRateLimiter } from './lib.js';
import { accountsRouter, createDeps, razorpayWebhook } from './accounts/routes.js';

const stamp = () => new Date().toISOString();
const log = { info: (m) => console.log(`${stamp()} INFO  ${m}`), warn: (m) => console.warn(`${stamp()} WARN  ${m}`), error: (m) => console.error(`${stamp()} ERROR ${m}`) };

// Fail loudly: never run without the database.
if (!process.env.DATABASE_URL) { log.error('DATABASE_URL is missing. Refusing to start.'); process.exit(1); }

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },   // Supabase requires SSL
  max: 5, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000,
});
pool.on('error', (e) => log.error(`idle database client error: ${e.message}`));

const limiter = createRateLimiter({ max: 5, windowMs: 60 * 60 * 1000 });
setInterval(() => limiter.prune(), 10 * 60 * 1000).unref();

const allowed = new Set(['https://bhoothaddam.in', 'https://www.bhoothaddam.in', 'https://bhoothaddam-website.onrender.com',
  ...(process.env.EXTRA_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)]);

const app = express();
app.set('trust proxy', 1); // Render sits behind one proxy: req.ip is the real client IP
app.disable('x-powered-by');
// Security headers on every API answer: HTTPS only, never framed, no MIME sniffing, no referrer leaks.
app.use((_req, res, next) => {
  res.set({ 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-site', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
  next();
});
// Accounts API (/api/*): its own CORS with credentials + CSRF guard, mounted before the waitlist CORS below.
const deps = createDeps({ pool, log });
// Razorpay webhook first: it needs the RAW body for the signature check (no JSON parser before it).
app.post('/api/webhooks/razorpay', ...razorpayWebhook(deps));
app.use('/api', express.json({ limit: '32kb' }), accountsRouter({ allowed, log, deps }));
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowed.has(origin)), methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type'], maxAge: 86400 }));
app.use(express.json({ limit: '32kb' }));

// Cheap health check (no database) — also used by the site to wake the free-tier service. ?deep=1 checks the database.
app.get('/health', (_req, res) => res.json({ ok: true })); // path the previous API used — keeps an existing Render health check working
app.get('/healthz', async (req, res) => {
  if (!req.query.deep) return res.json({ ok: true });
  try { await pool.query('select 1'); res.json({ ok: true, db: true }); } catch (e) { res.status(500).json({ ok: false, db: false }); }
});

app.post('/waitlist', async (req, res) => {
  const out = await handleSignup({ body: req.body, ip: req.ip }, { pool, limiter, log });
  res.status(out.status).json(out.json);
});

// Token-gated read of all signups (newest first) — for the Bhoothaddam team to check who joined. ?token=<WAITLIST_TOKEN>
app.get('/signups', async (req, res) => {
  const out = await handleListSignups({ token: req.get('x-waitlist-token') || req.query.token }, { pool, log }); // header preferred: query strings end up in logs
  res.status(out.status).json(out.json);
});

app.use((err, req, res, _next) => { // body-parser errors etc.
  if (err.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'request too large' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'invalid JSON' });
  log.error(`unhandled: ${err.stack || err.message}`); res.status(500).json({ ok: false, error: 'server error' });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => log.info(`waitlist-api listening on :${port}`));
