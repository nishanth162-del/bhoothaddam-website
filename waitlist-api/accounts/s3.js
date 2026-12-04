// Minimal AWS Signature V4 for Cloudflare R2's S3 API — no SDK dependency.
// Used by the API (presigned GET links for video pieces, reading playlists) and by scripts/encode-lesson.mjs (uploads).
import crypto from 'node:crypto';

const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
const sha256hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** RFC 3986 encoding as S3 expects. Slashes stay in object keys. */
const enc = (s, keepSlash = false) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(keepSlash ? /%2F/g : /$^/, '/');
const amzDate = (d) => d.toISOString().replace(/[:-]|\.\d{3}/g, ''); // 20130524T000000Z

function signingKey(secret, date, region, service) {
  return hmac(hmac(hmac(hmac('AWS4' + secret, date), region), service), 'aws4_request');
}

/**
 * Presigned GET URL (query-string auth). `host` like "<account>.r2.cloudflarestorage.com" (or s3.amazonaws.com for the AWS test vector).
 * Path-style: /<bucket>/<key>, unless `virtualHost` (bucket already in host).
 */
/** Presigned URL for any method (GET to download, PUT to upload straight from a browser). */
export function presign({ method = 'GET', ...o }) { return presignGet({ ...o, method }); }

export function presignGet({ host, bucket, key, accessKeyId, secretAccessKey, region = 'auto', expiresSec = 3600, now = new Date(), virtualHost = false, method = 'GET' }) {
  const t = amzDate(now); const date = t.slice(0, 8);
  const scope = `${date}/${region}/s3/aws4_request`;
  const path = virtualHost ? `/${enc(key, true)}` : `/${enc(bucket)}/${enc(key, true)}`;
  const q = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${accessKeyId}/${scope}`, 'X-Amz-Date': t,
    'X-Amz-Expires': String(expiresSec), 'X-Amz-SignedHeaders': 'host',
  };
  const qs = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join('&');
  const canonical = [method, path, qs, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha256hex(canonical)].join('\n');
  const sig = crypto.createHmac('sha256', signingKey(secretAccessKey, date, region, 's3')).update(toSign).digest('hex');
  return `https://${host}${path}?${qs}&X-Amz-Signature=${sig}`;
}

/** Signed request with Authorization header (GET to read a playlist, PUT to upload). Returns fetch Response. */
export async function s3Request({ method, host, bucket, key, body, contentType, accessKeyId, secretAccessKey, region = 'auto', fetchImpl = fetch }) {
  const now = new Date(); const t = amzDate(now); const date = t.slice(0, 8);
  const scope = `${date}/${region}/s3/aws4_request`;
  const path = `/${enc(bucket)}/${enc(key, true)}`;
  const payloadHash = body ? sha256hex(body) : sha256hex('');
  const headers = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': t, ...(contentType ? { 'content-type': contentType } : {}) };
  const names = Object.keys(headers).sort();
  const canonical = [method, path, '', names.map((n) => `${n}:${headers[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha256hex(canonical)].join('\n');
  const sig = crypto.createHmac('sha256', signingKey(secretAccessKey, date, region, 's3')).update(toSign).digest('hex');
  const auth = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}`;
  const { host: _h, ...send } = headers;
  return fetchImpl(`https://${host}${path}`, { method, headers: { ...send, Authorization: auth }, body, signal: AbortSignal.timeout(60000) });
}
