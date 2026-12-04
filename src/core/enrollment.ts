// ONE enrollment interface. Behaviour is specified in /ENROLLMENT-CONTRACT.md — read it before changing anything.
// Waitlist always works. Payments (Razorpay) only when site.json → paymentsOpen is true; even then the browser
// never decides enrollment: after paying it polls GET /api/enrollment/:courseId until the server says so.
import { useCallback, useEffect, useState } from 'react';
import { site } from '../lib';
import { auth, api, getConfig } from './auth';

export type EnrollmentState = 'not_enrolled' | 'waitlisted' | 'payment_pending' | 'payment_failed' | 'enrolled';
export type EnrollInput = { productId: string; name: string; whatsapp: string };
export type EnrollResult =
  | { ok: true; state: EnrollmentState; via?: 'form' | 'email' }
  | { ok: false; reason: 'invalid_name' | 'invalid_whatsapp' | 'network' };
export interface EnrollmentProvider {
  /** Server-owned truth. The browser only ever READS this. */
  getState(courseId: string): Promise<EnrollmentState>;
  /** Today: join the waitlist. Later: create a checkout/order. Never flips to 'enrolled' by itself. */
  enroll(input: EnrollInput): Promise<EnrollResult>;
  /** Poll target after payment: ask the server again. Idempotent and safe to call repeatedly. */
  confirm(courseId: string): Promise<EnrollmentState>;
  /** "I paid but I'm not in" path. */
  restoreAccess(input: { email?: string; whatsapp?: string; paymentRef?: string }): Promise<{ ok: boolean; message: 'coming_soon' | 'sent' | 'invalid' | 'network' }>;
}

export const validateWhatsapp = (v: string) => /^\+?\d{10,15}$/.test(v.replace(/[\s-]/g, ''));
const WL = (id: string) => `bh-waitlist:${id}`;           // "I joined" flag — 'anon' (no account) or 'account' ('1' = older builds, treated as 'account'); never name/number
const PV = (id: string) => `bh-preview-state:${id}`;      // preview-mode override (see auth.previewEnabled)
const read = (k: string) => { try { return sessionStorage.getItem(k) ?? localStorage.getItem(k); } catch { return null; } };

function createWaitlistMock(): EnrollmentProvider {
  const getState = async (courseId: string): Promise<EnrollmentState> => {
    const pv = read(PV(courseId)); if (pv) return pv as EnrollmentState;
    const flag = read(WL(courseId));
    // A signed-out browser counts as waitlisted only when it joined WITHOUT an account ('anon'). A flag left
    // by an account ('1' from older builds, 'account') is stale once that account signs out — ignore it.
    const signedIn = !!auth.getUser();
    const local: EnrollmentState = (flag === 'anon' || (flag !== null && signedIn)) ? 'waitlisted' : 'not_enrolled';
    if (auth.live && auth.getUser()) { // signed in: the server's answer wins (it also knows waitlist signups from other devices)
      try { const r = await api<{ state: EnrollmentState }>(`/enrollment/${encodeURIComponent(courseId)}`); if (r.status === 200 && r.json?.state) return r.json.state === 'not_enrolled' ? local : r.json.state; } catch { /* fall back */ }
    }
    return local;
  };
  return {
    getState, confirm: getState,
    async enroll({ productId, name, whatsapp }) {
      if (name.trim().length < 2) return { ok: false, reason: 'invalid_name' };
      if (!validateWhatsapp(whatsapp)) return { ok: false, reason: 'invalid_whatsapp' };
      let via: 'form' | 'email' = 'form';
      try { // Save the signup to our waitlist API (it lands in the waitlist_signups table).
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 15000);
        const r = await fetch(site.waitlistApi + '/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, whatsapp, product: productId }), signal: ctl.signal });
        clearTimeout(t);
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.ok) throw new Error('api');
      } catch { // API unreachable (e.g. service waking up) → fall back to email so the signup is not lost.
        const body = `Waitlist: ${productId}\nName: ${name}\nWhatsApp: ${whatsapp}`;
        location.href = `mailto:${site.email}?subject=${encodeURIComponent('Waitlist: ' + productId)}&body=${encodeURIComponent(body)}`; via = 'email';
      }
      // Tag how the browser joined: 'anon' may outlive a visit (no account to sign out of); 'account' is
      // owned by the server and cleared on sign-out. Older builds wrote '1', treated as 'account'.
      try { localStorage.setItem(WL(productId === 'course' || productId === 'bundle' ? 'c1' : productId), auth.getUser() ? 'account' : 'anon'); } catch { /* ignore */ }
      window.dispatchEvent(new Event('bh-enroll'));
      return { ok: true, state: 'waitlisted', via };
    },
    async restoreAccess({ paymentRef }) {
      if (!PAYMENTS_OPEN || !auth.live) return { ok: false, message: 'coming_soon' };
      try { const r = await api('/restore-access', { method: 'POST', body: { reference: (paymentRef || '').trim() } }); return { ok: r.status === 200, message: r.status === 200 ? 'sent' : 'invalid' }; }
      catch { return { ok: false, message: 'network' }; }
    },
  };
}
export const enrollment: EnrollmentProvider = createWaitlistMock(); // <- swap for the real provider later

/** Preview mode only: force a state so every UI state can be reviewed. Not available in production. */
export const setPreviewState = (courseId: string, s: EnrollmentState | null) => {
  try { if (s) sessionStorage.setItem(PV(courseId), s); else sessionStorage.removeItem(PV(courseId)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('bh-enroll'));
};

export function useEnrollment(courseId: string) {
  const [state, setState] = useState<EnrollmentState>('not_enrolled');
  // `loaded` = we know the real answer (sign-in check finished + server asked). Until then show "Checking…",
  // never a wrong "Join the waitlist" to someone who already bought.
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(() => {
    if (!courseId) return;
    void enrollment.confirm(courseId).then((s) => { setState(s); if (!auth.isLoading()) setLoaded(true); });
  }, [courseId]);
  useEffect(() => {
    refresh(); addEventListener('bh-enroll', refresh);
    // Another tab signed out (its sign-out clears the waitlist markers) → re-ask here too, so this tab
    // doesn't keep showing account state for a session that no longer exists.
    const onStorage = (e: StorageEvent) => { if (e.key?.startsWith('bh-waitlist:')) refresh(); };
    addEventListener('storage', onStorage);
    return () => { removeEventListener('bh-enroll', refresh); removeEventListener('storage', onStorage); };
  }, [refresh]);
  return { state, refresh, loaded };
}

/* ---------- Payments (Razorpay checkout) — only used when site.json → paymentsOpen is true ---------- */
/** Live switch is site.json; the local dev server can test with VITE_PAYMENTS_OPEN=1. */
export const PAYMENTS_OPEN = site.paymentsOpen || (import.meta.env.DEV && import.meta.env.VITE_PAYMENTS_OPEN === '1');
type RzpResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RzpFailure = { error?: { description?: string; reason?: string } };
type RzpCheckout = { open(): void; on(evt: 'payment.failed', cb: (r: RzpFailure) => void): void };
type RzpWindow = Window & { Razorpay?: new (opts: Record<string, unknown>) => RzpCheckout };
export type PayResult = { ok: true; state: EnrollmentState } | { ok: false; reason: 'needs_signin' | 'already' | 'unavailable' | 'cancelled' | 'network' };

function loadCheckoutJs(): Promise<void> {
  const w = window as RzpWindow; if (w.Razorpay) return Promise.resolve();
  return new Promise((res, rej) => {
    const sc = document.createElement('script'); sc.src = 'https://checkout.razorpay.com/v1/checkout.js'; sc.async = true;
    sc.onload = () => res(); sc.onerror = () => rej(new Error('checkout.js')); document.head.appendChild(sc);
  });
}

/**
 * Creates the order ON THE SERVER (it sets the price) and opens Razorpay. On success the page sends the three
 * values to POST /api/verify-payment; the SERVER checks the signature and asks Razorpay before unlocking.
 * The returned state is the server's answer ('enrolled' or 'payment_pending' → caller polls awaitSettled()).
 * `onFailedAttempt` fires when a try fails inside the modal (the person can retry there).
 */
export async function startPayment(productId: string, onFailedAttempt?: (msg: string) => void): Promise<PayResult> {
  if (!PAYMENTS_OPEN || !auth.live) return { ok: false, reason: 'unavailable' };
  if (!auth.getUser()) return { ok: false, reason: 'needs_signin' };
  try {
    const r = await api<{ order: { id: string }; checkout: Record<string, unknown> }>('/orders', { method: 'POST', body: { productId } });
    if (r.status === 401) return { ok: false, reason: 'needs_signin' };
    if (r.status === 409) return { ok: false, reason: 'already' };
    if (r.status === 503) return { ok: false, reason: 'unavailable' };
    if (r.status !== 200 || !r.json?.checkout) return { ok: false, reason: 'network' };
    await loadCheckoutJs();
    const { order, checkout } = r.json;
    return await new Promise<PayResult>((resolve) => {
      const Rzp = (window as RzpWindow).Razorpay!;
      const rzp = new Rzp({ ...checkout, theme: { color: '#fbbf24' },
        handler: (resp: RzpResponse) => {
          void api<{ state: EnrollmentState }>('/verify-payment', { method: 'POST', body: {
            razorpay_order_id: resp.razorpay_order_id, razorpay_payment_id: resp.razorpay_payment_id, razorpay_signature: resp.razorpay_signature,
          } }).then((v) => resolve({ ok: true, state: v.status === 200 && v.json?.state ? v.json.state : 'payment_pending' }))
            .catch(() => resolve({ ok: true, state: 'payment_pending' })) // can't reach the server: poll; the webhook still settles it
            .finally(() => window.dispatchEvent(new Event('bh-enroll')));
        },
        modal: { ondismiss: () => { void api(`/orders/${order.id}/cancel`, { method: 'POST', body: {} }).catch(() => {}); resolve({ ok: false, reason: 'cancelled' }); } } });
      rzp.on('payment.failed', (r) => onFailedAttempt?.(r.error?.description || 'Payment failed.'));
      rzp.open();
    });
  } catch { return { ok: false, reason: 'network' }; }
}

/** Poll the server with backoff (≈2 min total) until a terminal state. Never assumes success. */
export async function awaitSettled(courseId: string, onState: (s: EnrollmentState) => void): Promise<EnrollmentState> {
  let s: EnrollmentState = 'payment_pending';
  for (const wait of [2000, 3000, 5000, 8000, 13000, 21000, 34000, 34000]) {
    await new Promise((r) => setTimeout(r, wait));
    s = await enrollment.confirm(courseId); onState(s);
    if (s === 'enrolled' || s === 'payment_failed') break;
  }
  window.dispatchEvent(new Event('bh-enroll'));
  return s;
}

/**
 * Payments are open only when BOTH switches are on: site.json → paymentsOpen AND the server (Render PAYMENTS_OPEN
 * + Razorpay keys present). null while asking. So a "Pay now" button only ever appears when paying really works.
 */
export function usePaymentsOpen(): boolean | null {
  const [open, setOpen] = useState<boolean | null>(PAYMENTS_OPEN ? null : false);
  useEffect(() => {
    if (!PAYMENTS_OPEN) return;
    let off = false;
    void getConfig().then((c) => { if (!off) setOpen(!!c.paymentsOpen); }).catch(() => { if (!off) setOpen(false); });
    return () => { off = true; };
  }, []);
  return open;
}
