#!/usr/bin/env node
// Attach a downloadable file (Blender project, PDF, etc.) to a lesson. Run on your PC:
//
//   node waitlist-api/scripts/upload-resource.mjs m1-l1 "C:\path\scene.blend" "Starter scene (Blender)"
//   node waitlist-api/scripts/upload-resource.mjs course:c1 "C:\path\skills-pack.zip" "Skills pack"   (whole course)
// (The same can be done from the browser: /admin → Content → Attachments.)
//
// Uploads the file to the PRIVATE R2 bucket under resources/<lesson>/<file name> and records it in lesson_resources.
// Students who can watch the lesson get a short-lived download link on the lesson page; nobody else does.
// Re-uploading the same file name replaces it. Reads waitlist-api/.env.local: DATABASE_URL + the four R2_* values.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { s3Request } from '../accounts/s3.js';
import { loadCatalog } from '../accounts/lessons.js';

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const die = (m) => { console.error(`\n✖ ${m}\n`); process.exit(1); };
const [lessonId, file, title] = process.argv.slice(2);
if (!lessonId || !file) die('Usage: node waitlist-api/scripts/upload-resource.mjs <lesson-id> <file> ["Title shown to students"]');
const cat = loadCatalog();
const isCourse = /^course:[\w-]+$/.test(lessonId) && [...cat.values()].some((l) => `course:${l.courseId}` === lessonId);
if (!isCourse && !cat.has(lessonId)) die(`Unknown lesson "${lessonId}" — use a lesson id (e.g. m1-l1) or course:c1 (see src/data/courses.json).`);
if (/\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|jse?|wsf|hta|cpl|reg|lnk|dll|apk|app|dmg|pkg|sh)$/i.test(file)) die('That file type can run programs on a viewer’s computer, so it isn’t allowed. Zip it or use another format.');
if (!fs.existsSync(file)) die(`File not found: ${file}`);
const size = fs.statSync(file).size;
if (size > 500 * 1024 * 1024) die('File is larger than 500 MB — split it or zip it smaller.');

const env = {};
for (const line of fs.readFileSync(path.join(apiDir, '.env.local'), 'utf8').split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim()); if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, ''); }
const miss = ['DATABASE_URL', 'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'].filter((n) => !env[n]);
if (miss.length) die(`Missing in waitlist-api/.env.local: ${miss.join(', ')}`);

const name = path.basename(file).replace(/[^\w.\- ]+/g, '_');
const key = `resources/${lessonId.replace(':', '-')}/${name}`;
const types = { '.pdf': 'application/pdf', '.zip': 'application/zip', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain' };
console.log(`→ uploading ${name} (${(size / 1e6).toFixed(1)} MB) to the private bucket…`);
const r = await s3Request({ method: 'PUT', host: `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket: env.R2_BUCKET, key, body: fs.readFileSync(file),
  contentType: types[path.extname(name).toLowerCase()] || 'application/octet-stream', accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY });
if (!r.ok) die(`Upload failed: HTTP ${r.status}`);
const db = new pg.Client({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
await db.query(`insert into lesson_resources (lesson_id, title, r2_key, size_bytes) values ($1, $2, $3, $4)
  on conflict (r2_key) do update set title = excluded.title, size_bytes = excluded.size_bytes`, [lessonId, title || name, key, size]);
await db.end();
console.log(`✓ Attached to ${lessonId} as "${title || name}". It shows on the lesson page for students who can watch it.`);
