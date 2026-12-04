import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as RPE, type ReactNode } from 'react';
import { site, videos, cats, catLabel, fmt, Link, Lens, useLang, type Video, type L, useStats, type SiteStats } from './lib';
import LensStage from './LensStage';
import { ding, whistle } from './sound';

const mail = `mailto:${site.email}?subject=${encodeURIComponent('Bhoothaddam — project enquiry')}`;
const IG = { href: site.instagram, target: '_blank', rel: 'noopener' } as const;
const FB = { href: site.facebook, target: '_blank', rel: 'noopener' } as const;
const YT = { href: site.youtubeSubscribe, target: '_blank', rel: 'noopener' } as const;

/* ---------- shared bits ---------- */
export function Handles({ compact }: { compact?: boolean }) {
  return (
    <span className={`handles${compact ? ' compact' : ''}`}>
      <a {...IG} aria-label="Instagram">{compact ? 'IG' : 'Instagram'}</a>
      <a href={site.youtube} target="_blank" rel="noopener" aria-label="YouTube">{compact ? 'YT' : 'YouTube'}</a>
      <a {...FB} aria-label="Facebook">{compact ? 'FB' : 'Facebook'}</a>
    </span>
  );
}
function Follow() {
  const { t } = useLang();
  return (
    <div className="row">
      <a className="btn primary" {...IG}>{t('Instagramలో ఫాలో అవ్వండి', 'Follow on Instagram')}</a>
      <a className="btn ghost" {...YT}>{t('లాంగ్-ఫార్మ్ కోసం సబ్‌స్క్రైబ్', 'Subscribe for long-form')}</a>
      <a className="btn ghost" {...FB}>{t('Facebookలో ఫాలో అవ్వండి', 'Follow on Facebook')}</a>
    </div>
  );
}
const fmtPlus = (n: number) => (Math.floor(n / 1e5) / 10).toFixed(1) + 'M+';
const asOf = (lang: string, d: string) => new Date(d).toLocaleDateString(lang === 'te' ? 'te-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
/** "Live" when every number shown came from the platforms this hour, otherwise the date the fallback numbers were taken. */
const Updated = ({ s, lang, t, className }: { s: SiteStats; lang: string; t: (te: string, en: string) => string; className: string }) => {
  const allLive = s.live.instagram && s.live.facebook && s.live.youtube;
  return <p className={className}>{allLive ? <><i className="live-dot" aria-hidden="true" /> {t('లైవ్', 'Live')}</> : <>{t('అప్‌డేట్:', 'Updated:')} {asOf(lang, s.liveAt ?? s.asOf)}</>}</p>;
};
function Stats() {
  const { t, lang } = useLang(); const s = useStats();
  return (
    <div className="stats">
      <div><b>{fmt(s.instagramFollowers)}</b><span>{t('Instagram ఫాలోవర్లు', 'Instagram followers')}</span></div>
      <div><b>{fmt(s.facebookFollowers)}</b><span>{t('Facebook ఫాలోవర్లు', 'Facebook followers')}</span></div>
      <div><b>{fmt(s.youtubeSubscribers)}</b><span>{t('YouTube సబ్‌స్క్రైబర్లు', 'YouTube subscribers')}</span></div>
      <div><b>{fmtPlus(s.totalViews)}</b><span>{t('మొత్తం వ్యూస్', 'Total views')}</span></div>
      <Updated s={s} lang={lang} t={t} className="asof" />
    </div>
  );
}
/** Giant numbers as typography. Overall total only — never per-video view counts. */
function NumStrip() {
  const { t, lang } = useLang(); const s = useStats();
  return (
    <div className="numstrip">
      <div className="ns1"><b>{fmtPlus(s.totalViews)}</b><span>{t('మొత్తం వ్యూస్ — Instagram + YouTube, అక్టోబర్ 2026 నుంచి', 'total views · Instagram + YouTube since Oct 2026')}</span></div>
      <div><b>{fmt(s.instagramFollowers)}</b><span>Instagram</span></div>
      <div><b>{fmt(s.facebookFollowers)}</b><span>Facebook</span></div>
      <div><b>{fmt(s.youtubeSubscribers)}</b><span>YouTube</span></div>
      <Updated s={s} lang={lang} t={t} className="asof hand" />
    </div>
  );
}
// The <section> stays unclipped (the observer watches it); the inner .reveal does the zoom-in.
function Section({ title, sub, children, id }: { title: string; sub?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id}><div className="wrap reveal">
      <h2 className="sec-h">{title}</h2>{sub && <p className="muted lead">{sub}</p>}{children}
    </div></section>
  );
}

export function VideoCard({ v }: { v: Video }) {
  const { l, t } = useLang(); const long = v.format === 'long';
  const img = v.still || (v.ytId ? `https://i.ytimg.com/vi/${v.ytId}/hqdefault.jpg` : '');
  const mv = (e: RPE<HTMLDivElement>) => { // mini-lens: the card zooms into its own inside view
    const el = e.currentTarget; const b = el.getBoundingClientRect(); const x = e.clientX - b.left, y = e.clientY - b.top;
    el.style.setProperty('--lx', x + 'px'); el.style.setProperty('--ly', y + 'px');
    el.style.setProperty('--bx', (x / b.width) * 100 + '%'); el.style.setProperty('--by', (y / b.height) * 100 + '%');
  };
  return (
    <Link to={`/v/${v.slug}`} className={`card lensy${long ? ' wide' : ''}`}>
      <div className={`thumb ${long ? 'w169' : 'w916'}`} onPointerMove={mv} onPointerDown={mv}>
        {img ? <img loading="lazy" decoding="async" src={img} alt="" /> : <div className="thumb-ph"><Lens size={46} /></div>}
        <span className={`mini${img ? '' : ' inside'}`} style={img ? { backgroundImage: `url(${img})` } : undefined} aria-hidden="true" />
        <span className="badge">{long ? t('లాంగ్', 'Long') : t('షార్ట్', 'Short')}</span>
        {v.status === 'coming' && <span className="badge soon">{t('త్వరలో', 'Soon')}</span>}
      </div>
      <div className="card-b">
        <small>{l(catLabel(v.category))}</small>
        <h3>{l(v.title)}</h3>
      </div>
    </Link>
  );
}

/* Instagram embed: the official embed.js renders the post in place. Loaded lazily, only
   on pages that use it — the rest of the site never downloads it. If IG's script fails,
   the blockquote falls back to a plain "View this post on Instagram" link. */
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
            <img loading="lazy" decoding="async" src={v.still || `https://i.ytimg.com/vi/${v.ytId}/hqdefault.jpg`} alt="" /><span className="play">▶</span></button>}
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
export function Home() {
  const { t, l } = useLang();
  const pub = videos.filter((v) => v.status === 'published');
  const latest = pub[0];
  const longForm = videos.find((v) => v.format === 'long' && v.slug !== latest?.slug); // never repeat the 'Fresh off the render' video
  const featured = pub.filter((v) => v.featured).slice(0, 6);
  const hi = site.highlights as { value: string; label: L; note?: L }[];
  return (
    <>
      <section className="hero"><div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="kicker hand"><Lens size={22} /> {t('తెలుగులో 3D సైన్స్, ఒక్కో జూమ్‌తో', 'Telugu 3D science, one zoom at a time')}</p>
          <h1>{t('చిన్న పని. పెద్ద సిస్టమ్.', 'Tiny action. Huge system.')}</h1>
          <p className="lead">{t('ఒక ఫోన్ ట్యాప్, ఒక సిప్, ఒక క్లిక్ — భూతద్దం పెట్టి చూశా, వెనుక ఎంత పెద్ద మెషినరీ ఉందో! లెన్స్‌ను లాగి మీరే చూడండి.', 'I zoomed into a phone tap, a sip, a click — and found the machinery hiding behind it. Drag the lens and see for yourself.')}</p>
          <Follow />
          <div className="row"><Link to="/services" className="btn text">{t('బ్రాండ్ల కోసం: మాతో పని చేయండి →', 'For brands: work with me →')}</Link></div>
          <Stats />
        </div>
        <LensStage />
      </div></section>

      <section><div className="wrap reveal"><div className="bignums">
        {hi.map((h, i) => (
          <div className={`bn b${i + 1}`} key={i}><b>{h.value}</b><span>{l(h.label)}</span>{h.note && <em className="hand">{l(h.note)}</em>}</div>
        ))}
      </div></div></section>

      {latest && (
        <Section title={t('ఇప్పుడే వచ్చింది', 'Fresh off the render')}>
          <div className="split">
            <Embed v={latest} />
            <div>
              <small className="tag">{l(catLabel(latest.category))}</small>
              <h3 className="big">{l(latest.title)}</h3>
              <p className="muted">{l(latest.summary)}</p>
              <div className="row"><Link to={`/v/${latest.slug}`} className="btn primary">{t('సంఖ్యలు, సోర్సులు చూడండి', 'See the numbers & sources')}</Link></div>
            </div>
          </div>
        </Section>
      )}

      <Section title={t('నేను ఎలా వివరిస్తా', 'How I explain things')} sub={t('ప్రతి వీడియోకు ఒకటే ఫార్ములా.', 'Every video runs on one formula.')}>
        <ol className="steps">
          <li className="lensy"><i>1</i><b>{t('రోజువారీ పని', 'An everyday thing')}</b><span>{t('మీరు ఆలోచించకుండా చేసే చిన్న పని.', 'Something you do without thinking.')}</span></li>
          <li className="lensy"><i>2</i><b>{t('భూతద్దం', 'The lens')}</b><span>{t('కెమెరా గ్లాస్ లోపలికి జూమ్ అవుతుంది.', 'The camera dives through the glass.')}</span></li>
          <li className="lensy"><i>3</i><b>{t('దాగిన సిస్టమ్', 'The hidden system')}</b><span>{t('నిజమైన సంఖ్యలు, యూనిట్లు, సోర్సులు. ఫుల్ స్టాప్.', 'Real numbers, units, sources. No fluff.')}</span></li>
        </ol>
      </Section>

      {longForm && <Section title={t('పెద్ద కథ', 'The long one')}>
        <div className="longcard lensy">
          <div>
            <small className="tag">{t('తర్వాతి లాంగ్-ఫార్మ్ · త్వరలో', 'Next long-form · coming soon')}</small>
            <h3 className="big">{l(longForm.title)}</h3>
            <p className="muted">{l(longForm.summary)}</p>
            <ul className="journey"><li>{t('లారీలు', 'Lorries')}</li><li>{t('పాత్రలు', 'Vessels')}</li><li>{t('హాల్', 'Hall')}</li><li>{t('సేవ', 'Seva')}</li></ul>
            <div className="row"><a className="btn primary" {...YT}>{t('YouTubeలో సబ్‌స్క్రైబ్', 'Subscribe on YouTube')}</a><Link to={`/v/${longForm.slug}`} className="btn ghost">{t('మరింత', 'More')}</Link></div>
          </div>
        </div>
      </Section>}

      <Section title={t('మీ ప్రొడక్ట్ ఉందా? భూతద్దం పెడదాం.', 'Got a product? Let me zoom into it.')} sub={t('బ్రాండ్లు, పాఠశాలల కోసం — మీ ప్రాజెక్ట్ గురించి మాట్లాడదాం.', 'For brands and schools — let’s talk about your project.')}>
        <div className="two">
          <Link to="/services#client" className="panel lensy"><h3>{t('క్లయింట్ 3D వీడియోలు', 'Client 3D videos')}</h3><p className="muted">{t('30–60 సెకన్ల వర్టికల్ ప్రొడక్ట్ ఎక్స్‌ప్లైనర్లు — మీ ఛానెల్ కోసం.', '30–60s vertical product explainers, made for your channel.')}</p><span className="more">{t('వివరాలు →', 'Details →')}</span></Link>
          <Link to="/services#sponsor" className="panel lensy"><h3>{t('ఛానెల్ స్పాన్సర్‌షిప్‌లు', 'Channel sponsorships')}</h3><p className="muted">{t('ఆరు ఫార్మాట్లు మాత్రమే — కథకు సరిపోతేనే.', 'Six formats only — and only when it belongs in the story.')}</p><span className="more">{t('వివరాలు →', 'Details →')}</span></Link>
        </div>
      </Section>

      <Section title={t('నా డెస్క్ మీద ఉన్నవి', 'Pinned to my desk')}>
        <div className="collage">{featured.map((v) => <VideoCard key={v.id} v={v} />)}</div>
        <div className="row center"><Link to="/videos" className="btn ghost">{t('అన్ని వీడియోలు', 'All videos')}</Link></div>
      </Section>

      <Section title={t('తర్వాత దేన్ని జూమ్ చేయమంటారు?', 'What should I zoom into next?')} sub={t('మీ ప్రశ్న చెప్పండి — తర్వాతి వీడియో అదే కావచ్చు.', 'Send your question — it could be the next video.')}>
        <Link to="/suggest" className="btn primary">{t('టాపిక్ సూచించండి', 'Suggest a topic')}</Link>
      </Section>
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
  const Chip = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="chip" aria-pressed={on} onClick={set}>{children}</button>;
  return (
    <section><div className="wrap">
      <p className="hand eyebrow">{t('నా ఆర్కైవ్ — ఇప్పటివరకు తీసినవన్నీ', 'my archive — everything so far')}</p>
      <h1 className="h1s">{t('అన్ని వీడియోలు', 'All videos')}</h1>
      <NumStrip />
      <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('వెతకండి…', 'Search videos…')} aria-label={t('వెతకండి', 'Search')} />
      <div className="chips">
        <Chip on={f === 'all'} set={() => setF('all')}>{t('అన్ని ఫార్మాట్లు', 'All formats')}</Chip>
        <Chip on={f === 'short'} set={() => setF('short')}>{t('షార్ట్స్', 'Shorts')}</Chip>
        <Chip on={f === 'long'} set={() => setF('long')}>{t('లాంగ్-ఫార్మ్', 'Long-form')}</Chip>
      </div>
      <div className="chips">
        <Chip on={cat === 'all'} set={() => setCat('all')}>{t('అన్నీ', 'All')}</Chip>
        {cats.map((c) => <Chip key={c.id} on={cat === c.id} set={() => setCat(c.id)}>{l(c.label)}</Chip>)}
      </div>
      {list.length ? <div className="collage lib">{list.map((v) => <VideoCard key={v.id} v={v} />)}</div> : <p className="muted">{t('ఏమీ దొరకలేదు.', 'Nothing found.')}</p>}
    </div></section>
  );
}

/* ---------- Video page ---------- */
export function VideoPage({ slug }: { slug: string }) {
  const { t, l, lang } = useLang();
  const v = videos.find((x) => x.slug === slug);
  if (!v) return <NotFound />;
  const other = lang === 'te' ? 'en' : 'te';
  const notes = [t('నిజమైన సంఖ్య!', 'a real number!'), t('సోర్స్ కింద ↓', 'source below ↓'), t('యూనిట్లు ముఖ్యం', 'units matter'), t('జూమ్ చేయండి →', 'zoom in →')];
  const related = videos.filter((x) => x.id !== v.id && x.status === 'published').sort((a, b) => Number(b.category === v.category) - Number(a.category === v.category)).slice(0, 3);
  return (
    <section><div className="wrap">
      <p className="crumb"><Link to="/videos">← {t('వీడియోలు', 'Videos')}</Link></p>
      <div className="split vhead">
        <div className="lensframe"><Embed v={v} /></div>
        <div>
          <small className="tag">{l(catLabel(v.category))} · {v.format === 'long' ? t('లాంగ్-ఫార్మ్', 'Long-form') : t('షార్ట్', 'Short')}</small>
          <h1 className="h1s">{l(v.title)}</h1>
          <p className="muted alt">{v.title[other]}</p>
          <p>{l(v.summary)}</p><p className="muted">{v.summary[other]}</p>
          {v.note && <p className="muted small">{l(v.note)}</p>}
          <Share v={v} />
        </div>
      </div>

      <h2>{t('ఈ వీడియోలోని సంఖ్యలు', 'Numbers in this video')}</h2>
      {v.facts.length
        ? <div className="facts">{v.facts.map((f, i) => <div className="fact lensy" key={i}><em className="hand ann">{notes[i % 4]}</em><b>{f.value}<i>{f.unit}</i></b><span>{l(f.label)}</span></div>)}</div>
        : <p className="muted">{t('సంఖ్యలు, సోర్సులు త్వరలో జోడిస్తాం.', 'Numbers and sources will be added soon.')}</p>}

      <h2>{t('సోర్సులు', 'Sources')}</h2>
      {v.sources.length
        ? <ul className="sources">{v.sources.map((s, i) => <li key={i}>{s.url ? <a href={s.url} target="_blank" rel="noopener">{s.name}</a> : s.name}</li>)}</ul>
        : <p className="muted">—</p>}

      <h2>{t('ఇవి కూడా చూడండి', 'Related videos')}</h2>
      <div className="collage rel">{related.map((r) => <VideoCard key={r.id} v={r} />)}</div>
      <div className="panel center-p"><h3>{t('ప్రతి వారం కొత్త వీడియోలు', 'New videos every week')}</h3><Follow /></div>
    </div></section>
  );
}

/* ---------- Suggest ---------- */
export function Suggest() {
  const { t } = useLang();
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'err'>('idle');
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (fd.get('_gotcha')) return;
    if (site.formEndpoint.includes('YOUR_FORM_ID')) { // not configured yet: fall back to the visitor's email app
      const body = `Topic: ${fd.get('topic')}\nQuestion: ${fd.get('question') || '-'}\nName: ${fd.get('name') || '-'}`;
      location.href = `mailto:${site.email}?subject=${encodeURIComponent('Topic suggestion: ' + fd.get('topic'))}&body=${encodeURIComponent(body)}`;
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
      <div className="notebook">
        <p className="hand eyebrow">{t('నోట్‌బుక్ పేజీ — మీ వంతు', 'notebook page — your turn')}</p>
        <h1 className="h1s">{t('తర్వాత దేన్ని జూమ్ చేయమంటారు?', 'What should I zoom into next?')}</h1>
        <p className="hand nb-lead">{t('మీకు ఏ చిన్న విషయం వెనుక ఉన్న సైన్స్ తెలుసుకోవాలని ఉంది?', 'which everyday thing do you want the hidden science of?')}</p>
        {state === 'done' ? <div className="nb-done"><h3 className="hand">{t('థాంక్యూ! 🙏', 'thank you! 🙏')}</h3><p>{t('మీ టాపిక్ నా లిస్ట్‌లో చేరింది.', 'your topic is on my list.')}</p></div> : (
          <form onSubmit={submit} className="form nb-form">
            <label><span className="hand">{t('టాపిక్', 'topic')} *</span><input className="nb-field" name="topic" required maxLength={120} placeholder={t('ఉదా: ఫ్రిజ్ ఎలా చల్లబరుస్తుంది?', 'e.g. how does a fridge cool?')} /></label>
            <label><span className="hand">{t('మీ ప్రశ్న', 'your question')}</span><textarea className="nb-field" name="question" rows={3} maxLength={600} /></label>
            <label><span className="hand">{t('మీ పేరు (ఐచ్ఛికం)', 'your name (optional)')}</span><input className="nb-field" name="name" maxLength={60} /></label>
            <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
            <button className="lens-btn" disabled={state === 'sending'} aria-label={t('పంపండి', 'Send')}><span className="hand">{state === 'sending' ? '…' : t('పంపు', 'send')}</span></button>
            {state === 'err' && <p className="err">{t('పంపడం కుదరలేదు. మళ్లీ ప్రయత్నించండి లేదా ఇమెయిల్ చేయండి.', 'Could not send. Please try again or email us.')}</p>}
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
    ['వాయిస్', 'Voice', 'తెలుగు వాయిస్-ఓవర్ + రోమన్ సబ్‌టైటిళ్లు.', 'Telugu voice-over + romanized subtitles.'],
  ];
  const stills = site.aboutStills as { src: string; caption: L }[];
  return (
    <section><div className="wrap">
      <p className="hand eyebrow">{t('నా గురించి', 'about me')}</p>
      <h1 className="h1s">{t('భూతద్దం అంటే?', 'What is Bhoothaddam?')}</h1>
      <p className="lead">{t('భూతద్దం అంటే మాగ్నిఫైయింగ్ గ్లాస్. రోజువారీ వస్తువులను దగ్గరగా చూసి, వాటి లోపల దాగిన సైన్స్‌ను బయటపెడతా.', 'Bhoothaddam is Telugu for “magnifying glass”. I zoom into everyday things to show the science hidden inside.')}</p>
      <p className="muted lead">{t('సైన్స్ తెలుగులో, చూసి అర్థమయ్యేలా. చిన్న చర్య వెనుక ఉన్న భారీ వ్యవస్థను నిజమైన సంఖ్యలు, యూనిట్లు, సోర్సులతో చూపిస్తా.', 'Science in Telugu, made visual. The huge system behind a tiny action, with real numbers, units and sources.')}</p>
      <h2>{t('ఒక వీడియో ఎలా పుడుతుంది', 'How a video gets made')}</h2>
      <div className="trail">
        <svg className="trail-path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M20 4 C 80 14, 80 24, 24 34 S 20 52, 76 62 S 80 80, 30 90 L 30 98" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeDasharray="5 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
        {stops.map(([te, en, dte, den], i) => (
          <div className={`stop s${i + 1}`} key={en}><i className="hand">{i + 1}</i><h3 className="hand">{t(te, en)}</h3><p className="muted">{t(dte, den)}</p></div>
        ))}
        <div className="stop s5"><Lens size={54} /><p className="hand">{t('ఎండింగ్: “భూతద్దం ఫాలో అవ్వండి”', 'ending: “follow Bhoothaddam”')}</p></div>
      </div>
      {stills.length > 0 && <div className="collage rel">{stills.map((x) => <figure className="polaroid" key={x.src}><img loading="lazy" src={x.src} alt="" /><figcaption className="hand">{l(x.caption)}</figcaption></figure>)}</div>}
      <h2>{t('మా శైలి', 'Our signature')}</h2>
      <ul className="ticks">
        <li>{t('ప్రతి వీడియోలో ఒక భూతద్దం కట్‌అవే', 'One lens cutaway in every video')}</li>
        <li>{t('స్క్రీన్ లేబుళ్లలో యూనిట్లతో సంఖ్యలు మాత్రమే', 'On-screen labels show only numbers with units')}</li>
        <li>{t('ప్రతి సంఖ్యకు సోర్స్ (IMD, ISRO, ప్రభుత్వ సైట్లు…)', 'Every number sourced (IMD, ISRO, government sites…)')}</li>
        <li>{t('తెలుగు వాయిస్-ఓవర్, రోమన్ తెలుగు సబ్‌టైటిళ్లు', 'Telugu voice-over with romanized Telugu subtitles')}</li>
        <li>{t('హైదరాబాద్, ఆంధ్ర తీరం వంటి స్థానిక కోణాలు', 'Local angles: Hyderabad, the AP coast, Charminar')}</li>
      </ul>
      <p className="muted">{t('భూతద్దం ఒక్కరు నడిపే స్టూడియో — స్క్రిప్ట్ నుంచి 3D వరకు అన్నీ నేనే.', 'Bhoothaddam is a one-person studio — script to 3D, it’s all me.')}</p>
      <Follow />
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
  const cta = t('మీ ప్రాజెక్ట్ గురించి మాట్లాడటానికి మమ్మల్ని సంప్రదించండి', 'Contact us to discuss your project');
  return (
    <section><div className="wrap">
      <p className="hand eyebrow">{t('బ్రాండ్లు, పాఠశాలల కోసం', 'for brands and schools')}</p>
      <h1 className="h1s">{t('మీ ప్రొడక్ట్‌ను భూతద్దం కింద చూపిద్దాం', 'Put your product under the Bhoothaddam lens')}</h1>
      <p className="muted lead">{t('3D యానిమేషన్ ఎక్స్‌ప్లైనర్లు — నేనే తయారు చేస్తా.', '3D-animated explainers, made by me.')}</p>
      <NumStrip />
      <p className="handles-row"><Handles /> · <a href={mail}>{site.email}</a></p>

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
          <div className="fmt polaroid lensy" key={f.id}><i className="hand">{i + 1}</i><b>{l(f.title)}</b><span>{l(f.desc)}</span></div>
        ))}</div>
        <h3>{t('నేను చేయనివి', 'What I don’t do')}</h3>
        <ul className="nos">{site.refusals.map((r) => <li key={r.id}><span className="hand no" aria-hidden="true">✗</span> {l(r.title)}</li>)}</ul>
        <p className="muted">{t('ధర:', 'Pricing:')} <a href={mail}>{cta}</a></p>
        <a className="btn primary" href={mail}>{cta}</a>
      </div>

      <Checker />
    </div></section>
  );
}

export function NotFound() {
  const { t } = useLang();
  return <section><div className="wrap narrow center-p"><Lens size={64} /><h1 className="h1s">{t('పేజీ దొరకలేదు', 'Page not found')}</h1><Link to="/" className="btn primary">{t('హోమ్‌కు వెళ్లండి', 'Back to home')}</Link></div></section>;
}
