// Accounts API tests: real Express routes over HTTP, in-memory store, fake email + Google. No network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { accountsRouter, readCookie, COOKIE } from '../accounts/routes.js';
import { handleEmailVerify } from '../accounts/handlers.js';
import { createRateLimiter } from '../lib.js';
import { createMemoryStore } from './memory-store.js';

const SITE = 'https://bhoothaddam.in';
const silent = { info() {}, warn() {}, error() {} };

async function setup({ waitlist, mailerReady = true, googleReady = true, limits } = {}) {
  const store = createMemoryStore({ waitlist });
  const sent = [];
  const deps = {
    store, log: silent,
    mailer: { ready: mailerReady, async sendLoginCode(m) { sent.push(m); } },
    google: { ready: googleReady, async verify(t) { if (t === 'good') return { sub: 'g-1', email: 'Ravi@Gmail.com', email_verified: true, name: 'Ravi' }; if (t === 'unverified') return { sub: 'g-2', email: 'x@y.com', email_verified: false }; throw new Error('bad token'); } },
    limiters: limits ?? { ip: createRateLimiter({ max: 100 }), email: createRateLimiter({ max: 5 }) },
  };
  const app = express();
  app.use('/api', express.json(), accountsRouter({ allowed: new Set([SITE]), log: silent, deps }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = '';
  const call = async (method, path, body, { origin = SITE, keepCookie = true } = {}) => {
    const headers = { ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set && keepCookie) { const v = readCookie(set.split(';')[0], COOKIE); cookie = v ? `${COOKIE}=${v}` : ''; }
    return { status: res.status, json: await res.json(), setCookie: set };
  };
  return { store, sent, call, close: () => server.close(), getCookie: () => cookie };
}

test('email sign-in: code → session cookie → /me → sign out', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('GET', '/me')).status, 401);
  const st = await s.call('POST', '/auth/email/start', { email: ' Asha@Example.com ' });
  assert.deepEqual([st.status, st.json], [200, { ok: true }]);
  assert.equal(s.sent.length, 1); assert.equal(s.sent[0].to, 'asha@example.com'); assert.match(s.sent[0].code, /^\d{6}$/);
  assert.ok(!JSON.stringify(s.store._codes).includes(`"${s.sent[0].code}"`), 'raw code is never stored');

  const v = await s.call('POST', '/auth/email/verify', { email: 'asha@example.com', code: s.sent[0].code, name: 'Asha' });
  assert.equal(v.status, 200); assert.equal(v.json.user.email, 'asha@example.com'); assert.equal(v.json.user.name, 'Asha');
  assert.match(v.setCookie, /HttpOnly/); assert.match(v.setCookie, /Secure/); assert.match(v.setCookie, /SameSite=Lax/);
  assert.ok(!JSON.stringify(s.store._sessions).includes(s.getCookie().split('=')[1]), 'raw session token is never stored');

  const me = await s.call('GET', '/me'); assert.equal(me.status, 200); assert.equal(me.json.user.name, 'Asha');
  const out = await s.call('POST', '/auth/signout', {}); assert.equal(out.status, 200); assert.match(out.setCookie, /Max-Age=0/);
  assert.equal(s.store._sessions[0].revoked_at > 0, true);
});

test('a code works once; wrong codes burn after 5 tries; a new code replaces the old one', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.call('POST', '/auth/email/start', { email: 'a@b.co' }); const code = s.sent[0].code;
  assert.equal((await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code }, { keepCookie: false })).status, 200);
  assert.equal((await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code })).status, 401); // reused

  await s.call('POST', '/auth/email/start', { email: 'a@b.co' }); const c2 = s.sent[1].code; const wrong = c2 === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code: wrong })).status, 401);
  assert.equal((await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code: c2 })).status, 401, 'right code after 5 misses is refused');

  await s.call('POST', '/auth/email/start', { email: 'a@b.co' }); const c3 = s.sent[2].code;
  await s.call('POST', '/auth/email/start', { email: 'a@b.co' }); const c4 = s.sent[3].code;
  if (c3 !== c4) assert.equal((await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code: c3 })).status, 401, 'older code stops working');
  assert.equal((await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code: c4 })).status, 200);
});

test('wrong-code guesses sent all at once still get only 5 tries in total', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.call('POST', '/auth/email/start', { email: 'race@b.co' }); const code = s.sent[0].code;
  const wrong = code === '000000' ? '111111' : '000000';
  // Straight to the handler (not over HTTP) so the 20 guesses truly overlap, as they would against a real database.
  const deps = { store: s.store, log: silent, limiters: { ip: createRateLimiter({ max: 1000 }), email: createRateLimiter({ max: 1000 }) } };
  const res = await Promise.all(Array.from({ length: 20 }, () => handleEmailVerify({ body: { email: 'race@b.co', code: wrong }, ip: '1.2.3.4' }, deps)));
  assert.ok(res.every((r) => r.status === 401));
  const checked = res.filter((r) => /not right/.test(r.json.error)).length;
  assert.ok(checked <= 4, `at most 4 "not right" answers before the code burns (got ${checked})`);
  assert.equal((await s.call('POST', '/auth/email/verify', { email: 'race@b.co', code })).status, 401, 'the code is burned');
});

test('input checks and rate limits', async (t) => {
  const s = await setup({ limits: { ip: createRateLimiter({ max: 100 }), email: createRateLimiter({ max: 2 }) } }); t.after(s.close);
  assert.equal((await s.call('POST', '/auth/email/start', { email: 'nope' })).status, 400);
  assert.equal((await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code: '12' })).status, 400);
  assert.equal((await s.call('POST', '/auth/email/start', { email: 'r@l.co' })).status, 200);
  assert.equal((await s.call('POST', '/auth/email/start', { email: 'r@l.co' })).status, 200);
  assert.equal((await s.call('POST', '/auth/email/start', { email: 'R@L.co' })).status, 429, 'per-email limit ignores case');
});

test('CSRF guard: other sites and non-JSON posts are refused', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('POST', '/auth/email/start', { email: 'a@b.co' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.call('POST', '/auth/email/start', { email: 'a@b.co' }, { origin: null })).status, 403);
  assert.equal(s.sent.length, 0);
});

test('not configured → 503, not a crash', async (t) => {
  const s = await setup({ mailerReady: false, googleReady: false }); t.after(s.close);
  assert.equal((await s.call('POST', '/auth/email/start', { email: 'a@b.co' })).status, 503);
  assert.equal((await s.call('POST', '/auth/google', { credential: 'good' })).status, 503);
});

test('Google sign-in: verified token signs in; bad/unverified refused; links to an existing email account', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.call('POST', '/auth/email/start', { email: 'ravi@gmail.com' });
  await s.call('POST', '/auth/email/verify', { email: 'ravi@gmail.com', code: s.sent[0].code }, { keepCookie: false });
  assert.equal((await s.call('POST', '/auth/google', { credential: 'forged' })).status, 401);
  assert.equal((await s.call('POST', '/auth/google', { credential: 'unverified' })).status, 401);
  const g = await s.call('POST', '/auth/google', { credential: 'good' });
  assert.equal(g.status, 200); assert.equal(g.json.user.google, true);
  assert.equal(s.store._users.length, 1, 'same person, one account');
});

test('profile + waitlist link: adding the WhatsApp number shows the waitlist state', async (t) => {
  const s = await setup({ waitlist: { '+919876543210': 'bundle' } }); t.after(s.close);
  assert.equal((await s.call('GET', '/enrollment/c1')).status, 401);
  await s.call('POST', '/auth/email/start', { email: 'a@b.co' });
  await s.call('POST', '/auth/email/verify', { email: 'a@b.co', code: s.sent[0].code });
  assert.equal((await s.call('GET', '/enrollment/c1')).json.state, 'not_enrolled');
  assert.equal((await s.call('PATCH', '/me', { whatsapp: '12' })).status, 400);
  const u = await s.call('PATCH', '/me', { name: 'Asha K', whatsapp: '+91 98765-43210' });
  assert.equal(u.json.user.whatsapp, '+919876543210');
  assert.equal((await s.call('GET', '/enrollment/c1')).json.state, 'waitlisted');          // bundle → course
  assert.equal((await s.call('GET', '/enrollment/one-on-one')).json.state, 'waitlisted');  // bundle → 1-on-1 too
  assert.equal((await s.call('GET', '/enrollment/nope')).status, 404);
});
