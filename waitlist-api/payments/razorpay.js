// Razorpay over plain HTTPS (no SDK). Env: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET.
// Use TEST keys (rzp_test_…) until the owner says go live.
import crypto from 'node:crypto';

/** Webhook signature: hex HMAC-SHA256 of the RAW request body with the webhook secret. Constant-time compare. */
export function verifyWebhookSignature(rawBody, signature, secret) {
  if (!secret || typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature) || !Buffer.isBuffer(rawBody)) return false;
  const want = crypto.createHmac('sha256', secret).update(rawBody).digest();
  return crypto.timingSafeEqual(want, Buffer.from(signature, 'hex'));
}

/**
 * Checkout success signature (Razorpay Standard Checkout): hex HMAC-SHA256 of "<order_id>|<payment_id>"
 * with the KEY SECRET. Proves Razorpay issued this pair for our order. Constant-time compare.
 */
export function verifyPaymentSignature({ orderId, paymentId, signature }, keySecret) {
  if (!keySecret || ![orderId, paymentId, signature].every((v) => typeof v === 'string' && v.length > 0 && v.length < 200)) return false;
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const want = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest();
  return crypto.timingSafeEqual(want, Buffer.from(signature, 'hex'));
}

export function createRazorpay({ keyId = process.env.RAZORPAY_KEY_ID, keySecret = process.env.RAZORPAY_KEY_SECRET, webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET, fetchImpl = fetch } = {}) {
  const auth = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const call = async (method, path, body) => {
    const r = await fetchImpl(`https://api.razorpay.com/v1${path}`, {
      method, headers: { Authorization: auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error(`Razorpay ${method} ${path.split('/').slice(0, 2).join('/')} → HTTP ${r.status}`); e.status = r.status; throw e; }
    return j;
  };
  const api = {
    ready: !!(keyId && keySecret),            // orders + checkout verify + restore
    authOk: null,                             // null = not checked yet; false = Razorpay rejected the keys (401)
    /** Ask Razorpay whether these keys work (cheap read). Sets authOk. Never throws. */
    async checkKeys() {
      if (!keyId || !keySecret) { api.authOk = false; return false; }
      try { await call('GET', '/orders?count=1'); api.authOk = true; }
      catch (e) { if (e.status === 401) api.authOk = false; }
      return api.authOk;
    },
    webhookReady: !!webhookSecret,            // webhook needs its own secret (Razorpay dashboard → Webhooks)
    keyId,
    mode: keyId?.startsWith('rzp_live_') ? 'live' : 'test',
    verify: (raw, sig) => verifyWebhookSignature(raw, sig, webhookSecret),
    verifyCheckout: (p) => verifyPaymentSignature(p, keySecret),
    /** Returns Razorpay's order id. Amount in paise. */
    async createOrder({ amount, receipt, notes }) { return (await call('POST', '/orders', { amount, currency: 'INR', receipt, notes })).id; },
    fetchPayment: (id) => call('GET', `/payments/${encodeURIComponent(id)}`),
    /** Capture an authorized payment (needed when the account isn't on auto-capture). Amount must equal the authorized amount. */
    capturePayment: (id, amount) => call('POST', `/payments/${encodeURIComponent(id)}/capture`, { amount, currency: 'INR' }),
    async fetchOrderPayments(orderId) { return (await call('GET', `/orders/${encodeURIComponent(orderId)}/payments`)).items || []; },
  };
  return api;
}
