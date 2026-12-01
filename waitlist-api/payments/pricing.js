// SERVER-side price table. Read from the same src/data/site.json → pricing the site displays, so they can't
// drift apart — but the browser never sends an amount: orders are always priced here.
import fs from 'node:fs';

export const PRODUCT_COURSES = { course: ['c1'], bundle: ['c1', 'one-on-one'], 'one-on-one': ['one-on-one'] };
export const PRODUCTS = Object.keys(PRODUCT_COURSES);

export function loadPricing(file = new URL('../../src/data/site.json', import.meta.url)) {
  return JSON.parse(fs.readFileSync(file, 'utf8')).pricing;
}

/**
 * Price in paise for the next buyer, given how many PAID orders the product already has.
 * course: founding price for the first `foundingSeats`, then `course` for the next `courseNextSeats`, then `courseActual`.
 * bundle: `bundle` for the first `bundleSeats`, then `bundleActual`. 1-on-1: `oneOnOne`.
 */
export function priceFor(productId, paidCount, p) {
  const rs = (n) => Math.round(n * 100);
  if (productId === 'course') {
    if (paidCount < p.foundingSeats) return rs(p.founding);
    if (paidCount < p.foundingSeats + p.courseNextSeats) return rs(p.course);
    return rs(p.courseActual);
  }
  if (productId === 'bundle') return rs(paidCount < p.bundleSeats ? p.bundle : p.bundleActual);
  if (productId === 'one-on-one') return rs(p.oneOnOne);
  throw new Error(`unknown product ${productId}`);
}
