// Video delivery contract. Course videos are NEVER files in this repo or on this site.
// The page asks for a stream; the SERVER decides. getLessonStream is a STUB until the backend exists.
import type { User } from './auth';

export type StreamResult =
  | { status: 'ready'; url: string; expiresAt: number }   // short-lived signed HLS manifest URL (.m3u8)
  | { status: 'locked' | 'needs_signin' | 'coming' | 'error' };

/**
 * FUTURE: POST /api/lessons/:id/stream (session cookie). Server verifies the user is enrolled
 * (or the lesson is a free preview), then returns a signed, short-lived HLS URL. See ENROLLMENT-CONTRACT.md.
 * TODAY: no backend, no videos → always locked.
 */
export async function getLessonStream(_lessonId: string): Promise<StreamResult> {
  return { status: 'locked' };
}

const FILE_EXT = /\.(mp4|m4v|mov|webm|mkv|avi)(\?|#|$)/i;
/** Guard: refuse anything that looks like a downloadable file. Only segmented streams are allowed. */
export function assertStreamUrl(url: string) {
  const path = new URL(url, location.href).pathname;
  if (FILE_EXT.test(path) || !/\.m3u8$/i.test(path)) throw new Error('Only HLS (.m3u8) manifests are allowed — never direct video files.');
}

/** Attach an HLS stream to a <video>. Native HLS on Safari; hls.js (lazy-loaded, course chunk only) elsewhere. */
export async function attachStream(video: HTMLVideoElement, url: string): Promise<() => void> {
  assertStreamUrl(url);
  if (video.canPlayType('application/vnd.apple.mpegurl')) { video.src = url; return () => { video.removeAttribute('src'); video.load(); }; }
  const { default: Hls } = await import('hls.js');
  if (!Hls.isSupported()) throw new Error('HLS not supported in this browser');
  const hls = new Hls(); hls.loadSource(url); hls.attachMedia(video);
  return () => hls.destroy();
}

/** Hook for per-user watermarking — intentionally a no-op for now. */
export function applyWatermark(_container: HTMLElement, _user: User | null) { /* later: overlay user id */ }
