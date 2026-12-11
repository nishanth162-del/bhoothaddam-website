import { lazy, Suspense, useEffect, useState } from 'react';
import { LangProvider, useLang, usePath, Link, Lens, site, videos, isAppPath, useMe } from './lib';
import { pop, boing, setSound, soundOn } from './sound';
const loadCourses = () => import('./app/CourseApp'); // code-split: the public site never downloads this
const CourseApp = lazy(loadCourses);
import { Home, Videos, VideoPage, Suggest, About, Services, NotFound } from './pages';

const SunIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
const MoonIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>;
const SoundIcon = (on: boolean) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" />{on ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="M17 9l5 6M22 9l-5 6" />}</svg>;

function Logo() {
  return <Link to="/" className="logo" aria-label="Bhoothaddam, home"><Lens size={32} /><span className="logo-t" aria-hidden="true"><span className="wm-te" lang="te">భూతద్దం</span><span className="wm-en">Bhoothaddam</span></span></Link>;
}

/** Header account entry: "Sign in" (→ /login) or the signed-in person's initial (→ /account). */
function AccountButton() {
  const { t } = useLang(); const me = useMe();
  if (!site.accountsOpen) return null;
  const warm = { onPointerEnter: () => void loadCourses(), onFocus: () => void loadCourses() };
  return me
    ? <Link to="/account" className="chip-btn me-btn" aria-label={t('మీ అకౌంట్', 'Your account')} title={me.name} {...warm}><span className="me-dot">{me.name.charAt(0).toUpperCase()}</span></Link>
    : <Link to="/login" className="chip-btn signin-btn" {...warm}>{t('సైన్ ఇన్', 'Sign in')}</Link>;
}

/** Sound + theme switches. Shown in the header on wider screens and always in the footer, so a phone header
 *  stays one clean row. Both copies stay in sync through the 'bh-prefs' event. */
function Prefs({ className = '' }: { className?: string }) {
  const { t } = useLang();
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'dark');
  const [snd, setSnd] = useState(soundOn());
  useEffect(() => {
    const f = () => { setTheme(document.documentElement.dataset.theme || 'dark'); setSnd(soundOn()); };
    addEventListener('bh-prefs', f); return () => removeEventListener('bh-prefs', f);
  }, []);
  const flip = () => {
    const n = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = n;
    try { localStorage.setItem('bh-theme', n); } catch { /* ignore */ }
    dispatchEvent(new Event('bh-prefs')); boing();
  };
  const toggleSound = () => { const n = !snd; setSound(n); dispatchEvent(new Event('bh-prefs')); if (n) pop(); };
  return (
    <span className={`prefs ${className}`}>
      <button className="chip-btn" onClick={toggleSound} aria-pressed={snd} aria-label={t('శబ్దాలు', 'Sounds')} title={t('శబ్దాలు', 'Sounds')} data-nosound>{SoundIcon(snd)}</button>
      <button className="chip-btn" onClick={flip} aria-label={theme === 'dark' ? t('లైట్ థీమ్', 'Switch to light theme') : t('డార్క్ థీమ్', 'Switch to dark theme')} title={t('థీమ్', 'Theme')} data-nosound>{theme === 'dark' ? SunIcon : MoonIcon}</button>
    </span>
  );
}

function Header() {
  const { lang, setLang, t } = useLang();
  const path = usePath();
  // Highlight where the visitor is. A video page counts as Videos; course pages count as Courses.
  const section = path.startsWith('/v/') ? '/videos' : /^\/(course|lesson|checkout|downloads)(\/|$)/.test(path) ? '/courses' : path;
  const cur = (p: string) => (section === p ? ('page' as const) : undefined);
  return (
    <header className="hdr">
      <div className="wrap hdr-in">
        <Logo />
        <nav className="nav" aria-label="Main">
          <Link to="/videos" aria-current={cur('/videos')}>{t('వీడియోలు', 'Videos')}</Link>
          <Link to="/services" aria-current={cur('/services')}>{t('సేవలు', 'Services')}</Link>
          <Link to="/courses" aria-current={cur('/courses')} onPointerEnter={() => void loadCourses()} onFocus={() => void loadCourses()}>{t('కోర్సులు', 'Courses')}</Link>
          <Link to="/about" aria-current={cur('/about')}>{t('మా గురించి', 'About')}</Link>
          <Link to="/suggest" aria-current={cur('/suggest')}>{t('టాపిక్ చెప్పండి', 'Suggest')}</Link>
        </nav>
        <div className="tools">
          <AccountButton />
          <div className="lang-toggle" role="group" aria-label="Language">
            <button aria-pressed={lang === 'en'} onClick={() => setLang('en')} data-nosound>EN</button>
            <button aria-pressed={lang === 'te'} onClick={() => setLang('te')} data-nosound lang="te" aria-label="తెలుగు"><span className="lg-full">తెలుగు</span><span className="lg-short" aria-hidden="true">తె</span></button>
          </div>
          <Prefs className="hide-sm" />
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const { t } = useLang();
  const ext = { target: '_blank', rel: 'noopener' } as const;
  return (
    <footer className="ftr">
      <div className="wrap ftr-in">
        <div className="ftr-brand">
          <Logo />
          <p className="muted about-line">{t('తెలుగులో 3D సైన్స్. రోజువారీ వస్తువుల లోపల దాగిన సిస్టమ్‌ను, నిజమైన సంఖ్యలతో చూపిస్తాం.', 'Science in Telugu, made visual. The hidden system inside everyday things, with real numbers.')}</p>
        </div>
        <nav className="ftr-links" aria-label={t('సైట్', 'Site')}>
          <h4>{t('చూడండి', 'Explore')}</h4>
          <Link to="/videos">{t('వీడియోలు', 'Videos')}</Link>
          <Link to="/courses">{t('కోర్సులు', 'Courses')}</Link>
          <Link to="/about">{t('మా గురించి', 'About')}</Link>
          <Link to="/suggest">{t('టాపిక్ సూచించండి', 'Suggest a topic')}</Link>
        </nav>
        <div className="ftr-links">
          <h4>{t('బ్రాండ్ల కోసం', 'For brands')}</h4>
          <Link to="/services#client">{t('క్లయింట్ వీడియోలు', 'Client videos')}</Link>
          <Link to="/services#sponsor">{t('స్పాన్సర్‌షిప్‌లు', 'Sponsorships')}</Link>
          <a href={`mailto:${site.email}`}>{site.email}</a>
        </div>
        <div className="ftr-links">
          <h4>{t('ఫాలో', 'Follow')}</h4>
          <a href={site.instagram} {...ext}>Instagram</a>
          <a href={site.youtube} {...ext}>YouTube</a>
          <a href={site.facebook} {...ext}>Facebook</a>
        </div>
      </div>
      <div className="wrap ftr-bottom">
        <p className="muted copy">© 2026 Bhoothaddam · {t('ప్రతి వారం కొత్త వీడియోలు', 'New videos every week')}</p>
        <div className="ftr-prefs"><span className="muted small">{t('సెట్టింగ్స్', 'Settings')}</span><Prefs /></div>
      </div>
    </footer>
  );
}

function Shell() {
  const path = usePath();
  const { lang, t } = useLang();

  useEffect(() => {
    if (isAppPath(path)) return; // course pages set their own titles
    const m = path.match(/^\/v\/([^/]+)$/);
    const v = m && videos.find((x) => x.slug === m[1]);
    const names: Record<string, [string, string]> = {
      '/videos': ['వీడియోలు', 'Videos'], '/services': ['సేవలు', 'Services'], '/about': ['మా గురించి', 'About'], '/suggest': ['టాపిక్ సూచించండి', 'Suggest a topic'],
    };
    document.title = v ? `${v.title[lang]} — Bhoothaddam`
      : names[path] ? `${t(...names[path])} — Bhoothaddam`
      : t('భూతద్దం (Bhoothaddam) — తెలుగులో 3D సైన్స్', 'Bhoothaddam — Telugu 3D science explainers | భూతద్దం');
  }, [path, lang, t]);

  useEffect(() => {
    const click = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('a,button,label') && !el.closest('[data-nosound]')) pop();
    };
    document.addEventListener('click', click);
    return () => document.removeEventListener('click', click);
  }, []);

  // Sections fade in as they scroll into view. RULE: observe the UNCLIPPED/unscaled <section>, then add `.in` to the inner `.reveal`.
  // Never observe an element that hides itself (clip-path / scale 0) — it reports ratio 0 and never reveals.
  useEffect(() => {
    if (!('IntersectionObserver' in window)) { document.querySelectorAll('.reveal').forEach((n) => n.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { e.target.querySelectorAll('.reveal').forEach((n) => n.classList.add('in')); io.unobserve(e.target); }
    }), { threshold: 0.04 });
    const id = setTimeout(() => document.querySelectorAll('main section').forEach((s) => io.observe(s)), 30);
    return () => { clearTimeout(id); io.disconnect(); };
  }, [path, lang]);

  const m = path.match(/^\/v\/([^/]+)$/);
  const page = path === '/' ? <Home /> : path === '/videos' ? <Videos /> : path === '/services' ? <Services /> : path === '/about' ? <About />
    : path === '/suggest' ? <Suggest /> : m ? <VideoPage slug={m[1]} /> : isAppPath(path) ? <Suspense fallback={<div className="wrap app-loading" />}><CourseApp /></Suspense> : <NotFound />;
  return (
    <>
      <a className="skip" href="#main">{t('కంటెంట్‌కు వెళ్లండి', 'Skip to content')}</a>
      <Header />
      <main id="main">{page}</main>
      <Footer />
    </>
  );
}

export default function App() { return <LangProvider><Shell /></LangProvider>; }
