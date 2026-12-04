// Outside services used by sign-in. Each one reports `ready: false` when its env vars are missing,
// and the matching endpoint answers 503 "not available yet" instead of crashing the whole service.
import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { presignGet, presign, s3Request } from './s3.js';

/** Sends login codes through Resend (resend.com). Env: RESEND_API_KEY, MAIL_FROM (e.g. "Bhoothaddam <login@bhoothaddam.in>"). */
export function createMailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, fetchImpl = fetch } = {}) {
  return {
    ready: !!(apiKey && from),
    async sendLoginCode({ to, code }) {
      const text = `Your Bhoothaddam sign-in code is ${code}\n\nమీ భూతద్దం సైన్-ఇన్ కోడ్: ${code}\n\nIt works for 10 minutes. If you didn't ask for it, ignore this email.`;
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject: `${code} is your Bhoothaddam sign-in code`, text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`Resend HTTP ${r.status}`);
    },
  };
}

/** Verifies Google ID tokens (signature, expiry, audience). Env: GOOGLE_CLIENT_ID. */
export function createGoogleVerifier({ clientId = process.env.GOOGLE_CLIENT_ID } = {}) {
  const client = clientId ? new OAuth2Client() : null;
  return {
    ready: !!clientId,
    async verify(idToken) {
      const ticket = await client.verifyIdToken({ idToken, audience: clientId });
      return ticket.getPayload();
    },
  };
}

/**
 * Bunny Stream signed embeds (bunny.net → Stream → library → Security → enable "Embed view token authentication").
 * token = hex(SHA256(tokenKey + videoId + expires)), expires in UNIX seconds — per Bunny's embed-token docs.
 * Env: BUNNY_LIBRARY_ID, BUNNY_TOKEN_KEY (the library's "Token authentication key", NOT its API key).
 */
export function createBunnyEmbed({ libraryId = process.env.BUNNY_LIBRARY_ID, key = process.env.BUNNY_TOKEN_KEY, ttlSec = 2 * 3600, now = () => Date.now() } = {}) {
  return {
    ready: !!(libraryId && key),
    sign(videoId) {
      const expires = Math.floor(now() / 1000) + ttlSec;
      const token = crypto.createHash('sha256').update(`${key}${videoId}${expires}`).digest('hex');
      return { url: `https://player.mediadelivery.net/embed/${encodeURIComponent(libraryId)}/${encodeURIComponent(videoId)}?token=${token}&expires=${expires}`, expiresAt: expires * 1000 };
    },
  };
}

/**
 * Cloudflare R2 (private bucket) for encrypted lesson videos. The API never makes the bucket public:
 * players get presigned links that expire, and playlists are read here and rewritten.
 * Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET (a READ-only token is enough for the API).
 */
export function createR2Video({ accountId = process.env.R2_ACCOUNT_ID, accessKeyId = process.env.R2_ACCESS_KEY_ID, secretAccessKey = process.env.R2_SECRET_ACCESS_KEY, bucket = process.env.R2_BUCKET, ttlSec = 3 * 3600, fetchImpl = fetch } = {}) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const cache = new Map(); // playlist text cache: key -> { text, at }
  const creds = { host, bucket, accessKeyId, secretAccessKey };
  return {
    ready: !!(accountId && accessKeyId && secretAccessKey && bucket),
    ttlSec,
    presign: (key) => presignGet({ ...creds, key, expiresSec: ttlSec }),
    /** Browser upload link (admin attachments). Needs an R2 token WITH write access on the API. */
    presignPut: (key, expiresSec = 900) => presign({ ...creds, key, method: 'PUT', expiresSec }),
    async remove(key) { const r = await s3Request({ ...creds, method: 'DELETE', key, fetchImpl }); if (!r.ok && r.status !== 404) throw new Error(`R2 DELETE → HTTP ${r.status}`); },
    async exists(key) { const r = await s3Request({ ...creds, method: 'HEAD', key, fetchImpl }); return r.ok ? Number(r.headers.get('content-length')) || 0 : null; },
    async getText(key) {
      const hit = cache.get(key); if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.text;
      const r = await s3Request({ ...creds, method: 'GET', key, fetchImpl });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`R2 GET ${key} → HTTP ${r.status}`);
      const text = await r.text(); cache.set(key, { text, at: Date.now() }); return text;
    },
  };
}
