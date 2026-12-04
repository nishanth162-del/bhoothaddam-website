// Sliding sessions: an active person stays signed in; expired/revoked/too-old sessions never come back.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { accountsRouter, readCookie, COOKIE } from '../accounts/routes.js';
import { createRateLimiter } from '../lib.js';
import { createMemoryStore } from './memory-store.js';

const SITE = 'https://bhoothaddam.in';
const silent = { info() {}, warn() {}, error() {} };
const DAY = 86400e3;

async function setup() {
  const store = createMemoryStore(); const sent = [];
  const deps = { store, log: silent, mailer: { ready: true, async sendLoginCode(m) { sent.push(m); } }, google: { ready: false },
    limiters: { ip: createRateLimiter({ max: 1000 }), email: createRateLimiter({ max: 1000 }) } };
  const app = express(); app.use('/api', express.json(), accountsRouter({ allowed: new Set([SITE]), log: silent, deps }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const jar = { main: '' };
  const callAs = async (who, method, path, body, ua = 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0') => {
    const res = await fetch(base + path, { method, headers: { Origin: SITE, 'User-Agent': ua, ...(jar[who] ? { Cookie: jar[who] } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) { const v = readCookie(set.split(';')[0], COOKIE); jar[who] = v ? `${COOKIE}=${v}` : ''; }
    return { status: res.status, setCookie: set, json: await res.json().catch(() => null) };
  };
  const signInAs = async (who, ua) => { await callAs(who, 'POST', '/auth/email/start', { email: 'ravi@x.com' }, ua); return callAs(who, 'POST', '/auth/email/verify', { email: 'ravi@x.com', code: sent.at(-1).code }, ua); };
  const call = (method, path, body) => callAs('main', method, path, body);
  await signInAs('main');
  return { store, call, callAs, signInAs, close: () => server.close(), s: () => store._sessions[0] };
}

test('fresh session: /me does not rewrite the cookie (at most once a day)', async (t) => {
  const x = await setup(); t.after(x.close);
  const r = await x.call('GET', '/me'); assert.equal(r.status, 200); assert.equal(r.setCookie, null);
});

test('active after 10 days: /me extends the session to 30 days and re-issues the cookie', async (t) => {
  const x = await setup(); t.after(x.close);
  x.s().expires_at = Date.now() + 20 * DAY; // 10 days used
  const r = await x.call('GET', '/me');
  assert.equal(r.status, 200); assert.match(r.setCookie, /Max-Age=2592000/); assert.match(r.setCookie, /HttpOnly/);
  assert.ok(x.s().expires_at > Date.now() + 29 * DAY);
});

test('expired, revoked or older than 180 days: never extended, signed out', async (t) => {
  const x = await setup(); t.after(x.close);
  x.s().expires_at = Date.now() - 1000;
  assert.equal((await x.call('GET', '/me')).status, 401);
  const y = await setup(); t.after(y.close);
  y.s().expires_at = Date.now() + 5 * DAY; y.s().created_at = Date.now() - 181 * DAY;
  const r = await y.call('GET', '/me'); assert.equal(r.status, 200); assert.equal(r.setCookie, null, 'still valid until it ends, but not extended');
  const z = await setup(); t.after(z.close);
  await z.call('POST', '/auth/signout', {});
  z.s().expires_at = Date.now() + 5 * DAY;
  assert.equal((await z.call('GET', '/me')).status, 401);
});

test('device limit: a 5th sign-in signs out the least recently used device; device list shows 4', async (t) => {
  const x = await setup(); t.after(x.close);  // device "main" = #1 (oldest)
  for (const d of ['d2', 'd3', 'd4']) await x.signInAs(d);
  assert.equal((await x.callAs('main', 'GET', '/me')).status, 200, '4 devices: all fine');
  await x.signInAs('d5', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1');
  assert.equal((await x.callAs('main', 'GET', '/me')).status, 401, 'oldest device signed out');
  const list = await x.callAs('d5', 'GET', '/sessions');
  assert.equal(list.json.max, 4); assert.equal(list.json.sessions.length, 4);
  assert.equal(list.json.sessions.filter((s) => s.current).length, 1);
  assert.match(list.json.sessions.find((s) => s.current).device, /Safari on iPhone/);
  assert.ok(!JSON.stringify(list.json).includes('token'), 'no tokens exposed');
});

test('sign out one device from another; sign out everywhere ends ALL sessions and clears the cookie', async (t) => {
  const x = await setup(); t.after(x.close);
  await x.signInAs('phone');
  const list = (await x.callAs('main', 'GET', '/sessions')).json.sessions;
  const phone = list.find((s) => !s.current);
  await x.callAs('main', 'POST', `/sessions/${phone.id}/revoke`, {});
  assert.equal((await x.callAs('phone', 'GET', '/me')).status, 401);
  await x.signInAs('tablet');
  const out = await x.callAs('tablet', 'POST', '/auth/signout-all', {});
  assert.equal(out.status, 200); assert.match(out.setCookie, /Max-Age=0/);
  assert.equal((await x.callAs('main', 'GET', '/me')).status, 401);
  assert.equal(x.store._sessions.filter((s) => !s.revoked_at).length, 0, 'nothing remembered server-side');
});
