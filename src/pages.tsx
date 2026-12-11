import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { site, videos, cats, catLabel, fmt, Link, Lens, useLang, type Video, type L } from './lib';
import LensStage from './LensStage';
import courseData from './data/courses.json';
import { ding, whistle } from './sound';

const mail = `mailto:${site.email}?subject=${encodeURIComponent('Bhoothaddam — project enquiry')}`;
const IG = { href: site.instagram, target: '_blank', rel: 'noopener' } as const;
const FB = { href: site.facebook, target: '_blank', rel: 'noopener' } as const;
const YT = { href: site.youtubeSubscribe, target: '_blank', rel: 'noopener' } as const;

/* ---------- shared bits ---------- */
export const Icon = {
  ig: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>,
  yt: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .6 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .4-4.8 31 31 0 0 0-.4-4.8zM9.6 15.1V8.9l5.8 3.1z" /></svg>,
  play: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>,
};
export function Handles({ compact }: { compact?: boolean }) {
  return (
    <span className={`handles${compact ? ' compact' : ''}`}>
      <a {...IG} aria-label="Instagram">{compact ? 'IG' : 'Instagram'}</a>
      <a href={site.youtube} target="_blank" rel="noopener" aria-label="YouTube">{compact ? 'YT' : 'YouTube'}</a>
      <a {...FB} aria-label="Facebook">{compact ? 'FB' : 'Facebook'}</a>
    </span>
  );
}
function Follow({ center }: { center?: boolean }) {
  const { t } = useLang();
  return (
    <div className={`row${center ? ' center' : ''}`}>
      <a className="btn primary" {...IG}>{Icon.ig}{t('Instagramలో ఫాలో అవ్వండి', 'Follow on Instagram')}</a>
      <a className="btn ghost" {...YT}>{Icon.yt}{t('YouTubeలో సబ్‌స్క్రైబ్', 'Subscribe on YouTube')}</a>
    </div>
  );
}
const fmtPlus = (n: number) => (Math.floor(n / 1e5) / 10).toFixed(1) + 'M+';
const asOf = (lang: string) => new Date(site.stats.asOf).toLocaleDateString(lang === 'te' ? 'te-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
/** Giant numbers as typography. Overall totals only, never per-video view counts. */
function NumStrip() {
  const { t, lang } = useLang(); const s = site.stats;
  return (
    <div className="numstrip">
      <div className="ns1"><b>{fmtPlus(s.totalViews)}</b><span>{t('మొత్తం వ్యూస్: Instagram + YouTube, అక్టోబర్ 2026 నుంచి', 'total views on Instagram + YouTube since Oct 2026')}</span></div>
      <div><b>{fmt(s.instagramFollowers)}</b><span>{t('Instagram ఫాలోవర్లు', 'Instagram followers')}</span></div>
      <div><b>{fmt(s.facebookFollowers)}</b><span>{t('Facebook ఫాలోవర్లు', 'Facebook followers')}</span></div>
      <div><b>{fmt(s.youtubeSubscribers)}</b><span>{t('YouTube సబ్‌స్క్రైబర్లు', 'YouTube subscribers')}</span></div>
      <p className="asof">{t('అప్‌డేట్:', 'As of')} {asOf(lang)}</p>
    </div>
  );
}
// The <section> stays unclipped (the observer in App watches it); the inner .reveal fades in.
function Section({ title, sub, more, children, id }: { title: string; sub?: string; more?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id}><div className="wrap reveal">
      <div className="sec-head"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{more}</div>
      {children}
    </div></section>
  );
}

const thumbOf = (v: Video) => v.still || (v.ytId ? `https://i.ytimg.com/vi/${v.ytId}/hqdefault.jpg` : '');
/** A video frame, cropped by .tn. If the image can't load (offline, blocked), the lens placeholder shows instead. */
function Frame({ src, size = 46 }: { src: string; size?: number }) {
  const [bad, setBad] = useState(false);
  return src && !bad
    ? <div className="tn"><img loading="lazy" decoding="async" src={src} alt="" onError={() => setBad(true)} /></div>
    : <div className="ph-grad"><Lens size={size} /></div>;
}
export function VideoCard({ v }: { v: Video }) {
  const { l, t } = useLang(); const long = v.format === 'long'; const img = thumbOf(v);
  return (
    <Link to={`/v/${v.slug}`} className={`card${long ? ' wide' : ''}`}>
      <div className={`thumb ${long ? 'w169' : 'w916'}`}>
        <Frame src={img} />
        <span className="badge">{long ? t('లాంగ్', 'Long') : t('షార్ట్', 'Short')}</span>
        {v.status === 'coming' ? <span className="badge soon">{t('త్వరలో', 'Soon')}</span> : <span className="pl">{Icon.play}</span>}
      </div>
      <div className="card-b">
        <small>{l(catLabel(v.category))}</small>
        <h3>{l(v.title)}</h3>
      </div>
    </Link>
  );
}

/* Instagram embed: the official embed.js renders the post in place. Loaded lazily, only
   on pages that use it. If IG's script fails, the blockquote falls back to a plain link. */
function IgEmbed({ url }: { url: string }) {
  useEffect(() => {
    const w = window as unknown as { instgrm?: { Embeds: { process: () => void } } };
    if (w.instgrm) { w.instgrm.Embeds.process(); return; }
    const s = document.createElement('script');
    s.src = 'https://www.instagram.com/embed.js'; s.async = true;
    s.onload = () => w.instgrm?.Embeds.process();
    document.body.appendChild(s);
  }, [url]);
  return (
    <div className="embed ig w916">
      <blockquote className="instagram-media" data-instgrm-permalink={url} data-instgrm-version="14">
        <a href={url} target="_blank" rel="noopener">View this post on Instagram</a>
      </blockquote>
    </div>
  );
}

function Embed({ v }: { v: Video }) {
  const { t, l } = useLang(); const [on, setOn] = useState(false); const wide = v.format === 'long';
  const cls = `embed ${wide ? 'w169' : 'w916'}`;
  if (v.status === 'coming') return <div className={`${cls} ph`}><Lens size={54} /><p>{t('త్వరలో వస్తుంది', 'Coming soon')}</p></div>;
  if (v.embed === 'instagram' && v.igUrl) return <IgEmbed url={v.igUrl} />;
  if (!v.ytId) return (
    <div className={`${cls} ph`}>{v.still ? <img className="still" src={v.still} alt="" /> : <Lens size={54} />}
      <a className="btn primary" href={v.igUrl || site.instagram} target="_blank" rel="noopener">{t('Instagramలో చూడండి', 'Watch on Instagram')}</a></div>
  );
  return (
    <div className={cls}>
      {on
        ? <iframe src={`https://www.youtube-nocookie.com/embed/${v.ytId}?autoplay=1&rel=0`} title={l(v.title)} allow="autoplay; encrypted-media; picture-in-picture; web-share" allowFullScreen />
        : <button className="embed-btn" onClick={() => setOn(true)} aria-label={t('ప్లే', 'Play')}>
            <Frame src={thumbOf(v)} size={54} /><span className="play">{Icon.play}</span></button>}
    </div>
  );
}

function Share({ v }: { v: Video }) {
  const { t, l } = useLang(); const [ok, setOk] = useState(false);
  const url = `${site.domain}/v/${v.slug}/`; const text = `${l(v.title)} — Bhoothaddam`;
  return (
    <div className="row">
      <a className="btn wa" target="_blank" rel="noopener" href={`https://wa.me/?text=${encodeURIComponent(text + '\n' + url)}`}>WhatsApp</a>
      <button className="btn ghost" onClick={async () => { try { await navigator.clipboard.writeText(url); setOk(true); setTimeout(() => setOk(false), 1800); } catch { /* ignore */ } }}>
        {ok ? t('కాపీ అయ్యింది ✓', 'Copied ✓') : t('లింక్ కాపీ', 'Copy link')}</button>
      {'share' in navigator && <button className="btn ghost" onClick={() => navigator.share({ title: text, url }).catch(() => {})}>{t('షేర్', 'Share')}</button>}
    </div>
  );
}

/* ---------- Home ---------- */
type Course = { slug: string; status: string; title: L; tagline: L; modules: { lessons: unknown[] }[] };
export function Home() {
  const { t, l, lang } = useLang(); const s = site.stats;
  const pub = videos.filter((v) => v.status === 'published');
  const shorts = pub.filter((v) => v.format === 'short');
  const hero = shorts.find((v) => v.ytId || v.still);
  const long = pub.find((v) => v.format === 'long');
  const nextLong = videos.find((v) => v.format === 'long' && v.status === 'coming');
  const hi = site.highlights as { value: string; label: L; note?: L }[];
  const course = (courseData.courses as Course[])[0];
  const lessons = course ? course.modules.reduce((n, m) => n + m.lessons.length, 0) : 0;
  return (
    <>
      <section className="hero"><div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="eyebrow">{t('తెలుగులో 3D సైన్స్ ఎక్స్‌ప్లైనర్లు', 'Telugu 3D science explainers')}</p>
          <h1>{lang === 'te' ? <>చిన్న పని. <em>పెద్ద సిస్టమ్.</em></> : <>Tiny action. <em>Huge system.</em></>}</h1>
          <p className="lead">{t('ఒక ఫోన్ ట్యాప్, ఒక సిప్, ఒక క్లిక్. భూతద్దం పెట్టి చూస్తే, ప్రతి చిన్న పని వెనుక ఒక పెద్ద మెషినరీ దాగి ఉంటుంది. నిజమైన సంఖ్యలు, సోర్సులతో, తెలుగులో.', 'A phone tap, a sip, a click. Put a magnifying glass on it and there’s a whole machine hiding behind every tiny action. Real numbers, real sources, in Telugu.')}</p>
          <div className="row">
            {hero && <Link to={`/v/${hero.slug}`} className="btn primary">{Icon.play}{t('తాజా వీడియో చూడండి', 'Watch the latest')}</Link>}
            <a className="btn ghost" {...IG}>{Icon.ig}{t('Instagramలో ఫాలో', 'Follow on Instagram')}</a>
          </div>
          <Link to="/services" className="btn text">{t('బ్రాండ్ల కోసం: మాతో పని చేయండి →', 'For brands: work with me →')}</Link>
          <div className="proof">
            <div><b>{fmtPlus(s.totalViews)}</b><span>{t('మొత్తం వ్యూస్', 'total views')}</span></div>
            <div><b>{fmt(s.instagramFollowers)}</b><span>{t('Instagram ఫాలోవర్లు', 'on Instagram')}</span></div>
            <div><b>{fmt(s.facebookFollowers)}</b><span>{t('Facebook ఫాలోవర్లు', 'on Facebook')}</span></div>
            <div><b>{fmt(s.youtubeSubscribers)}</b><span>{t('YouTube సబ్‌స్క్రైబర్లు', 'on YouTube')}</span></div>
            <p className="asof">{t('అప్‌డేట్:', 'As of')} {asOf(lang)}</p>
          </div>
        </div>
        {hero ? <LensStage v={hero} /> : <div className="stage"><div className="ph-grad"><Lens size={72} /></div></div>}
      </div></section>

      <Section title={t('తాజా వీడియోలు', 'Latest videos')} sub={t('ప్రతి వారం కొత్త షార్ట్స్. ఒక్కోటి ఒక్కో రోజువారీ విషయం లోపలికి జూమ్.', 'New Shorts every week, each one a zoom into something you use every day.')}
        more={<Link to="/videos" className="btn text">{t('అన్ని వీడియోలు →', 'All videos →')}</Link>}>
        <div className="rail">{shorts.filter((v) => v !== hero).slice(0, 5).map((v) => <VideoCard key={v.id} v={v} />)}</div>
      </Section>

      {long && <Section title={t('పెద్ద కథ', 'The long one')}>
        <div className="feature">
          <Link to={`/v/${long.slug}`} className="card"><div className="thumb w169">
            <Frame src={thumbOf(long)} size={54} />
            <span className="badge">{t('లాంగ్-ఫార్మ్', 'Long-form')}</span><span className="pl">{Icon.play}</span>
          </div></Link>
          <div>
            <small className="tag">{l(catLabel(long.category))}</small>
            <h3>{l(long.title)}</h3>
            <p className="muted">{l(long.summary)}</p>
            <div className="row"><Link to={`/v/${long.slug}`} className="btn primary">{t('చూడండి, సోర్సులతో', 'Watch, with sources')}</Link><a className="btn ghost" {...YT}>{Icon.yt}{t('సబ్‌స్క్రైబ్', 'Subscribe')}</a></div>
            {nextLong && <p className="muted small">{t('తర్వాతి లాంగ్-ఫార్మ్:', 'Next long-form:')} <Link to={`/v/${nextLong.slug}`} className="tag">{l(nextLong.title)}</Link></p>}
          </div>
        </div>
      </Section>}

      <section><div className="wrap reveal"><div className="bignums">
        {hi.map((h, i) => (
          <div className="bn" key={i}><b>{h.value}</b><span>{l(h.label)}</span>{h.note && <em>{l(h.note)}</em>}</div>
        ))}
      </div></div></section>

      <Section title={t('ప్రతి వీడియో ఒకే ఫార్ములా', 'Every video runs on one formula')}>
        <ol className="steps">
          <li><i>1</i><b>{t('రోజువారీ పని', 'An everyday thing')}</b><span>{t('మీరు ఆలోచించకుండా చేసే చిన్న పని.', 'Something you do without thinking.')}</span></li>
          <li><i>2</i><b>{t('భూతద్దం', 'The lens')}</b><span>{t('కెమెరా గ్లాస్ లోపలికి జూమ్ అవుతుంది.', 'The camera dives through the glass.')}</span></li>
          <li><i>3</i><b>{t('దాగిన సిస్టమ్', 'The hidden system')}</b><span>{t('నిజమైన సంఖ్యలు, యూనిట్లు, సోర్సులు.', 'Real numbers, units and sources. No fluff.')}</span></li>
        </ol>
      </Section>

      {course && <section><div className="wrap reveal"><div className="learn">
        <div>
          <p className="eyebrow">{t('కోర్సు', 'Course')}{course.status === 'waitlist' ? ` · ${t('వెయిట్‌లిస్ట్ ఓపెన్', 'waitlist open')}` : ''}</p>
          <h2>{l(course.title)}</h2>
          <p className="muted">{l(course.tagline)}</p>
          <div className="row"><Link to={`/course/${course.slug}`} className="btn primary">{t('కోర్సు చూడండి', 'See the course')}</Link><Link to="/courses" className="btn ghost">{t('అన్ని ఆప్షన్లు', 'All options')}</Link></div>
        </div>
        <ul>
          <li><b>{lessons}</b><span>{t('చిన్న ఎపిసోడ్లు, ఒక్కోదానికి ఒక రెడీ స్కిల్ ఫైల్', 'short episodes, each with a ready-made skill file')}</span></li>
          <li><b>3D</b><span>{t('భూతద్దం వీడియోలు తయారయ్యే అదే పద్ధతి', 'the same pipeline behind every Bhoothaddam video')}</span></li>
          <li><b>→</b><span>{t('Claude ఇన్‌స్టాల్ నుంచి మొదటి 3D రీల్ పోస్ట్ వరకు', 'from installing Claude to posting your first 3D reel')}</span></li>
        </ul>
      </div></div></section>}

      <Section title={t('మీ ప్రొడక్ట్ ఉందా? భూతద్దం పెడదాం.', 'Got a product? Let me zoom into it.')} sub={t('బ్రాండ్లు, పాఠశాలల కోసం.', 'For brands and schools.')}>
        <div className="two">
          <Link to="/services#client" className="panel"><h3>{t('క్లయింట్ 3D వీడియోలు', 'Client 3D videos')}</h3><p className="muted">{t('30–60 సెకన్ల వర్టికల్ ప్రొడక్ట్ ఎక్స్‌ప్లైనర్లు, మీ ఛానెల్ కోసం.', '30–60s vertical product explainers, made for your channel.')}</p><span className="more">{t('వివరాలు →', 'Details →')}</span></Link>
          <Link to="/services#sponsor" className="panel"><h3>{t('ఛానెల్ స్పాన్సర్‌షిప్‌లు', 'Channel sponsorships')}</h3><p className="muted">{t('ఆరు ఫార్మాట్లు మాత్రమే, కథకు సరిపోతేనే.', 'Six formats only, and only when it belongs in the story.')}</p><span className="more">{t('వివరాలు →', 'Details →')}</span></Link>
        </div>
      </Section>

      <section><div className="wrap reveal"><div className="band">
        <div><h2>{t('తర్వాత దేన్ని జూమ్ చేయమంటారు?', 'What should I zoom into next?')}</h2><p>{t('మీ ప్రశ్న చెప్పండి. తర్వాతి వీడియో అదే కావచ్చు.', 'Send your question. It could be the next video.')}</p></div>
        <div className="row"><Link to="/suggest" className="btn primary big">{t('టాపిక్ సూచించండి', 'Suggest a topic')}</Link></div>
      </div></div></section>
    </>
  );
}

/* ---------- Videos ---------- */
export function Videos() {
  const { t, l } = useLang();
  const [q, setQ] = useState(''); const [cat, setCat] = useState('all'); const [f, setF] = useState('all');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return videos.filter((v) => (cat === 'all' || v.category === cat) && (f === 'all' || v.format === f)
      && (!s || (v.title.te + v.title.en + v.summary.te + v.summary.en).toLowerCase().includes(s)));
  }, [q, cat, f]);
  const used = new Set(videos.map((v) => v.category));
  const Chip = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="chip" aria-pressed={on} onClick={set}>{children}</button>;
  return (
    <section><div className="wrap">
      <p className="eyebrow">{t('ఆర్కైవ్', 'The archive')}</p>
      <h1 className="h1s">{t('అన్ని వీడియోలు', 'All videos')}</h1>
      <p className="lead">{t('ఇప్పటివరకు భూతద్దం కింద పెట్టినవన్నీ. ఒక్కోదాని పేజీలో సంఖ్యలు, సోర్సులు ఉంటాయి.', 'Everything that has gone under the lens so far. Each video’s page lists its numbers and sources.')}</p>
      <div className="search">{Icon.search}<input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('వెతకండి…', 'Search videos…')} aria-label={t('వెతకండి', 'Search')} /></div>
      <div className="chips" role="group" aria-label={t('ఫిల్టర్లు', 'Filters')}>
        <Chip on={f === 'all' && cat === 'all'} set={() => { setF('all'); setCat('all'); }}>{t('అన్నీ', 'All')}</Chip>
        <Chip on={f === 'short'} set={() => setF(f === 'short' ? 'all' : 'short')}>{t('షార్ట్స్', 'Shorts')}</Chip>
        <Chip on={f === 'long'} set={() => setF(f === 'long' ? 'all' : 'long')}>{t('లాంగ్-ఫార్మ్', 'Long-form')}</Chip>
        <span className="chip-sep" aria-hidden="true" />
        {cats.filter((c) => used.has(c.id)).map((c) => <Chip key={c.id} on={cat === c.id} set={() => setCat(cat === c.id ? 'all' : c.id)}>{l(c.label)}</Chip>)}
      </div>
      <p className="count" role="status">{t(`${list.length} వీడియోలు`, `${list.length} ${list.length === 1 ? 'video' : 'videos'}`)}</p>
      {list.length ? <div className="vgrid">{list.map((v) => <VideoCard key={v.id} v={v} />)}</div>
        : <div className="panel center-p"><p className="muted">{t('ఏమీ దొరకలేదు. ఈ టాపిక్ మీద వీడియో కావాలా?', 'Nothing found. Want a video on this?')}</p><div className="row"><Link to="/suggest" className="btn primary">{t('టాపిక్ సూచించండి', 'Suggest it')}</Link></div></div>}
      <NumStrip />
    </div></section>
  );
}

/* ---------- Video page ---------- */
export function VideoPage({ slug }: { slug: string }) {
  const { t, l, lang } = useLang();
  const v = videos.find((x) => x.slug === slug);
  if (!v) return <NotFound />;
  const other = lang === 'te' ? 'en' : 'te'; const long = v.format === 'long';
  const related = videos.filter((x) => x.id !== v.id && x.status === 'published' && x.format === 'short').sort((a, b) => Number(b.category === v.category) - Number(a.category === v.category)).slice(0, 4);
  return (
    <section><div className="wrap">
      <p className="crumb"><Link to="/videos">← {t('అన్ని వీడియోలు', 'All videos')}</Link></p>
      <div className={`split${long ? ' long' : ''}`}>
        <Embed v={v} />
        <div>
          <div className="vmeta"><span className="pill t">{l(catLabel(v.category))}</span><span className="pill">{long ? t('లాంగ్-ఫార్మ్', 'Long-form') : t('షార్ట్', 'Short')}</span>{v.status === 'coming' && <span className="pill">{t('త్వరలో', 'Coming soon')}</span>}</div>
          <h1 className="h1s">{l(v.title)}</h1>
          {v.title[other] !== v.title[lang] && <p className="muted alt" lang={other}>{v.title[other]}</p>}
          <p>{l(v.summary)}</p>
          {v.summary[other] !== v.summary[lang] && <p className="muted" lang={other}>{v.summary[other]}</p>}
          {v.note && <p className="muted small">{l(v.note)}</p>}
          <Share v={v} />
        </div>
      </div>

      {v.facts.length > 0 && <>
        <h2>{t('ఈ వీడియోలోని సంఖ్యలు', 'Numbers in this video')}</h2>
        <div className="facts">{v.facts.map((f, i) => <div className="fact" key={i}><b>{f.value}<i>{f.unit}</i></b><span>{l(f.label)}</span></div>)}</div>
      </>}
      {v.sources.length > 0 && <>
        <h2>{t('సోర్సులు', 'Sources')}</h2>
        <ul className="sources">{v.sources.map((s, i) => <li key={i}>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a> : s.name}</li>)}</ul>
      </>}
      {!v.facts.length && !v.sources.length && v.status === 'published' && (
        <p className="muted pending-src">{t('ఈ వీడియోలోని సంఖ్యలు, వాటి సోర్సులు ఇక్కడ త్వరలో జోడిస్తాం.', 'The numbers from this video, with their sources, will be listed here soon.')}</p>
      )}

      <h2>{t('ఇవి కూడా చూడండి', 'Watch next')}</h2>
      <div className="vgrid">{related.map((r) => <VideoCard key={r.id} v={r} />)}</div>
      <div className="panel center-p big-p"><h3>{t('ప్రతి వారం కొత్త వీడియోలు', 'New videos every week')}</h3><p className="muted">{t('మిస్ అవ్వకుండా ఫాలో అవ్వండి.', 'Follow so you don’t miss the next one.')}</p><Follow center /></div>
    </div></section>
  );
}

/* ---------- Suggest ---------- */
export function Suggest() {
  const { t } = useLang();
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'err' | 'mailed'>('idle');
  const [topic, setTopic] = useState('');
  const ideas: [string, string][] = [['ఫ్రిజ్ ఎలా చల్లబరుస్తుంది?', 'How does a fridge cool?'], ['UPI పేమెంట్ ఎలా వెళ్తుంది?', 'Where does a UPI payment go?'], ['మెట్రో ఎలా ఆగుతుంది?', 'How does the metro stop?'], ['వర్షం ఎలా వస్తుంది?', 'How does rain form?']];
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (fd.get('_gotcha')) return;
    if (site.formEndpoint.includes('YOUR_FORM_ID')) { // not configured yet: fall back to the visitor's email app
      const body = `Topic: ${fd.get('topic')}\nQuestion: ${fd.get('question') || '-'}\nName: ${fd.get('name') || '-'}`;
      location.href = `mailto:${site.email}?subject=${encodeURIComponent('Topic suggestion: ' + fd.get('topic'))}&body=${encodeURIComponent(body)}`;
      setState('mailed'); // phones without an email app open nothing, so say what happened and offer Instagram too
      return;
    }
    setState('sending');
    try {
      const r = await fetch(site.formEndpoint, { method: 'POST', body: fd, headers: { Accept: 'application/json' } });
      setState(r.ok ? 'done' : 'err');
    } catch { setState('err'); }
  };
  return (
    <section><div className="wrap narrow">
      <div className="formcard">
        <p className="eyebrow">{t('మీ వంతు', 'Your turn')}</p>
        <h1 className="h1s">{t('తర్వాత దేన్ని జూమ్ చేయమంటారు?', 'What should I zoom into next?')}</h1>
        <p className="muted">{t('మీకు ఏ చిన్న విషయం వెనుక ఉన్న సైన్స్ తెలుసుకోవాలని ఉంది? మీ ప్రశ్నే తర్వాతి వీడియో కావచ్చు.', 'Which everyday thing do you want the hidden science of? Your question could be the next video.')}</p>
        {state === 'done' ? <div className="nb-done" role="status"><h3>{t('థాంక్యూ! 🙏', 'Thank you! 🙏')}</h3><p className="muted">{t('మీ టాపిక్ నా లిస్ట్‌లో చేరింది.', 'Your topic is on my list.')}</p></div> : (
          <form onSubmit={submit} className="form">
            <label>{t('టాపిక్', 'Topic')} *<input className="field" name="topic" required maxLength={120} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t('ఉదా: ఫ్రిజ్ ఎలా చల్లబరుస్తుంది?', 'e.g. How does a fridge cool?')} />
              <span className="ideas">{ideas.map(([te, en]) => <button type="button" key={en} onClick={() => setTopic(t(te, en))}>{t(te, en)}</button>)}</span></label>
            <label>{t('మీ ప్రశ్న', 'Your question')} <small>{t('(ఐచ్ఛికం)', '(optional)')}</small><textarea className="field" name="question" rows={3} maxLength={600} /></label>
            <label>{t('మీ పేరు', 'Your name')} <small>{t('(ఐచ్ఛికం)', '(optional)')}</small><input className="field" name="name" maxLength={60} autoComplete="given-name" /></label>
            <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
            <div><button className="btn primary big" disabled={state === 'sending'}>{state === 'sending' ? t('పంపుతోంది…', 'Sending…') : t('పంపండి', 'Send')}</button></div>
            {state === 'mailed' && <p className="nb-note" role="status">{t('మీ ఇమెయిల్ యాప్‌లో మెసేజ్ సిద్ధంగా ఉంది. అక్కడ “పంపు” నొక్కండి. యాప్ తెరుచుకోకపోతే, ', 'Your email app should open with the message ready, so tap send there. If nothing opened, ')}<a href={site.instagram} target="_blank" rel="noopener">{t('Instagramలో DM చేయండి', 'DM me on Instagram')}</a>.</p>}
            {state === 'err' && <p className="err" role="alert">{t('పంపడం కుదరలేదు. మళ్లీ ప్రయత్నించండి లేదా ఇమెయిల్ చేయండి.', 'Could not send. Please try again or email us.')}</p>}
          </form>
        )}
      </div>
    </div></section>
  );
}

/* ---------- About ---------- */
export function About() {
  const { t, l } = useLang();
  const stops: [string, string, string, string][] = [
    ['పరిశోధన', 'Research', 'నిజమైన సంఖ్యలు, సోర్సులు వెతుకుతా.', 'I hunt down the real numbers and sources.'],
    ['స్క్రిప్ట్', 'Script', '50 సెకన్లలో ఒక కథ.', 'One story in about 50 seconds.'],
    ['3D', '3D', 'Blender / UE5లో సీన్, లెన్స్ కట్‌అవే.', 'The scene and the lens cutaway, in Blender / UE5.'],
    ['వాయిస్', 'Voice', 'తెలుగు వాయిస్-ఓవర్, రోమన్ సబ్‌టైటిళ్లు.', 'Telugu voice-over and romanized subtitles.'],
    ['పబ్లిష్', 'Publish', 'Instagram, YouTube, Facebookలో, సోర్సులు ఈ సైట్‌లో.', 'Out on Instagram, YouTube and Facebook, with sources on this site.'],
  ];
  const stills = site.aboutStills as { src: string; caption: L }[];
  return (
    <section><div className="wrap">
      <div className="about-grid">
        <div>
          <p className="eyebrow">{t('మా గురించి', 'About')}</p>
          <h1 className="h1s">{t('భూతద్దం అంటే?', 'What is Bhoothaddam?')}</h1>
          <p className="lead">{t('భూతద్దం అంటే మాగ్నిఫైయింగ్ గ్లాస్. రోజువారీ వస్తువులను దగ్గరగా చూసి, వాటి లోపల దాగిన సైన్స్‌ను బయటపెడతా.', 'Bhoothaddam is Telugu for “magnifying glass”. I zoom into everyday things to show the science hidden inside.')}</p>
          <p className="muted">{t('సైన్స్ తెలుగులో, చూసి అర్థమయ్యేలా. చిన్న చర్య వెనుక ఉన్న భారీ వ్యవస్థను నిజమైన సంఖ్యలు, యూనిట్లు, సోర్సులతో చూపిస్తా. భూతద్దం ఒక్కరు నడిపే స్టూడియో: స్క్రిప్ట్ నుంచి 3D వరకు అన్నీ నేనే.', 'Science in Telugu, made visual: the huge system behind a tiny action, with real numbers, units and sources. Bhoothaddam is a one-person studio, so from script to 3D, it’s all me.')}</p>
          <Follow />
        </div>
        <div className="panel">
          <h3>{t('ప్రతి వీడియోలో', 'In every video')}</h3>
          <ul className="ticks">
            <li>{t('ఒక భూతద్దం కట్‌అవే', 'One lens cutaway')}</li>
            <li>{t('స్క్రీన్ లేబుళ్లలో యూనిట్లతో సంఖ్యలు మాత్రమే', 'On-screen labels show only numbers with units')}</li>
            <li>{t('ప్రతి సంఖ్యకు సోర్స్ (IMD, ISRO, ప్రభుత్వ సైట్లు…)', 'Every number sourced (IMD, ISRO, government sites…)')}</li>
            <li>{t('తెలుగు వాయిస్-ఓవర్, రోమన్ తెలుగు సబ్‌టైటిళ్లు', 'Telugu voice-over with romanized Telugu subtitles')}</li>
            <li>{t('హైదరాబాద్, ఆంధ్ర తీరం వంటి స్థానిక కోణాలు', 'Local angles: Hyderabad, the AP coast, Charminar')}</li>
          </ul>
        </div>
      </div>
      <h2>{t('ఒక వీడియో ఎలా తయారవుతుంది', 'How a video gets made')}</h2>
      <ol className="timeline">
        {stops.map(([te, en, dte, den], i) => (
          <li key={en}><i>{i + 1}</i><div><h3>{t(te, en)}</h3><p className="muted">{t(dte, den)}</p></div></li>
        ))}
      </ol>
      {stills.length > 0 && <div className="collage">{stills.map((x) => <figure className="polaroid" key={x.src}><img loading="lazy" src={x.src} alt="" /><figcaption>{l(x.caption)}</figcaption></figure>)}</div>}
    </div></section>
  );
}

/* ---------- Services ---------- */
function Checker() {
  const { t, l } = useLang();
  const items = useMemo(() => {
    const out: { id: string; title: { te: string; en: string }; ok: boolean }[] = [];
    for (let i = 0; i < 6; i++) { out.push({ ...site.sponsorFormats[i], ok: true }, { ...site.refusals[i], ok: false }); }
    return out;
  }, []);
  const [sel, setSel] = useState<string[]>([]); const [res, setRes] = useState<null | 'ok' | 'bad' | 'none'>(null);
  const run = () => {
    if (!sel.length) { setRes('none'); return; }
    const bad = items.some((i) => !i.ok && sel.includes(i.id));
    setRes(bad ? 'bad' : 'ok'); if (bad) whistle(); else ding();
  };
  return (
    <div className="panel">
      <h3>{t('మీ బ్రీఫ్ మాకు సరిపోతుందా?', 'Does your brief fit?')}</h3>
      <p className="muted">{t('మీ బ్రీఫ్‌లో ఉన్నవి టిక్ చేయండి.', 'Tick what’s in your brief.')}</p>
      <div className="checks">{items.map((i) => (
        <label key={i.id}><input type="checkbox" checked={sel.includes(i.id)} onChange={() => { setRes(null); setSel((s) => s.includes(i.id) ? s.filter((x) => x !== i.id) : [...s, i.id]); }} /> {l(i.title)}</label>
      ))}</div>
      <button className="btn primary" onClick={run} data-nosound>{t('తనిఖీ చేయండి', 'Check')}</button>
      {res && <p className={`result ${res}`} role="status">
        {res === 'ok' && t('✓ సరైన ఫిట్ — మాకు రాయండి.', '✓ Looks like a genuine fit — email us.')}
        {res === 'bad' && t('✗ ఇది మేము చేయం. ఆరు ఫార్మాట్లలో ఒకటి ఎంచుకోండి.', '✗ We don’t do that. Pick one of the six formats instead.')}
        {res === 'none' && t('ముందు ఏదైనా ఎంచుకోండి.', 'Pick at least one item first.')}
      </p>}
    </div>
  );
}

export function Services() {
  const { t, l } = useLang();
  const cta = t('మీ ప్రాజెక్ట్ గురించి మాట్లాడదాం', 'Talk about your project');
  return (
    <section><div className="wrap">
      <p className="eyebrow">{t('బ్రాండ్లు, పాఠశాలల కోసం', 'For brands and schools')}</p>
      <h1 className="h1s">{t('మీ ప్రొడక్ట్‌ను భూతద్దం కింద చూపిద్దాం', 'Put your product under the Bhoothaddam lens')}</h1>
      <p className="muted lead">{t('3D యానిమేషన్ ఎక్స్‌ప్లైనర్లు — నేనే తయారు చేస్తా.', '3D-animated explainers, researched, scripted and animated by me.')}</p>
      <NumStrip />
      <p className="contact-row"><a href={mail}>{site.email}</a><Handles /></p>

      <div id="client" className="panel big-p">
        <h2>{t('1 · క్లయింట్ 3D వీడియోలు', '1 · Client 3D videos')}</h2>
        <p>{t('మీ ప్రొడక్ట్‌కు 30–60 సెకన్ల వర్టికల్ 3D ఎక్స్‌ప్లైనర్. వీడియో మీ ఛానెల్‌లోనే ఉంటుంది — మాది కాదు.', 'A 30–60s vertical 3D explainer for your product. The video lives on your channel, not ours.')}</p>
        <ul className="ticks">
          <li>{t('నిర్మాణానికి ముందు 50% అడ్వాన్స్, డెలివరీపై 50%', '50% advance before the build, 50% on delivery')}</li>
          <li>{t('2 రివిజన్ రౌండ్లు', '2 revision rounds')}</li>
          <li>{t('వారానికి గరిష్టంగా 1 క్లయింట్ వీడియో', 'Maximum 1 client video a week')}</li>
          <li>{t('ఒక్కో వీడియోకు మాత్రమే — రిటైనర్లు, వాల్యూమ్ డీల్స్ లేవు', 'Per video only — no retainers, no volume deals')}</li>
        </ul>
        <p className="muted">{t('ధర:', 'Pricing:')} <a href={mail}>{cta}</a></p>
        <a className="btn primary" href={mail}>{cta}</a>
      </div>

      <div id="sponsor" className="panel big-p">
        <h2>{t('2 · ఛానెల్ స్పాన్సర్‌షిప్‌లు', '2 · Channel sponsorships')}</h2>
        <p>{t('ఆరు ఫార్మాట్లు మాత్రమే. ప్రొడక్ట్ లేదా ప్రమోషన్ వివరణలో భాగమైతేనే వీడియోలో చేరుస్తా.', 'Six formats only. A product or promotion is woven in only when it belongs in the explanation.')}</p>
        <div className="formats">{site.sponsorFormats.map((f, i) => (
          <div className="fmt" key={f.id}><i>{i + 1}</i><b>{l(f.title)}</b><span>{l(f.desc)}</span></div>
        ))}</div>
        <h3>{t('నేను చేయనివి', 'What I don’t do')}</h3>
        <ul className="nos">{site.refusals.map((r) => <li key={r.id}><span className="no" aria-hidden="true">✗</span> {l(r.title)}</li>)}</ul>
        <p className="muted">{t('ధర:', 'Pricing:')} <a href={mail}>{cta}</a></p>
        <a className="btn primary" href={mail}>{cta}</a>
      </div>

      <Checker />
    </div></section>
  );
}

export function NotFound() {
  const { t } = useLang();
  return <section><div className="wrap narrow center-p"><Lens size={64} /><p className="eyebrow">404</p><h1 className="h1s">{t('పేజీ దొరకలేదు', 'Page not found')}</h1><p className="muted">{t('ఈ లింక్ పాతది లేదా తప్పు. వీడియోలు ఇక్కడ ఉన్నాయి.', 'This link is old or mistyped. The videos are this way.')}</p><div className="row center"><Link to="/" className="btn primary">{t('హోమ్‌కు వెళ్లండి', 'Back to home')}</Link><Link to="/videos" className="btn ghost">{t('అన్ని వీడియోలు', 'All videos')}</Link></div></div></section>;
}
