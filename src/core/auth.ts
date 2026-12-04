// ONE auth interface. Two providers:
//  - API provider (real accounts): email code + Google, session in an HttpOnly cookie set by the API.
//    Used when site.json → accountsOpen is true.
//  - MOCK (preview only, no network): used while accountsOpen is false, so the live site behaves as before.
import { useSyncExternalStore } from 'react';
import { site, ME_KEY, readMe } from '../lib';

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
  /** End every session of this account, on every device. */
  signOutEverywhere(): Promise<void>;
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
    async signOutEverywhere() { s.set(null); },
  };
}

/** Calls the accounts API with the session cookie. Never sees the cookie itself (it's HttpOnly). */
/** Local dev can point at a local API: VITE_API_URL=http://localhost:3001 VITE_ACCOUNTS_OPEN=1 npm run dev */
const API = (import.meta.env.VITE_API_URL as string | undefined) || site.waitlistApi;
const ACCOUNTS_OPEN = site.accountsOpen || (import.meta.env.DEV && import.meta.env.VITE_ACCOUNTS_OPEN === '1');

/* ---- "session expired" + "waking up" signals (UI listens; no secrets involved) ---- */
const EXPIRED_KEY = 'bh-session-expired';
/** Remember that a signed-in session ended on its own, so /login can say so (once). */
/** `redirect` = the person was in the middle of something that needs sign-in → the app sends them to /login and back. */
export const markSessionExpired = (redirect = true) => { try { sessionStorage.setItem(EXPIRED_KEY, '1'); } catch { /* ignore */ } if (redirect) window.dispatchEvent(new Event('bh-session-expired')); };
export const sessionWasExpired = () => { try { return sessionStorage.getItem(EXPIRED_KEY) === '1'; } catch { return false; } };
export const clearSessionExpired = () => { try { sessionStorage.removeItem(EXPIRED_KEY); } catch { /* ignore */ } };
let onUnauthorized: (() => void) | null = null; // set by the API provider
let slow = 0; // requests taking > 3 s (the API waking up on the free plan)
const setSlow = (d: number) => { slow = Math.max(0, slow + d); window.dispatchEvent(new CustomEvent('bh-waking', { detail: slow > 0 })); };
export const isWaking = () => slow > 0;

export async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; json: (T & { ok?: boolean; error?: string }) | null }> {
  let flagged = false;
  const timer = setTimeout(() => { flagged = true; setSlow(1); }, 3000);
  try {
    const r = await fetch(`${API}/api${path}`, {
      method: init.method ?? 'GET', credentials: 'include',
      headers: init.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(45000), // a sleeping free-tier API can take ~15-30 s to wake
    });
    // A signed-in action came back "signed out" → the session ended (expired or revoked). Not for the first /me or sign-in calls.
    if (r.status === 401 && path !== '/me' && !path.startsWith('/auth/')) onUnauthorized?.();
    return { status: r.status, json: await r.json().catch(() => null) };
  } finally { clearTimeout(timer); if (flagged) setSlow(-1); }
}

/** Which features the server has switched on (email sign-in, payments). Cached for the page's life. */
export type ApiConfig = { paymentsOpen: boolean; emailSignIn: boolean; googleSignIn: boolean };
let configP: Promise<ApiConfig> | null = null;
export const getConfig = () => (configP ??= api<ApiConfig>('/config').then((r) => ({ paymentsOpen: !!r.json?.paymentsOpen, emailSignIn: !!r.json?.emailSignIn, googleSignIn: !!r.json?.googleSignIn }))
  .catch(() => { configP = null; return { paymentsOpen: false, emailSignIn: false, googleSignIn: true }; }));

const reasonFor = (status: number, error = ''): AuthError =>
  status === 429 ? 'rate_limited' : status === 503 ? 'unavailable' : status === 400 ? 'invalid'
    : status === 401 ? (/expired|already used|new code/i.test(error) ? 'expired' : 'wrong_code') : 'network';

/**
 * Browser-local waitlist markers (`bh-waitlist:<course>`). The server owns the real signup; these only decide
 * what a browser shows. They must not outlive the account's session — otherwise a logged-out browser keeps
 * showing "You're on the waitlist" for an account that is no longer signed in.
 */
const clearWaitlistFlags = () => {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('bh-waitlist:')) localStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('bh-waitlist:')) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
};

/**
 * Forget the account in THIS browser: the header hint, the expired note, preview overrides, and Google's
 * "auto-select this account" so the next visit doesn't silently sign the same person back in.
 * Language / theme / sound preferences are kept (they aren't about the account).
 */
function forgetAccountLocally() {
  clearWaitlistFlags();
  try {
    for (const k of Object.keys(localStorage)) if (k === ME_KEY || k.startsWith('bh-preview')) localStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('bh-session') || k.startsWith('bh-preview')) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
  try { (window as unknown as { google?: { accounts?: { id?: { disableAutoSelect?: () => void } } } }).google?.accounts?.id?.disableAutoSelect?.(); } catch { /* ignore */ }
}

/** Header hint: first name only. Removed on sign-out or when the session check says signed out. */
function writeHint(u: User | null) {
  try { if (u) localStorage.setItem(ME_KEY, JSON.stringify({ name: (u.name || u.email).split(/[\s@]/)[0].slice(0, 20) })); else localStorage.removeItem(ME_KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event('bh-auth'));
}

function createApiProvider(): AuthProvider {
  const s = store(); s.set(null, true);
  s.subscribe(() => { if (!s.loading) writeHint(s.user); });
  const signedIn = (status: number, json: { user?: User; error?: string } | null): SignInResult => {
    if (status === 200 && json?.user) { clearSessionExpired(); s.set(json.user); window.dispatchEvent(new Event('bh-enroll')); return { ok: true, user: json.user }; }
    return { ok: false, reason: reasonFor(status, json?.error), message: json?.error };
  };
  const guard = async (f: () => Promise<SignInResult>): Promise<SignInResult> => { try { return await f(); } catch { return { ok: false, reason: 'network' }; } };
  // A signed-in action got 401: the session is over. Sign out locally and let /login explain.
  onUnauthorized = () => { if (s.user) { markSessionExpired(); clearWaitlistFlags(); s.set(null); window.dispatchEvent(new Event('bh-enroll')); } };
  // "Who am I?" once on load. 401 = signed out; if this browser WAS signed in (header hint), the session expired.
  const hadHint = !!readMe();
  void api<{ user: User }>('/me').then(({ status, json }) => {
    if (status === 401 && hadHint) { markSessionExpired(false); clearWaitlistFlags(); } // the session ended; its browser markers go with it
    s.set(status === 200 && json?.user ? json.user : null);
  }).catch(() => s.set(null))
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
    // Sign out = the server revokes the session row AND clears the HttpOnly cookie; this browser forgets the account.
    async signOut() { try { await api('/auth/signout', { method: 'POST', body: {} }); } catch { /* next /me tells */ } forgetAccountLocally(); s.set(null); window.dispatchEvent(new Event('bh-enroll')); },
    async signOutEverywhere() { try { await api('/auth/signout-all', { method: 'POST', body: {} }); } catch { /* ignore */ } forgetAccountLocally(); s.set(null); window.dispatchEvent(new Event('bh-enroll')); },
  };
}

export const auth: AuthProvider = ACCOUNTS_OPEN ? createApiProvider() : createMock();

export function useAuth() {
  const user = useSyncExternalStore(auth.subscribe, auth.getUser, auth.getUser);
  const loading = useSyncExternalStore(auth.subscribe, auth.isLoading, auth.isLoading);
  return { user, loading, live: auth.live, signIn: auth.signIn, signOut: auth.signOut, signOutEverywhere: auth.signOutEverywhere, startEmail: auth.startEmail, verifyEmail: auth.verifyEmail, signInWithGoogle: auth.signInWithGoogle, updateProfile: auth.updateProfile };
}
