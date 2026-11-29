import './app.css';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLang, usePath, site, Lens } from '../lib';
import { useAuth, previewEnabled } from '../core/auth';
import { enrollment, useEnrollment, setPreviewState, type EnrollmentState } from '../core/enrollment';
import { courses, products, getCourse, getProduct, findLesson, money, priceOf, lp, stateKeyFor, type Product } from '../core/courses';
import LessonPlayer from './LessonPlayer';

const fmt = (n: number) => n.toLocaleString('en-IN');
const totalViews = () => (Math.floor(site.stats.totalViews / 1e5) / 10).toFixed(1) + 'M+';
function useTitle(s: string) { useEffect(() => { document.title = `${s} — Bhoothaddam`; }, [s]); }
const Page = ({ children }: { children: ReactNode }) => <section className="capp"><div className="wrap">{children}</div></section>;

/** The honesty rule: no guarantees, no income/follower promises, no fake testimonials. Only verified numbers. */
function Honesty() {
  const { t } = useLang();
  return (
    <aside className="honest">
      <b className="hand">{t('నిజం చెప్పాలంటే', 'straight talk')}</b>
      <p>{t(`ఫాలోవర్లు, వ్యూస్, ఆదాయం వస్తాయని గ్యారంటీ ఇవ్వలేను — ఎవరూ ఇవ్వలేరు. నాకు ఏది పనిచేసిందో నిజమైన సంఖ్యలతో చూపిస్తా: ${fmt(site.stats.instagramFollowers)} Instagram ఫాలోవర్లు, ${totalViews()} మొత్తం వ్యూస్.`,
        `I can't guarantee you'll get followers, views or income — nobody honestly can. What I can do is show exactly what worked for me, with real numbers: ${fmt(site.stats.instagramFollowers)} Instagram followers and ${totalViews()} total views.`)}</p>
    </aside>
  );
}

function PriceLine({ p }: { p: Product }) {
  const { t } = useLang(); const { foundingSeats, founding, courseNextSeats, courseActual, oneOnOneActual, oneOnOneMinutes, bundleActual, bundleSeats } = site.pricing;
  if (p.kind === 'course') return <p className="price"><b>{money(founding)}</b> <s>{money(courseActual)}</s> <span className="muted">{t(`ఫౌండింగ్ ధర — మొదటి ${foundingSeats} మందికి · తర్వాత ${money(priceOf('course'))} (తర్వాతి ${courseNextSeats} మందికి) · ఆ తర్వాత ${money(courseActual)}`, `founding price — first ${foundingSeats} buyers · then ${money(priceOf('course'))} (next ${courseNextSeats}) · ${money(courseActual)} after`)}</span></p>;
  if (p.kind === 'session') return <p className="price"><b>{money(priceOf(p.pricingKey))}</b> <s>{money(oneOnOneActual)}</s> <span className="tag">{t('50% తగ్గింపు', '50% off')}</span> <span className="muted">/ {oneOnOneMinutes} {t('నిమిషాలు', 'min')}</span></p>;
  return <p className="price"><b>{money(priceOf(p.pricingKey))}</b> <s>{money(bundleActual)}</s> <span className="muted">{t(`కోర్సు + ఒక 1-on-1 · మొదటి ${bundleSeats} మందికి`, `course + 1-on-1 · first ${bundleSeats} people`)}</span></p>;
}

/* ---------- Courses listing ---------- */
function Courses() {
  const { t, l } = useLang(); useTitle(t('కోర్సులు', 'Courses'));
  return (
    <Page>
      <p className="hand eyebrow">{t('త్వరలో — వెయిట్‌లిస్ట్‌లో చేరండి', 'coming soon — join the waitlist')}</p>
      <h1 className="h1s">{t('ఇలాంటి ఎక్స్‌ప్లైనర్లు తయారు చేయడం నేర్చుకోండి', 'Learn to make explainers like these')}</h1>
      <p className="lead muted">{t('భూతద్దం వీడియోలు ఎలా తయారు చేస్తానో రికార్డెడ్ కోర్సుగా చేస్తున్నా: చిన్న లెసన్లు, స్క్రీన్ రికార్డింగ్ + వాయిస్-ఓవర్, ముఖం చూపించక్కర్లేదు. ఇంకా ఏదీ రికార్డ్ కాలేదు — మీరు ముందే ఉన్నారు, అది ముందే చెబుతున్నా.', 'I’m turning how I make Bhoothaddam videos into a recorded course: short lessons, screen recording + voice-over, faceless. Nothing is recorded yet — so you’re early, and I’m telling you upfront.')}</p>
      <div className="products">
        {products.map((p, i) => (
          <Link key={p.id} to={p.kind === 'course' ? `/course/${p.slug}` : `/checkout/${p.slug}`} className={`product lensy p${i + 1}`}>
            <small className="tag">{p.kind === 'course' ? t('రికార్డెడ్', 'Recorded') : p.kind === 'session' ? t('వ్యక్తిగతం', 'Personal') : t('కలిపి', 'Bundle')}</small>
            <h3>{l(p.title)}</h3><p className="muted">{l(p.blurb)}</p><PriceLine p={p} /><span className="more">{t('వివరాలు →', 'Details →')}</span>
          </Link>
        ))}
      </div>
      <Honesty />
    </Page>
  );
}

/* ---------- Course detail ---------- */
function CourseDetail({ slug }: { slug: string }) {
  const { t, l, lang } = useLang(); const c = getCourse(slug); const { state } = useEnrollment(c?.id ?? '');
  useTitle(c ? l(c.title) : t('కోర్సు', 'Course'));
  if (!c) return <NotFoundApp />;
  const prod = getProduct(slug)!; const first = c.modules[0].lessons[0];
  return (
    <Page>
      <p className="crumb"><Link to="/courses">← {t('కోర్సులు', 'Courses')}</Link></p>
      <h1 className="h1s">{l(c.title)}</h1><p className="lead muted">{l(c.tagline)}</p>
      <div className="split-c">
        <div>
          <Honesty />
          <h2>{t('సిలబస్', 'Curriculum')}</h2>
          <p className="muted small">{t('ఇవి డ్రాఫ్ట్ మాడ్యూళ్లు. రికార్డింగ్ మొదలయ్యాక కొత్త లెసన్లు ప్రతి వారం కలుపుతా. డ్రాప్ తేదీ త్వరలో.', 'These are draft modules. New lessons added weekly once recording starts. Drop dates to be announced.')}</p>
          {c.modules.map((m, i) => (
            <details key={m.id} className="mod" open={i === 0}>
              <summary><i>{i + 1}</i><b>{lp(lang, m.title)}</b><span className="muted">{m.lessons.length} {t('లెసన్లు', 'lessons')} · {t('తేదీ త్వరలో', 'date TBA')}</span></summary>
              <ul>{m.lessons.map((ls) => (
                <li key={ls.id}><Link to={`/lesson/${ls.id}`}><span>{ls.freePreview ? '▶' : '🔒'}</span> {lp(lang, ls.title)}
                  {ls.freePreview && <em className="hand"> {t('ఫ్రీ ప్రివ్యూ', 'free preview')}</em>}<small className="muted"> · ~{ls.durationMin} {t('నిమి (ప్లాన్)', 'min (planned)')}</small></Link></li>
              ))}</ul>
            </details>
          ))}
        </div>
        <aside className="buy">
          <PriceLine p={prod} />
          <StatusPanel state={state} product={prod} />
          <p className="muted small">{t('బండిల్ (కోర్సు + ఒక 1-on-1):', 'Bundle (course + one 1-on-1):')} {money(site.pricing.bundle)} <s>{money(site.pricing.bundleActual)}</s> · {t('మొదటి 20 మందికి', 'first 20 people')} · <Link to="/checkout/bundle">{t('వివరాలు', 'details')}</Link></p>
          <Link to={`/lesson/${first.id}`} className="btn ghost">{t('ఫ్రీ ప్రివ్యూ చూడండి', 'See the free preview')}</Link>
        </aside>
      </div>
    </Page>
  );
}

/* ---------- Enrollment states (must match ENROLLMENT-CONTRACT.md exactly) ---------- */
function StatusPanel({ state, product }: { state: EnrollmentState; product: Product }) {
  const { t } = useLang(); const key = stateKeyFor(product);
  const [msg, setMsg] = useState('');
  const recheck = async () => { const s = await enrollment.confirm(key); setMsg(s === 'enrolled' ? '' : t('ఇంకా నిర్ధారణ కాలేదు. కొద్ది సేపటి తర్వాత మళ్లీ చూడండి.', 'Not confirmed yet. Please check again in a moment.')); window.dispatchEvent(new Event('bh-enroll')); };
  if (state === 'enrolled') return <div className="status ok"><b>{t('మీరు కోర్సులో ఉన్నారు ✓', 'You’re in ✓')}</b><Link to="/lesson/m1-l1" className="btn primary">{t('లెసన్ 1 మొదలుపెట్టండి', 'Start lesson 1')}</Link></div>;
  if (state === 'waitlisted') return <div className="status ok"><b>{t('వెయిట్‌లిస్ట్‌లో ఉన్నారు ✓', 'You’re on the waitlist ✓')}</b><p className="muted">{t('తెరిచినప్పుడు WhatsApp చేస్తా.', 'I’ll WhatsApp you when it opens.')}</p></div>;
  if (state === 'payment_pending') return <div className="status wait"><b>{t('మీ పేమెంట్ నిర్ధారణ అవుతోంది…', 'Confirming your payment…')}</b><p className="muted">{t('మళ్లీ చెల్లించకండి. దీనికి ఒక నిమిషం పట్టవచ్చు.', 'Please don’t pay again. This can take a minute.')}</p><button className="btn ghost" onClick={recheck}>{t('మళ్లీ చెక్ చేయండి', 'Check again')}</button>{msg && <p className="muted small">{msg}</p>}</div>;
  if (state === 'payment_failed') return <div className="status bad"><b>{t('పేమెంట్ పూర్తి కాలేదు', 'Payment didn’t complete')}</b><p className="muted">{t('ఏదీ అన్‌లాక్ కాలేదు. డబ్బులు కట్ అయితే “యాక్సెస్ రీస్టోర్” వాడండి.', 'Nothing was unlocked. If money left your account, use “Restore access”.')}</p><Link to="/account#restore" className="btn ghost">{t('యాక్సెస్ రీస్టోర్', 'Restore access')}</Link></div>;
  return <Link to={`/checkout/${product.slug}`} className="btn primary big">{t('వెయిట్‌లిస్ట్‌లో చేరండి', 'Join the waitlist')}</Link>;
}

/* ---------- Checkout (waitlist only — no payment of any kind) ---------- */
function Checkout({ slug }: { slug: string }) {
  const { t, l } = useLang(); const p = getProduct(slug); const { state } = useEnrollment(p ? stateKeyFor(p) : '');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [via, setVia] = useState('');
  useTitle(t('వెయిట్‌లిస్ట్', 'Waitlist'));
  if (!p) return <NotFoundApp />;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget); if (fd.get('_gotcha')) return;
    setBusy(true); setErr('');
    const r = await enrollment.enroll({ productId: p.id, name: String(fd.get('name') || ''), whatsapp: String(fd.get('whatsapp') || '') });
    setBusy(false);
    if (!r.ok) setErr(r.reason === 'invalid_name' ? t('పేరు రాయండి.', 'Please enter your name.') : r.reason === 'invalid_whatsapp' ? t('సరైన WhatsApp నంబర్ ఇవ్వండి (అంకెలు మాత్రమే).', 'Enter a valid WhatsApp number (digits only).') : t('పంపడం కుదరలేదు. మళ్లీ ప్రయత్నించండి.', 'Could not send. Please try again.'));
    else setVia(r.via ?? '');
  };
  return (
    <Page><div className="narrow">
      <p className="crumb"><Link to="/courses">← {t('కోర్సులు', 'Courses')}</Link></p>
      <h1 className="h1s">{l(p.title)}</h1><PriceLine p={p} />
      <div className="coming"><b className="hand">{t('త్వరలో', 'coming soon')}</b><p className="muted">{t('పేమెంట్లు ఇంకా తెరవలేదు. పేరు, WhatsApp నంబర్ ఇవ్వండి — తెరిచిన వెంటనే చెబుతా. ఇప్పుడు డబ్బులు తీసుకోను.', 'Payments aren’t open yet. Leave your name and WhatsApp number and I’ll message you when they are. I’m not taking any money now.')}</p></div>
      <StatusPanel state={state} product={p} />
      {via === 'email' && <p className="muted">{t('మీ ఇమెయిల్ యాప్ తెరుచుకుంది — పంపితే జాబితాలో చేరతారు.', 'Your email app opened — send that email to be added.')}</p>}
      {state === 'not_enrolled' && (
        <form onSubmit={submit} className="form nbf">
          <label>{t('మీ పేరు', 'Your name')} *<input className="field" name="name" required maxLength={60} autoComplete="name" /></label>
          <label>{t('WhatsApp నంబర్', 'WhatsApp number')} *<input className="field" name="whatsapp" required inputMode="tel" autoComplete="tel" placeholder="+91…" maxLength={20} /></label>
          <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
          <button className="btn primary" disabled={busy}>{busy ? t('పంపుతున్నాం…', 'Sending…') : t('వెయిట్‌లిస్ట్‌లో చేరండి', 'Join the waitlist')}</button>
          {err && <p className="err">{err}</p>}
        </form>
      )}
      <Honesty />
    </div></Page>
  );
}

/* ---------- Lesson ---------- */
function LessonPage({ id }: { id: string }) {
  const { t, lang } = useLang(); const f = findLesson(id);
  useTitle(f ? lp(lang, f.lesson.title) : t('లెసన్', 'Lesson'));
  if (!f) return <NotFoundApp />;
  return (
    <Page>
      <p className="crumb"><Link to={`/course/${f.course.slug}`}>← {t('కోర్సు', 'Course')}</Link></p>
      <div className="lesson-grid">
        <div>
          <LessonPlayer lessonId={id} />
          <small className="tag">{t('మాడ్యూల్', 'Module')} {f.course.modules.indexOf(f.module) + 1} · {lp(lang, f.module.title)}</small>
          <h1 className="h1s">{lp(lang, f.lesson.title)}</h1>
          <div className="row">
            {f.prev && <Link to={`/lesson/${f.prev.id}`} className="btn ghost">← {t('ముందు', 'Previous')}</Link>}
            {f.next && <Link to={`/lesson/${f.next.id}`} className="btn ghost">{t('తర్వాత', 'Next')} →</Link>}
          </div>
        </div>
        <ol className="lesson-list">{f.module.lessons.map((ls) => (
          <li key={ls.id} aria-current={ls.id === id}><Link to={`/lesson/${ls.id}`}>{ls.freePreview ? '▶' : '🔒'} {lp(lang, ls.title)}</Link></li>
        ))}</ol>
      </div>
    </Page>
  );
}

/* ---------- Account ---------- */
function Account() {
  const { t, lang } = useLang(); const { user, signIn, signOut } = useAuth(); useTitle(t('అకౌంట్', 'Account'));
  const { state } = useEnrollment('c1'); const [err, setErr] = useState(''); const [note, setNote] = useState('');
  const doSignIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const r = await signIn({ name: String(fd.get('name') || ''), email: String(fd.get('email') || '') });
    setErr(r.ok ? '' : r.reason === 'coming_soon' ? t('సైన్-ఇన్ కోర్సు తెరిచినప్పుడు మొదలవుతుంది.', 'Sign-in opens when the course launches.') : t('పేరు, సరైన ఇమెయిల్ ఇవ్వండి.', 'Please enter your name and a valid email.'));
  };
  const restore = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const r = await enrollment.restoreAccess({ email: String(fd.get('email') || ''), paymentRef: String(fd.get('ref') || '') });
    setNote(r.message === 'coming_soon' ? t('పేమెంట్లు ఇంకా తెరవలేదు, కాబట్టి రీస్టోర్ చేయడానికి ఏమీ లేదు.', 'Payments aren’t open yet, so there’s nothing to restore.') : t('పంపాం.', 'Sent.'));
  };
  const course = courses[0];
  return (
    <Page><div className="narrow">
      <h1 className="h1s">{t('మీ అకౌంట్', 'Your account')}</h1>
      {!user ? (
        <form onSubmit={doSignIn} className="form nbf">
          <p className="muted">{t('అకౌంట్లు కోర్సు తెరిచినప్పుడు మొదలవుతాయి. అప్పటివరకు వెయిట్‌లిస్ట్‌లో చేరండి.', 'Accounts open when the course launches. Until then, join the waitlist.')}</p>
          <label>{t('పేరు', 'Name')}<input className="field" name="name" autoComplete="name" /></label>
          <label>Email<input className="field" name="email" type="email" autoComplete="email" /></label>
          <button className="btn primary">{t('సైన్ ఇన్', 'Sign in')}</button>{err && <p className="err">{err}</p>}
          <Link to="/checkout/make-3d-explainers" className="btn ghost">{t('వెయిట్‌లిస్ట్‌లో చేరండి', 'Join the waitlist')}</Link>
        </form>
      ) : (
        <div className="panel"><p>{t('హాయ్', 'Hi')} <b>{user.name}</b> <span className="muted">({user.email})</span></p>
          <p className="muted">{lp(lang, { en: course.title.en, te: course.title.te })}: <b>{state.replace('_', ' ')}</b></p>
          <div className="row"><Link to={`/course/${course.slug}`} className="btn ghost">{t('కోర్సు', 'Course')}</Link><button className="btn ghost" onClick={() => void signOut()}>{t('సైన్ అవుట్', 'Sign out')}</button></div></div>
      )}
      <h2 id="restore">{t('యాక్సెస్ రీస్టోర్', 'Restore access')}</h2>
      <p className="muted">{t('చెల్లించారు కానీ లోపలికి రాలేకపోతున్నారా? పేమెంట్ ఐడీ ఇవ్వండి.', 'Paid but not getting in? Give us the payment reference.')}</p>
      <form onSubmit={restore} className="form nbf"><label>Email<input className="field" name="email" type="email" /></label><label>{t('పేమెంట్ రిఫరెన్స్', 'Payment reference')}<input className="field" name="ref" /></label><button className="btn ghost">{t('రీస్టోర్ చేయండి', 'Restore')}</button>{note && <p className="muted">{note}</p>}</form>
    </div></Page>
  );
}

function NotFoundApp() { const { t } = useLang(); return <Page><div className="narrow center-p"><Lens size={64} /><h1 className="h1s">{t('పేజీ దొరకలేదు', 'Page not found')}</h1><Link to="/courses" className="btn primary">{t('కోర్సులు', 'Courses')}</Link></div></Page>; }

/* ---------- Preview bar: review every state with fake data (dev server or ?preview). Remove when real auth lands. ---------- */
function PreviewBar() {
  const { user, signIn, signOut } = useAuth(); const states: EnrollmentState[] = ['not_enrolled', 'waitlisted', 'payment_pending', 'payment_failed', 'enrolled'];
  const [, force] = useState(0);
  if (!previewEnabled()) return null;
  return (
    <div className="previewbar" role="region" aria-label="Preview mode">
      <b>PREVIEW (mock)</b>
      <button onClick={() => void (user ? signOut() : signIn({ name: 'Preview User', email: 'preview@example.com' }))}>{user ? 'sign out' : 'sign in'}</button>
      {states.map((s) => <button key={s} onClick={() => { setPreviewState('c1', s === 'not_enrolled' ? null : s); force((n) => n + 1); }}>{s}</button>)}
    </div>
  );
}

export default function CourseApp() {
  const path = usePath();
  let page: ReactNode;
  let m: RegExpMatchArray | null;
  if (path === '/courses') page = <Courses />;
  else if ((m = path.match(/^\/course\/([^/]+)$/))) page = <CourseDetail slug={m[1]} />;
  else if ((m = path.match(/^\/checkout\/([^/]+)$/))) page = <Checkout slug={m[1]} />;
  else if ((m = path.match(/^\/lesson\/([^/]+)$/))) page = <LessonPage id={m[1]} />;
  else if (path === '/account') page = <Account />;
  else page = <NotFoundApp />;
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [path]);
  return <>{page}<PreviewBar /></>;
}
