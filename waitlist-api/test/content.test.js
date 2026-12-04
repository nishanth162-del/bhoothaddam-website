// Course delivery: draft → publish, unlock dates, admin preview, progress, resources, admin content view.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { accountsRouter, readCookie, COOKIE } from '../accounts/routes.js';
import { createRateLimiter } from '../lib.js';
import { loadCatalog } from '../accounts/lessons.js';
import { createMemoryStore } from './memory-store.js';
import { createMemoryContentStore } from './memory-content-store.js';

const SITE = 'https://bhoothaddam.in';
const silent = { info() {}, warn() {}, error() {} };
const MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv0/index.m3u8\n';

async function setup() {
  const store = createMemoryStore({ lessonKeys: { 'm1-l2:1': Buffer.alloc(16, 7), 'm1-l1:1': Buffer.alloc(16, 9) } });
  const content = createMemoryContentStore();
  await content.upsertMedia({ lessonId: 'm1-l2', prefix: 'lessons/m1-l2/v1', version: 1, durationSec: 540 }); // paid lesson, draft
  await content.upsertMedia({ lessonId: 'm1-l1', prefix: 'lessons/m1-l1/v1', version: 1, durationSec: 480 }); // free preview, draft
  await content.addResource({ lessonId: 'm1-l2', title: 'Starter scene', r2Key: 'resources/m1-l2/scene.blend', sizeBytes: 2e6 });
  const sent = [];
  const audit = [];
  const uploaded = new Map(); const removed = [];
  const deps = {
    store, content, log: silent, admins: new Set(['boss@bh.in']), pay: { audit: async (e) => audit.push(e) },
    mailer: { ready: true, async sendLoginCode(m) { sent.push(m); } }, google: { ready: false },
    limiters: { ip: createRateLimiter({ max: 1000 }), email: createRateLimiter({ max: 1000 }), progress: createRateLimiter({ max: 1000 }) },
    catalog: loadCatalog(new URL('./fixtures/courses.json', import.meta.url)), videos: {}, video: { ready: false },
    r2: { ready: true, ttlSec: 3600, presign: (key) => `https://r2.example/${key}?sig=1`, getText: async (key) => (key.endsWith('master.m3u8') ? MASTER : null),
      presignPut: (key) => `https://r2.example/${key}?put=1`, exists: async (key) => (uploaded.has(key) ? uploaded.get(key) : null), remove: async (key) => { removed.push(key); uploaded.delete(key); } },
  };
  const app = express(); app.use('/api', express.json(), accountsRouter({ allowed: new Set([SITE]), log: silent, deps }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const jar = {};
  const call = async (who, method, path, body) => {
    const res = await fetch(base + path, { method, headers: { Origin: SITE, ...(jar[who] ? { Cookie: jar[who] } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) { const v = readCookie(set.split(';')[0], COOKIE); jar[who] = v ? `${COOKIE}=${v}` : ''; }
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const signIn = async (who, email) => { await call(who, 'POST', '/auth/email/start', { email }); await call(who, 'POST', '/auth/email/verify', { email, code: sent.at(-1).code }); };
  await signIn('boss', 'boss@bh.in'); await signIn('stu', 'stu@x.com'); await signIn('eve', 'eve@x.com');
  await call('boss', 'POST', '/admin/access', { email: 'stu@x.com', courseId: 'c1' }); // stu is enrolled, eve isn't
  return { call, content, audit, uploaded, removed, close: () => server.close() };
}

test('draft: students see "coming", the admin can preview (draft flag); publish → enrolled student plays, others locked', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('stu', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'coming');
  assert.equal((await s.call('stu', 'GET', '/lessons/m1-l2/master.m3u8')).status, 404);
  const prev = (await s.call('boss', 'POST', '/lessons/m1-l2/stream', {})).json;
  assert.equal(prev.status, 'ready'); assert.equal(prev.draft, true); assert.equal(prev.durationSec, 540);
  assert.equal((await s.call('stu', 'POST', '/admin/content/m1-l2', { status: 'live' })).status, 403, 'students cannot publish');
  const pub = await s.call('boss', 'POST', '/admin/content/m1-l2', { status: 'live' });
  assert.deepEqual([pub.status, pub.json.status], [200, 'live']);
  assert.equal((await s.call('stu', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'ready');
  assert.equal((await s.call('stu', 'GET', '/lessons/m1-l2/key')).status, 200);
  assert.equal((await s.call('eve', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'locked');
  assert.equal((await s.call('anon', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'needs_signin');
  assert.ok(s.audit.some((a) => a.action === 'lesson_live'));
  assert.equal((await s.call('boss', 'POST', '/admin/content/m3-l1', { status: 'live' })).status, 404, 'no video uploaded → cannot publish');
});

test('unlock date: published lesson stays locked for students until the date (playlist/key 423); admin unaffected; clearing it opens', async (t) => {
  const s = await setup(); t.after(s.close);
  const future = new Date(Date.now() + 5 * 86400e3).toISOString();
  await s.call('boss', 'POST', '/admin/content/m1-l2', { status: 'live', releaseAt: future });
  const st = (await s.call('stu', 'POST', '/lessons/m1-l2/stream', {})).json;
  assert.equal(st.status, 'scheduled'); assert.equal(new Date(st.releaseAt).toISOString(), future);
  assert.equal((await s.call('stu', 'GET', '/lessons/m1-l2/key')).status, 423);
  assert.equal((await s.call('boss', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'ready');
  assert.equal((await s.call('boss', 'POST', '/admin/content/m1-l2', { releaseAt: 'not a date' })).status, 400);
  await s.call('boss', 'POST', '/admin/content/m1-l2', { releaseAt: null });
  assert.equal((await s.call('stu', 'POST', '/lessons/m1-l2/stream', {})).json.status, 'ready');
});

test('free preview: once published, plays for anyone (signed out too)', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('anon', 'POST', '/lessons/m1-l1/stream', {})).json.status, 'coming');
  await s.call('boss', 'POST', '/admin/content/m1-l1', { status: 'live' });
  assert.equal((await s.call('anon', 'POST', '/lessons/m1-l1/stream', {})).json.status, 'ready');
  assert.equal((await s.call('anon', 'GET', '/lessons/m1-l1/key')).status, 200);
});

test('progress: only for lessons you can watch; position saved; done stays done; continue points to the right lesson', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.call('boss', 'POST', '/admin/content/m1-l2', { status: 'live' });
  await s.call('boss', 'POST', '/admin/content/m1-l1', { status: 'live' });
  assert.equal((await s.call('anon', 'POST', '/progress', { lessonId: 'm1-l2', position: 10 })).status, 401);
  assert.equal((await s.call('eve', 'POST', '/progress', { lessonId: 'm1-l2', position: 10 })).status, 403, 'not enrolled');
  assert.equal((await s.call('stu', 'POST', '/progress', { lessonId: 'nope', position: 10 })).status, 404);
  assert.equal((await s.call('stu', 'POST', '/progress', { lessonId: 'm1-l2', position: -5 })).status, 400);
  let g = (await s.call('stu', 'GET', '/progress?course=c1')).json;
  assert.equal(g.next, 'm1-l1', 'nothing watched → first lesson'); assert.equal(g.total, 30);
  await s.call('stu', 'POST', '/progress', { lessonId: 'm1-l1', position: 470, completed: true });
  await s.call('stu', 'POST', '/progress', { lessonId: 'm1-l2', position: 120 });
  g = (await s.call('stu', 'GET', '/progress?course=c1')).json;
  assert.equal(g.completed, 1); assert.equal(g.lessons['m1-l2'].position, 120); assert.equal(g.next, 'm1-l2', 'continue the half-watched lesson');
  await s.call('stu', 'POST', '/progress', { lessonId: 'm1-l1', position: 5 }); // re-watch from the start
  assert.equal((await s.call('stu', 'GET', '/progress')).json.lessons['m1-l1'].completed, true, 'done stays done');
});

test('resources: enrolled → short-lived links; not enrolled → only a count, no links', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.call('boss', 'POST', '/admin/content/m1-l2', { status: 'live' });
  const ok = (await s.call('stu', 'GET', '/lessons/m1-l2/resources')).json;
  assert.equal(ok.resources.length, 1); assert.match(ok.resources[0].url, /resources\/m1-l2\/scene\.blend\?sig=1/);
  const locked = (await s.call('eve', 'GET', '/lessons/m1-l2/resources')).json;
  assert.deepEqual([locked.locked, locked.count, locked.resources.length], [true, 1, 0]);
});

test('admin content: every lesson in order with video state, files and student counts', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.equal((await s.call('stu', 'GET', '/admin/content')).status, 403);
  await s.call('boss', 'POST', '/admin/content/m1-l2', { status: 'live' });
  await s.call('stu', 'POST', '/progress', { lessonId: 'm1-l2', position: 30, completed: true });
  const c = (await s.call('boss', 'GET', '/admin/content')).json;
  assert.equal(c.lessons.length, 30); assert.equal(c.lessons[0].id, 'm1-l1');
  const l2 = c.lessons.find((l) => l.id === 'm1-l2');
  assert.equal(l2.video.status, 'live'); assert.equal(l2.video.durationSec, 540); assert.equal(l2.resources, 1); assert.deepEqual([l2.started, l2.completed], [1, 1]);
  assert.equal(c.lessons.find((l) => l.id === 'm2-l1').video, null);
});

test('attachments: admin gets an upload link (no programs, ≤500 MB, valid target), records it only if it arrived, can delete', async (t) => {
  const s = await setup(); t.after(s.close);
  const ask = (who, body) => s.call(who, 'POST', '/admin/resources/upload-url', body);
  assert.equal((await ask('stu', { target: 'course:c1', fileName: 'a.zip', size: 10 })).status, 403);
  assert.equal((await ask('boss', { target: 'course:zz', fileName: 'a.zip', size: 10 })).status, 400, 'bad target');
  assert.equal((await ask('boss', { target: 'course:c1', fileName: 'setup.exe', size: 10 })).status, 400, 'programs blocked');
  assert.equal((await ask('boss', { target: 'course:c1', fileName: 'big.zip', size: 600 * 1024 * 1024 })).status, 400);
  const u = await ask('boss', { target: 'course:c1', fileName: '../../Skills Pack v1.zip', size: 1234 });
  assert.equal(u.status, 200); assert.equal(u.json.key, 'resources/course-c1/Skills Pack v1.zip', 'path tricks stripped'); assert.match(u.json.url, /put=1/);
  assert.equal((await s.call('boss', 'POST', '/admin/resources', { target: 'course:c1', key: u.json.key, title: 'Skills pack' })).status, 409, 'not uploaded yet');
  s.uploaded.set(u.json.key, 1234);
  assert.equal((await s.call('boss', 'POST', '/admin/resources', { target: 'm1-l2', key: u.json.key })).status, 400, 'key must match target');
  const rec = await s.call('boss', 'POST', '/admin/resources', { target: 'course:c1', key: u.json.key, title: 'Skills pack' });
  assert.equal(rec.status, 200);
  const list = (await s.call('boss', 'GET', '/admin/resources')).json.resources;
  const mine = list.find((r) => r.title === 'Skills pack'); assert.equal(mine.target, 'course:c1'); assert.equal(mine.size, 1234);
  assert.equal((await s.call('stu', 'POST', `/admin/resources/${mine.id}/delete`, {})).status, 403);
  assert.equal((await s.call('boss', 'POST', `/admin/resources/${mine.id}/delete`, {})).status, 200);
  assert.deepEqual(s.removed, [u.json.key]);
  assert.ok(s.audit.some((a) => a.action === 'resource_added') && s.audit.some((a) => a.action === 'resource_deleted'));
});

test('downloads page: enrolled → every link; not enrolled → locked (free-preview lesson files still open)', async (t) => {
  const s = await setup(); t.after(s.close);
  await s.content.addResource({ lessonId: 'course:c1', title: 'Skills pack', r2Key: 'resources/course-c1/skills.zip', sizeBytes: 10 });
  await s.content.addResource({ lessonId: 'm1-l1', title: 'Preview notes', r2Key: 'resources/m1-l1/notes.pdf', sizeBytes: 10 });
  for (const id of ['m1-l1', 'm1-l2']) assert.equal((await s.call('boss', 'POST', `/admin/content/${id}`, { status: 'live' })).status, 200, `publish ${id}`);
  const stu = (await s.call('stu', 'GET', '/courses/c1/downloads')).json;
  assert.equal(stu.enrolled, true);
  assert.equal(stu.groups[0].scope, 'course:c1', 'course files first');
  assert.ok(stu.groups.every((g) => g.files.every((f) => f.url)));
  const eve = (await s.call('eve', 'GET', '/courses/c1/downloads')).json;
  assert.equal(eve.enrolled, false);
  const byScope = Object.fromEntries(eve.groups.map((g) => [g.scope, g.files[0]]));
  assert.equal(byScope['course:c1'].locked, true); assert.equal(byScope['course:c1'].url, undefined);
  assert.equal(byScope['m1-l2'].locked, true);
  assert.match(byScope['m1-l1'].url, /notes\.pdf/, 'free preview files are open');
  assert.equal((await s.call('anon', 'GET', '/courses/zz/downloads')).status, 404);
});

test('published list: only live lessons (with unlock date), drafts hidden; unknown course 404', async (t) => {
  const s = await setup(); t.after(s.close);
  assert.deepEqual((await s.call('anon', 'GET', '/courses/c1/published')).json.lessons, {}, 'drafts are not listed');
  const when = new Date(Date.now() + 86400e3).toISOString();
  await s.call('boss', 'POST', '/admin/content/m1-l1', { status: 'live', releaseAt: when });
  const p = (await s.call('anon', 'GET', '/courses/c1/published')).json.lessons;
  assert.deepEqual(Object.keys(p), ['m1-l1']); assert.equal(new Date(p['m1-l1'].releaseAt).toISOString(), when);
  assert.equal((await s.call('anon', 'GET', '/courses/zz/published')).status, 404);
});

test('downloads: files of unpublished or not-yet-unlocked lessons are hidden from students (admins still see them)', async (t) => {
  const s = await setup(); t.after(s.close);
  // m1-l2 has a file (from setup) but is still a draft
  const before = (await s.call('stu', 'GET', '/courses/c1/downloads')).json;
  assert.ok(!before.groups.some((g) => g.scope === 'm1-l2'), 'draft lesson files hidden from an enrolled student');
  assert.ok((await s.call('boss', 'GET', '/courses/c1/downloads')).json.groups.some((g) => g.scope === 'm1-l2'), 'admin sees them');
  await s.call('boss', 'POST', '/admin/content/m1-l2', { status: 'live', releaseAt: new Date(Date.now() + 86400e3).toISOString() });
  assert.ok(!(await s.call('stu', 'GET', '/courses/c1/downloads')).json.groups.some((g) => g.scope === 'm1-l2'), 'scheduled lesson files hidden');
  await s.call('boss', 'POST', '/admin/content/m1-l2', { releaseAt: null });
  assert.ok((await s.call('stu', 'GET', '/courses/c1/downloads')).json.groups.some((g) => g.scope === 'm1-l2'), 'published + unlocked → visible');
});
