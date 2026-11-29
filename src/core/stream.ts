// Video delivery contract. Course videos are NEVER files in this repo or on this site.
// The page asks for a stream; the SERVER decides (POST /api/lessons/:id/stream, see ENROLLMENT-CONTRACT.md §5).
import { auth, api, type User } from './auth';

export type StreamResult =
  | { status: 'ready'; kind: 'embed' | 'hls'; url: string; expiresAt: number } // short-lived signed URL
  | { status: 'locked' | 'needs_signin' | 'coming' | 'error' };

/**
 * Asks the server. It checks sign-in + enrollment (free previews need neither) and returns a short-lived
 * signed Bunny Stream embed URL, or why not. While accounts are off (preview mock) every lesson stays locked.
 */
export async function getLessonStream(lessonId: string): Promise<StreamResult> {
  if (!auth.live) return { status: 'locked' };
  try {
    const r = await api<StreamResult>(`/lessons/${encodeURIComponent(lessonId)}/stream`, { method: 'POST', body: {} });
    const j = r.json as (StreamResult & { ok?: boolean }) | null;
    if (r.status !== 200 || !j) return { status: 'error' };
    if (j.status === 'ready') { (j.kind === 'embed' ? assertEmbedUrl : assertStreamUrl)(j.url); return { status: 'ready', kind: j.kind, url: j.url, expiresAt: j.expiresAt }; }
    return { status: j.status };
  } catch { return { status: 'error' }; }
}

const FILE_EXT = /\.(mp4|m4v|mov|webm|mkv|avi)(\?|#|$)/i;
/** Guard: refuse anything that looks like a downloadable file. Only segmented streams are allowed. */
export function assertStreamUrl(url: string) {
  const path = new URL(url, location.href).pathname;
  if (FILE_EXT.test(path) || !/\.m3u8$/i.test(path)) throw new Error('Only HLS (.m3u8) manifests are allowed — never direct video files.');
}
/** Guard: embeds only from Bunny Stream's signed player, over https. */
export function assertEmbedUrl(url: string) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== 'player.mediadelivery.net' || !u.searchParams.get('token')) throw new Error('Only signed Bunny Stream embeds are allowed.');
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
