import { createContext, useContext, useEffect, useState, type ReactNode, type AnchorHTMLAttributes } from 'react';
import site from './data/site.json';
import raw from './data/videos.json';

export { site };
export type L = { te: string; en: string };
export type Video = {
  id: string; slug: string; status: 'published' | 'coming'; format: 'short' | 'long'; category: string;
  featured?: boolean; still?: string; title: L; ytId: string; igUrl: string; igViews?: number; summary: L;
  embed?: 'instagram' | 'youtube'; // which player the video page uses; default youtube. instagram = the IG post itself.
  facts: { value: string; unit: string; label: L }[]; sources: { name: string; url: string }[]; note?: L;
};
export const videos = raw as Video[];
export const cats: { id: string; label: L }[] = [
  { id: 'body', label: { te: 'శరీరం', en: 'Body' } },
  { id: 'tech', label: { te: 'టెక్', en: 'Tech' } },
  { id: 'engineering', label: { te: 'ఇంజనీరింగ్', en: 'Engineering' } },
  { id: 'nature', label: { te: 'ప్రకృతి / వాతావరణం', en: 'Nature / Weather' } },
  { id: 'everyday', label: { te: 'రోజువారీ వస్తువులు', en: 'Everyday Objects' } },
  { id: 'stories', label: { te: 'కథలు', en: 'Stories' } },
];
export const catLabel = (id: string) => cats.find((c) => c.id === id)?.label ?? { te: id, en: id };
export const fmt = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n.toLocaleString('en-IN'));

type Lang = 'te' | 'en';
const LangCtx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (te: string, en: string) => string; l: (o: L) => string }>(null as never);
export const useLang = () => useContext(LangCtx);
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setL] = useState<Lang>(() => { try { return localStorage.getItem('bh-lang') === 'te' ? 'te' : 'en'; } catch { return 'en'; } });
  const setLang = (x: Lang) => { setL(x); try { localStorage.setItem('bh-lang', x); } catch { /* ignore */ } };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return <LangCtx.Provider value={{ lang, setLang, t: (te, en) => (lang === 'te' ? te : en), l: (o) => o[lang] }}>{children}</LangCtx.Provider>;
}

// Minimal History-API router (no dependency). Prerendered HTML files make deep links work on Render.
const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p) || '/';
export function usePath() {
  const [p, setP] = useState(() => norm(location.pathname));
  useEffect(() => {
    const f = () => setP(norm(location.pathname));
    addEventListener('popstate', f); addEventListener('bh-nav', f);
    return () => { removeEventListener('popstate', f); removeEventListener('bh-nav', f); };
  }, []);
  return p;
}
export const go = (to: string) => { history.pushState({}, '', to); dispatchEvent(new Event('bh-nav')); scrollTo(0, 0); };
export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={to} {...rest} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); go(to); }}>{children}</a>;
}

export const Lens = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="27" cy="27" r="14" fill="#7c3aed" fillOpacity=".25" stroke="#fbbf24" strokeWidth="5" />
    <path d="M38 38L52 52" stroke="#fbbf24" strokeWidth="6" strokeLinecap="round" />
    <circle cx="27" cy="27" r="3.2" fill="#34d399" />
  </svg>
);

/** Course app routes are client-rendered and code-split (src/app). Everything else is the static public site. */
export const isAppPath = (p: string) => /^\/(courses|course|lesson|checkout|account|login|admin|downloads)(\/|$)/.test(p);

/**
 * Signed-in HINT for the header (first name only, in localStorage). Not security: the real check is the
 * API session cookie. It lets the header show "Sign in" vs the person's initial without loading the auth code
 * or waking the API on every public page. Written by src/core/auth.ts after each "who am I" check.
 */
export const ME_KEY = 'bh-me';
export function readMe(): { name: string } | null {
  try { const v = localStorage.getItem(ME_KEY); return v ? (JSON.parse(v) as { name: string }) : null; } catch { return null; }
}
export function useMe() {
  const [me, setMe] = useState(readMe);
  useEffect(() => {
    const f = () => setMe(readMe());
    addEventListener('bh-auth', f); addEventListener('storage', f);
    return () => { removeEventListener('bh-auth', f); removeEventListener('storage', f); };
  }, []);
  return me;
}

/**
 * Follower counts: live from the API (/api/stats, refreshed hourly server-side) with site.json as the fallback.
 * Cached in sessionStorage for 10 minutes so browsing pages doesn't refetch. `live` says which numbers are live.
 */
export type SiteStats = { instagramFollowers: number; facebookFollowers: number; youtubeSubscribers: number; totalViews: number; asOf: string; live: { instagram: boolean; facebook: boolean; youtube: boolean }; liveAt: string | null };
const STATS_KEY = 'bh-stats';
const baseStats = (): SiteStats => ({ ...site.stats, live: { instagram: false, facebook: false, youtube: false }, liveAt: null });
function mergeStats(j: { instagram?: number; facebook?: number; youtube?: number; updatedAt?: Record<string, string> } | null): SiteStats {
  const b = baseStats(); if (!j) return b;
  const at = Object.values(j.updatedAt ?? {}).sort().pop() ?? null;
  return {
    ...b,
    instagramFollowers: j.instagram ?? b.instagramFollowers, facebookFollowers: j.facebook ?? b.facebookFollowers, youtubeSubscribers: j.youtube ?? b.youtubeSubscribers,
    live: { instagram: j.instagram != null, facebook: j.facebook != null, youtube: j.youtube != null }, liveAt: at,
  };
}
let statsP: Promise<SiteStats> | null = null;
function loadStats(): Promise<SiteStats> {
  try { const c = JSON.parse(sessionStorage.getItem(STATS_KEY) || 'null'); if (c && Date.now() - c.t < 10 * 60 * 1000) return Promise.resolve(mergeStats(c.j)); } catch { /* ignore */ }
  const api = (import.meta.env.VITE_API_URL as string | undefined) || site.waitlistApi;
  return (statsP ??= fetch(`${api}/api/stats`, { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).then((j) => {
    try { sessionStorage.setItem(STATS_KEY, JSON.stringify({ t: Date.now(), j })); } catch { /* ignore */ }
    return mergeStats(j);
  }).catch(() => baseStats()));
}
export function useStats(): SiteStats {
  const [s, setS] = useState<SiteStats>(baseStats);
  useEffect(() => { let off = false; void loadStats().then((x) => { if (!off) setS(x); }); return () => { off = true; }; }, []);
  return s;
}
