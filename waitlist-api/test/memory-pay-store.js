// In-memory stand-in for payments/store.js (same interface) for tests. Shares entitlements with the accounts memory store.
import { PRODUCT_COURSES } from '../payments/pricing.js';

let n = 0; const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

export function createMemoryPayStore(accounts) {
  const orders = []; const audit = []; let chain = Promise.resolve();
  const now = () => Date.now();
  const lock = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; }; // serialise like the advisory lock
  return {
    _orders: orders, _audit: audit,
    async audit(e) { audit.push(e); },
    async paidCount(productId) { return orders.filter((o) => o.product_id === productId && o.status === 'paid').length; },
    createOrderOnce({ userId, productId, price, createRemote }) {
      return lock(async () => {
        const open = orders.filter((o) => o.user_id === userId && o.product_id === productId && o.status === 'created' && now() - o.at < 30 * 60e3).at(-1);
        if (open) return { order: { ...open }, reused: true };
        const attempt = orders.filter((o) => o.user_id === userId && o.product_id === productId).length + 1;
        const row = { id: uid(), user_id: userId, product_id: productId, amount_paise: await price(), currency: 'INR', status: 'creating', attempt, at: now() };
        const rzp = await createRemote(row); // throws → nothing stored (transaction rollback)
        Object.assign(row, { razorpay_order_id: rzp, status: 'created' }); orders.push(row);
        audit.push({ actor: `user:${userId}`, action: 'order_created', orderId: row.id });
        return { order: { ...row }, reused: false };
      });
    },
    async findOrderByRzp(id) { return orders.find((o) => o.razorpay_order_id === id) ?? null; },
    fulfil({ razorpayOrderId, paymentId, amountPaise, actor }) {
      return lock(async () => {
        const o = orders.find((x) => x.razorpay_order_id === razorpayOrderId);
        if (!o) return { result: 'unknown' };
        if (o.status === 'paid') return { result: 'already', order: { ...o } };
        if (Number(amountPaise) !== o.amount_paise) { audit.push({ actor, action: 'amount_mismatch', orderId: o.id }); return { result: 'amount_mismatch', order: { ...o } }; }
        Object.assign(o, { status: 'paid', razorpay_payment_id: paymentId });
        for (const courseId of PRODUCT_COURSES[o.product_id]) {
          if (!(await accounts.hasEntitlement(o.user_id, courseId))) accounts._ents.push({ id: uid(), user_id: o.user_id, course_id: courseId, source: 'payment', order_id: o.id, revoked_at: null });
        }
        audit.push({ actor, action: actor === 'restore-access' ? 'restore_granted' : 'payment_captured', orderId: o.id });
        return { result: 'granted', order: { ...o } };
      });
    },
    async markFailed({ razorpayOrderId }) {
      const o = orders.find((x) => x.razorpay_order_id === razorpayOrderId && ['creating', 'created', 'expired'].includes(x.status));
      if (o) { o.status = 'failed'; audit.push({ actor: 'razorpay-webhook', action: 'payment_failed', orderId: o.id }); }
      return !!o;
    },
    async cancelOpen({ orderId, userId }) { const o = orders.find((x) => x.id === orderId && x.user_id === userId && x.status === 'created'); if (o) o.status = 'expired'; return !!o; },
    async listOrders() {
      const users = accounts._users;
      const rows = [...orders].reverse().map((o) => ({ ...o, email: users.find((u) => u.id === o.user_id)?.email }));
      const paid = orders.filter((o) => o.status === 'paid');
      return { orders: rows, paidCount: paid.length, paidPaise: paid.reduce((s, o) => s + o.amount_paise, 0) };
    },
    async latestOrderFor(userId, courseId) {
      const products = Object.entries(PRODUCT_COURSES).filter(([, cs]) => cs.includes(courseId)).map(([p]) => p);
      const o = orders.filter((x) => x.user_id === userId && products.includes(x.product_id)).at(-1);
      return o ? { status: o.status, fresh: now() - o.at < 30 * 60e3, recent: now() - o.at < 24 * 3600e3 } : null;
    },
  };
}
