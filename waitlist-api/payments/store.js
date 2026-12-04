// All payment SQL. Money-moving steps run in ONE transaction (ENROLLMENT-CONTRACT.md §1 rule 4: no half-enrolled users).
// test/memory-pay-store.js mirrors this interface for tests.
import { PRODUCT_COURSES } from './pricing.js';

const OPEN_MINUTES = 30; // an unpaid order older than this is not reused and no longer shows as "payment pending"
const ORDER_COLS = 'id, created_at, user_id, product_id, amount_paise, currency, status, attempt, razorpay_order_id, razorpay_payment_id, paid_at';

export function createPayStore(pool) {
  async function tx(fn) {
    const c = await pool.connect();
    try { await c.query('begin'); const out = await fn(c); await c.query('commit'); return out; }
    catch (e) { await c.query('rollback').catch(() => {}); throw e; }
    finally { c.release(); }
  }
  const audit = (q, { actor, action, userId = null, orderId = null, details = {} }) =>
    q.query('insert into audit_log (actor, action, user_id, order_id, details) values ($1, $2, $3, $4, $5)', [actor, action, userId, orderId, JSON.stringify(details)]);

  return {
    audit: (entry) => audit(pool, entry),

    async paidCount(productId) {
      return (await pool.query(`select count(*)::int n from orders where product_id = $1 and status = 'paid'`, [productId])).rows[0].n;
    },

    /**
     * Idempotent order creation. Serialised per user+product with an advisory lock, so a double click or a
     * second tab gets the SAME open order instead of a second one. `price()` and `createRemote()` run inside.
     */
    async createOrderOnce({ userId, productId, price, createRemote }) {
      return tx(async (c) => {
        await c.query('select pg_advisory_xact_lock(hashtext($1))', [`order:${userId}:${productId}`]);
        const open = (await c.query(
          `select ${ORDER_COLS} from orders where user_id = $1 and product_id = $2 and status = 'created'
           and razorpay_order_id is not null and created_at > now() - interval '${OPEN_MINUTES} minutes' order by created_at desc limit 1`, [userId, productId])).rows[0];
        if (open) return { order: open, reused: true };
        const attempt = (await c.query('select count(*)::int n from orders where user_id = $1 and product_id = $2', [userId, productId])).rows[0].n + 1;
        const amount = await price();
        const row = (await c.query(
          `insert into orders (user_id, product_id, amount_paise, attempt, idempotency_key) values ($1, $2, $3, $4, $5) returning ${ORDER_COLS}`,
          [userId, productId, amount, attempt, `${userId}:${productId}:${attempt}`])).rows[0];
        const rzp = await createRemote(row); // if Razorpay fails, the whole transaction rolls back
        const order = (await c.query(`update orders set razorpay_order_id = $2, status = 'created' where id = $1 returning ${ORDER_COLS}`, [row.id, rzp])).rows[0];
        await audit(c, { actor: `user:${userId}`, action: 'order_created', userId, orderId: order.id, details: { productId, amount, attempt } });
        return { order, reused: false };
      });
    },

    findOrderByRzp: async (razorpayOrderId) => (await pool.query(`select ${ORDER_COLS} from orders where razorpay_order_id = $1`, [razorpayOrderId])).rows[0] ?? null,

    /**
     * Webhook / restore path. In ONE transaction: lock the order, mark it paid, grant every course the product
     * includes. Already paid → 'already' (no second grant). Unknown order / wrong amount → nothing granted.
     */
    async fulfil({ razorpayOrderId, paymentId, amountPaise, actor }) {
      return tx(async (c) => {
        const o = (await c.query(`select ${ORDER_COLS} from orders where razorpay_order_id = $1 for update`, [razorpayOrderId])).rows[0];
        if (!o) return { result: 'unknown' };
        if (o.status === 'paid') return { result: 'already', order: o };
        if (Number(amountPaise) !== o.amount_paise) {
          await audit(c, { actor, action: 'amount_mismatch', userId: o.user_id, orderId: o.id, details: { expected: o.amount_paise, got: Number(amountPaise), paymentId } });
          return { result: 'amount_mismatch', order: o };
        }
        const paid = (await c.query(`update orders set status = 'paid', paid_at = now(), razorpay_payment_id = $2 where id = $1 returning ${ORDER_COLS}`, [o.id, paymentId])).rows[0];
        for (const courseId of PRODUCT_COURSES[o.product_id]) {
          // If they already have access (e.g. a manual grant), keep that row; the payment is still recorded on the order.
          await c.query(
            `insert into entitlements (user_id, course_id, source, order_id) values ($1, $2, 'payment', $3)
             on conflict do nothing`, [o.user_id, courseId, o.id]);
        }
        await audit(c, { actor, action: actor === 'restore-access' ? 'restore_granted' : 'payment_captured', userId: o.user_id, orderId: o.id, details: { paymentId, amount: o.amount_paise, product: o.product_id } });
        return { result: 'granted', order: paid };
      });
    },

    /** payment.failed: only an unpaid order can fail; a paid order never goes back. */
    async markFailed({ razorpayOrderId, paymentId, reason }) {
      return tx(async (c) => {
        const o = (await c.query(`update orders set status = 'failed', failure_reason = $2 where razorpay_order_id = $1 and status in ('creating', 'created', 'expired') returning id, user_id`, [razorpayOrderId, String(reason || '').slice(0, 200)])).rows[0];
        if (o) await audit(c, { actor: 'razorpay-webhook', action: 'payment_failed', userId: o.user_id, orderId: o.id, details: { paymentId, reason } });
        return !!o;
      });
    },

    /** Checkout closed without paying → stop showing "payment pending". A later webhook can still fulfil it. */
    async cancelOpen({ orderId, userId }) {
      return (await pool.query(`update orders set status = 'expired' where id = $1 and user_id = $2 and status = 'created'`, [orderId, userId])).rowCount > 0;
    },

    /** Admin: newest orders with the buyer's email, plus paid totals. */
    async listOrders(limit = 500) {
      const rows = (await pool.query(
        `select o.id, o.created_at, o.paid_at, o.product_id, o.amount_paise, o.status, o.razorpay_order_id, o.razorpay_payment_id,
                u.email, u.name
         from orders o join users u on u.id = o.user_id order by o.created_at desc limit $1`, [limit])).rows;
      const t = (await pool.query(`select count(*)::int paid, coalesce(sum(amount_paise), 0)::bigint paise from orders where status = 'paid'`)).rows[0];
      return { orders: rows, paidCount: t.paid, paidPaise: Number(t.paise) };
    },

    /** Latest order that would unlock this course, for the enrollment state. */
    async latestOrderFor(userId, courseId) {
      const products = Object.entries(PRODUCT_COURSES).filter(([, cs]) => cs.includes(courseId)).map(([p]) => p);
      return (await pool.query(
        `select status, created_at, (created_at > now() - interval '${OPEN_MINUTES} minutes') as fresh, (created_at > now() - interval '24 hours') as recent
         from orders where user_id = $1 and product_id = any($2) order by created_at desc limit 1`, [userId, products])).rows[0] ?? null;
    },
  };
}
