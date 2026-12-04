import './app.css';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLang, usePath, site, Lens, go, useStats } from '../lib';
import { useAuth, previewEnabled, api, getConfig, sessionWasExpired, isWaking, type AuthError } from '../core/auth';
import { enrollment, useEnrollment, setPreviewState, startPayment, awaitSettled, usePaymentsOpen, type EnrollmentState } from '../core/enrollment';
import { usePublished, lessonAvailability } from '../core/published';
import { courses, products, getCourse, getProduct, findLesson, money, priceOf, bundleRange, lp, stateKeyFor, type Product } from '../core/courses';
import LessonPlayer from './LessonPlayer';
import { useProgress } from '../core/progress';

const fmt = (n: number) => n.toLocaleString('en-IN');
const totalViews = () => (Math.floor(site.stats.totalViews / 1e5) / 10).toFixed(1) + 'M+';
function useTitle(s: string) { useEffect(() => { document.title = `${s} — Bhoothaddam`; }, [s]); }
const Page = ({ children }: { children: ReactNode }) => <section className="capp"><div className="wrap">{children}</div></section>;

/** The honesty rule: no guarantees, no income/follower promises, no fake testimonials. Only verified numbers. */
/** "Videos go live on 7 December" until that day (site.json → courseLaunch). Hidden afterwards. */
function LaunchNote({ enrolled = false }: { enrolled?: boolean }) {
  const { t, lang } = useLang(); const payOpen = usePaymentsOpen();
  const day = (site as { courseLaunch?: string }).courseLaunch; if (!day) return null;
  const at = new Date(`${day}T06:00:00+05:30`); if (Date.now() >= +at) return null;
  const d = at.toLocaleDateString(lang === 'te' ? 'te-IN' : 'en-IN', { day: 'numeric', month: 'long' });
  return <p className="launch-note">🎬 {enrolled
    ? t(`మీ వీడియోలు ${d} న తెరుచుకుంటాయి.`, `Your videos unlock on ${d}.`)
    : payOpen
    ? t(`వీడియోలు ${d} నుంచి లైవ్. ఇప్పుడే చేరితే ఆ రోజు నుంచి అన్నీ మీకు అందుబాటులో ఉంటాయి.`, `Videos go live on ${d}. Join now and everything unlocks for you that day.`)
    : t(`వీడియోలు ${d} నుంచి లైవ్.`, `Videos go live on ${d}.`)}</p>;
}

function Honesty() {
  const { t } = useLang(); const live = useStats();
  return (
    <aside className="honest">
      <b className="hand">{t('నిజం చెప్పాలంటే', 'straight talk')}</b>
      <p>{t(`ఫాలోవర్లు, వ్యూస్, ఆదాయం వస్తాయని గ్యారంటీ ఇవ్వలేను — ఎవరూ ఇవ్వలేరు. నాకు ఏది పనిచేసిందో నిజమైన సంఖ్యలతో చూపిస్తా: ${fmt(live.instagramFollowers)} Instagram ఫాలోవర్లు, ${totalViews()} మొత్తం వ్యూస్.`,
        `I can't guarantee you'll get followers, views or income — nobody honestly can. What I can do is show exactly what worked for me, with real numbers: ${fmt(live.instagramFollowers)} Instagram followers and ${totalViews()} total views.`)}</p>
    </aside>
  );
}

function PriceLine({ p }: { p: Product }) {
  const { t } = useLang(); const { foundingSeats, founding, courseNextSeats, courseActual, oneOnOneActual, oneOnOneMinutes } = site.pricing; const br = bundleRange();
  if (p.kind === 'course') return <p className="price"><b>{money(founding)}</b> <s>{money(courseActual)}</s> <span className="muted">{t(`ఫౌండింగ్ ధర — మొదటి ${foundingSeats} మందికి · తర్వాత ${money(priceOf('course'))} (తర్వాతి ${courseNextSeats} మందికి) · ఆ తర్వాత ${money(courseActual)}`, `founding price — first ${foundingSeats} buyers · then ${money(priceOf('course'))} (next ${courseNextSeats}) · ${money(courseActual)} after`)}</span></p>;
  if (p.kind === 'session') return <p className="price"><b>{money(priceOf(p.pricingKey))}</b> <s>{money(oneOnOneActual)}</s> <span className="tag">{t('50% తగ్గింపు', '50% off')}</span> <span className="muted">/ {oneOnOneMinutes} {t('నిమిషాలు', 'min')}</span></p>;
  return <p className="price"><b>{money(br.low)}–{money(br.high)}</b> <s>{money(br.fullLow)}–{money(br.fullHigh)}</s> <span className="tag">{t('20% తగ్గింపు', '20% off')}</span> <span className="muted">{t('కోర్సు + ఒక 1-on-1', 'course + 1-on-1')}</span></p>;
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
  const { t, l, lang } = useLang(); const c = getCourse(slug); const { state, loaded } = useEnrollment(c?.id ?? ''); const published = usePublished(c?.id ?? 'c1');
  useTitle(c ? l(c.title) : t('కోర్సు', 'Course'));
  if (!c) return <NotFoundApp />;
  const prod = getProduct(slug)!; const first = c.modules[0].lessons[0];
  const progress = useProgress(c.id); const enrolled = state === 'enrolled';
  const icon = (id: string, free: boolean) => {
    if (progress?.lessons[id]?.completed) return '✓';
    const av = lessonAvailability(published, id);
    if (av !== 'live') return '🕒';
    return free || enrolled ? '▶' : '🔒';
  };
  const availNote = (id: string) => {
    const av = lessonAvailability(published, id);
    if (av === 'coming') return t(' · త్వరలో', ' · coming soon');
    if (av === 'scheduled') return ` · ${t('తెరుచుకునే తేదీ', 'unlocks')} ${new Date(published![id].releaseAt!).toLocaleDateString(lang === 'te' ? 'te-IN' : 'en-IN', { day: 'numeric', month: 'short' })}`;
    return '';
  };
  return (
    <Page>
      <p className="crumb"><Link to="/courses">← {t('కోర్సులు', 'Courses')}</Link></p>
      <h1 className="h1s">{l(c.title)}</h1><p className="lead muted">{l(c.tagline)}</p>
      <div className="split-c">
        <div>
          <Honesty />
          <h2>{t('సిలబస్', 'Curriculum')}</h2>
          <p className="muted small">{t('8 ఎపిసోడ్లు, ప్రతి దానితో ఒక skill file. కొత్త ఎపిసోడ్లు రికార్డ్ అయిన వెంటనే వస్తాయి.', '8 episodes, each with a skill file. New episodes go live as soon as they’re recorded.')}</p>
          {c.modules.map((m, i) => (
            <details key={m.id} className="mod" open={i === 0}>
              <summary><i>{i + 1}</i><b>{lp(lang, m.title)}</b><span className="muted">{m.lessons.length} {m.lessons.length === 1 ? t('ఎపిసోడ్', 'episode') : t('ఎపిసోడ్లు', 'episodes')}</span></summary>
              <ul>{m.lessons.map((ls) => (
                <li key={ls.id} className={progress?.lessons[ls.id]?.completed ? 'done' : undefined}><Link to={`/lesson/${ls.id}`}><span>{icon(ls.id, ls.freePreview)}</span> {lp(lang, ls.title)}
                  {ls.freePreview && <em className="hand"> {t('ఫ్రీ ప్రివ్యూ', 'free preview')}</em>}<small className="muted"> · ~{ls.durationMin} {t('నిమి', 'min')}{availNote(ls.id)}</small></Link></li>
              ))}</ul>
            </details>
          ))}
        </div>
        <aside className="buy">
          <LaunchNote enrolled={state === 'enrolled'} />
          <PriceLine p={prod} />
          <StatusPanel state={state} product={prod} loaded={loaded} />
          <p className="muted small">{t('బండిల్ (కోర్సు + ఒక 1-on-1):', 'Bundle (course + one 1-on-1):')} {t('నుండి', 'from')} {money(site.pricing.bundle)} · {t('20% తగ్గింపు', '20% off')} · <Link to="/checkout/bundle">{t('వివరాలు', 'details')}</Link></p>
          {lessonAvailability(published, first.id) === 'live' && first.freePreview && <Link to={`/lesson/${first.id}`} className="btn ghost">{t('ఫ్రీ ప్రివ్యూ చూడండి', 'See the free preview')}</Link>}
        </aside>
      </div>
    </Page>
  );
}

/* ---------- Enrollment states (must match ENROLLMENT-CONTRACT.md exactly) ---------- */
/** Enrolled: progress bar + "Continue" to where they left off (first lesson if they haven't started). */
function EnrolledPanel() {
  const { t, lang } = useLang(); const p = useProgress('c1'); const published = usePublished('c1');
  const anyLive = !!published && courses[0].modules.some((m) => m.lessons.some((l) => lessonAvailability(published, l.id) === 'live'));
  const next = p?.next ? findLesson(p.next) : undefined;
  const started = !!p && (p.completed > 0 || Object.keys(p.lessons).length > 0);
  return (
    <div className="status ok"><b>{t('మీరు కోర్సులో ఉన్నారు ✓', 'You’re in ✓')}</b>
      {p && p.total > 0 && <div className="prog" aria-label={`${p.completed} / ${p.total}`}><i style={{ width: `${Math.round((p.completed / p.total) * 100)}%` }} /><small className="muted">{p.completed}/{p.total} {t('లెసన్లు పూర్తి', 'lessons done')}</small></div>}
      <Link to="/downloads" className="more small">📎 {t('కోర్సు ఫైళ్లు', 'Course downloads')} →</Link>
{anyLive ?       <Link to={`/lesson/${next?.lesson.id ?? courses[0].modules[0].lessons[0].id}`} className="btn primary">{started && next ? `${t('కొనసాగించండి', 'Continue')}: ${lp(lang, next.lesson.title)}` : t('లెసన్ 1 మొదలుపెట్టండి', 'Start lesson 1')}</Link> : <p className="muted">{t('మీ లెసన్లు విడుదల రోజున ఇక్కడే తెరుచుకుంటాయి. మేం మీకు ఇమెయిల్ చేస్తాం.', 'Your lessons unlock right here on release day. We’ll email you.')}</p>}
    </div>
  );
}

function StatusPanel({ state, product, loaded = true }: { state: EnrollmentState; product: Product; loaded?: boolean }) {
  const { t } = useLang(); const key = stateKeyFor(product);
  const [msg, setMsg] = useState('');
  const recheck = async () => { const s = await enrollment.confirm(key); setMsg(s === 'enrolled' ? '' : t('ఇంకా నిర్ధారణ కాలేదు. కొద్ది సేపటి తర్వాత మళ్లీ చూడండి.', 'Not confirmed yet. Please check again in a moment.')); window.dispatchEvent(new Event('bh-enroll')); };
  const payOpen = usePaymentsOpen(); const { user } = useAuth();
  if (!loaded || payOpen === null) return <div className="status wait"><b>{t('చూస్తున్నాం…', 'Checking…')}</b></div>;
  if (state === 'enrolled' && product.kind === 'session') return <div className="status ok"><b>{t('మీ 1-on-1 బుక్ అయింది ✓', 'Your 1-on-1 is booked ✓')}</b><p className="muted">{t(`సమయం ఫిక్స్ చేయడానికి 24 గంటల్లో ${user?.email ?? 'మీ ఇమెయిల్'} కి మెయిల్ చేస్తాం.`, `We’ll email ${user?.email ?? 'you'} within 24 hours to pick a time.`)}</p></div>;
  if (state === 'enrolled') return <EnrolledPanel />;
  if (state === 'waitlisted') return <div className="status ok"><b>{t('వెయిట్‌లిస్ట్‌లో ఉన్నారు ✓', 'You’re on the waitlist ✓')}</b><p className="muted">{t('తెరిచినప్పుడు WhatsApp చేస్తా.', 'I’ll WhatsApp you when it opens.')}</p></div>;
  if (state === 'payment_pending') return <div className="status wait"><b>{t('మీ పేమెంట్ నిర్ధారణ అవుతోంది…', 'Confirming your payment…')}</b><p className="muted">{t('మళ్లీ చెల్లించకండి. దీనికి ఒక నిమిషం పట్టవచ్చు.', 'Please don’t pay again. This can take a minute.')}</p><button className="btn ghost" onClick={recheck}>{t('మళ్లీ చెక్ చేయండి', 'Check again')}</button>{msg && <p className="muted small">{msg}</p>}</div>;
  if (state === 'payment_failed') return <div className="status bad"><b>{t('పేమెంట్ పూర్తి కాలేదు', 'Payment didn’t complete')}</b><p className="muted">{t('ఏదీ అన్‌లాక్ కాలేదు. డబ్బులు కట్ అయితే “యాక్సెస్ రీస్టోర్” వాడండి.', 'Nothing was unlocked. If money left your account, use “Restore access”.')}</p><Link to="/account#restore" className="btn ghost">{t('యాక్సెస్ రీస్టోర్', 'Restore access')}</Link></div>;
  return <Link to={`/checkout/${product.slug}`} className="btn primary big">{payOpen ? t('ఇప్పుడే చేరండి', 'Enroll now') : t('వెయిట్‌లిస్ట్‌లో చేరండి', 'Join the waitlist')}</Link>;
}

/** Payments open: pay through Razorpay, then poll the server until it confirms. The redirect proves nothing. */
function PayPanel({ product, state }: { product: Product; state: EnrollmentState }) {
  const { t } = useLang(); const { user, loading } = useAuth(); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const key = stateKeyFor(product);
  if (state === 'enrolled' || state === 'payment_pending') return null; // StatusPanel shows these
  if (loading) return <button className="btn primary big" disabled>{t('ఆగండి…', 'Please wait…')}</button>; // still checking who this is
  if (!user) return <Link to={`/login?next=/checkout/${product.slug}`} className="btn primary big">{t('కొనడానికి సైన్ ఇన్ చేయండి', 'Sign in to buy')}</Link>;
  const pay = async () => {
    setBusy(true); setErr('');
    const r = await startPayment(product.id, (m) => setErr(`${t('పేమెంట్ విఫలమైంది', 'Payment failed')}: ${m} ${t('మళ్లీ ప్రయత్నించవచ్చు.', 'You can try again.')}`));
    if (r.ok) { setErr(''); if (r.state !== 'enrolled') await awaitSettled(key, () => window.dispatchEvent(new Event('bh-enroll'))); setBusy(false); return; }
    setBusy(false);
    if (r.reason === 'cancelled') return; // keep any "payment failed" message from inside the modal
    if (r.reason === 'needs_signin') { go(`/login?next=/checkout/${product.slug}`); return; }
    setErr(r.reason === 'already' ? t('ఇది మీ దగ్గర ఇప్పటికే ఉంది.', 'You already have this.') : r.reason === 'unavailable' ? t('పేమెంట్లు ఇంకా తెరవలేదు.', 'Payments aren’t open yet.') : t('పేమెంట్ మొదలవలేదు. మళ్లీ ప్రయత్నించండి.', 'Could not start the payment. Please try again.'));
  };
  return (<div className="form nbf"><button className="btn primary big" disabled={busy} onClick={() => void pay()}>{busy ? t('ఆగండి…', 'Please wait…') : t('ఇప్పుడే చెల్లించండి', 'Pay now')}</button>
    <p className="muted small">{t('UPI, కార్డులు — Razorpay ద్వారా సురక్షితంగా.', 'UPI and cards, securely through Razorpay.')} <b>{t('ఒక్కసారి కొంటే జీవితాంతం మీదే · రీఫండ్ ఉండదు.', 'Lifetime access · all sales final.')}</b> <Link to="/refunds">{t('రీఫండ్ పాలసీ', 'Refund policy')}</Link> · <Link to="/terms">{t('నిబంధనలు', 'Terms')}</Link></p>{err && <p className="err">{err}</p>}</div>);
}

/* ---------- Checkout (waitlist only — no payment of any kind) ---------- */
function Checkout({ slug }: { slug: string }) {
  const { t, l } = useLang(); const p = getProduct(slug); const { state, loaded } = useEnrollment(p ? stateKeyFor(p) : '');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [via, setVia] = useState('');
  const payOpen = usePaymentsOpen();
  useTitle(payOpen ? t('చెక్అవుట్', 'Checkout') : t('వెయిట్‌లిస్ట్', 'Waitlist'));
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
      <h1 className="h1s">{l(p.title)}</h1>{p.kind !== 'session' && <LaunchNote enrolled={state === 'enrolled'} />}<PriceLine p={p} />
      {!loaded || payOpen === null ? <StatusPanel state={state} product={p} loaded={false} /> : state === 'enrolled' ? <StatusPanel state={state} product={p} /> : payOpen ? <>{['payment_pending', 'payment_failed'].includes(state) && <StatusPanel state={state} product={p} />}<PayPanel product={p} state={state} /></> : <>
      <div className="coming"><b className="hand">{t('త్వరలో', 'coming soon')}</b><p className="muted">{t('పేమెంట్లు ఇంకా తెరవలేదు. పేరు, WhatsApp నంబర్ ఇవ్వండి — తెరిచిన వెంటనే చెబుతా. ఇప్పుడు డబ్బులు తీసుకోను.', 'Payments aren’t open yet. Leave your name and WhatsApp number and I’ll message you when they are. I’m not taking any money now.')}</p></div>
      {state !== 'not_enrolled' && <StatusPanel state={state} product={p} />}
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
      </>}
      <Honesty />
    </div></Page>
  );
}

/* ---------- Lesson ---------- */
/** Files for a lesson (project files, PDFs). Links are short-lived; only shown to people who can watch the lesson. */
function Resources({ lessonId }: { lessonId: string }) {
  const { t } = useLang(); const [r, setR] = useState<{ resources: { id: string; title: string; size: number | null; url: string }[]; locked?: boolean; count?: number } | null>(null);
  const { user } = useAuth();
  useEffect(() => { let off = false; void api<{ resources: { id: string; title: string; size: number | null; url: string }[]; locked?: boolean; count?: number }>(`/lessons/${lessonId}/resources`).then((x) => { if (!off && x.status === 200 && x.json) setR(x.json); }).catch(() => {}); return () => { off = true; }; }, [lessonId, user]);
  if (!r || (!r.resources.length && !r.locked)) return null;
  if (r.locked) return r.count ? <p className="muted small">📎 {t(`ఈ లెసన్‌కు ${r.count} ఫైళ్లు ఉన్నాయి — కోర్సులో చేరిన వారికి.`, `${r.count} file(s) come with this lesson, for enrolled students.`)}</p> : null;
  const mb = (n: number | null) => (n ? ` · ${sizeTxt(n)}` : ''); // KB for small files, MB/GB for big ones
  return (
    <div className="resources"><h3>{t('ఈ లెసన్ ఫైళ్లు', 'Files for this lesson')}</h3>
      <ul>{r.resources.map((f) => <li key={f.id}><a href={f.url} rel="noopener" download>📎 {f.title}</a><small className="muted">{mb(f.size)}</small></li>)}</ul>
      <p className="muted small">{t('డౌన్‌లోడ్ లింకులు కొద్దిసేపు మాత్రమే పనిచేస్తాయి — పేజీ రిఫ్రెష్ చేస్తే కొత్తవి వస్తాయి.', 'Download links work for a short while; refresh the page for fresh ones.')}</p>
    </div>
  );
}

function LessonPage({ id }: { id: string }) {
  const { t, lang } = useLang(); const f = findLesson(id); const progress = useProgress(f?.course.id ?? 'c1');
  useTitle(f ? lp(lang, f.lesson.title) : t('లెసన్', 'Lesson'));
  if (!f) return <NotFoundApp />;
  const done = (lid: string) => !!progress?.lessons[lid]?.completed;
  return (
    <Page>
      <p className="crumb"><Link to={`/course/${f.course.slug}`}>← {t('కోర్సు', 'Course')}</Link></p>
      <div className="lesson-grid">
        <div>
          <LessonPlayer lessonId={id} />
          <small className="tag">{t('మాడ్యూల్', 'Module')} {f.course.modules.indexOf(f.module) + 1} · {lp(lang, f.module.title)}</small>
          <h1 className="h1s">{lp(lang, f.lesson.title)} {done(id) && <span className="tag ok">✓ {t('పూర్తి', 'done')}</span>}</h1>
          <Resources lessonId={id} />
          <div className="row">
            {f.prev && <Link to={`/lesson/${f.prev.id}`} className="btn ghost">← {t('ముందు', 'Previous')}</Link>}
            {f.next && <Link to={`/lesson/${f.next.id}`} className="btn ghost">{t('తర్వాత', 'Next')} →</Link>}
          </div>
        </div>
        <ol className="lesson-list">{f.module.lessons.map((ls) => (
          <li key={ls.id} aria-current={ls.id === id} className={done(ls.id) ? 'done' : undefined}><Link to={`/lesson/${ls.id}`}>{done(ls.id) ? '✓' : ls.freePreview ? '▶' : '🔒'} {lp(lang, ls.title)}</Link></li>
        ))}</ol>
      </div>
    </Page>
  );
}

/* ---------- Account ---------- */
type GsiWindow = Window & { google?: { accounts: { id: { initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void; renderButton(el: HTMLElement, o: Record<string, unknown>): void } } } };
/** Google's own "Sign in with Google" button. Loaded only on /account, only when googleClientId is set. */
function GoogleButton({ onCredential }: { onCredential: (c: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!site.googleClientId) return;
    const w = window as GsiWindow;
    const draw = () => { if (!w.google || !box.current) return; w.google.accounts.id.initialize({ client_id: site.googleClientId, callback: (r) => onCredential(r.credential) }); w.google.accounts.id.renderButton(box.current, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with' }); };
    if (w.google) { draw(); return; }
    let sc = document.querySelector<HTMLScriptElement>('script[data-gsi]');
    if (!sc) { sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.dataset.gsi = '1'; document.head.appendChild(sc); }
    sc.addEventListener('load', draw); return () => sc?.removeEventListener('load', draw);
  }, [onCredential]);
  return site.googleClientId ? <div ref={box} className="gsi" /> : null;
}

function SignInLive() {
  const { t } = useLang(); const { startEmail, verifyEmail, signInWithGoogle } = useAuth();
  // Email code is the backup to Google. It shows by itself once the server has an email sender (RESEND_API_KEY + MAIL_FROM).
  const [emailOn] = useState(site.emailSignIn || (import.meta.env.DEV && import.meta.env.VITE_EMAIL_SIGNIN === '1'));
  // Google only for now (owner, 5 Dec): the email-code form appears only if site.json → emailSignIn is set to true.
  const [email, setEmail] = useState(''); const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const why = (r: AuthError) => r === 'invalid' ? t('సరైన వివరాలు ఇవ్వండి.', 'Please check what you typed.')
    : r === 'wrong_code' ? t('కోడ్ సరిగ్గా లేదు. ఇమెయిల్ చూసి మళ్లీ ప్రయత్నించండి.', 'That code is not right. Check the email and try again.')
    : r === 'expired' ? t('కోడ్ గడువు అయిపోయింది. కొత్తది తీసుకోండి.', 'That code has expired. Ask for a new one.')
    : r === 'rate_limited' ? t('చాలా సార్లు ప్రయత్నించారు. కాసేపు ఆగి మళ్లీ ప్రయత్నించండి.', 'Too many tries. Please wait a bit and try again.')
    : r === 'unavailable' ? t('ఈ సైన్-ఇన్ ఇంకా అందుబాటులో లేదు.', 'This sign-in is not available yet.')
    : t('కనెక్ట్ కాలేదు. మళ్లీ ప్రయత్నించండి.', 'Could not connect. Please try again.');
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const v = String(new FormData(e.currentTarget).get('email') || '').trim();
    setBusy(true); setErr(''); const r = await startEmail(v); setBusy(false);
    if (r.ok) { setEmail(v); setStep('code'); } else setErr(why(r.reason));
  };
  const check = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    setBusy(true); setErr(''); const r = await verifyEmail(email, String(fd.get('code') || ''), String(fd.get('name') || '') || undefined); setBusy(false);
    if (!r.ok) setErr(why(r.reason));
  };
  const google = useCallback(async (c: string) => { setErr(''); const r = await signInWithGoogle(c); if (!r.ok) setErr(why(r.reason)); }, [signInWithGoogle]);
  return (
    <div className="form nbf">
      <GoogleButton onCredential={google} />
      {!emailOn ? null : step === 'email' ? (
        <form onSubmit={send} className="form">
          <label>Email<input className="field" name="email" type="email" required autoComplete="email" defaultValue={email} /></label>
          <button className="btn primary" disabled={busy}>{busy ? t('పంపుతున్నాం…', 'Sending…') : t('కోడ్ పంపండి', 'Email me a code')}</button>
        </form>
      ) : (
        <form onSubmit={check} className="form">
          <p className="muted">{t(`${email} కి 6 అంకెల కోడ్ పంపాం. 10 నిమిషాలు పనిచేస్తుంది.`, `We sent a 6-digit code to ${email}. It works for 10 minutes.`)}</p>
          <label>{t('కోడ్', 'Code')}<input className="field" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} /></label>
          <label>{t('మీ పేరు (కొత్త అకౌంట్ అయితే)', 'Your name (for a new account)')}<input className="field" name="name" autoComplete="name" maxLength={100} /></label>
          <button className="btn primary" disabled={busy}>{busy ? t('చూస్తున్నాం…', 'Checking…') : t('సైన్ ఇన్', 'Sign in')}</button>
          <button type="button" className="btn ghost" onClick={() => { setStep('email'); setErr(''); }}>{t('వేరే ఇమెయిల్ / కొత్త కోడ్', 'Different email / new code')}</button>
        </form>
      )}
      {err && <p className="err">{err}</p>}
    </div>
  );
}

type Device = { id: string; device: string; signedInAt: string; current: boolean };
const whenD = (s: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
/** Signed-in devices (max 4: a 5th sign-in signs out the least recently used). */
function Devices() {
  const { t } = useLang(); const { signOutEverywhere } = useAuth();
  const [list, setList] = useState<Device[] | null>(null); const [max, setMax] = useState(4);
  const load = useCallback(async () => { const r = await api<{ sessions: Device[]; max: number }>('/sessions'); if (r.status === 200 && r.json) { setList(r.json.sessions); setMax(r.json.max); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (!list) return null;
  const revoke = async (id: string) => { await api(`/sessions/${id}/revoke`, { method: 'POST', body: {} }); void load(); };
  return (
    <div className="devices">
      <h3>{t('మీ పరికరాలు', 'Your devices')} <small className="muted">({list.length}/{max})</small></h3>
      <p className="muted small">{t(`ఒకేసారి ${max} పరికరాల వరకు సైన్ ఇన్ కావచ్చు. ఇంకోదానిలో సైన్ ఇన్ చేస్తే, చాలా రోజులుగా వాడని పరికరం ఆటోమేటిక్‌గా సైన్ అవుట్ అవుతుంది.`, `You can be signed in on up to ${max} devices at once. Signing in on another one signs out the device you used least recently.`)}</p>
      <ul>{list.map((d) => (
        <li key={d.id}><span>{d.device}{d.current && <b className="tag"> {t('ఈ పరికరం', 'this device')}</b>}<br /><small className="muted">{t('సైన్ ఇన్', 'signed in')} {whenD(d.signedInAt)}</small></span>
          {!d.current && <button className="btn ghost small" onClick={() => void revoke(d.id)}>{t('సైన్ అవుట్', 'Sign out')}</button>}</li>
      ))}</ul>
      <button className="btn ghost" onClick={() => { if (confirm(t('అన్ని పరికరాల నుంచి సైన్ అవుట్ చేయాలా?', 'Sign out on all devices, including this one?'))) void signOutEverywhere().then(() => go('/')); }}>{t('అన్ని పరికరాల నుంచి సైన్ అవుట్', 'Sign out on all devices')}</button>
    </div>
  );
}

function Profile() {
  const { t } = useLang(); const { user, updateProfile } = useAuth(); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  if (!user) return null;
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name') || '').trim();
    if (!name || name === user.name) return;
    setBusy(true); const r = await updateProfile({ name }); setBusy(false);
    setNote(r.ok ? t('సేవ్ అయింది ✓', 'Saved ✓') : r.reason === 'invalid' ? t('పేరు 2–100 అక్షరాలు ఉండాలి.', 'Name must be 2–100 characters.') : t('సేవ్ కాలేదు. మళ్లీ ప్రయత్నించండి.', 'Could not save. Please try again.'));
  };
  return (
    <form onSubmit={save} className="form nbf">
      <label>{t('పేరు', 'Name')}<input className="field" name="name" defaultValue={user.name} autoComplete="name" maxLength={100} /></label>
      <button className="btn ghost" disabled={busy}>{t('సేవ్ చేయండి', 'Save')}</button>{note && <p className="muted">{note}</p>}
    </form>
  );
}

/** Only same-site paths are allowed as ?next= targets (no "//evil.com"). */
const safeNext = () => { const n = new URLSearchParams(location.search).get('next') || ''; return /^\/(?!\/)/.test(n) ? n : '/account'; };

/** Mock (preview) sign-in: one fake step. Only used while accounts are off. */
function SignInMock() {
  const { t } = useLang(); const { signIn } = useAuth(); const [err, setErr] = useState('');
  const doSignIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const r = await signIn({ name: String(fd.get('name') || ''), email: String(fd.get('email') || '') });
    setErr(r.ok ? '' : r.reason === 'coming_soon' ? t('సైన్-ఇన్ కోర్సు తెరిచినప్పుడు మొదలవుతుంది.', 'Sign-in opens when the course launches.') : t('పేరు, సరైన ఇమెయిల్ ఇవ్వండి.', 'Please enter your name and a valid email.'));
  };
  return (
    <form onSubmit={doSignIn} className="form nbf">
      <label>{t('పేరు', 'Name')}<input className="field" name="name" autoComplete="name" /></label>
      <label>Email<input className="field" name="email" type="email" autoComplete="email" /></label>
      <button className="btn primary">{t('సైన్ ఇన్', 'Sign in')}</button>{err && <p className="err">{err}</p>}
    </form>
  );
}

/* ---------- Login: ONE place to sign in or sign up ---------- */
function Login() {
  const { t } = useLang(); const { user, loading, live } = useAuth(); useTitle(t('సైన్ ఇన్', 'Sign in'));
  useEffect(() => { if (!loading && user) go(safeNext()); }, [user, loading]);
  const expired = sessionWasExpired() && !user;
  return (
    <Page><div className="narrow login">
      <Lens size={56} />
      {expired && <p className="status wait" role="status">{t('మీ సెషన్ ముగిసింది — భద్రత కోసం. మళ్లీ సైన్ ఇన్ చేయండి, మీరు ఉన్న చోటుకే తీసుకెళ్తాం.', 'Your session ended, for your safety. Sign in again and we’ll take you right back where you were.')}</p>}
      <h1 className="h1s">{t('సైన్ ఇన్ లేదా అకౌంట్ తెరవండి', 'Sign in or create an account')}</h1>
      <p className="muted">{t('ఒకే బటన్ — కొత్తవాళ్లకి అకౌంట్ ఆటోమేటిక్‌గా తెరుచుకుంటుంది. పాస్‌వర్డ్ అక్కర్లేదు.', 'One button. New here? Your account is created automatically. No password needed.')}</p>
      {loading ? <p className="muted">{t('చూస్తున్నాం…', 'Checking…')}</p> : user ? <p className="muted">{t('మీరు ఇప్పటికే సైన్ ఇన్ అయ్యారు…', 'You’re already signed in…')}</p> : live ? <SignInLive /> : <SignInMock />}
      <div className="panel optional">
        <b className="hand">{t('అకౌంట్ తప్పనిసరి కాదు', 'an account is optional')}</b>
        <p className="muted">{t('వీడియోలు చూడటానికి, వెయిట్‌లిస్ట్‌లో చేరడానికి అకౌంట్ అక్కర్లేదు. కోర్సులో చేరాక లెసన్లు చూడటానికి మాత్రమే కావాలి.', 'You don’t need an account to watch videos or join the waitlist. It’s only for watching course lessons once you’ve joined.')}</p>
      </div>
    </div></Page>
  );
}

/* ---------- Account: profile for signed-in people ---------- */
function Account() {
  const { t, lang } = useLang(); const { user, loading, live, signOut } = useAuth(); useTitle(t('అకౌంట్', 'Account'));
  const payOpenAcct = usePaymentsOpen();
  const { state } = useEnrollment('c1'); const [note, setNote] = useState('');
  useEffect(() => { if (!loading && !user) go('/login?next=/account'); }, [user, loading]);
  const restore = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const r = await enrollment.restoreAccess({ email: String(fd.get('email') || ''), paymentRef: String(fd.get('ref') || '') });
    setNote(r.message === 'coming_soon' ? t('పేమెంట్లు ఇంకా తెరవలేదు, కాబట్టి రీస్టోర్ చేయడానికి ఏమీ లేదు.', 'Payments aren’t open yet, so there’s nothing to restore.')
      : r.message === 'invalid' ? t('Razorpay రసీదులోని పేమెంట్ ఐడీ ఇవ్వండి (pay_ తో మొదలవుతుంది).', 'Enter the payment ID from your Razorpay receipt (starts with pay_).')
      : r.message === 'network' ? t('కనెక్ట్ కాలేదు. మళ్లీ ప్రయత్నించండి.', 'Could not connect. Please try again.')
      : t('పేమెంట్ దొరికితే మీ యాక్సెస్ రీస్టోర్ అయింది. అదే అకౌంట్‌తో సైన్ ఇన్ చేసి రిఫ్రెష్ చేయండి.', 'If we found a completed payment for that reference, your access is restored. Sign in with the same account and refresh.'));
    window.dispatchEvent(new Event('bh-enroll'));
  };
  const course = courses[0];
  if (loading || !user) return <Page><div className="narrow"><p className="muted">{t('చూస్తున్నాం…', 'Checking…')}</p></div></Page>;
  return (
    <Page><div className="narrow">
      <h1 className="h1s">{t('మీ అకౌంట్', 'Your account')}</h1>
      <div className="panel"><p>{t('హాయ్', 'Hi')} <b>{user.name || user.email}</b> <span className="muted">({user.email})</span></p>
        <p className="muted">{lp(lang, { en: course.title.en, te: course.title.te })}: <b>{state.replace('_', ' ')}</b></p>
        {live && <Profile />}
        {live && <Devices />}
        {user.admin && <p><Link to="/admin" className="btn primary">Admin: signups & access</Link></p>}
        <div className="row"><Link to={`/course/${course.slug}`} className="btn ghost">{t('కోర్సు', 'Course')}</Link><button className="btn ghost" onClick={() => void signOut().then(() => go('/'))}>{t('సైన్ అవుట్', 'Sign out')}</button></div></div>
{payOpenAcct && <>
      <h2 id="restore">{t('యాక్సెస్ రీస్టోర్', 'Restore access')}</h2>
      <p className="muted">{t('చెల్లించారు కానీ లోపలికి రాలేకపోతున్నారా? పేమెంట్ ఐడీ ఇవ్వండి.', 'Paid but not getting in? Give us the payment reference.')}</p>
      <form onSubmit={restore} className="form nbf"><label>Email<input className="field" name="email" type="email" /></label><label>{t('పేమెంట్ రిఫరెన్స్', 'Payment reference')}<input className="field" name="ref" /></label><button className="btn ghost">{t('రీస్టోర్ చేయండి', 'Restore')}</button>{note && <p className="muted">{note}</p>}</form>
      </>}
    </div></Page>
  );
}

/* ---------- Admin (only emails in ADMIN_EMAILS on the API; the server checks every call) ---------- */
type Signup = { id: string; created_at: string; name: string; whatsapp: string; product: string };
type AdminUser = { id: string; created_at: string; last_login_at: string | null; email: string; name: string | null; whatsapp: string | null; google: boolean; courses: string[] };
type Summary = { signups: number; users: number; enrolled: number; signups_7d: number };
type AdminOrder = { id: string; created_at: string; paid_at: string | null; product_id: string; amount_paise: number; status: string; razorpay_order_id: string | null; razorpay_payment_id: string | null; email: string; name: string | null };
type ContentRow = { id: string; title: string; moduleTitle: string; freePreview: boolean; video: { status: 'draft' | 'live'; version?: number; durationSec?: number | null; releaseAt?: string | null; legacy?: boolean } | null; resources: number; started: number; completed: number };
const mins = (s?: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
const when = (s: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const COURSE_LABEL: Record<string, string> = { c1: 'Course', 'one-on-one': '1-on-1' };

function Admin() {
  const { user, loading } = useAuth(); useTitle('Admin');
  const [tab, setTab] = useState<'signups' | 'users' | 'orders' | 'content'>('signups');
  const [content, setContent] = useState<ContentRow[]>([]); const [storage, setStorage] = useState(true);
  const [orders, setOrders] = useState<AdminOrder[]>([]); const [revenue, setRevenue] = useState({ paidCount: 0, paidPaise: 0 });
  const [sum, setSum] = useState<Summary | null>(null); const [signups, setSignups] = useState<Signup[]>([]); const [users, setUsers] = useState<AdminUser[]>([]);
  const [err, setErr] = useState(''); const [note, setNote] = useState(''); const [q, setQ] = useState('');
  const load = useCallback(async () => {
    setErr('');
    try {
      const [a, b, c, d] = await Promise.all([api<Summary>('/admin/summary'), api<{ signups: Signup[] }>('/admin/signups'), api<{ users: AdminUser[] }>('/admin/users'), api<{ orders: AdminOrder[]; paidCount: number; paidPaise: number }>('/admin/orders')]);
      if (a.status === 403) { setErr('This account is not an admin.'); return; }
      if (a.status !== 200) { setErr('Could not load. Try again.'); return; }
      setSum(a.json as Summary); setSignups(b.json?.signups ?? []); setUsers(c.json?.users ?? []);
      const e = await api<{ lessons: ContentRow[]; storage: boolean }>('/admin/content'); setContent(e.json?.lessons ?? []); setStorage(e.json?.storage ?? false);
      setOrders(d.json?.orders ?? []); setRevenue({ paidCount: d.json?.paidCount ?? 0, paidPaise: d.json?.paidPaise ?? 0 });
    } catch { setErr('Could not connect to the API (it may be waking up). Try again.'); }
  }, []);
  useEffect(() => { if (!loading && !user) go('/login?next=/admin'); else if (user) void load(); }, [user, loading, load]);
  const access = async (email: string, courseId: string, grant: boolean) => {
    if (!grant && !confirm(`Remove ${COURSE_LABEL[courseId]} access for ${email}?`)) return;
    setNote('');
    const r = await api<{ changed: boolean }>('/admin/access', { method: 'POST', body: { email, courseId, grant } });
    setNote(r.status === 200 ? `${grant ? 'Gave' : 'Removed'} ${COURSE_LABEL[courseId]} access: ${email}${r.json?.changed ? '' : ' (no change)'}` : (r.json?.error || 'Failed.'));
    void load();
  };
  const setLesson = async (id: string, body: { status?: 'draft' | 'live'; releaseAt?: string | null }) => {
    setNote('');
    const r = await api<{ status: string }>(`/admin/content/${id}`, { method: 'POST', body });
    setNote(r.status === 200 ? `${id}: ${body.status ? (body.status === 'live' ? 'published' : 'unpublished') : body.releaseAt ? `unlocks ${new Date(body.releaseAt).toLocaleDateString('en-IN')}` : 'unlock date cleared'}` : (r.json?.error || 'Failed.'));
    void load();
  };
  const grantForm = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    void access(String(fd.get('email') || '').trim(), String(fd.get('course') || 'c1'), true); e.currentTarget.reset();
  };
  const csv = () => {
    const rows = [['created_at', 'name', 'whatsapp', 'product'], ...signups.map((s) => [s.created_at, s.name, s.whatsapp, s.product])];
    const blob = new Blob([rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `waitlist-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  if (loading || !user) return <Page><p className="muted">Checking…</p></Page>;
  const ql = q.trim().toLowerCase(); const hit = (...v: (string | null)[]) => !ql || v.some((x) => x?.toLowerCase().includes(ql));
  return (
    <Page>
      <div className="adm-head"><h1 className="h1s">Admin</h1><button className="btn ghost" onClick={() => void load()}>Refresh</button></div>
      {err ? <p className="err">{err}</p> : !sum ? <p className="muted">Loading…</p> : (<>
        <div className="adm-stats">
          <div><b>{sum.signups}</b><span>waitlist signups</span></div>
          <div><b>{sum.signups_7d}</b><span>signups, last 7 days</span></div>
          <div><b>{sum.users}</b><span>accounts</span></div>
          <div><b>{sum.enrolled}</b><span>active access grants</span></div>
          <div><b>{rupees(revenue.paidPaise)}</b><span>{revenue.paidCount} paid orders</span></div>
        </div>
        <form onSubmit={grantForm} className="adm-grant panel">
          <b>Give course access</b><span className="muted small">The person must have signed in once. Use it for testers, gifts and early students; payments will do this automatically later.</span>
          <div className="row"><input className="field" name="email" type="email" required placeholder="their email" /><select className="field" name="course" defaultValue="c1"><option value="c1">Course</option><option value="one-on-one">1-on-1</option></select><button className="btn primary">Give access</button></div>
          {note && <p className="muted">{note}</p>}
        </form>
        <div className="row adm-tabs">
          <button className="chip" aria-pressed={tab === 'signups'} onClick={() => setTab('signups')}>Waitlist ({signups.length})</button>
          <button className="chip" aria-pressed={tab === 'users'} onClick={() => setTab('users')}>Accounts ({users.length})</button>
          <button className="chip" aria-pressed={tab === 'orders'} onClick={() => setTab('orders')}>Orders ({orders.length})</button>
          <button className="chip" aria-pressed={tab === 'content'} onClick={() => setTab('content')}>Content ({content.filter((c) => c.video?.status === 'live').length}/{content.length} live)</button>
          <input className="field adm-q" placeholder="Search name, number, email" value={q} onChange={(e) => setQ(e.target.value)} />
          {tab === 'signups' && <button className="btn ghost" onClick={csv}>Download CSV</button>}
        </div>
        <div className="adm-table">
          {tab === 'content' ? (
            <>
            {!storage && <p className="err" style={{ padding: '10px 12px' }}>Video storage (R2) isn't configured on the API yet — lessons can't play until the R2_* env vars are set.</p>}
            <div style={{ padding: '10px 12px' }}><Attachments lessons={content.map((c) => ({ id: c.id, title: c.title, moduleTitle: c.moduleTitle }))} /></div>
            <p className="muted small" style={{ padding: '10px 12px', margin: 0 }}>Encode a lesson on your PC (it arrives as a draft only you can watch) → check it on its lesson page → Publish. An unlock date keeps a published lesson locked for students until that day.</p>
            <table><thead><tr><th>Lesson</th><th>Video</th><th>Unlocks</th><th></th><th>Files</th><th>Students</th></tr></thead>
              <tbody>{content.filter((c) => hit(c.title, c.moduleTitle, c.id)).map((c) => (
                <tr key={c.id}><td><Link to={`/lesson/${c.id}`}>{c.title}</Link><br /><small className="muted">{c.moduleTitle} · {c.id}{c.freePreview ? ' · free preview' : ''}</small></td>
                  <td>{!c.video ? <small className="muted">not recorded</small> : <><span className={`chip ${c.video.status === 'live' ? 'on' : ''}`}>{c.video.status}</span> <small className="muted">{c.video.legacy ? 'legacy' : `v${c.video.version} ${mins(c.video.durationSec)}`}</small></>}</td>
                  <td>{c.video && !c.video.legacy ? <input type="date" className="field date" defaultValue={c.video.releaseAt ? c.video.releaseAt.slice(0, 10) : ''} onChange={(e) => void setLesson(c.id, { releaseAt: e.currentTarget.value ? new Date(`${e.currentTarget.value}T06:00:00+05:30`).toISOString() : null })} /> : <small className="muted">—</small>}</td>
                  <td>{c.video && !c.video.legacy && (c.video.status === 'live'
                    ? <button className="chip" onClick={() => { if (confirm(`Unpublish ${c.id}? Students will see "coming soon".`)) void setLesson(c.id, { status: 'draft' }); }}>Unpublish</button>
                    : <button className="chip on" onClick={() => void setLesson(c.id, { status: 'live' })}>Publish</button>)}</td>
                  <td>{c.resources || ''}</td><td>{c.started ? `${c.completed}/${c.started} done` : ''}</td></tr>
              ))}</tbody></table>
            </>
          ) : tab === 'orders' ? (
            <table><thead><tr><th>When</th><th>Buyer</th><th>Product</th><th>Amount</th><th>Status</th><th>Razorpay payment</th></tr></thead>
              <tbody>{orders.filter((o) => hit(o.email, o.name, o.product_id, o.status, o.razorpay_payment_id)).map((o) => (
                <tr key={o.id}><td>{when(o.paid_at || o.created_at)}</td><td>{o.name || '—'}<br /><small className="muted">{o.email}</small></td><td>{o.product_id}</td><td>{rupees(o.amount_paise)}</td>
                  <td><span className={`chip ${o.status === 'paid' ? 'on' : ''}`}>{o.status}</span></td><td><small className="muted">{o.razorpay_payment_id || o.razorpay_order_id || '—'}</small></td></tr>
              ))}</tbody></table>
          ) : tab === 'signups' ? (
            <table><thead><tr><th>When</th><th>Name</th><th>WhatsApp</th><th>Product</th></tr></thead>
              <tbody>{signups.filter((s) => hit(s.name, s.whatsapp, s.product)).map((s) => (
                <tr key={s.id}><td>{when(s.created_at)}</td><td>{s.name}</td><td><a href={`https://wa.me/${s.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener">{s.whatsapp}</a></td><td>{s.product}</td></tr>
              ))}</tbody></table>
          ) : (
            <table><thead><tr><th>Joined</th><th>Name / email</th><th>WhatsApp</th><th>Last sign-in</th><th>Access</th></tr></thead>
              <tbody>{users.filter((u) => hit(u.name, u.email, u.whatsapp)).map((u) => (
                <tr key={u.id}><td>{when(u.created_at)}</td><td>{u.name || '—'}<br /><small className="muted">{u.email}{u.google ? ' · Google' : ''}</small></td><td>{u.whatsapp || '—'}</td><td>{when(u.last_login_at)}</td>
                  <td>{['c1', 'one-on-one'].map((c) => u.courses.includes(c)
                    ? <button key={c} className="chip on" title="Click to remove" onClick={() => void access(u.email, c, false)}>{COURSE_LABEL[c]} ✓</button>
                    : <button key={c} className="chip" onClick={() => void access(u.email, c, true)}>+ {COURSE_LABEL[c]}</button>)}</td></tr>
              ))}</tbody></table>
          )}
        </div>
      </>)}
    </Page>
  );
}

/* ---------- Downloads: every file for the course in one place ---------- */
type DlFile = { id: string; title: string; size: number | null; url?: string; locked?: boolean };
type DlGroup = { scope: string; title: string; moduleTitle?: string; files: DlFile[] };
const sizeTxt = (n: number | null) => (n ? (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(n > 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`) : '');
function Downloads() {
  const { t } = useLang(); const { user } = useAuth(); useTitle(t('డౌన్‌లోడ్‌లు', 'Downloads'));
  const [d, setD] = useState<{ groups: DlGroup[]; enrolled: boolean } | null>(null); const [err, setErr] = useState(false);
  useEffect(() => { let off = false; void api<{ groups: DlGroup[]; enrolled: boolean }>('/courses/c1/downloads').then((r) => { if (off) return; if (r.status === 200 && r.json) setD(r.json); else setErr(true); }).catch(() => !off && setErr(true)); return () => { off = true; }; }, [user]);
  const course = courses[0];
  return (
    <Page><div className="narrow">
      <p className="crumb"><Link to={`/course/${course.slug}`}>← {t('కోర్సు', 'Course')}</Link></p>
      <h1 className="h1s">{t('కోర్సు ఫైళ్లు', 'Course downloads')}</h1>
      <p className="muted">{t('ప్రాజెక్ట్ ఫైళ్లు, టెంప్లేట్లు, స్కిల్ ఫైళ్లు, PDFలు — అన్నీ ఒకే చోట. లింకులు కొద్దిసేపు మాత్రమే పనిచేస్తాయి; పేజీ రిఫ్రెష్ చేస్తే కొత్తవి వస్తాయి.', 'Project files, templates, skill files and PDFs, all in one place. Links work for a short while; refresh the page for fresh ones.')}</p>
      {err ? <p className="err">{t('లోడ్ కాలేదు. మళ్లీ ప్రయత్నించండి.', 'Could not load. Please try again.')}</p> : !d ? <p className="muted">{t('లోడ్ అవుతోంది…', 'Loading…')}</p> : !d.groups.length ? (
        <p className="panel muted">{t('ఇంకా ఫైళ్లు లేవు — లెసన్లతో పాటు వస్తాయి.', 'No files yet — they arrive with the lessons.')}</p>
      ) : (<>
        {!d.enrolled && <div className="status wait"><b>{t('ఈ ఫైళ్లు కోర్సులో చేరిన వారికి', 'These files are for enrolled students')}</b>{!user ? <Link to="/login?next=/downloads" className="btn primary">{t('సైన్ ఇన్', 'Sign in')}</Link> : <Link to={`/checkout/${course.slug}`} className="btn primary">{t('కోర్సులో చేరండి', 'Join the course')}</Link>}</div>}
        {d.groups.map((g) => (
          <div key={g.scope} className="dl-group">
            <h3>{g.scope.startsWith('course:') ? t('మొత్తం కోర్సుకు', 'For the whole course') : g.title}{g.moduleTitle && <small className="muted"> · {g.moduleTitle}</small>}</h3>
            <ul>{g.files.map((f) => (
              <li key={f.id}>{f.url ? <a href={f.url} rel="noopener" download>📎 {f.title}</a> : <span className="muted">🔒 {f.title}</span>}<small className="muted">{sizeTxt(f.size)}</small></li>
            ))}</ul>
            {!g.scope.startsWith('course:') && <Link to={`/lesson/${g.scope}`} className="more small">{t('లెసన్‌కు వెళ్లండి →', 'Go to lesson →')}</Link>}
          </div>
        ))}
      </>)}
    </div></Page>
  );
}

/* ---------- Admin: attachments (upload straight to the private bucket from the browser) ---------- */
type AdminFile = { id: string; target: string; title: string; size: number | null; key: string };
function Attachments({ lessons }: { lessons: { id: string; title: string; moduleTitle: string }[] }) {
  const [files, setFiles] = useState<AdminFile[]>([]); const [target, setTarget] = useState('course:c1'); const [title, setTitle] = useState('');
  const [pct, setPct] = useState<number | null>(null); const [note, setNote] = useState(''); const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => { const r = await api<{ resources: AdminFile[] }>('/admin/resources'); if (r.status === 200) setFiles(r.json?.resources ?? []); }, []);
  useEffect(() => { void load(); }, [load]);
  const label = (scope: string) => (scope.startsWith('course:') ? 'Whole course' : lessons.find((l) => l.id === scope)?.title ?? scope);
  const upload = async () => {
    const f = fileRef.current?.files?.[0]; if (!f) { setNote('Choose a file first.'); return; }
    setNote(''); setPct(0);
    const u = await api<{ key: string; url: string }>('/admin/resources/upload-url', { method: 'POST', body: { target, fileName: f.name, size: f.size } });
    if (u.status !== 200 || !u.json?.url) { setPct(null); setNote(u.json?.error || 'Could not start the upload.'); return; }
    const ok = await new Promise<boolean>((res) => {
      const x = new XMLHttpRequest(); x.open('PUT', u.json!.url);
      x.upload.onprogress = (e) => { if (e.lengthComputable) setPct(Math.round((e.loaded / e.total) * 100)); };
      x.onload = () => res(x.status >= 200 && x.status < 300); x.onerror = () => res(false); x.send(f);
    });
    if (!ok) { setPct(null); setNote('Upload failed (check the R2 CORS rule allows PUT from this site).'); return; }
    const rec = await api('/admin/resources', { method: 'POST', body: { target, key: u.json.key, title: title || f.name } });
    setPct(null); setNote(rec.status === 200 ? `Added “${title || f.name}” to ${label(target)}.` : (rec.json?.error || 'Saved the file but could not record it.'));
    setTitle(''); if (fileRef.current) fileRef.current.value = ''; void load();
  };
  const remove = async (f: AdminFile) => { if (!confirm(`Delete “${f.title}”? Students lose access to it.`)) return; await api(`/admin/resources/${f.id}/delete`, { method: 'POST', body: {} }); void load(); };
  return (
    <div className="panel attach">
      <b>Attachments</b><span className="muted small"> — project files, templates, skill files, PDFs. Up to 500 MB each. Programs (.exe, .bat, .sh …) aren’t allowed; zip them.</span>
      <div className="row">
        <select className="field" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="course:c1">Whole course</option>
          {lessons.map((l) => <option key={l.id} value={l.id}>{l.moduleTitle} · {l.title}</option>)}
        </select>
        <input ref={fileRef} type="file" className="field" />
        <input className="field" placeholder="Title shown to students (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        <button className="btn primary" disabled={pct !== null} onClick={() => void upload()}>{pct !== null ? `Uploading ${pct}%` : 'Upload'}</button>
      </div>
      {note && <p className="muted small">{note}</p>}
      {files.length > 0 && <ul className="attach-list">{files.map((f) => (
        <li key={f.id}><span>📎 {f.title} <small className="muted">· {label(f.target)} · {sizeTxt(f.size)}</small></span><button className="chip" onClick={() => void remove(f)}>Delete</button></li>
      ))}</ul>}
    </div>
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

/** Shown while a request is slow because the API is waking up (free plan sleeps after ~15 min idle). */
function WakingBanner() {
  const { t } = useLang(); const [on, setOn] = useState(isWaking());
  useEffect(() => { const f = (e: Event) => setOn(!!(e as CustomEvent<boolean>).detail); addEventListener('bh-waking', f); return () => removeEventListener('bh-waking', f); }, []);
  return on ? <div className="waking" role="status"><span className="spin" aria-hidden="true" />{t('సర్వర్ మేల్కొంటోంది, ఒక్క క్షణం… మళ్లీ క్లిక్ చేయకండి.', 'Waking up the server, one moment… no need to click again.')}</div> : null;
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
  else if (path === '/login') page = <Login />;
  else if (path === '/admin') page = <Admin />;
  else if (path === '/downloads') page = <Downloads />;
  else page = <NotFoundApp />;
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [path]);
  // Wake the API as soon as a course page opens, so the first real click isn't the slow one.
  useEffect(() => { void getConfig(); }, []);
  // Session ended mid-visit (a signed-in action got 401) → sign-in page, then straight back here.
  useEffect(() => {
    const f = () => { if (location.pathname !== '/login') go(`/login?next=${encodeURIComponent(location.pathname + location.search)}`); };
    addEventListener('bh-session-expired', f); return () => removeEventListener('bh-session-expired', f);
  }, []);
  return <>{page}<WakingBanner /><PreviewBar /></>;
}
