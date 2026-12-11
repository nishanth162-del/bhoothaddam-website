import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useLang, Link, Lens, catLabel, type Video } from './lib';

/** YouTube's hqdefault frame is 480×360. A Short's picture is the 9:16 strip in the middle (202.5 px wide). */
const STRIP = 480 / 202.5;
const ZOOM = 2.2; // how much the glass magnifies
const D = 0.46; // lens diameter as a fraction of the stage width (keep in sync with .lens-ring in styles.css)
export const shortThumb = (v: Video) => v.still || (v.ytId ? `https://i.ytimg.com/vi/${v.ytId}/hqdefault.jpg` : '');

/**
 * The hero: a real frame from the latest Short, with a magnifying glass you can drag over it.
 * Inside the glass the same frame is drawn bigger, so the lens really magnifies the video.
 * Arrow keys move it too. No 3D library, no extra download beyond the one thumbnail.
 */
export default function LensStage({ v }: { v: Video }) {
  const { t, l } = useLang();
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [p, setP] = useState({ x: 0.5, y: 0.4 });
  const [drag, setDrag] = useState(false); const [hint, setHint] = useState(true); const [bad, setBad] = useState(false);
  const img = shortThumb(v);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const f = () => setW(el.getBoundingClientRect().width);
    f();
    if (typeof ResizeObserver === 'undefined') { addEventListener('resize', f); return () => removeEventListener('resize', f); }
    const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect();
  }, []);
  const move = (cx: number, cy: number) => {
    const b = box.current!.getBoundingClientRect(); const c = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
    setP({ x: c((cx - b.left) / b.width, 0.12, 0.88), y: c((cy - b.top) / b.height, 0.08, 0.72) }); setHint(false);
  };
  const key = (e: KeyboardEvent) => {
    const d = 0.04; const m: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    if (m[e.key]) { e.preventDefault(); const b = box.current!.getBoundingClientRect(); move(b.left + (p.x + m[e.key][0]) * b.width, b.top + (p.y + m[e.key][1]) * b.height); }
  };
  // The frame as drawn on the stage: the 9:16 strip fills the stage, so the whole image is STRIP × wider, centred.
  const H = (w * 16) / 9; const iw = w * STRIP; const left = (w - iw) / 2; const dpx = w * D;
  const glass = img && w && !bad ? {
    backgroundImage: `url(${img})`,
    backgroundSize: `${iw * ZOOM}px ${H * ZOOM}px`,
    backgroundPosition: `${dpx / 2 - (p.x * w - left) * ZOOM}px ${dpx / 2 - p.y * H * ZOOM}px`,
  } : undefined;
  return (
    <div className={`stage${drag ? ' dragging' : ''}`} ref={box} onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('.lens-ring,a')) move(e.clientX, e.clientY); }}>
      {img && !bad
        ? <div className="tn short"><img src={img} alt="" decoding="async" onError={() => setBad(true)} /></div>
        : <div className="ph-grad"><Lens size={72} /></div>}
      <div className="shade" />
      <div className={`lens-ring${drag ? ' drag' : ''}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, ...glass }} tabIndex={0} role="application"
        aria-label={t('భూతద్దం: లాగండి లేదా బాణం కీలు వాడండి', 'Magnifying lens: drag it, or use the arrow keys')} onKeyDown={key}
        onPointerDown={(e) => { setDrag(true); e.currentTarget.setPointerCapture?.(e.pointerId); }} onPointerMove={(e) => { if (drag) move(e.clientX, e.clientY); }}
        onPointerUp={() => setDrag(false)} onPointerCancel={() => setDrag(false)} />
      {hint && <p className="hint">{t('లెన్స్‌ను లాగి చూడండి', 'Drag the lens')}</p>}
      <Link to={`/v/${v.slug}`} className="cap">
        <small>{t('తాజా వీడియో', 'Latest')} · {l(catLabel(v.category))}</small>
        <b>{l(v.title)}</b>
        <span>{t('చూడండి →', 'Watch →')}</span>
      </Link>
    </div>
  );
}
