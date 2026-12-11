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
// PREVIEW builds (VITE_MEMORY_ROUTER=1) keep the path in memory, so the site can run inside a sandboxed preview frame.
const MEM = import.meta.env.VITE_MEMORY_ROUTER === '1';
let memPath = '/';
const here = () => (MEM ? memPath : norm(location.pathname));
export function usePath() {
  const [p, setP] = useState(here);
  useEffect(() => {
    const f = () => setP(here());
    addEventListener('popstate', f); addEventListener('bh-nav', f);
    return () => { removeEventListener('popstate', f); removeEventListener('bh-nav', f); };
  }, []);
  return p;
}
/** Go to a page. A "#part" at the end scrolls to that part once the page has drawn (e.g. /services#sponsor). */
export const go = (to: string) => {
  const [path, part] = to.split('#');
  if (MEM) memPath = norm(path.split('?')[0]); else history.pushState({}, '', to);
  dispatchEvent(new Event('bh-nav'));
  scrollTo(0, 0);
  if (part) setTimeout(() => document.getElementById(part)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
};
export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={to} {...rest} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); go(to); }}>{children}</a>;
}

export const Lens = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="27" cy="27" r="14" fill="#f5b301" fillOpacity=".14" stroke="#f5b301" strokeWidth="5" />
    <path d="M38 38L52 52" stroke="#f5b301" strokeWidth="6.5" strokeLinecap="round" />
    <circle cx="27" cy="27" r="3.4" fill="#2dd4bf" />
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
