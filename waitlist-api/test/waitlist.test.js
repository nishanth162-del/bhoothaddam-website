import test from 'node:test';
import assert from 'node:assert/strict';
import { validate, createRateLimiter, PRODUCTS } from '../lib.js';
import { handleSignup, handleListSignups } from '../handler.js';

const silent = { info() {}, warn() {}, error() {} };
const good = { name: 'Ravi Kumar', whatsapp: '+91 98765-43210', product: 'course' };
function deps({ insert, limiter } = {}) {
  const calls = { db: [] };
  const pool = { async query(sql, args) {
    if (/^insert/i.test(sql)) { calls.db.push(args); return insert ? insert(args) : { rows: [{ id: 'u1', created_at: '2026-11-29T02:00:00Z', name: args[0], whatsapp: args[1], product: args[2] }] }; }
    return { rows: [] }; } };
  return { calls, d: { pool, limiter: limiter ?? createRateLimiter(), log: silent } };
}

test('validation rules', () => {
  assert.deepEqual(validate(good).value, { name: 'Ravi Kumar', whatsapp: '+919876543210', product: 'course' });
  for (const bad of [null, [], { ...good, name: 'R' }, { ...good, name: 'x'.repeat(101) }, { ...good, whatsapp: '12345' }, { ...good, whatsapp: 'abc1234567890' }, { ...good, whatsapp: '1'.repeat(16) }, { ...good, product: 'free' }, { ...good, product: '__proto__' }, { ...good, name: 5 }])
    assert.ok(validate(bad).error, JSON.stringify(bad));
  assert.equal(validate({ ...good, whatsapp: '9876543210' }).value.whatsapp, '9876543210');
});

test('product labels', () => {
  assert.equal(PRODUCTS['one-on-one'], '1-on-1 session — ₹499');
  assert.equal(PRODUCTS['bundle'], 'Bundle (course + 1-on-1) — ₹1,299');
});

test('happy path: insert into the database', async () => {
  const { calls, d } = deps(); const r = await handleSignup({ body: good, ip: '1.1.1.1' }, d);
  assert.deepEqual([r.status, r.json], [200, { ok: true }]);
  assert.equal(calls.db.length, 1);
  assert.deepEqual(calls.db[0], ['Ravi Kumar', '+919876543210', 'course']);
});

test('duplicate: success, nothing inserted twice', async () => {
  const { calls, d } = deps({ insert: () => ({ rows: [] }) }); const r = await handleSignup({ body: good, ip: '1.1.1.1' }, d);
  assert.deepEqual([r.status, r.json], [200, { ok: true, duplicate: true }]); assert.equal(calls.db.length, 1);
});

test('database failure: 500', async () => {
  const { d } = deps({ insert: () => { throw new Error('db down'); } }); const r = await handleSignup({ body: good, ip: '1.1.1.1' }, d);
  assert.equal(r.status, 500); assert.equal(r.json.ok, false);
});

test('invalid input → 400 and nothing is written', async () => {
  const { calls, d } = deps(); const r = await handleSignup({ body: { ...good, whatsapp: '1' }, ip: '1.1.1.1' }, d);
  assert.equal(r.status, 400); assert.equal(calls.db.length, 0);
});

test('rate limit: 5 per IP per hour, sliding window, per IP', async () => {
  let t = 0; const limiter = createRateLimiter({ now: () => t }); const { d } = deps({ limiter }); const send = (ip, n) => handleSignup({ body: { ...good, whatsapp: `+9198765${String(n).padStart(5, '0')}` }, ip }, d);
  for (let i = 0; i < 5; i++) assert.equal((await send('9.9.9.9', i)).status, 200);
  assert.equal((await send('9.9.9.9', 6)).status, 429);
  assert.equal((await send('8.8.8.8', 7)).status, 200);          // other IP unaffected
  t = 61 * 60 * 1000; assert.equal((await send('9.9.9.9', 8)).status, 200); // window slid
});

test('list signups: token-gated, newest first', async () => {
  const rows = [
    { id: 'u2', created_at: '2026-11-29T10:00:00Z', name: 'Test Two', whatsapp: '+919000000002', product: 'course' },
    { id: 'u1', created_at: '2026-11-29T09:00:00Z', name: 'ZZ Test', whatsapp: '+919999900001', product: 'course' },
  ];
  const pool = { async query(sql) { assert.match(sql, /from waitlist_signups/i); assert.match(sql, /order by created_at desc/i); return { rows }; } };
  process.env.WAITLIST_TOKEN = 'tok123';
  try {
    const r = await handleListSignups({ token: 'tok123' }, { pool, log: silent });
    assert.deepEqual([r.status, r.json], [200, { ok: true, count: 2, signups: rows }]);
    assert.equal((await handleListSignups({ token: 'wrong' }, { pool, log: silent })).status, 401);
    assert.equal((await handleListSignups({ token: undefined }, { pool, log: silent })).status, 401);
  } finally { delete process.env.WAITLIST_TOKEN; }
});
