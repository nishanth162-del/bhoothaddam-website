import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useLang } from './lib';
import { lock } from './sound';

const Inside3D = lazy(() => import('./hero3d'));
const R = 0.22; // lens radius as a fraction of the (square) stage
const OBJ = [
  { id: 'phone', x: 0.25, y: 0.36, te: 'ఇదే చిప్ — ఒక్క ట్యాప్ వెనుక!', en: "that's the chip behind one tap!" },
  { id: 'tap', x: 0.74, y: 0.3, te: 'ట్యాప్ కింద పైపుల వలయం', en: 'pipes under the tap' },
  { id: 'pot', x: 0.5, y: 0.76, te: 'ఒక భోజనం వెనుక పాత్రలు', en: 'the vessels behind one meal' },
];

// A lens you drag. Outside = the everyday thing (hand-drawn). Inside the glass = the hidden system.
// Swap the line art for real video stills when you have them (see README).
export default function LensStage() {
  const { t } = useLang();
  const box = useRef<HTMLDivElement>(null);
  const [p, setP] = useState({ x: 0.5, y: 0.58 });
  const [drag, setDrag] = useState(false); const [hint, setHint] = useState(true); const [hit, setHit] = useState('');
  const last = useRef('');
  // The 3D "inside view" is a ~120 KB (gzip) download. Load it once the page has settled, not during first paint,
  // and skip it on Data Saver / 2G, where the hand-drawn inside view alone is plenty.
  const [want3d, setWant3d] = useState(false);
  useEffect(() => {
    const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (c?.saveData || /(^|-)2g$/.test(c?.effectiveType || '')) return;
    const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) { const id = w.requestIdleCallback(() => setWant3d(true), { timeout: 2500 }); return () => w.cancelIdleCallback?.(id); }
    const id = setTimeout(() => setWant3d(true), 1200); return () => clearTimeout(id);
  }, []);
  const move = (cx: number, cy: number) => {
    const b = box.current!.getBoundingClientRect(); const c = (v: number) => Math.min(0.95, Math.max(0.05, v));
    setP({ x: c((cx - b.left) / b.width), y: c((cy - b.top) / b.height) }); setHint(false); setHit(''); last.current = '';
  };
  useEffect(() => { // when the lens settles on a detail: soft "lock" pop + handwritten callout
    const id = setTimeout(() => { const o = OBJ.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.13)?.id || ''; if (o !== last.current) { last.current = o; setHit(o); if (o) lock(); } }, 320);
    return () => clearTimeout(id);
  }, [p]);
  const key = (e: KeyboardEvent) => {
    const d = 0.04; const m: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    if (m[e.key]) { e.preventDefault(); const b = box.current!.getBoundingClientRect(); move(b.left + (p.x + m[e.key][0]) * b.width, b.top + (p.y + m[e.key][1]) * b.height); }
  };
  const o = OBJ.find((q) => q.id === hit);
  return (
    <div className={`stage${drag ? ' dragging' : ''}`} ref={box} onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('.lens-ring')) move(e.clientX, e.clientY); }}>
      <svg className="layer outside" viewBox="0 0 100 100" aria-hidden="true">
        <defs><filter id="wob"><feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="2" seed="3" /><feDisplacementMap in="SourceGraphic" scale="1" /></filter></defs>
        <g filter="url(#wob)" fill="none" stroke="currentColor" strokeWidth=".8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="15" y="20" width="20" height="32" rx="3" /><path d="M22 23h6" /><circle cx="25" cy="36" r="4" stroke="#fbbf24" /><circle cx="25" cy="36" r="7" stroke="#fbbf24" strokeDasharray="1 1.6" />
          <path d="M64 24h14q5 0 5 5v4M69 24v-5m-5 0h10" /><path d="M83 37q-2 3 0 4.6 2-1.6 0-4.6z" stroke="#a78bfa" />
          <path d="M38 70h24v14q0 5-5 5H43q-5 0-5-5zM36 70h28M36 73h-2m30 0h2" /><path d="M44 66q-2-4 0-7m6 7q-2-4 0-7m6 7q-2-4 0-7" stroke="#a78bfa" />
        </g>
        <g className="hand" fill="#fbbf24" fontSize="4.6"><text x="12" y="62">{t('ఒక ఫోన్ ట్యాప్', 'a phone tap')}</text><text x="62" y="49">{t('ఒక నీటి ట్యాప్', 'a water tap')}</text><text x="40" y="97">{t('ఒక భోజనం', 'one plate of food')}</text></g>
      </svg>
      <div className="layer inside" style={{ clipPath: `circle(${R * 100}% at ${p.x * 100}% ${p.y * 100}%)` }} aria-hidden="true">
        {want3d && <Suspense fallback={null}><Inside3D /></Suspense>}
        <svg className="layer" viewBox="0 0 100 100"><g fill="none" strokeWidth=".7" strokeLinecap="round" strokeLinejoin="round">
          <g stroke="#34d399"><rect x="17" y="28" width="16" height="16" rx="1.5" /><path d="M20 32h10M20 36h10M20 40h10M22 30v12M26 30v12M30 30v12M17 31h-3M17 36h-3M17 41h-3M33 31h3M33 36h3M33 41h3" /></g>
          <path className="flow" stroke="#a78bfa" d="M60 22H78V36H66V48H86" /><g stroke="#34d399"><circle cx="78" cy="22" r="1.6" /><circle cx="78" cy="36" r="1.6" /><circle cx="66" cy="48" r="1.6" /></g>
          <g stroke="#fbbf24"><circle cx="42" cy="72" r="3" /><circle cx="50" cy="72" r="3" /><circle cx="58" cy="72" r="3" /><circle cx="46" cy="79" r="3" /><circle cx="54" cy="79" r="3" /><path d="M36 84h28" /></g>
        </g></svg>
      </div>
      <div className={`lens-ring${drag ? ' drag' : ''}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${R * 200}%` }} tabIndex={0} role="application"
        aria-label={t('భూతద్దం — లాగండి లేదా బాణం కీలు వాడండి', 'Magnifying lens — drag it, or use the arrow keys')} onKeyDown={key}
        onPointerDown={(e) => { setDrag(true); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (drag) move(e.clientX, e.clientY); }}
        onPointerUp={() => setDrag(false)} onPointerCancel={() => setDrag(false)}>
        <svg viewBox="0 0 100 100" overflow="visible"><circle cx="50" cy="50" r="47" fill="none" stroke="#fbbf24" strokeWidth="4" /><path d="M84 84L118 118" stroke="#fbbf24" strokeWidth="7" strokeLinecap="round" /></svg>
      </div>
      {hint && <p className="hand hint">{t('లెన్స్‌ను లాగండి ↘', 'drag the lens ↘')}</p>}
      {o && <p className="hand callout" style={{ left: `${Math.min(o.x * 100, 58)}%`, top: `${Math.max(o.y * 100 - 26, 2)}%` }}>{t(o.te, o.en)}</p>}
    </div>
  );
}
