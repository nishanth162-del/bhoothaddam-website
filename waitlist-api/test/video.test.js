// Encrypted lesson video (ffmpeg AES-128 HLS in private R2): signing, playlist rewriting, and the access gate
// on every playlist + key request.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { accountsRouter, readCookie, COOKIE } from '../accounts/routes.js';
import { createRateLimiter } from '../lib.js';
import { presignGet } from '../accounts/s3.js';
import { loadCatalog, rewriteMaster, rewriteVariant } from '../accounts/lessons.js';
import { createMemoryStore } from './memory-store.js';

const SITE = 'https://bhoothaddam.in';
const silent = { info() {}, warn() {}, error() {} };
const KEY = crypto.randomBytes(16);
const MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720\nv0/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=500000\nv1\\index.m3u8\n';
const VARIANT = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key",IV=0x0\n#EXTINF:6.0,\nseg_0000.ts\n#EXT-X-KEY:METHOD=AES-128,URI="key",IV=0x1\n#EXTINF:6.0,\nseg_0001.ts\n../../evil.ts\n#EXT-X-ENDLIST\n';

test('presign matches the AWS SigV4 published test vector', () => {
  const u = presignGet({ host: 'examplebucket.s3.amazonaws.com', bucket: 'examplebucket', key: 'test.txt', virtualHost: true, accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', expiresSec: 86400, now: new Date('2013-05-24T00:00:00Z') });
  assert.equal(u.split('X-Amz-Signature=')[1], 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
});

test('playlist rewriting: variants + key point at the API, pieces become signed links, junk dropped', () => {
  const m = rewriteMaster(MASTER, { base: 'https://api.x', lessonId: 'm1-l1' });
  assert.match(m, /^https:\/\/api\.x\/api\/lessons\/m1-l1\/v0\/index\.m3u8$/m);
  assert.match(m, /^https:\/\/api\.x\/api\/lessons\/m1-l1\/v1\/index\.m3u8$/m, 'Windows backslash path handled');
  const v = rewriteVariant(VARIANT, { base: 'https://api.x', lessonId: 'm1-l1', prefix: 'lessons/m1-l1/v1', variant: 'v0', presign: (k) => `SIGNED:${k}` });
  assert.equal((v.match(/URI="https:\/\/api\.x\/api\/lessons\/m1-l1\/key"/g) || []).length, 2);
  assert.match(v, /^SIGNED:lessons\/m1-l1\/v1\/v0\/seg_0000\.ts$/m);
  assert.ok(!v.includes('evil'), 'path-traversal piece names are dropped');
});

async function setup() {
  const store = createMemoryStore({ lessonKeys: { 'm1-l1:1': KEY, 'm1-l2:2': KEY } });
  const sent = [];
  const files = { 'lessons/m1-l1/v1/master.m3u8': MASTER, 'lessons/m1-l1/v1/v0/index.m3u8': VARIANT, 'lessons/m1-l2/v2/master.m3u8': MASTER, 'lessons/m1-l2/v2/v0/index.m3u8': VARIANT };
  const deps = {
    store, log: silent, admins: new Set(['boss@bh.in']),
    mailer: { ready: true, async sendLoginCode(m) { sent.push(m); } }, google: { ready: false },
    limiters: { ip: createRateLimiter({ max: 1000 }), email: createRateLimiter({ max: 1000 }) },
    catalog: loadCatalog(new URL('./fixtures/courses.json', import.meta.url)), video: { ready: false },
    videos: { 'm1-l1': { hls: 'lessons/m1-l1/v1', v: 1 }, 'm1-l2': { hls: 'lessons/m1-l2/v2', v: 2 } },
    r2: { ready: true, ttlSec: 10800, presign: (k) => `https://r2.example/${k}?sig=1`, getText: async (k) => files[k] ?? null },
  };
  const app = express(); app.use('/api', express.json(), accountsRouter({ allowed: new Set([SITE]), log: silent, deps }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const jar = {};
  const call = async (who, method, path, body) => {
    const headers = { Origin: SITE, ...(jar[who] ? { Cookie: jar[who] } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) { const v = readCookie(set.split(';')[0], COOKIE); jar[who] = v ? `${COOKIE}=${v}` : ''; }
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, type: res.headers.get('content-type') || '', buf, text: buf.toString(), json: (() => { try { return JSON.parse(buf.toString()); } catch { return null; } })() };
  };
  const signIn = async (who, email) => { await call(who, 'POST', '/auth/email/start', { email }); await call(who, 'POST', '/auth/email/verify', { email, code: sent.at(-1).code }); };
  return { call, signIn, close: () => server.close() };
}

test('free preview (m1-l1): anyone gets master, variant, key', async (t) => {
  const s = await setup(); t.after(s.close);
  const st = await s.call('anon', 'POST', '/lessons/m1-l1/stream', {});
  assert.equal(st.json.status, 'ready'); assert.equal(st.json.kind, 'hls'); assert.match(st.json.url, /\/api\/lessons\/m1-l1\/master\.m3u8$/);
  const m = await s.call('anon', 'GET', '/lessons/m1-l1/master.m3u8');
  assert.equal(m.status, 200); assert.match(m.type, /mpegurl/); assert.match(m.text, /\/api\/lessons\/m1-l1\/v0\/index\.m3u8/);
  const v = await s.call('anon', 'GET', '/lessons/m1-l1/v0/index.m3u8');
  assert.equal(v.status, 200); assert.match(v.text, /r2\.example\/lessons\/m1-l1\/v1\/v0\/seg_0000\.ts\?sig=1/);
  const k = await s.call('anon', 'GET', '/lessons/m1-l1/key');
  assert.equal(k.status, 200); assert.ok(k.buf.equals(KEY)); assert.match(k.type, /octet-stream/);
});

test('paid lesson (m1-l2): playlists AND key refused until enrolled; revoked again on removal', async (t) => {
  const s = await setup(); t.after(s.close);
  for (const p of ['/lessons/m1-l2/master.m3u8', '/lessons/m1-l2/v0/index.m3u8', '/lessons/m1-l2/key']) assert.equal((await s.call('anon', 'GET', p)).status, 401, p);
  await s.signIn('ravi', 'ravi@x.com'); await s.signIn('boss', 'boss@bh.in');
  for (const p of ['/lessons/m1-l2/master.m3u8', '/lessons/m1-l2/v0/index.m3u8', '/lessons/m1-l2/key']) assert.equal((await s.call('ravi', 'GET', p)).status, 403, p);
  await s.call('boss', 'POST', '/admin/access', { email: 'ravi@x.com', courseId: 'c1' });
  const k = await s.call('ravi', 'GET', '/lessons/m1-l2/key'); assert.equal(k.status, 200); assert.ok(k.buf.equals(KEY), 'uses version 2 key');
  assert.equal((await s.call('ravi', 'GET', '/lessons/m1-l2/v0/index.m3u8')).status, 200);
  await s.call('boss', 'POST', '/admin/access', { email: 'ravi@x.com', courseId: 'c1', grant: false });
  assert.equal((await s.call('ravi', 'GET', '/lessons/m1-l2/key')).status, 403);
});

test('bad variant names and lessons without video are 404', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('anon', 'GET', '/lessons/m1-l1/..%2F..%2Fx/index.m3u8')).status, 404);
  assert.equal((await s.call('anon', 'GET', '/lessons/m1-l1/abc/index.m3u8')).status, 404);
  assert.equal((await s.call('anon', 'GET', '/lessons/m2-l1/key')).status, 404);
  assert.equal((await s.call('anon', 'POST', '/lessons/m2-l1/stream', {})).json.status, 'coming');
});
