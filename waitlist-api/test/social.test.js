// Live follower counts: cached, failures keep the last good number, nothing configured = nothing fetched, keys never logged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStatsProvider } from '../social/stats.js';

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    for (const [match, reply] of routes) if (url.includes(match)) {
      const r = typeof reply === 'function' ? reply() : reply;
      return { ok: r.status ? r.status < 400 : true, status: r.status ?? 200, json: async () => r.body };
    }
    throw new Error('unexpected ' + url);
  };
  fn.calls = calls; return fn;
}

test('fetches YouTube, Instagram and Facebook, then serves from cache for an hour', async () => {
  let t = 0;
  const f = fakeFetch([
    ['googleapis.com/youtube', { body: { items: [{ statistics: { subscriberCount: '2610', hiddenSubscriberCount: false } }] } }],
    ['/IGID?', { body: { followers_count: 50123 } }],
    ['/PAGEID?', { body: { followers_count: 9900 } }],
  ]);
  const s = createStatsProvider({ ytKey: 'K', metaToken: 'T', igUserId: 'IGID', fbPageId: 'PAGEID', fetchImpl: f, now: () => t, log: { warn() {} } });
  assert.deepEqual(s.configured, { youtube: true, instagram: true, facebook: true });
  const a = await s.get();
  assert.deepEqual([a.youtube, a.instagram, a.facebook], [2610, 50123, 9900]);
  assert.equal(f.calls.length, 3);
  t = 30 * 60 * 1000; await s.get(); assert.equal(f.calls.length, 3, 'cached within the hour');
  t = 61 * 60 * 1000; await s.get(); assert.equal(f.calls.length, 6, 'refreshed after an hour');
});

test('a failing source keeps its last good number; keys are never written to the log', async () => {
  let t = 0; let fail = false; const warns = [];
  const f = fakeFetch([['/IGID?', () => (fail ? { status: 400, body: { error: { message: 'Invalid token access_token=SECRET123' } } } : { body: { followers_count: 777 } })]]);
  const s = createStatsProvider({ metaToken: 'SECRET123', igUserId: 'IGID', fetchImpl: f, now: () => t, log: { warn: (m) => warns.push(m) } });
  assert.equal((await s.get()).instagram, 777);
  fail = true; t = 2 * 3600 * 1000;
  assert.equal((await s.get()).instagram, 777, 'last good value kept');
  assert.equal(warns.length, 1); assert.ok(!warns[0].includes('SECRET123'), 'token redacted');
});

test('nothing configured → nothing fetched, empty result (site falls back to its own numbers)', async () => {
  const f = fakeFetch([]);
  const s = createStatsProvider({ ytKey: '', metaToken: '', igUserId: '', fbPageId: '', fetchImpl: f, log: { warn() {} } });
  assert.deepEqual(s.configured, { youtube: false, instagram: false, facebook: false });
  const r = await s.get();
  assert.equal(r.youtube, undefined); assert.equal(f.calls.length, 0);
});
