// Which lessons have a PUBLISHED video (and their unlock date), from the server. Lets the site show
// ▶ / "coming soon" / "unlocks on …" honestly and hide the free-preview button until it really plays.
import { useEffect, useState } from 'react';
import { api } from './auth';

export type Published = Record<string, { releaseAt: string | null; durationSec: number | null }>;
const cache: Record<string, Promise<Published>> = {};

export function usePublished(courseId: string): Published | null {
  const [p, setP] = useState<Published | null>(null);
  useEffect(() => {
    let off = false;
    cache[courseId] ??= api<{ lessons: Published }>(`/courses/${encodeURIComponent(courseId)}/published`).then((r) => r.json?.lessons ?? {}).catch(() => { delete cache[courseId]; return {}; });
    void cache[courseId].then((x) => { if (!off) setP(x); });
    return () => { off = true; };
  }, [courseId]);
  return p;
}
/** 'live' (watchable now) | 'scheduled' (published, unlock date ahead) | 'coming' (no published video yet). */
export function lessonAvailability(p: Published | null, id: string): 'live' | 'scheduled' | 'coming' {
  const m = p?.[id]; if (!m) return 'coming';
  return m.releaseAt && new Date(m.releaseAt) > new Date() ? 'scheduled' : 'live';
}
