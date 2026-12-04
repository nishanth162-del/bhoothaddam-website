// Payment endpoints (ENROLLMENT-CONTRACT.md §1, §3, §4). Framework-free: each returns { status, json }.
import { currentUser } from '../accounts/handlers.js';
import { PRODUCTS, PRODUCT_COURSES, priceFor } from './pricing.js';

const bad = (error, status = 400) => ({ status, json: { ok: false, error } });
const idTag = (s) => String(s || '').slice(-6); // logs carry only the tail of provider ids

/**
 * POST /api/orders { productId } — signed in only. The amount is ALWAYS from the server price table;
 * any amount the browser sends is ignored. A second click / tab gets the same open order back.
 */
export async function handleCreateOrder({ token, body, ip }, deps) {
  const { pay, razorpay, store, log, limiters } = deps;
  if (body && (body.amount !== undefined || body.amount_paise !== undefined || body.price !== undefined)) return bad('Amount is set by the server.', 400);
  const productId = body?.productId;
  if (!PRODUCTS.includes(productId)) return bad('Unknown product.');
  // Server-side switch (Render env PAYMENTS_OPEN). The site's paymentsOpen only hides the button; THIS refuses orders.
  // Verify, webhook and restore stay on so a payment already in flight is always honoured.
  if (!deps.paymentsOpen || !razorpay.ready || razorpay.authOk === false) return bad('Payments are not open yet.', 503);
  if (!limiters.ip.hit(`order:${ip}`)) return bad('Too many tries. Please wait a bit.', 429);
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('Please sign in first.', 401);
    const have = await Promise.all(PRODUCT_COURSES[productId].map((c) => store.hasEntitlement(user.id, c)));
    if (have.every(Boolean)) return bad('You already have this.', 409);
    const { order, reused } = await pay.createOrderOnce({
      userId: user.id, productId,
      // Bundle price follows the COURSE tier, so price it by the course's paid count, not the bundle's.
      price: async () => priceFor(productId, await pay.paidCount(productId === 'bundle' ? 'course' : productId), deps.pricing),
      createRemote: (row) => razorpay.createOrder({ amount: row.amount_paise, receipt: row.id, notes: { order: row.id, product: productId } }),
    });
    log.info(`order ${reused ? 'reused' : 'created'} id=${order.id} product=${productId} amount=${order.amount_paise} user=${user.id}`);
    return { status: 200, json: { ok: true, order: { id: order.id, amount: order.amount_paise, currency: order.currency, productId }, checkout: {
      key: razorpay.keyId, order_id: order.razorpay_order_id, amount: order.amount_paise, currency: order.currency,
      name: 'Bhoothaddam', description: productId, prefill: { email: user.email, name: user.name || '' }, notes: { order: order.id },
    } } };
  } catch (e) {
    if (e.status === 401) { razorpay.authOk = false; log.error('RAZORPAY REJECTED THE KEYS (401) — Pay buttons hidden until the keys on Render are fixed'); return bad('Payments are temporarily unavailable. Please try again later.', 503); }
    log.error(`ORDER FAILED product=${productId}: ${e.message}`);
    return bad('Could not start the payment. Please try again.', 500);
  }
}

/** POST /api/orders/:id/cancel — checkout closed without paying. Only the owner's own open order. */
export async function handleCancelOrder({ token, orderId }, deps) {
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('signed out', 401);
    if (!/^[0-9a-f-]{36}$/i.test(orderId || '')) return bad('bad order id');
    await deps.pay.cancelOpen({ orderId, userId: user.id });
    return { status: 200, json: { ok: true } };
  } catch (e) { deps.log.error(`CANCEL FAILED: ${e.message}`); return bad('server error', 500); }
}

/**
 * POST /api/webhooks/razorpay — RAW body. No valid signature → 400, nothing happens. Ever.
 * payment.captured / order.paid → fulfil (idempotent). payment.failed → mark failed.
 * Unknown order or event → 200 (log it; never make Razorpay retry forever). Database error → 500 (Razorpay retries).
 */
export async function handleWebhook({ raw, signature, ip }, deps) {
  const { razorpay, pay, log, limiters } = deps;
  if (!limiters.webhook.hit(`wh:${ip}`)) return bad('slow down', 429);
  if (!razorpay.webhookReady) return bad('not configured', 503);
  if (!razorpay.verify(raw, signature)) { log.warn(`webhook REJECTED: bad signature ip=${ip}`); return bad('bad signature', 400); }
  let evt; try { evt = JSON.parse(raw.toString('utf8')); } catch { return bad('bad json', 400); }
  const payment = evt?.payload?.payment?.entity;
  try {
    if (evt.event === 'payment.captured' || evt.event === 'order.paid') {
      const rzpOrder = payment?.order_id || evt?.payload?.order?.entity?.id;
      if (!payment?.id || !rzpOrder) { log.warn(`webhook ${evt.event} without payment/order`); return { status: 200, json: { ok: true } }; }
      if (payment.status && payment.status !== 'captured') return { status: 200, json: { ok: true, ignored: payment.status } };
      const r = await pay.fulfil({ razorpayOrderId: rzpOrder, paymentId: payment.id, amountPaise: payment.amount, actor: 'razorpay-webhook' });
      log.info(`webhook ${evt.event} order=…${idTag(rzpOrder)} → ${r.result}`);
      return { status: 200, json: { ok: true, result: r.result } };
    }
    if (evt.event === 'payment.authorized') {
      const order = payment?.order_id ? await pay.findOrderByRzp(payment.order_id) : null;
      if (order && order.status !== 'paid' && Number(payment.amount) === order.amount_paise) {
        try { await razorpay.capturePayment(payment.id, order.amount_paise); log.info(`webhook authorized → captured order=…${idTag(payment.order_id)}`); }
        catch (e) { log.warn(`webhook capture failed order=…${idTag(payment.order_id)}: ${e.message}`); }
      }
      return { status: 200, json: { ok: true } };
    }
    if (evt.event === 'payment.failed') {
      if (payment?.order_id) await pay.markFailed({ razorpayOrderId: payment.order_id, paymentId: payment.id, reason: payment.error_description || payment.error_code });
      log.info(`webhook payment.failed order=…${idTag(payment?.order_id)}`);
      return { status: 200, json: { ok: true } };
    }
    return { status: 200, json: { ok: true, ignored: evt.event } };
  } catch (e) {
    log.error(`WEBHOOK FAILED ${evt.event}: ${e.message}`);
    return bad('server error', 500);
  }
}

/**
 * POST /api/verify-payment { razorpay_order_id, razorpay_payment_id, razorpay_signature } — called by the page
 * right after Razorpay Checkout succeeds, so access unlocks in seconds instead of waiting for the webhook.
 *  1. missing fields → 400 · 2. signature (HMAC of order|payment with the KEY SECRET) wrong → 400, nothing marked paid
 *  3. the order must belong to the signed-in user · 4. ask Razorpay for the payment: only `captured` with the right
 *     amount is fulfilled, through the SAME one-transaction path as the webhook (so webhook + verify = one grant).
 */
export async function handleVerifyPayment({ token, body, ip }, deps) {
  const { razorpay, pay, log, limiters } = deps;
  const orderId = body?.razorpay_order_id; const paymentId = body?.razorpay_payment_id; const signature = body?.razorpay_signature;
  if (![orderId, paymentId, signature].every((v) => typeof v === 'string' && v)) return bad('Missing payment details.', 400);
  if (!razorpay.ready) return bad('Payments are not open yet.', 503);
  if (!limiters.ip.hit(`verify:${ip}`)) return bad('Too many tries. Please wait a bit.', 429);
  if (!razorpay.verifyCheckout({ orderId, paymentId, signature })) { log.warn(`verify REJECTED: bad signature order=…${idTag(orderId)}`); return bad('Payment could not be verified.', 400); }
  try {
    const user = await currentUser(token, deps);
    if (!user) return bad('Please sign in again.', 401);
    const order = await pay.findOrderByRzp(orderId);
    if (!order || order.user_id !== user.id) return bad('Payment could not be verified.', 400);
    if (order.status === 'paid') return { status: 200, json: { ok: true, state: 'enrolled' } };
    let p = await razorpay.fetchPayment(paymentId);
    if (p?.order_id !== orderId) return bad('Payment could not be verified.', 400);
    // Instant access: if the money is only AUTHORIZED (account not on auto-capture), capture it now — but only for
    // exactly the order's server-side amount. Never capture anything else.
    if (p.status === 'authorized' && Number(p.amount) === order.amount_paise) {
      try { p = await razorpay.capturePayment(paymentId, order.amount_paise); log.info(`verify captured order=…${idTag(orderId)}`); }
      catch (e) { log.warn(`capture failed order=…${idTag(orderId)}: ${e.message}`); p = await razorpay.fetchPayment(paymentId).catch(() => p); }
    }
    if (p.status !== 'captured') { log.info(`verify order=…${idTag(orderId)} payment ${p.status} (webhook will finish)`); return { status: 200, json: { ok: true, state: 'payment_pending' } }; }
    const r = await pay.fulfil({ razorpayOrderId: orderId, paymentId, amountPaise: p.amount, actor: 'checkout-verify' });
    log.info(`verify order=…${idTag(orderId)} → ${r.result}`);
    if (r.result === 'granted' || r.result === 'already') return { status: 200, json: { ok: true, state: 'enrolled' } };
    return bad('Payment could not be verified.', 400);
  } catch (e) {
    log.error(`VERIFY FAILED order=…${idTag(orderId)}: ${e.message}`);
    return { status: 200, json: { ok: true, state: 'payment_pending' } }; // never claim failure for money that may have moved; polling/webhook decide
  }
}

const GENERIC = 'If we found a completed payment for that reference, your access is restored. Sign in with the same account and refresh.';
/**
 * POST /api/restore-access { reference } — "I paid but I'm not in". Looks the payment up AT Razorpay
 * (never trusts the browser), and grants through the same transaction as the webhook. Same reply either way.
 */
export async function handleRestore({ body, ip }, deps) {
  const { razorpay, pay, log, limiters } = deps;
  const ref = typeof body?.reference === 'string' ? body.reference.trim() : '';
  const reply = { status: 200, json: { ok: true, message: GENERIC } };
  if (!/^(pay|order)_[A-Za-z0-9]{8,30}$/.test(ref)) return bad('Enter the payment ID from your Razorpay receipt (starts with pay_).');
  if (!limiters.ip.hit(`restore:${ip}`) || !limiters.restore.hit(`restore:${ref}`)) return bad('Too many tries. Please wait a bit.', 429);
  if (!razorpay.ready) return reply;
  try {
    const payments = ref.startsWith('pay_') ? [await razorpay.fetchPayment(ref)] : await razorpay.fetchOrderPayments(ref);
    const captured = payments.find((p) => p?.status === 'captured' && p.order_id);
    if (captured) {
      const r = await pay.fulfil({ razorpayOrderId: captured.order_id, paymentId: captured.id, amountPaise: captured.amount, actor: 'restore-access' });
      log.info(`restore ref=…${idTag(ref)} → ${r.result}`);
    } else log.info(`restore ref=…${idTag(ref)} → nothing captured`);
  } catch (e) {
    if (e.status === 400 || e.status === 404) log.info(`restore ref=…${idTag(ref)} → not found at Razorpay`);
    else log.error(`RESTORE FAILED ref=…${idTag(ref)}: ${e.message}`);
  }
  return reply;
}
