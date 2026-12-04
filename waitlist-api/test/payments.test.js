// Payments: server-side prices, idempotent orders, signed webhooks (enroll exactly once), states, restore-access.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { accountsRouter, razorpayWebhook, readCookie, COOKIE } from '../accounts/routes.js';
import { createRateLimiter } from '../lib.js';
import { loadCatalog } from '../accounts/lessons.js';
import { loadPricing, priceFor } from '../payments/pricing.js';
import { verifyWebhookSignature, verifyPaymentSignature } from '../payments/razorpay.js';
import { createMemoryStore } from './memory-store.js';
import { createMemoryPayStore } from './memory-pay-store.js';

const SITE = 'https://bhoothaddam.in';
const SECRET = 'whsec_test_123';
const KEY_SECRET = 'key_secret_test_456';
const checkoutSig = (orderId, paymentId) => crypto.createHmac('sha256', KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
const silent = { info() {}, warn() {}, error() {} };
const sign = (raw) => crypto.createHmac('sha256', SECRET).update(raw).digest('hex');

async function setup({ razorpayReady = true, remotePayments = {}, paymentsOpen = true } = {}) {
  const store = createMemoryStore();
  const pay = createMemoryPayStore(store);
  const sent = []; const created = [];
  let rz = 0;
  const razorpay = {
    ready: razorpayReady, webhookReady: razorpayReady, keyId: 'rzp_test_KEY', mode: 'test',
    verify: (raw, sig) => verifyWebhookSignature(raw, sig, SECRET),
    verifyCheckout: (p) => verifyPaymentSignature(p, KEY_SECRET),
    async createOrder(o) { created.push(o); return `order_TEST${String(++rz).padStart(8, '0')}`; },
    async fetchPayment(id) { if (remotePayments[id]) return remotePayments[id]; const e = new Error('not found'); e.status = 400; throw e; },
    async fetchOrderPayments(id) { return Object.values(remotePayments).filter((p) => p.order_id === id); },
    async capturePayment(id, amount) { const p = remotePayments[id]; if (!p || p.status !== 'authorized' || p.amount !== amount || p.noCapture) { const e = new Error('capture failed'); e.status = 400; throw e; } p.status = 'captured'; return p; },
  };
  const deps = {
    store, pay, razorpay, pricing: loadPricing(), paymentsOpen, log: silent, admins: new Set(['boss@bh.in']),
    mailer: { ready: true, async sendLoginCode(m) { sent.push(m); } }, google: { ready: false },
    limiters: { ip: createRateLimiter({ max: 1000 }), email: createRateLimiter({ max: 1000 }), restore: createRateLimiter({ max: 3 }), webhook: createRateLimiter({ max: 1000 }) },
    catalog: loadCatalog(new URL('./fixtures/courses.json', import.meta.url)), videos: {}, video: { ready: false }, r2: { ready: false },
  };
  const app = express();
  app.post('/api/webhooks/razorpay', ...razorpayWebhook(deps));
  app.use('/api', express.json(), accountsRouter({ allowed: new Set([SITE]), log: silent, deps }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const jar = {};
  const call = async (who, method, path, body, origin = SITE) => {
    const headers = { Origin: origin, ...(jar[who] ? { Cookie: jar[who] } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) { const v = readCookie(set.split(';')[0], COOKIE); jar[who] = v ? `${COOKIE}=${v}` : ''; }
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const hook = async (event, { signature, raw } = {}) => {
    const body = raw ?? JSON.stringify(event);
    const res = await fetch(`${base}/webhooks/razorpay`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(signature !== null ? { 'X-Razorpay-Signature': signature ?? sign(body) } : {}) }, body });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const signIn = async (who, email) => { await call(who, 'POST', '/auth/email/start', { email }); await call(who, 'POST', '/auth/email/verify', { email, code: sent.at(-1).code }); };
  const captured = (rzpOrder, amount, id = `pay_${crypto.randomBytes(6).toString('hex')}`) => ({ event: 'payment.captured', payload: { payment: { entity: { id, order_id: rzpOrder, amount, status: 'captured' } } } });
  return { store, pay, created, call, hook, signIn, captured, razorpayRef: razorpay, close: () => server.close() };
}

test('price table: course ₹499 for 5, then ₹699 for 15, then ₹999; bundle 20% off course + 1-on-1 (by course sales); 1-on-1 ₹499', () => {
  const p = loadPricing();
  assert.equal(priceFor('course', 0, p), 49900); assert.equal(priceFor('course', 4, p), 49900);
  assert.equal(priceFor('course', 5, p), 69900); assert.equal(priceFor('course', 19, p), 69900); assert.equal(priceFor('course', 20, p), 99900);
  assert.equal(priceFor('bundle', 0, p), 79800); assert.equal(priceFor('bundle', 5, p), 95800); assert.equal(priceFor('bundle', 20, p), 119800);
  assert.equal(priceFor('one-on-one', 0, p), 49900);
});

test('orders: sign-in required, client amount rejected, double click returns the SAME order, server price used', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('anon', 'POST', '/orders', { productId: 'course' })).status, 401);
  await s.signIn('ravi', 'ravi@x.com');
  assert.equal((await s.call('ravi', 'POST', '/orders', { productId: 'course', amount: 100 })).status, 400, 'tampered price rejected');
  assert.equal((await s.call('ravi', 'POST', '/orders', { productId: 'free-stuff' })).status, 400);
  const [a, b] = await Promise.all([s.call('ravi', 'POST', '/orders', { productId: 'course' }), s.call('ravi', 'POST', '/orders', { productId: 'course' })]);
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.equal(a.json.order.id, b.json.order.id, 'same order for concurrent clicks');
  assert.equal(s.created.length, 1, 'only one Razorpay order created');
  assert.equal(a.json.checkout.amount, 49900); assert.equal(a.json.checkout.key, 'rzp_test_KEY'); assert.match(a.json.checkout.order_id, /^order_TEST/);
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'payment_pending');
});

test('webhook: bad/missing signature → 400 and nothing granted; valid → enrolled; redelivery enrolls once', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  const o = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json;
  const evt = s.captured(o.checkout.order_id, 49900, 'pay_AAAA1111BBBB');
  assert.equal((await s.hook(evt, { signature: 'f'.repeat(64) })).status, 400);
  assert.equal((await s.hook(evt, { signature: null })).status, 400);
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'payment_pending', 'still not enrolled');
  const first = await s.hook(evt); assert.deepEqual([first.status, first.json.result], [200, 'granted']);
  const again = await s.hook(evt); assert.deepEqual([again.status, again.json.result], [200, 'already']);
  const orderPaid = await s.hook({ event: 'order.paid', payload: { order: { entity: { id: o.checkout.order_id } }, payment: { entity: { id: 'pay_AAAA1111BBBB', order_id: o.checkout.order_id, amount: 49900, status: 'captured' } } } });
  assert.equal(orderPaid.json.result, 'already');
  assert.equal(s.store._ents.filter((e) => e.source === 'payment').length, 1, 'exactly one entitlement');
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'enrolled');
  assert.equal((await s.call('ravi', 'POST', '/orders', { productId: 'course' })).status, 409, 'cannot buy twice');
  assert.ok(s.pay._audit.some((a) => a.action === 'payment_captured'));
});

test('webhook: wrong amount grants nothing; unknown order → 200 (no retry loop); failure → payment_failed', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  const o = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json;
  assert.equal((await s.hook(s.captured(o.checkout.order_id, 100))).json.result, 'amount_mismatch');
  assert.equal(s.store._ents.length, 0);
  const unknown = await s.hook(s.captured('order_NOPE00000000', 49900)); assert.deepEqual([unknown.status, unknown.json.result], [200, 'unknown']);
  await s.hook({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_FAIL00000001', order_id: o.checkout.order_id, error_description: 'bank declined' } } } });
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'payment_failed');
  // a later successful retry of the same order still enrolls (failure is never terminal for money that arrives)
  assert.equal((await s.hook(s.captured(o.checkout.order_id, 49900))).json.result, 'granted');
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'enrolled');
});

test('bundle: one payment grants course AND 1-on-1', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  const o = (await s.call('ravi', 'POST', '/orders', { productId: 'bundle' })).json;
  assert.equal(o.checkout.amount, 79800);
  await s.hook(s.captured(o.checkout.order_id, 79800));
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'enrolled');
  assert.equal((await s.call('ravi', 'GET', '/enrollment/one-on-one')).json.state, 'enrolled');
});

test('cancel: closing checkout clears payment_pending; webhook can still fulfil later', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com'); await s.signIn('eve', 'eve@x.com');
  const o = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json;
  await s.call('eve', 'POST', `/orders/${o.order.id}/cancel`, {});
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'payment_pending', 'someone else cannot cancel it');
  await s.call('ravi', 'POST', `/orders/${o.order.id}/cancel`, {});
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'not_enrolled');
  assert.equal((await s.hook(s.captured(o.checkout.order_id, 49900))).json.result, 'granted');
});

test('restore-access: verified at Razorpay → granted via the same path; unknown → same generic reply; rate-limited', async (t) => {
  const remote = {};
  const s = await setup({ remotePayments: remote }); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  const o = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json;
  remote.pay_PAIDBUTLOST01 = { id: 'pay_PAIDBUTLOST01', order_id: o.checkout.order_id, amount: 49900, status: 'captured' };
  const unknown = await s.call('anon', 'POST', '/restore-access', { reference: 'pay_DOESNOTEXIST1' });
  const ok = await s.call('anon', 'POST', '/restore-access', { reference: 'pay_PAIDBUTLOST01' });
  assert.equal(unknown.status, 200); assert.equal(ok.status, 200);
  assert.equal(unknown.json.message, ok.json.message, 'identical reply whether found or not');
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'enrolled');
  assert.ok(s.pay._audit.some((a) => a.action === 'restore_granted'));
  assert.equal((await s.call('anon', 'POST', '/restore-access', { reference: 'not-a-ref' })).status, 400);
  for (let i = 0; i < 2; i++) await s.call('anon', 'POST', '/restore-access', { reference: 'pay_DOESNOTEXIST1' });
  assert.equal((await s.call('anon', 'POST', '/restore-access', { reference: 'pay_DOESNOTEXIST1' })).status, 429);
});

test('payments not configured → 503 on orders; webhook refuses', async (t) => {
  const s = await setup({ razorpayReady: false }); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  assert.equal((await s.call('ravi', 'POST', '/orders', { productId: 'course' })).status, 503);
  assert.equal((await s.hook({ event: 'payment.captured' })).status, 503);
});

test('CSRF: order, cancel and restore from another site are refused', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  assert.equal((await s.call('ravi', 'POST', '/orders', { productId: 'course' }, 'https://evil.example')).status, 403);
  assert.equal((await s.call('anon', 'POST', '/restore-access', { reference: 'pay_DOESNOTEXIST1' }, 'https://evil.example')).status, 403);
  assert.equal(s.created.length, 0);
});

test('verify-payment: missing fields 400; bad signature 400 and NOT paid; good + captured → enrolled; webhook after = one grant', async (t) => {
  const remote = {};
  const s = await setup({ remotePayments: remote }); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com'); await s.signIn('eve', 'eve@x.com');
  const o = (await s.call('ravi', 'POST', '/create-order', { productId: 'course' })).json; // guide-name alias works
  const oid = o.checkout.order_id; const pid = 'pay_CHECKOUT0001';
  remote[pid] = { id: pid, order_id: oid, amount: 49900, status: 'captured' };
  assert.equal((await s.call('ravi', 'POST', '/verify-payment', { razorpay_order_id: oid })).status, 400, 'missing fields');
  const forged = await s.call('ravi', 'POST', '/verify-payment', { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: 'a'.repeat(64) });
  assert.equal(forged.status, 400);
  assert.equal((await s.call('ravi', 'GET', '/enrollment/c1')).json.state, 'payment_pending', 'forged signature unlocked nothing');
  const good = { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: checkoutSig(oid, pid) };
  assert.equal((await s.call('eve', 'POST', '/verify-payment', good)).status, 400, "someone else's order");
  const v = await s.call('ravi', 'POST', '/verify-payment', good);
  assert.deepEqual([v.status, v.json.state], [200, 'enrolled']);
  assert.equal((await s.call('ravi', 'POST', '/verify-payment', good)).json.state, 'enrolled', 'repeat is harmless');
  assert.equal((await s.hook(s.captured(oid, 49900, pid))).json.result, 'already', 'webhook arriving later does not grant again');
  assert.equal(s.store._ents.filter((e) => e.source === 'payment').length, 1);
});

test('verify-payment: authorized + capture refused stays payment_pending (webhook settles it)', async (t) => {
  const remote = {};
  const s = await setup({ remotePayments: remote }); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  const oid = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json.checkout.order_id; const pid = 'pay_AUTHONLY0001';
  remote[pid] = { id: pid, order_id: oid, amount: 49900, status: 'authorized', noCapture: true };
  const v = await s.call('ravi', 'POST', '/verify-payment', { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: checkoutSig(oid, pid) });
  assert.deepEqual([v.status, v.json.state], [200, 'payment_pending']);
  assert.equal(s.store._ents.length, 0);
});

test('server switch: PAYMENTS_OPEN off → no new orders, but verify/webhook still honour a payment in flight', async (t) => {
  const remote = {};
  const open = await setup({ remotePayments: remote }); t.after(open.close);
  await open.signIn('ravi', 'ravi@x.com');
  const oid = (await open.call('ravi', 'POST', '/orders', { productId: 'course' })).json.checkout.order_id;
  const closed = await setup({ paymentsOpen: false }); t.after(closed.close);
  await closed.signIn('ravi', 'ravi@x.com');
  const r = await closed.call('ravi', 'POST', '/orders', { productId: 'course' });
  assert.deepEqual([r.status, r.json.error], [503, 'Payments are not open yet.']);
  assert.equal(closed.created.length, 0, 'no Razorpay order when closed');
  // the in-flight order on the open server can still be fulfilled by its webhook even if orders were then closed
  assert.equal((await open.hook(open.captured(oid, 49900))).json.result, 'granted');
});

test('GET /api/config tells the site what is switched on (no secrets)', async (t) => {
  const s = await setup({ paymentsOpen: false }); t.after(s.close);
  const c = await s.call('anon', 'GET', '/config');
  assert.deepEqual(c.json, { ok: true, paymentsOpen: false, emailSignIn: true, googleSignIn: false });
});

test('instant access: an AUTHORIZED payment is captured by verify (exact amount only) and the course unlocks at once', async (t) => {
  const remote = {};
  const s = await setup({ remotePayments: remote }); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  const oid = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json.checkout.order_id; const pid = 'pay_AUTHCAPT0001';
  remote[pid] = { id: pid, order_id: oid, amount: 49900, status: 'authorized' };
  const v = await s.call('ravi', 'POST', '/verify-payment', { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: checkoutSig(oid, pid) });
  assert.deepEqual([v.status, v.json.state], [200, 'enrolled']);
  assert.equal(remote[pid].status, 'captured');
  // wrong-amount authorization is never captured
  const s2 = await setup({ remotePayments: remote }); t.after(s2.close);
  await s2.signIn('eve', 'eve@x.com');
  const oid2 = (await s2.call('eve', 'POST', '/orders', { productId: 'course' })).json.checkout.order_id; const pid2 = 'pay_WRONGAMT0001';
  remote[pid2] = { id: pid2, order_id: oid2, amount: 100, status: 'authorized' };
  const v2 = await s2.call('eve', 'POST', '/verify-payment', { razorpay_order_id: oid2, razorpay_payment_id: pid2, razorpay_signature: checkoutSig(oid2, pid2) });
  assert.equal(v2.json.state, 'payment_pending'); assert.equal(remote[pid2].status, 'authorized');
});

test('webhook payment.authorized → captured (then payment.captured fulfils)', async (t) => {
  const remote = {};
  const s = await setup({ remotePayments: remote }); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  const oid = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json.checkout.order_id; const pid = 'pay_WHAUTH000001';
  remote[pid] = { id: pid, order_id: oid, amount: 49900, status: 'authorized' };
  assert.equal((await s.hook({ event: 'payment.authorized', payload: { payment: { entity: { ...remote[pid] } } } })).status, 200);
  assert.equal(remote[pid].status, 'captured');
  assert.equal((await s.hook(s.captured(oid, 49900, pid))).json.result, 'granted');
});

test('admin orders: admins only; shows buyer, amount, status and paid revenue', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com'); await s.signIn('boss', 'boss@bh.in');
  const o = (await s.call('ravi', 'POST', '/orders', { productId: 'course' })).json;
  await s.hook(s.captured(o.checkout.order_id, 49900));
  assert.equal((await s.call('ravi', 'GET', '/admin/orders')).status, 403);
  const r = await s.call('boss', 'GET', '/admin/orders');
  assert.equal(r.status, 200); assert.equal(r.json.paidCount, 1); assert.equal(r.json.paidPaise, 49900);
  assert.equal(r.json.orders[0].email, 'ravi@x.com'); assert.equal(r.json.orders[0].status, 'paid');
});

test('wrong Razorpay keys: config says payments closed (no Pay button) and orders answer 503, never a broken checkout', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.signIn('ravi', 'ravi@x.com');
  assert.equal((await s.call('anon', 'GET', '/config')).json.paymentsOpen, true);
  s.razorpayRef.createOrder = async () => { const e = new Error('Razorpay POST /orders → HTTP 401'); e.status = 401; throw e; };
  const r = await s.call('ravi', 'POST', '/orders', { productId: 'course' });
  assert.equal(r.status, 503);
  assert.equal((await s.call('anon', 'GET', '/config')).json.paymentsOpen, false, 'Pay button hidden after Razorpay rejects the keys');
  assert.equal((await s.call('ravi', 'POST', '/orders', { productId: 'course' })).status, 503);
});
