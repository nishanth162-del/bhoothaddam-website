#!/usr/bin/env node
// Encrypt + upload one lesson video. Run on your PC (needs ffmpeg + ffprobe on PATH):
//
//   node waitlist-api/scripts/encode-lesson.mjs m1-l1 "C:\path\to\lesson.mp4"
//
// What it does:
//   1. Makes a fresh random 16-byte AES key and three streams (1080p + 720p + 360p) of 6-second encrypted pieces with ffmpeg.
//   2. Saves the key to the database table lesson_keys (never to R2, never to git).
//   3. Uploads the pieces + playlists to the PRIVATE R2 bucket under lessons/<lesson>/v<N>/.
//   4. Records the lesson in the database (lesson_media) as a DRAFT. Check it on the site as an admin, then publish it
//      from /admin → Content. No commit, no deploy.
// Re-running for the same lesson makes version N+1 (new key) and puts it back to draft; old R2 files can be deleted later.
//
// Reads waitlist-api/.env.local (git-ignored): DATABASE_URL, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
// Test without database/upload:  --out <folder> --no-db --no-upload --print-key
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { s3Request } from '../accounts/s3.js';
import { loadCatalog } from '../accounts/lessons.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '..');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const [lessonId, input] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--out'));
const die = (m) => { console.error(`\n✖ ${m}\n`); process.exit(1); };

if (!lessonId || !input) die('Usage: node waitlist-api/scripts/encode-lesson.mjs <lesson-id> <video-file> [--out dir] [--no-db] [--no-upload]');
const catalog = loadCatalog();
if (!catalog.has(lessonId)) die(`Unknown lesson "${lessonId}". Lesson ids are in src/data/courses.json (e.g. m1-l1).`);
if (!fs.existsSync(input)) die(`Video file not found: ${input}`);
for (const bin of ['ffmpeg', 'ffprobe']) if (spawnSync(bin, ['-version']).status !== 0) die(`${bin} is not installed or not on PATH.`);

// ---- env (.env.local) — values are never printed ----
const env = {};
const envFile = path.join(apiDir, '.env.local');
if (fs.existsSync(envFile)) for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim()); if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, ''); }
const need = (names) => { const miss = names.filter((n) => !env[n]); if (miss.length) die(`Missing in waitlist-api/.env.local: ${miss.join(', ')}`); };
if (!flag('--no-db')) need(['DATABASE_URL']);
if (!flag('--no-upload')) need(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']);

// ---- version: one more than the highest key version for this lesson (database), so every upload gets a fresh key ----
let db = null;
if (!flag('--no-db')) { db = new pg.Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } }); await db.connect(); }
const version = db ? (await db.query('select coalesce(max(version), 0)::int + 1 as v from lesson_keys where lesson_id = $1', [lessonId])).rows[0].v : 1;
const prefix = `lessons/${lessonId}/v${version}`;
const out = path.resolve(opt('--out') || fs.mkdtempSync(path.join(os.tmpdir(), `lesson-${lessonId}-`)));
fs.mkdirSync(out, { recursive: true });
console.log(`→ ${lessonId} version ${version}  (output: ${out})`);

// ---- key (kept outside the output folder so it can never be uploaded) ----
const key = crypto.randomBytes(16);
const keyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-key-'));
const keyFile = path.join(keyDir, 'k.bin'); fs.writeFileSync(keyFile, key);
const keyInfo = path.join(keyDir, 'keyinfo'); fs.writeFileSync(keyInfo, `key\n${keyFile}\n`); // URI "key" is rewritten by the API

// ---- encode ----
const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', input], { encoding: 'utf8' });
const hasAudio = probe.stdout.trim().length > 0;
const dur = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', input], { encoding: 'utf8' });
const durationSec = Math.round(Number(dur.stdout.trim())) || null;
const v = ['-c:v', 'libx264', '-preset', 'medium', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-sc_threshold', '0', '-force_key_frames', 'expr:gte(t,n_forced*6)'];
const ff = ['-hide_banner', '-loglevel', 'error', '-stats', '-y', '-i', path.resolve(input),
  // Three levels: 1080p keeps screen-recording text sharp; 720p / 360p for slower connections (the player switches by itself).
  '-filter_complex', '[0:v]split=3[a][b][c];[a]scale=-2:1080[v1080];[b]scale=-2:720[v720];[c]scale=-2:360[v360]',
  ...['[v1080]', '[v720]', '[v360]'].flatMap((m) => ['-map', m, ...(hasAudio ? ['-map', '0:a:0'] : [])]),
  ...v, '-crf:v:0', '22', '-maxrate:v:0', '4500k', '-bufsize:v:0', '9000k', '-crf:v:1', '23', '-maxrate:v:1', '2500k', '-bufsize:v:1', '5000k', '-crf:v:2', '26', '-maxrate:v:2', '800k', '-bufsize:v:2', '1600k',
  ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'] : []),
  '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod', '-hls_key_info_file', keyInfo, '-hls_flags', 'periodic_rekey', // new IV per piece
  '-hls_segment_filename', 'v%v/seg_%04d.ts', '-master_pl_name', 'master.m3u8', // relative + cwd=out → forward slashes on Windows too
  '-var_stream_map', hasAudio ? 'v:0,a:0 v:1,a:1 v:2,a:2' : 'v:0 v:1 v:2', 'v%v/index.m3u8'];
console.log(`→ encoding with ffmpeg (${hasAudio ? 'with' : 'no'} audio)…`);
const enc = spawnSync('ffmpeg', ff, { stdio: 'inherit', cwd: out });
fs.rmSync(keyDir, { recursive: true, force: true });
if (enc.status !== 0) die('ffmpeg failed (see above).');
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : files.push(p); } })(out);
const playlistText = fs.readFileSync(path.join(out, 'v0', 'index.m3u8'), 'utf8');
if (!/#EXT-X-KEY:METHOD=AES-128/.test(playlistText)) die('Playlist is not encrypted — refusing to continue.');
console.log(`→ ${files.length} files, ${(files.reduce((s, f) => s + fs.statSync(f).size, 0) / 1e6).toFixed(1)} MB, encrypted ✓`);
if (flag('--print-key')) console.log(`   (test key: ${key.toString('hex')})`);

// ---- key → database ----
if (db) {
  await db.query('insert into lesson_keys (lesson_id, version, key) values ($1, $2, $3) on conflict (lesson_id, version) do update set key = excluded.key', [lessonId, version, key]);
  console.log('→ key saved to the database ✓');
}

// ---- upload → R2 (private bucket) ----
if (!flag('--no-upload')) {
  const host = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const creds = { host, bucket: env.R2_BUCKET, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY };
  let done = 0;
  const queue = [...files];
  const worker = async () => {
    for (let f; (f = queue.shift());) {
      const rel = path.relative(out, f).split(path.sep).join('/');
      const type = f.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t';
      for (let attempt = 1; ; attempt++) {
        const r = await s3Request({ ...creds, method: 'PUT', key: `${prefix}/${rel}`, body: fs.readFileSync(f), contentType: type }).catch((e) => ({ ok: false, status: e.message }));
        if (r.ok) break;
        if (attempt >= 3) die(`Upload failed for ${rel}: HTTP ${r.status}`);
      }
      process.stdout.write(`\r→ uploading ${++done}/${files.length}`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log('\n→ uploaded to R2 ✓');
}

// ---- lesson_media: the lesson now has this video, as a DRAFT (only admins can watch it until published) ----
if (db && !flag('--no-upload')) {
  await db.query(
    `insert into lesson_media (lesson_id, hls_prefix, version, duration_sec, status) values ($1, $2, $3, $4, 'draft')
     on conflict (lesson_id) do update set hls_prefix = excluded.hls_prefix, version = excluded.version, duration_sec = excluded.duration_sec, status = 'draft', updated_at = now()`,
    [lessonId, prefix, version, durationSec]);
  console.log(`→ lesson ${lessonId} saved as DRAFT (${durationSec ?? '?'} s). Watch it on the site while signed in as admin, then publish it in /admin → Content.`);
}
if (db) await db.end();
console.log('Done.');
