// ONE auth interface. Two providers:
//  - API provider (real accounts): email code + Google, session in an HttpOnly cookie set by the API.
//    Used when site.json → accountsOpen is true.
//  - MOCK (preview only, no network): used while accountsOpen is false, so the live site behaves as before.
import { useSyncExternalStore } from 'react';
import { site, ME_KEY } from '../lib';

export type User = { id: string; name: string; email: string; whatsapp?: string; google?: boolean; admin?: boolean };
export type SignInInput = { name: string; email: string };
export type AuthError = 'coming_soon' | 'invalid' | 'expired' | 'wrong_code' | 'rate_limited' | 'network' | 'unavailable';
export type SignInResult = { ok: true; user: User } | { ok: false; reason: AuthError; message?: string };
export type StepResult = { ok: true } | { ok: false; reason: AuthError; message?: string };
export interface AuthProvider {
  /** true = real accounts (email code + Google). false = preview mock. */
  readonly live: boolean;
  getUser(): User | null;
  /** true until the first "who am I" check has finished (avoids flashing the sign-in form). */
  isLoading(): boolean;
  subscribe(cb: () => void): () => void;
  /** Mock only: one-step fake sign-in for the preview bar. */
  signIn(input: SignInInput): Promise<SignInResult>;
  /** Step 1: email me a 6-digit code. */
  startEmail(email: string): Promise<StepResult>;
  /** Step 2: check the code. `name` is used for a brand-new account. */
  verifyEmail(email: string, code: string, name?: string): Promise<SignInResult>;
  /** Google Identity Services gives the page an ID token; the server verifies it. */
  signInWithGoogle(credential: string): Promise<SignInResult>;
  updateProfile(p: { name?: string; whatsapp?: string }): Promise<SignInResult>;
  signOut(): Promise<void>;
}

/** Preview mode lets you see signed-in / enrolled UI states with fake data. Dev server, or a visit with ?preview. */
export const previewEnabled = () => {
  if (ACCOUNTS_OPEN) return false; // real accounts → no fake states
  try { return import.meta.env.DEV || sessionStorage.getItem('bh-preview') === '1'; } catch { return false; }
};

function store() {
  let user: User | null = null; let loading = false; const subs = new Set<() => void>();
  return {
    get user() { return user; }, get loading() { return loading; },
    set(u: User | null, l = false) { user = u; loading = l; subs.forEach((f) => f()); },
    subscribe(cb: () => void) { subs.add(cb); return () => { subs.delete(cb); }; },
  };
}
const off = async (): Promise<SignInResult> => ({ ok: false, reason: 'coming_soon' });

function createMock(): AuthProvider {
  const s = store();
  return {
    live: false, getUser: () => s.user, isLoading: () => false, subscribe: s.subscribe,
    async signIn({ name, email }) {
      if (!previewEnabled()) return { ok: false, reason: 'coming_soon' }; // real sign-in opens at launch
      if (!/^\S+@\S+\.\S+$/.test(email) || name.trim().length < 2) return { ok: false, reason: 'invalid' };
      const user = { id: 'preview-user', name: name.trim(), email: email.trim() }; s.set(user); return { ok: true, user };
    },
    startEmail: async () => ({ ok: false, reason: 'coming_soon' }), verifyEmail: off, signInWithGoogle: off, updateProfile: off,
    async signOut() { s.set(null); },
  };
}

/** Calls the accounts API with the session cookie. Never sees the cookie itself (it's HttpOnly). */
/** Local dev can point at a local API: VITE_API_URL=http://localhost:3001 VITE_ACCOUNTS_OPEN=1 npm run dev */
const API = (import.meta.env.VITE_API_URL as string | undefined) || site.waitlistApi;
const ACCOUNTS_OPEN = site.accountsOpen || (import.meta.env.DEV && import.meta.env.VITE_ACCOUNTS_OPEN === '1');

export async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; json: (T & { ok?: boolean; error?: string }) | null }> {
  const r = await fetch(`${API}/api${path}`, {
    method: init.method ?? 'GET', credentials: 'include',
    headers: init.body ? { 'Content-Type': 'application/json' } : undefined,
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20000), // free tier can take ~15 s to wake up
  });
  return { status: r.status, json: await r.json().catch(() => null) };
}

const reasonFor = (status: number, error = ''): AuthError =>
  status === 429 ? 'rate_limited' : status === 503 ? 'unavailable' : status === 400 ? 'invalid'
    : status === 401 ? (/expired|already used|new code/i.test(error) ? 'expired' : 'wrong_code') : 'network';

/** Header hint: first name only. Removed on sign-out or when the session check says signed out. */
function writeHint(u: User | null) {
  try { if (u) localStorage.setItem(ME_KEY, JSON.stringify({ name: (u.name || u.email).split(/[\s@]/)[0].slice(0, 20) })); else localStorage.removeItem(ME_KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event('bh-auth'));
}

function createApiProvider(): AuthProvider {
  const s = store(); s.set(null, true);
  s.subscribe(() => { if (!s.loading) writeHint(s.user); });
  const signedIn = (status: number, json: { user?: User; error?: string } | null): SignInResult => {
    if (status === 200 && json?.user) { s.set(json.user); window.dispatchEvent(new Event('bh-enroll')); return { ok: true, user: json.user }; }
    return { ok: false, reason: reasonFor(status, json?.error), message: json?.error };
  };
  const guard = async (f: () => Promise<SignInResult>): Promise<SignInResult> => { try { return await f(); } catch { return { ok: false, reason: 'network' }; } };
  // "Who am I?" once on load. 401 just means signed out.
  void api<{ user: User }>('/me').then(({ status, json }) => s.set(status === 200 && json?.user ? json.user : null)).catch(() => s.set(null))
    .finally(() => window.dispatchEvent(new Event('bh-enroll'))); // enrollment hooks re-ask now that we know who this is
  return {
    live: true, getUser: () => s.user, isLoading: () => s.loading, subscribe: s.subscribe,
    signIn: off,
    async startEmail(email) {
      try { const { status, json } = await api('/auth/email/start', { method: 'POST', body: { email } }); return status === 200 ? { ok: true } : { ok: false, reason: reasonFor(status, json?.error), message: json?.error }; }
      catch { return { ok: false, reason: 'network' }; }
    },
    verifyEmail: (email, code, name) => guard(async () => { const r = await api<{ user: User }>('/auth/email/verify', { method: 'POST', body: { email, code, name } }); return signedIn(r.status, r.json); }),
    signInWithGoogle: (credential) => guard(async () => { const r = await api<{ user: User }>('/auth/google', { method: 'POST', body: { credential } }); return signedIn(r.status, r.json); }),
    updateProfile: (p) => guard(async () => { const r = await api<{ user: User }>('/me', { method: 'PATCH', body: p }); return signedIn(r.status, r.json); }),
    async signOut() { try { await api('/auth/signout', { method: 'POST', body: {} }); } catch { /* cookie may survive; next /me tells */ } s.set(null); window.dispatchEvent(new Event('bh-enroll')); },
  };
}

export const auth: AuthProvider = ACCOUNTS_OPEN ? createApiProvider() : createMock();

export function useAuth() {
  const user = useSyncExternalStore(auth.subscribe, auth.getUser, auth.getUser);
  const loading = useSyncExternalStore(auth.subscribe, auth.isLoading, auth.isLoading);
  return { user, loading, live: auth.live, signIn: auth.signIn, signOut: auth.signOut, startEmail: auth.startEmail, verifyEmail: auth.verifyEmail, signInWithGoogle: auth.signInWithGoogle, updateProfile: auth.updateProfile };
}
