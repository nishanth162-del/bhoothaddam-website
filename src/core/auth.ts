// ONE auth interface. Today: an in-memory MOCK (no storage, no network, no real accounts).
// To go live, implement AuthProvider with a real provider (email + OTP / Google) and change the single
// `export const auth` line at the bottom. No page needs to change.
import { useSyncExternalStore } from 'react';

export type User = { id: string; name: string; email: string };
export type SignInInput = { name: string; email: string };
export type SignInResult = { ok: true; user: User } | { ok: false; reason: 'coming_soon' | 'invalid' };
export interface AuthProvider {
  getUser(): User | null;
  subscribe(cb: () => void): () => void;
  signIn(input: SignInInput): Promise<SignInResult>;
  signOut(): Promise<void>;
}

/** Preview mode lets you see signed-in / enrolled UI states with fake data. Dev server, or a visit with ?preview. */
export const previewEnabled = () => {
  try { return import.meta.env.DEV || sessionStorage.getItem('bh-preview') === '1'; } catch { return false; }
};

function createMock(): AuthProvider {
  let user: User | null = null; const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  return {
    getUser: () => user,
    subscribe: (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
    async signIn({ name, email }) {
      if (!previewEnabled()) return { ok: false, reason: 'coming_soon' }; // real sign-in opens at launch
      if (!/^\S+@\S+\.\S+$/.test(email) || name.trim().length < 2) return { ok: false, reason: 'invalid' };
      user = { id: 'preview-user', name: name.trim(), email: email.trim() }; emit(); return { ok: true, user };
    },
    async signOut() { user = null; emit(); },
  };
}

export const auth: AuthProvider = createMock(); // <- swap for the real provider later

export function useAuth() {
  const user = useSyncExternalStore(auth.subscribe, auth.getUser, auth.getUser);
  return { user, signIn: auth.signIn, signOut: auth.signOut };
}
