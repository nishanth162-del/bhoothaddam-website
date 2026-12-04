import React, { useEffect, useRef, useState } from 'react';
import { Link, Lens, useLang } from '../lib';
import { useAuth, type User } from '../core/auth';
import { useLessonAccess, lp } from '../core/courses';
import { getLessonStream, attachStream, type StreamResult } from '../core/stream';
import { useProgress, saveProgress } from '../core/progress';

/**
 * Faint moving label with the viewer's email over the video. It can't stop screen recording (nothing can),
 * but a leaked recording shows whose account it came from. Moves to a new spot every 12 s.
 */
function Watermark({ user }: { user: User | null }) {
  const [pos, setPos] = useState({ x: 8, y: 10 });
  useEffect(() => {
    const id = setInterval(() => setPos({ x: 4 + Math.random() * 60, y: 6 + Math.random() * 78 }), 6000); // moves often: hard to crop out
    return () => clearInterval(id);
  }, []);
  if (!user) return null;
  const stamp = `${user.email} · ${user.id.slice(0, 8)}`;
  return (<>
    <div className="wm" aria-hidden="true" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>{stamp}</div>
    <div className="wm-tile" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <span key={i}>{stamp}</span>)}</div>
  </>);
}

/**
 * Deterrents against screenshots / screen recording. A web page CANNOT truly block them (only DRM can, and only on some
 * devices). What this does: pause + cover the video whenever the page loses focus or is hidden (switching to a
 * recorder or the Snipping Tool usually does that), and on the Print Screen key; plus the moving watermark above.
 */
function useShield(video: React.RefObject<HTMLVideoElement>, active: boolean) {
  const [shield, setShield] = useState(false);
  useEffect(() => {
    if (!active) return;
    const cover = () => { setShield(true); video.current?.pause(); };
    const onVis = () => { if (document.hidden) cover(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || (e.shiftKey && (e.metaKey || e.ctrlKey) && /^[sS345]$/.test(e.key))) { cover(); try { void navigator.clipboard?.writeText(''); } catch { /* ignore */ } }
    };
    addEventListener('blur', cover); document.addEventListener('visibilitychange', onVis);
    addEventListener('keydown', onKey); addEventListener('keyup', onKey);
    return () => { removeEventListener('blur', cover); document.removeEventListener('visibilitychange', onVis); removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); };
  }, [active, video]);
  return { shield, resume: () => { setShield(false); void video.current?.play(); } };
}

// The player never receives a file URL. It asks getLessonStream(); the server decides.
export default function LessonPlayer({ lessonId }: { lessonId: string }) {
  const { t, lang } = useLang(); const { user } = useAuth();
  const { found, access } = useLessonAccess(lessonId);
  const [res, setRes] = useState<StreamResult | null>(null);
  const video = useRef<HTMLVideoElement>(null); const box = useRef<HTMLDivElement>(null);
  const progress = useProgress(found?.course.id ?? 'c1');
  const savedPos = useRef(0); savedPos.current = progress?.lessons[lessonId]?.position ?? 0;
  const isDone = !!progress?.lessons[lessonId]?.completed;
  const { shield, resume } = useShield(video, res?.status === 'ready' && res.kind === 'hls');

  useEffect(() => {
    let off = false; setRes(null);
    if (access === 'needs_signin') { setRes({ status: 'needs_signin' }); return; }
    if (access === 'needs_enroll' && !user?.admin) { setRes({ status: 'locked' }); return; } // UI hint only (admins may preview); the server re-checks every request
    getLessonStream(lessonId).then((r) => { if (!off) setRes(r); }).catch(() => { if (!off) setRes({ status: 'error' }); });
    return () => { off = true; };
  }, [lessonId, access, user?.admin]);

  useEffect(() => {
    if (res?.status !== 'ready' || res.kind !== 'hls' || !video.current) return;
    let stop = () => {}; let off = false;
    const v = video.current;
    attachStream(v, res.url).then((s) => { if (off) s(); else stop = s; }).catch(() => setRes({ status: 'error' }));
    // Progress: resume where they left off; save every ~15 s and on pause; mark done at the end (or past 95%).
    let resumed = false; let marked = false;
    const onMeta = () => {
      const at = savedPos.current;
      if (!resumed && at > 10 && (!v.duration || at < v.duration - 15)) { v.currentTime = at; resumed = true; }
    };
    const onTime = () => {
      if (!v.duration) return;
      if (!marked && v.currentTime >= v.duration * 0.95) { marked = true; saveProgress(lessonId, v.currentTime, { completed: true }); return; }
      saveProgress(lessonId, v.currentTime);
    };
    const onPause = () => { if (v.currentTime > 1) saveProgress(lessonId, v.currentTime, { now: true }); };
    const onEnded = () => { if (!marked) { marked = true; saveProgress(lessonId, v.duration || v.currentTime, { completed: true }); } };
    v.addEventListener('loadedmetadata', onMeta); v.addEventListener('timeupdate', onTime); v.addEventListener('pause', onPause); v.addEventListener('ended', onEnded);
    return () => {
      off = true; if (v.currentTime > 1) saveProgress(lessonId, v.currentTime, { now: true });
      v.removeEventListener('loadedmetadata', onMeta); v.removeEventListener('timeupdate', onTime); v.removeEventListener('pause', onPause); v.removeEventListener('ended', onEnded); stop();
    };
  }, [res, lessonId]);

  /** Fullscreen the whole box (video + watermark), not the bare <video>. iPhone only allows native video fullscreen. */
  const fullscreen = () => {
    const b = box.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null; const v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    if (b?.requestFullscreen) void b.requestFullscreen(); else if (b?.webkitRequestFullscreen) b.webkitRequestFullscreen(); else v?.webkitEnterFullscreen?.();
  };

  if (!found) return null;
  const slug = found.course.slug;
  if (res?.status === 'ready' && res.kind === 'embed') {
    return (
      <div className="player embed" ref={box}>
        <iframe src={res.url} title={lp(lang, found.lesson.title)} loading="lazy" allow="accelerometer; gyroscope; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="origin" />
        <Watermark user={user} />
      </div>
    );
  }
  if (res?.status === 'ready') {
    return (
      <>
      <div className="player hls" ref={box} onContextMenu={(e) => e.preventDefault()}>
        {res.draft && <span className="draft-badge">{t('డ్రాఫ్ట్ — అడ్మిన్ మాత్రమే చూడగలరు', 'DRAFT — only admins can see this')}</span>}
        <video ref={video} controls playsInline controlsList="nodownload noremoteplayback nofullscreen" disablePictureInPicture />
        {shield && <button className="shield" onClick={resume}><b>⏸</b><span>{t('వీడియో ఆపాం — కొనసాగించడానికి క్లిక్ చేయండి', 'Paused — click to continue watching')}</span></button>}
        <Watermark user={user} />
        <button className="fs-btn" onClick={fullscreen} aria-label={t('ఫుల్ స్క్రీన్', 'Fullscreen')} title={t('ఫుల్ స్క్రీన్', 'Fullscreen')}>⛶</button>
      </div>
      {user && <div className="row lesson-actions">{isDone
        ? <span className="tag ok">✓ {t('పూర్తి అయింది', 'Completed')}</span>
        : <button className="btn ghost small" onClick={() => saveProgress(lessonId, video.current?.currentTime ?? 0, { completed: true })}>{t('పూర్తి అయినట్టు గుర్తించండి', 'Mark as done')}</button>}</div>}
      </>
    );
  }
  let msg: string, cta: JSX.Element | null = null;
  if (!res) msg = t('లోడ్ అవుతోంది…', 'Loading…');
  else if (access === 'needs_signin' || res.status === 'needs_signin') {
    msg = t('ఈ లెసన్ చూడటానికి సైన్ ఇన్ చేయండి.', 'Sign in to watch this lesson.');
    cta = <Link to={`/login?next=/lesson/${lessonId}`} className="btn primary">{t('సైన్ ఇన్', 'Sign in')}</Link>;
  } else if (access === 'needs_enroll' || res.status === 'locked') {
    msg = t('ఈ లెసన్ కోర్సులో చేరిన వారికి.', 'This lesson is for enrolled students.');
    cta = <Link to={`/checkout/${slug}`} className="btn primary">{t('వెయిట్‌లిస్ట్‌లో చేరండి', 'Join the waitlist')}</Link>;
  } else if (res.status === 'error') msg = t('వీడియో లోడ్ కాలేదు. మళ్లీ ప్రయత్నించండి.', 'The video could not load. Please try again.');
  else if (access === 'free_preview') msg = t('ఫ్రీ ప్రివ్యూ — వీడియో ఇంకా రికార్డ్ కాలేదు. ఇక్కడే కనిపిస్తుంది.', 'Free preview — not recorded yet. It will appear right here.');
  else msg = t('ఈ లెసన్ వీడియో త్వరలో వస్తుంది.', 'This lesson’s video is coming soon.');
  return (
    <div className="player locked" ref={box}>
      <Lens size={56} /><p>{msg}</p>{cta}
    </div>
  );
}
