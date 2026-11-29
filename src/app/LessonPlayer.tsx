import { useEffect, useRef, useState } from 'react';
import { Link, Lens, useLang } from '../lib';
import { useAuth } from '../core/auth';
import { useLessonAccess, lp } from '../core/courses';
import { getLessonStream, attachStream, applyWatermark, type StreamResult } from '../core/stream';

// The player never receives a file URL. It asks getLessonStream(); the server (later) decides.
export default function LessonPlayer({ lessonId }: { lessonId: string }) {
  const { t, lang } = useLang(); const { user } = useAuth();
  const { found, access } = useLessonAccess(lessonId);
  const [res, setRes] = useState<StreamResult | null>(null);
  const video = useRef<HTMLVideoElement>(null); const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let off = false; setRes(null);
    if (access === 'needs_signin') { setRes({ status: 'needs_signin' }); return; }
    if (access === 'needs_enroll') { setRes({ status: 'locked' }); return; } // UI hint only; the server re-checks every request
    getLessonStream(lessonId).then((r) => { if (!off) setRes(r); }).catch(() => { if (!off) setRes({ status: 'error' }); });
    return () => { off = true; };
  }, [lessonId, access]);

  useEffect(() => {
    if (res?.status !== 'ready' || res.kind !== 'hls' || !video.current) return;
    let stop = () => {}; let off = false;
    attachStream(video.current, res.url).then((s) => { if (off) s(); else stop = s; }).catch(() => setRes({ status: 'error' }));
    return () => { off = true; stop(); };
  }, [res]);
  useEffect(() => { if (box.current) applyWatermark(box.current, user); }, [user, res]);

  if (!found) return null;
  const slug = found.course.slug;
  if (res?.status === 'ready' && res.kind === 'embed') {
    return (
      <div className="player embed" ref={box}>
        <iframe src={res.url} title={lp(lang, found.lesson.title)} loading="lazy" allow="accelerometer; gyroscope; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="origin" />
      </div>
    );
  }
  if (res?.status === 'ready') {
    return (
      <div className="player" ref={box}>
        <video ref={video} controls playsInline controlsList="nodownload noremoteplayback" disablePictureInPicture onContextMenu={(e) => e.preventDefault()} />
      </div>
    );
  }
  let msg: string, cta: JSX.Element | null = null;
  if (!res) msg = t('లోడ్ అవుతోంది…', 'Loading…');
  else if (access === 'needs_signin' || res.status === 'needs_signin') {
    msg = t('ఈ లెసన్ చూడటానికి సైన్ ఇన్ చేయండి.', 'Sign in to watch this lesson.');
    cta = <Link to={`/login?next=/lesson/${lessonId}`} className="btn primary">{t('సైన్ ఇన్', 'Sign in')}</Link>;
  } else if (access === 'needs_enroll') {
    msg = t('ఈ లెసన్ కోర్సులో చేరిన వారికి.', 'This lesson is for enrolled students.');
    cta = <Link to={`/checkout/${slug}`} className="btn primary">{t('వెయిట్‌లిస్ట్‌లో చేరండి', 'Join the waitlist')}</Link>;
  } else if (access === 'free_preview') msg = t('ఫ్రీ ప్రివ్యూ — వీడియో ఇంకా రికార్డ్ కాలేదు. ఇక్కడే కనిపిస్తుంది.', 'Free preview — not recorded yet. It will appear right here.');
  else if (res.status === 'coming') msg = t('ఈ లెసన్ వీడియో త్వరలో వస్తుంది.', 'This lesson’s video is coming soon.');
  else msg = res.status === 'error' ? t('వీడియో లోడ్ కాలేదు. మళ్లీ ప్రయత్నించండి.', 'The video could not load. Please try again.') : t('వీడియో ఇంకా అందుబాటులో లేదు.', 'This video is not available yet.');
  return (
    <div className="player locked" ref={box}>
      <Lens size={56} /><p>{msg}</p>{cta}
      <small className="muted">{t('(ప్లేస్‌హోల్డర్ — నిజమైన లెసన్ వీడియో ఇంకా లేదు)', '(placeholder — no real lesson video exists yet)')}</small>
    </div>
  );
}
