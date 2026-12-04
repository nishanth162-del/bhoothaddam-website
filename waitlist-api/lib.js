// Pure, dependency-free logic (so it can be unit-tested without a database or network).

export const PRODUCTS = {
  course: 'Course — ₹499',
  'one-on-one': '1-on-1 session — ₹499',
  bundle: 'Bundle (course + 1-on-1) — ₹1,299',
};

/** Validate + normalise a signup body. Returns { value } or { error }. */
export function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'invalid body' };
  const name = typeof body.name === 'string' ? body.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (name.length < 2 || name.length > 100) return { error: 'name must be 2–100 characters' };
  const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.replace(/[\s-]/g, '') : '';
  if (!/^\+?\d{10,15}$/.test(whatsapp)) return { error: 'invalid whatsapp number' };
  const product = body.product;
  if (typeof product !== 'string' || !Object.prototype.hasOwnProperty.call(PRODUCTS, product)) return { error: 'invalid product' };
  return { value: { name, whatsapp, product } };
}

export const mask = (n) => (n.length > 4 ? '*'.repeat(n.length - 4) + n.slice(-4) : '****');

/** In-memory sliding window: at most `max` hits per key per `windowMs`. */
export function createRateLimiter({ max = 5, windowMs = 60 * 60 * 1000, now = () => Date.now() } = {}) {
  const hits = new Map();
  return {
    hit(key) {
      const t = now(); const arr = (hits.get(key) || []).filter((x) => t - x < windowMs);
      if (arr.length >= max) { hits.set(key, arr); return false; }
      arr.push(t); hits.set(key, arr); return true;
    },
    prune() { const t = now(); for (const [k, v] of hits) { const keep = v.filter((x) => t - x < windowMs); if (keep.length) hits.set(k, keep); else hits.delete(k); } },
    size: () => hits.size,
  };
}
