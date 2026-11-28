import { useEffect, useState } from 'react';
import { LangProvider, useLang, usePath, Link, Lens, site, videos } from './lib';
import { pop, boing, setSound, soundOn } from './sound';
import { Home, Videos, VideoPage, Suggest, About, Services, NotFound } from './pages';

function Header() {
  const { lang, setLang, t } = useLang();
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'dark');
  const [snd, setSnd] = useState(soundOn());
  const flip = () => {
    const n = theme === 'dark' ? 'light' : 'dark';
    setTheme(n); document.documentElement.dataset.theme = n;
    try { localStorage.setItem('bh-theme', n); } catch { /* ignore */ }
    boing();
  };
  const toggleSound = () => { const n = !snd; setSnd(n); setSound(n); if (n) pop(); };
  return (
    <header className="hdr">
      <div className="wrap hdr-in">
        <Link to="/" className="logo" aria-label="Bhoothaddam"><Lens size={30} /><b>{t('భూతద్దం', 'Bhoothaddam')}</b></Link>
        <nav className="nav" aria-label="Main">
          <Link to="/videos">{t('వీడియోలు', 'Videos')}</Link>
          <Link to="/services">{t('సేవలు', 'Services')}</Link>
          <Link to="/about">{t('మా గురించి', 'About')}</Link>
          <Link to="/suggest">{t('టాపిక్ చెప్పండి', 'Suggest')}</Link>
        </nav>
        <div className="tools">
          <button className="chip-btn" onClick={() => setLang(lang === 'te' ? 'en' : 'te')} aria-label="Language" data-nosound>{lang === 'te' ? 'EN' : 'తె'}</button>
          <button className="chip-btn" onClick={toggleSound} aria-pressed={snd} aria-label={t('శబ్దాలు', 'Sounds')} data-nosound>{snd ? '🔊' : '🔇'}</button>
          <button className="chip-btn" onClick={flip} aria-label={t('థీమ్ మార్చండి', 'Toggle theme')} data-nosound>{theme === 'dark' ? '☾' : '☀'}</button>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const { lang, setLang, t } = useLang();
  return (
    <footer className="ftr">
      <div className="wrap ftr-in">
        <div>
          <Link to="/" className="logo"><Lens size={30} /><b>{t('భూతద్దం', 'Bhoothaddam')}</b></Link>
          <p className="muted">{t('తెలుగులో సైన్స్ — చూసి అర్థం చేసుకోండి.', 'Science in Telugu, made visual.')}</p>
        </div>
        <div className="ftr-links">
          <a href={site.instagram} target="_blank" rel="noopener">Instagram</a>
          <a href={site.youtube} target="_blank" rel="noopener">YouTube</a>
          <a href={`mailto:${site.email}`}>{site.email}</a>
        </div>
        <div className="lang-toggle" role="group" aria-label="Language">
          <button aria-pressed={lang === 'te'} onClick={() => setLang('te')} data-nosound>తెలుగు</button>
          <button aria-pressed={lang === 'en'} onClick={() => setLang('en')} data-nosound>English</button>
        </div>
      </div>
      <p className="wrap muted copy">© 2026 Bhoothaddam · {t('ప్రతి వారం కొత్త వీడియోలు', 'New videos every week')}</p>
    </footer>
  );
}

function Shell() {
  const path = usePath();
  const { lang, t } = useLang();

  // Document title per route (prerender writes the same titles into the static HTML).
  useEffect(() => {
    const m = path.match(/^\/v\/([^/]+)$/);
    const v = m && videos.find((x) => x.slug === m[1]);
    const names: Record<string, [string, string]> = {
      '/videos': ['వీడియోలు', 'Videos'], '/services': ['సేవలు', 'Services'], '/about': ['మా గురించి', 'About'], '/suggest': ['టాపిక్ సూచించండి', 'Suggest a topic'],
    };
    document.title = v ? `${v.title[lang]} — Bhoothaddam`
      : names[path] ? `${t(...names[path])} — Bhoothaddam`
      : t('భూతద్దం (Bhoothaddam) — తెలుగులో 3D సైన్స్', 'Bhoothaddam (భూతద్దం) — Telugu 3D science explainers');
  }, [path, lang, t]);

  // UI sounds + lens cursor + card "magnify" glow + section lens-reveal.
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('a,button,label') && !el.closest('[data-nosound]')) pop();
    };
    document.addEventListener('click', click);
    const cur = document.getElementById('cursor-lens');
    const fine = matchMedia('(pointer:fine)').matches;
    const mv = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (cur && fine) {
        cur.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; cur.dataset.on = '1';
        cur.dataset.big = el.closest('a,button,.lensy,input,textarea,label') ? '1' : '0';
      }
      const c = el.closest('.lensy') as HTMLElement | null;
      if (c) { const b = c.getBoundingClientRect(); c.style.setProperty('--mx', e.clientX - b.left + 'px'); c.style.setProperty('--my', e.clientY - b.top + 'px'); }
    };
    addEventListener('pointermove', mv);
    return () => { document.removeEventListener('click', click); removeEventListener('pointermove', mv); };
  }, []);
  useEffect(() => {
    // Observe the <section> (unclipped) and reveal its inner .reveal content.
    // Never observe the .reveal element itself: its circle(0%) clip-path makes
    // IntersectionObserver report ratio 0 forever, so sections never appear.
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { (e.target as HTMLElement).querySelector('.reveal')?.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.1 });
    const id = setTimeout(() => document.querySelectorAll('main section').forEach((n) => { if (n.querySelector('.reveal:not(.in)')) io.observe(n); }), 30);
    return () => { clearTimeout(id); io.disconnect(); };
  }, [path, lang]);

  const m = path.match(/^\/v\/([^/]+)$/);
  const page = path === '/' ? <Home /> : path === '/videos' ? <Videos /> : path === '/services' ? <Services /> : path === '/about' ? <About />
    : path === '/suggest' ? <Suggest /> : m ? <VideoPage slug={m[1]} /> : <NotFound />;
  return (
    <>
      <a className="skip" href="#main">{t('కంటెంట్‌కు వెళ్లండి', 'Skip to content')}</a>
      <Header />
      <main id="main">{page}</main>
      <Footer />
      <div id="cursor-lens" className="cursor-lens" aria-hidden="true" />
    </>
  );
}

export default function App() { return <LangProvider><Shell /></LangProvider>; }
