// Phase 2: admin page API, manual course access, enrollment from entitlements, lesson streaming gate, Bunny signing.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { accountsRouter, readCookie, COOKIE } from '../accounts/routes.js';
import { createRateLimiter } from '../lib.js';
import { createBunnyEmbed } from '../accounts/providers.js';
import { loadCatalog } from '../accounts/lessons.js';
import { createMemoryStore } from './memory-store.js';

const SITE = 'https://bhoothaddam.in';
const silent = { info() {}, warn() {}, error() {} };

async function setup({ videos = { 'm1-l1': 'vid-free', 'm1-l2': 'vid-paid' }, videoReady = true } = {}) {
  const store = createMemoryStore({ waitlist: { '+919000000001': 'course' } });
  const sent = [];
  const deps = {
    store, log: silent, admins: new Set(['boss@bh.in']),
    mailer: { ready: true, async sendLoginCode(m) { sent.push(m); } }, google: { ready: false },
    limiters: { ip: createRateLimiter({ max: 1000 }), email: createRateLimiter({ max: 1000 }) },
    catalog: loadCatalog(new URL('./fixtures/courses.json', import.meta.url)), videos,
    video: { ready: videoReady, sign: (v) => ({ url: `https://player.mediadelivery.net/embed/1/${v}?token=t&expires=9`, expiresAt: 9000 }) },
  };
  const app = express(); app.use('/api', express.json(), accountsRouter({ allowed: new Set([SITE]), log: silent, deps }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const jar = {};
  const call = async (who, method, path, body) => {
    const headers = { Origin: SITE, ...(jar[who] ? { Cookie: jar[who] } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) { const v = readCookie(set.split(';')[0], COOKIE); jar[who] = v ? `${COOKIE}=${v}` : ''; }
    return { status: res.status, json: await res.json() };
  };
  const signIn = async (who, email) => {
    await call(who, 'POST', '/auth/email/start', { email });
    return call(who, 'POST', '/auth/email/verify', { email, code: sent.at(-1).code });
  };
  return { call, signIn, close: () => server.close() };
}

test('admin endpoints: signed out 401, normal user 403, admin 200', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('anon', 'GET', '/admin/summary')).status, 401);
  await s.signIn('ravi', 'ravi@x.com');
  assert.equal((await s.call('ravi', 'GET', '/admin/summary')).status, 403);
  assert.equal((await s.call('ravi', 'POST', '/admin/access', { email: 'ravi@x.com', courseId: 'c1' })).status, 403, 'cannot grant self');
  assert.equal((await s.call('ravi', 'GET', '/me')).json.user.admin, false);
  await s.signIn('boss', 'Boss@BH.in');
  assert.equal((await s.call('boss', 'GET', '/me')).json.user.admin, true);
  const sum = await s.call('boss', 'GET', '/admin/summary');
  assert.equal(sum.status, 200); assert.equal(sum.json.users, 2); assert.equal(sum.json.signups, 1);
  assert.equal((await s.call('boss', 'GET', '/admin/signups')).json.count, 1);
  assert.equal((await s.call('boss', 'GET', '/admin/users')).json.count, 2);
});

test('grant → enrolled → paid lesson plays; revoke → locked again', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com'); await s.signIn('boss', 'boss@bh.in');
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'not_enrolled');
  assert.equal((await s.call('ravi', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'locked');

  assert.equal((await s.call('boss', 'POST', '/admin/access', { email: 'nobody@x.com', courseId: 'c1' })).status, 404);
  assert.equal((await s.call('boss', 'POST', '/admin/access', { email: 'ravi@x.com', courseId: 'nope' })).status, 400);
  const g = await s.call('boss', 'POST', '/admin/access', { email: 'RAVI@x.com', courseId: 'c1' });
  assert.deepEqual([g.status, g.json.changed], [200, true]);
  assert.equal((await s.call('boss', 'POST', '/admin/access', { email: 'ravi@x.com', courseId: 'c1' })).json.changed, false, 'idempotent');

  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'enrolled');
  const play = await s.call('ravi', 'POST', '/lessons/m1-l2/stream', {});
  assert.equal(play.json.status, 'ready'); assert.equal(play.json.kind, 'embed'); assert.match(play.json.url, /vid-paid/);
  assert.equal((await s.call('ravi', 'GET', '/enrollment/one-on-one')).json.state, 'not_enrolled', 'course grant is not a 1-on-1 grant');

  assert.equal((await s.call('boss', 'POST', '/admin/access', { email: 'ravi@x.com', courseId: 'c1', grant: false })).json.changed, true);
  assert.equal((await s.call('ravi', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'locked');
});

test('lesson gate: free preview needs no sign-in; paid needs sign-in; unknown 404; no video = coming', async (t) => {
  const s = await setup(); t.after(s.close);
  const free = await s.call('anon', 'POST', '/lessons/m1-l1/stream', {});
  assert.equal(free.json.status, 'ready'); assert.match(free.json.url, /vid-free/);
  assert.equal((await s.call('anon', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'needs_signin');
  assert.equal((await s.call('anon', 'POST', '/lessons/m2-l1/stream', {})).json.status, 'coming', 'no video mapped');
  assert.equal((await s.call('anon', 'POST', '/lessons/zzz/stream', {})).status, 404);
  const s2 = await setup({ videoReady: false }); t.after(s2.close);
  assert.equal((await s2.call('anon', 'POST', '/lessons/m1-l1/stream', {})).json.status, 'coming', 'video host not configured');
});

test('Bunny embed token = hex SHA256(key + videoId + expires), short-lived', () => {
  const b = createBunnyEmbed({ libraryId: '759', key: 'k-123', ttlSec: 7200, now: () => 1_700_000_000_000 });
  const { url, expiresAt } = b.sign('abc-guid');
  const expires = 1_700_000_000 + 7200;
  const want = crypto.createHash('sha256').update(`k-123abc-guid${expires}`).digest('hex');
  assert.equal(url, `https://player.mediadelivery.net/embed/759/abc-guid?token=${want}&expires=${expires}`);
  assert.equal(expiresAt, expires * 1000);
  assert.equal(createBunnyEmbed({ libraryId: '', key: '' }).ready, false);
});

test('catalog matches the site course data (1 free preview lesson today)', () => {
  const c = loadCatalog(new URL('./fixtures/courses.json', import.meta.url)); assert.equal(c.size, 30);
  assert.equal(c.get('m1-l1').courseId, 'c1'); assert.equal(c.get('m1-l1').freePreview, true); assert.equal(c.get('m1-l1').order, 0);
  assert.equal([...c.values()].filter((l) => l.freePreview).length, 1);
});
