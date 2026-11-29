// ONE enrollment interface. Behaviour is specified in /ENROLLMENT-CONTRACT.md — read it before changing anything.
// Today's provider is a WAITLIST mock: it never takes money and never unlocks anything.
import { useCallback, useEffect, useState } from 'react';
import { site } from '../lib';
import { auth, api } from './auth';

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
  restoreAccess(input: { email?: string; whatsapp?: string; paymentRef?: string }): Promise<{ ok: boolean; message: 'coming_soon' | 'sent' }>;
}

export const validateWhatsapp = (v: string) => /^\+?\d{10,15}$/.test(v.replace(/[\s-]/g, ''));
const WL = (id: string) => `bh-waitlist:${id}`;           // only a boolean "I joined" flag, never name/number
const PV = (id: string) => `bh-preview-state:${id}`;      // preview-mode override (see auth.previewEnabled)
const read = (k: string) => { try { return sessionStorage.getItem(k) ?? localStorage.getItem(k); } catch { return null; } };

function createWaitlistMock(): EnrollmentProvider {
  const getState = async (courseId: string): Promise<EnrollmentState> => {
    const pv = read(PV(courseId)); if (pv) return pv as EnrollmentState;
    const local: EnrollmentState = read(WL(courseId)) ? 'waitlisted' : 'not_enrolled';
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
      const u = auth.getUser(); // signed in without a number yet → save it on the account, so the signup links to it
      if (auth.live && u && !u.whatsapp) void auth.updateProfile({ whatsapp });
      try { localStorage.setItem(WL(productId === 'course' || productId === 'bundle' ? 'c1' : productId), '1'); } catch { /* ignore */ }
      window.dispatchEvent(new Event('bh-enroll'));
      return { ok: true, state: 'waitlisted', via };
    },
    async restoreAccess() { return { ok: false, message: 'coming_soon' }; },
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
  const refresh = useCallback(() => { if (courseId) void enrollment.confirm(courseId).then(setState); }, [courseId]);
  useEffect(() => { refresh(); addEventListener('bh-enroll', refresh); return () => removeEventListener('bh-enroll', refresh); }, [refresh]);
  return { state, refresh };
}
