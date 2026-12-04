// Live follower / subscriber counts for the site, fetched server-side (keys never reach the browser) and cached.
//   YouTube:   YOUTUBE_API_KEY (+ YOUTUBE_HANDLE, default @bhoothaddam-3d)            → subscriberCount
//   Instagram: META_ACCESS_TOKEN + IG_USER_ID  (Instagram Business/Creator account linked to a Facebook Page) → followers_count
//   Facebook:  META_ACCESS_TOKEN + FB_PAGE_ID  (a long-lived Page access token works for both)              → followers_count
// Anything not configured, or failing, simply falls back to the numbers in site.json on the site.

const HOUR = 3600 * 1000;
const GRAPH = 'https://graph.facebook.com/v21.0';

export function createStatsProvider({
  ytKey = process.env.YOUTUBE_API_KEY, ytHandle = process.env.YOUTUBE_HANDLE || '@bhoothaddam-3d',
  metaToken = process.env.META_ACCESS_TOKEN, igUserId = process.env.IG_USER_ID, fbPageId = process.env.FB_PAGE_ID,
  ttlMs = HOUR, fetchImpl = fetch, now = () => Date.now(), log = console,
} = {}) {
  const getJson = async (url) => {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new Error(`HTTP ${r.status}${j?.error?.message ? `: ${j.error.message}` : ''}`);
    return j;
  };
  const sources = {
    youtube: ytKey ? async () => {
      const j = await getJson(`https://www.googleapis.com/youtube/v3/channels?part=statistics&forHandle=${encodeURIComponent(ytHandle)}&key=${encodeURIComponent(ytKey)}`);
      const s = j.items?.[0]?.statistics;
      if (!s || s.hiddenSubscriberCount) throw new Error('no public subscriber count');
      return Number(s.subscriberCount);
    } : null,
    instagram: metaToken && igUserId ? async () => Number((await getJson(`${GRAPH}/${encodeURIComponent(igUserId)}?fields=followers_count&access_token=${encodeURIComponent(metaToken)}`)).followers_count) : null,
    facebook: metaToken && fbPageId ? async () => {
      const j = await getJson(`${GRAPH}/${encodeURIComponent(fbPageId)}?fields=followers_count,fan_count&access_token=${encodeURIComponent(metaToken)}`);
      return Number(j.followers_count ?? j.fan_count);
    } : null,
  };
  const cache = { values: {}, at: {}, fetchedAt: -Infinity }; // first request always fetches
  let inflight = null;

  async function refresh() {
    await Promise.all(Object.entries(sources).map(async ([name, fn]) => {
      if (!fn) return;
      try {
        const v = await fn();
        if (Number.isFinite(v) && v >= 0) { cache.values[name] = v; cache.at[name] = new Date(now()).toISOString(); }
      } catch (e) { log.warn?.(`stats ${name} failed (keeping last value): ${e.message.replace(/access_token=[^&\s]+|key=[^&\s]+/g, '…')}`); }
    }));
    cache.fetchedAt = now();
  }

  return {
    configured: Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, !!v])),
    /** Cached for an hour; one refresh at a time; the last good value survives a failed refresh. */
    async get() {
      if (now() - cache.fetchedAt > ttlMs) { inflight ??= refresh().finally(() => { inflight = null; }); await inflight; }
      return { ...cache.values, updatedAt: cache.at };
    },
  };
}

/** GET /api/stats — public. Only numbers, never keys. */
export async function handleStats(_ctx, deps) {
  try {
    const s = await deps.stats.get();
    return { status: 200, json: { ok: true, ...s } };
  } catch (e) { deps.log.error(`STATS FAILED: ${e.message}`); return { status: 200, json: { ok: true, updatedAt: {} } }; }
}
