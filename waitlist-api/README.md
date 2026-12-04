# waitlist-api

One request in → one row in the **database**. That's it — no Sheet, no polling, no intermediate file.

```
bhoothaddam.in (checkout form)
   │  POST https://<your-waitlist-api>.onrender.com/waitlist   {name, whatsapp, product}
   ▼
waitlist-api (Node/Express on Render)
   1. validate (400) → rate limit 5/IP/hour (429)
   2. INSERT into Supabase Postgres `waitlist_signups`   ← if this fails: 500
   3. already there? → {ok:true, duplicate:true}, nothing inserted twice
```
If the API is unreachable or errors, the site falls back to opening the visitor's email app (to contact@bhoothaddam.in, pre-filled), so no signup is lost.

## Viewing signups
Signups live in Supabase, not a Sheet. Open the Supabase dashboard → Table Editor → `waitlist_signups` to see them. To export: Table Editor → Export as CSV. No Google Sheets API, no service account, no extra setup.

Ash can also read them through the API (no dashboard needed): `GET /signups?token=<WAITLIST_TOKEN>` returns all signups, newest first. The token is the `WAITLIST_TOKEN` env var — keep it set; it now guards this read endpoint (the old `/pending` drain is gone).

## Files
| File | What |
|---|---|
| `server.js` | Express wiring: CORS, JSON limit 32kb, `trust proxy`, `/waitlist`, `/signups`, `/health`, `/healthz` |
| `handler.js` | The whole signup flow + the token-gated signup list (framework-free, unit-tested) |
| `lib.js` | Validation, product labels, rate limiter |
| `migrations/001_waitlist_signups.sql` | Creates the table |
| `test/waitlist.test.js` | 8 tests (`npm test --prefix waitlist-api`) |

## Env vars (set on the Render **waitlist-api** service)
| Var | Required | Notes |
|---|---|---|
| `DATABASE_URL` | **yes** | Supabase Postgres connection string. Service exits at startup if missing. |
| `WAITLIST_TOKEN` | **yes** | Secret token guarding `GET /signups`. Keep it set — do NOT remove it (it no longer serves the old sync; it guards the read endpoint). |
| `EXTRA_ORIGINS` | no | Extra allowed origins, comma-separated. Already allowed: `https://bhoothaddam.in`, `https://www.bhoothaddam.in`, `https://bhoothaddam-website.onrender.com` |

Render service settings: **Web Service**, repo `nishanth162-del/bhoothaddam-website`, branch `main`, root directory = repo root,
Build `npm install --prefix waitlist-api`, Start `node waitlist-api/server.js`, Health check path `/healthz`, free plan.
Commit `waitlist-api/package-lock.json` after the first install.

## Owner setup steps
1. **Supabase (you do this yourself; nobody else can).** Sign up on supabase.com with your email and create a free project. In the Supabase SQL editor, run `waitlist-api/migrations/001_waitlist_signups.sql` to create the `waitlist_signups` table. Copy the Postgres connection string into Render as `DATABASE_URL` on the waitlist-api service.
   Use the **Session pooler** string (Project → Connect). The "direct" string is IPv6-only on Supabase's free tier and Render may not reach it.
   *Stopgap only, if you don't want a Supabase account:* Render's own PostgreSQL works with this code unchanged (set `DATABASE_URL` to its connection string). **Render's FREE Postgres deletes itself after 90 days**, so use it only to get started; production needs Supabase or Render's paid Postgres.
2. Add `DATABASE_URL` to the **existing** Render waitlist service (keep its URL, so `site.json` needs no change).

Nobody needs your Google password, and nothing here logs into your Google account — there is no Google integration at all.

## Deploy order (this replaces a LIVE service — order matters)
The site already points at the existing waitlist service (`site.waitlistApi`), and it runs `node waitlist-api/server.js`. The new `server.js` **exits at startup if `DATABASE_URL` is missing**, so do not push it before the env var exists.
1. Do the owner setup first (add `DATABASE_URL` to the existing Render waitlist service).
2. **Drain the old store.** Signups sitting in the old JSON file are lost on redeploy. Open `<old-api>/pending?token=<WAITLIST_TOKEN>`; for any rows listed, add them to the database by hand (or let the old cron finish copying them into the Sheet first, then check `/pending` is empty).
3. Merge/push to `main`. Render redeploys the service with the new code. The old `/pending` and `/ack` endpoints are gone, so the old cron will start failing — that's expected.
4. Run the checks below, **then delete the cron**.

## Verify end to end (do this once after deploy)
```bash
API=https://<your-waitlist-api>.onrender.com
curl $API/healthz?deep=1            # → {"ok":true,"db":true}
curl -X POST $API/waitlist -H 'Content-Type: application/json' \
  -d '{"name":"ZZ Test","whatsapp":"+919999900001","product":"course"}'     # → {"ok":true}
curl -X POST $API/waitlist -H 'Content-Type: application/json' \
  -d '{"name":"ZZ Test","whatsapp":"+919999900001","product":"course"}'     # → {"ok":true,"duplicate":true}
```
Then check: one row (not two) in Supabase Table Editor → `waitlist_signups`.
Clean up: `delete from waitlist_signups where whatsapp = '+919999900001';`
Also submit one signup through the live site (bhoothaddam.in → Courses → waitlist) and confirm it the same way.

## Then delete the old workaround
Only after the checks above pass: delete the 5-minute cron that polled `/pending`. Keep the `WAITLIST_TOKEN` env var — it now guards `GET /signups`. The JSON-file store goes away with the old `server.js`. Do not keep the polling sync.

## Behaviour notes
- **Duplicate check is the database's.** The insert uses `ON CONFLICT (whatsapp) DO NOTHING`, so "already on the list" is decided atomically by Postgres (no race between two quick submissions).
- **Numbers are compared after stripping spaces/dashes.** `+91 98765-43210` and `+919876543210` are the same; `9876543210` and `+919876543210` are not. Normalising country codes can come later.
- **Rate limit is in memory** (5/IP/hour, sliding window, real IP via `trust proxy`). It resets when the free-tier service sleeps or restarts. Fine for now; move it to the database if abuse appears.
- **Cold starts:** the free tier sleeps after ~15 min idle. The site waits up to 15 s for the API, then uses the email fallback. If a slow request still lands, the duplicate check keeps it from being stored twice. Optional improvement: a `GET {waitlistApi}/healthz` ping when the checkout page opens would wake the service early.
- **Supabase free projects pause after about a week of no activity.** A signup arriving then fails with a 500 and visitors fall back to email. Un-pause from the dashboard (or keep a weekly ping on `/healthz?deep=1`).
- Row-level security is enabled with no policies so Supabase's public API can't read or write the table; the backend's connection string is unaffected.
- **No CAPTCHA** for now. Follow-up if spam gets through: add Cloudflare Turnstile and verify the token in `handler.js` before the insert.
- Logs show the product and a masked number (last 4 digits), never names.

## Accounts (Phase 1) — `/api/*`
Real sign-in for the course pages: **email code** (6 digits, 10 min, 5 tries, emailed via Resend) and **Google**. The session is a random token in an `HttpOnly; Secure` cookie (`bh_session`, 30 days); only its SHA-256 hash is in the database. The `/waitlist` and `/signups` endpoints are unchanged.

| Endpoint | What |
|---|---|
| `POST /api/auth/email/start` `{email}` | Emails a code. Same answer whether or not the account exists. 5/hour per email, 20/15 min per IP |
| `POST /api/auth/email/verify` `{email, code, name?}` | Checks the code → creates/finds the user → sets the cookie |
| `POST /api/auth/google` `{credential}` | Verifies Google's ID token server-side → same as above. Links to an existing account with the same (verified) email |
| `GET /api/me` · `PATCH /api/me` `{name?, whatsapp?}` | Who am I / edit profile. Adding the WhatsApp number links an earlier waitlist signup |
| `POST /api/auth/signout` | Revokes the session, clears the cookie |
| `GET /api/enrollment/:courseId` | `c1` or `one-on-one` → `waitlisted` / `not_enrolled` (payments add the rest later) |

Guards: every POST/PATCH must come from an allowed origin as JSON (CSRF), CORS with credentials only for allowed origins, `Cache-Control: no-store`.
Files: `accounts/handlers.js` (logic), `accounts/store.js` (all SQL), `accounts/providers.js` (Resend + Google), `accounts/routes.js` (Express + cookie), `migrations/002_accounts.sql`, `test/accounts.test.js`.

### Env vars (all optional — a missing one turns that sign-in method off with a 503, nothing crashes)
| Var | For |
|---|---|
| `RESEND_API_KEY`, `MAIL_FROM` | Email codes. `MAIL_FROM` like `Bhoothaddam <login@bhoothaddam.in>` (domain verified in Resend) |
| `GOOGLE_CLIENT_ID` | Google sign-in. Same value goes in `src/data/site.json → googleClientId` (it is public) |
| `COOKIE_SAMESITE` | `None` (default, API on onrender.com) → set `Lax` once the API is on `api.bhoothaddam.in` |

### Turning accounts on (in this order)
1. Run `migrations/002_accounts.sql` in the Supabase SQL editor.
2. Add `api.bhoothaddam.in` as a custom domain on the Render waitlist service (one CNAME at your DNS), then set `waitlistApi` in `site.json` to `https://api.bhoothaddam.in` and `COOKIE_SAMESITE=Lax`. Without this, Safari/iPhone drop the login cookie.
3. Set the Resend and/or Google env vars on Render.
4. Set `accountsOpen: true` in `site.json` and push. Until then the live site behaves exactly as before (preview mock).

Local check: `VITE_API_URL=http://localhost:3001 VITE_ACCOUNTS_OPEN=1 npm run dev` against a local API.

## Phase 2 — admin page, course access, lesson video gate
- **`/admin` page** (site): waitlist signups (search, WhatsApp links, CSV download), accounts, and **Give / remove course access**. Only emails listed in `ADMIN_EMAILS` get in; the API checks every call (401 signed out, 403 not admin).
- **Entitlements** (`migrations/003_entitlements.sql`): "this user may watch this course". `GET /api/enrollment/:courseId` returns `enrolled` when one is active. Manual grants today; payments will insert `source='payment'` rows with a UNIQUE `order_id`. Revoke never deletes (history kept).
- **`POST /api/lessons/:id/stream`**: free preview → plays for anyone; paid lesson → `needs_signin` / `locked` / `ready`. Lesson facts come from `src/data/courses.json` (same file as the site). `ready` returns a **Bunny Stream signed embed** that expires in 2 hours: `token = hex(SHA256(BUNNY_TOKEN_KEY + videoId + expires))`.
- **`lesson-videos.json`**: lesson id → Bunny video GUID. Empty now; a lesson without a video shows "coming soon".

| Endpoint | Who |
|---|---|
| `GET /api/admin/summary` · `/api/admin/signups` · `/api/admin/users` | admins |
| `POST /api/admin/access` `{email, courseId: 'c1'|'one-on-one', grant: true|false}` | admins |
| `POST /api/lessons/:id/stream` | anyone (server decides) |

| Env var (Render) | For |
|---|---|
| `ADMIN_EMAILS` | Comma-separated emails allowed into `/admin` (your Google login email) |
| `BUNNY_LIBRARY_ID`, `BUNNY_TOKEN_KEY` | Lesson video. Library → Security → enable embed token authentication → copy the "Token authentication key" (not the API key). Until set, lessons show "coming soon" |

Order to turn on: run `003_entitlements.sql` → set `ADMIN_EMAILS` on Render → push. Video later: Bunny account → upload a lesson → put its GUID in `lesson-videos.json` → set the two Bunny env vars.

## Lesson video — free tier (ffmpeg + private Cloudflare R2), replaces Bunny
Encrypted HLS: `scripts/encode-lesson.mjs` encrypts each lesson (AES-128, 720p + 360p, new IV per 6-second piece), saves the key to `lesson_keys`, uploads to a **private** R2 bucket and updates `lesson-videos.json`. The API serves the playlists and the key only to people allowed to watch; piece links are presigned and expire in 3 hours. Full rules: `ENROLLMENT-CONTRACT.md` §5. (The Bunny embed path still works if a lesson's entry is a plain Bunny GUID string, but it isn't used.)

| Endpoint | |
|---|---|
| `POST /api/lessons/:id/stream` | `ready` (kind `hls`, url = master playlist) / `needs_signin` / `locked` / `coming` |
| `GET /api/lessons/:id/master.m3u8` · `/:id/v0/index.m3u8` | Gated playlists (pieces → presigned R2 links) |
| `GET /api/lessons/:id/key` | Gated 16-byte AES key |

**Cloudflare setup (once):** R2 → create bucket `bhoothaddam-lessons` (keep public access OFF) → bucket Settings → **CORS policy**:
```json
[{ "AllowedOrigins": ["https://bhoothaddam.in", "https://www.bhoothaddam.in"], "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 86400 }]
```
R2 → **Manage API tokens** → create two tokens scoped to that bucket: **Object Read only** (for Render) and **Object Read & Write** (for your PC).

| Where | Vars |
|---|---|
| Render (waitlist-api) | `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` + `R2_SECRET_ACCESS_KEY` of the **read-only** token |
| Your PC `waitlist-api/.env.local` | same four with the **read & write** token (file is git-ignored) |

**Add a lesson:** `node waitlist-api/scripts/encode-lesson.mjs m1-l1 "C:\path\lesson.mp4"` → commit + push `waitlist-api/lesson-videos.json`. Re-running makes a new version with a new key.
Database: run `migrations/004_lesson_keys.sql` once.

## Payments — Razorpay (TEST mode until the owner says go)
Implements ENROLLMENT-CONTRACT §1–4. Prices come only from `src/data/site.json → pricing` on the server (`payments/pricing.js`): course ₹499 for the first 20 paid, ₹999 for the next 30, then ₹1,999; bundle ₹1,299 for 20, then ₹2,500; 1-on-1 ₹499. A request carrying any amount is rejected.

| Endpoint | |
|---|---|
| `POST /api/orders` `{productId}` | Signed in. Same open order back on double click / second tab (advisory lock + `idempotency_key`). Returns the Razorpay checkout payload |
| `POST /api/orders/:id/cancel` | Checkout closed without paying → stops "payment pending" (a later webhook still fulfils) |
| `POST /api/webhooks/razorpay` | RAW body, HMAC-SHA256 checked with `RAZORPAY_WEBHOOK_SECRET` before parsing. `payment.captured` / `order.paid` → ONE transaction: order paid + entitlement(s). Replays → `already`. Wrong amount → nothing. Unknown order → 200. `payment.failed` → failed |
| `POST /api/restore-access` `{reference}` | Looks the payment up AT Razorpay (`pay_…` or `order_…`), grants through the same transaction. Same reply whether found or not. 20/15 min per IP, 5/hour per reference |
| `GET /api/enrollment/:courseId` | `enrolled` · `payment_pending` (unpaid order < 30 min) · `payment_failed` (< 24 h) · `waitlisted` · `not_enrolled` |

Tables (`migrations/005_orders.sql`): `orders`, `audit_log` (grant / revoke / order / payment / restore events, append-only), entitlements unique per `(order_id, course_id)` so a bundle grants two. Also revokes Supabase anon/authenticated table privileges (RLS was already on with no policies).
Env (Render): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` — TEST keys (`rzp_test_…`). Razorpay dashboard → Webhooks → URL `https://api.bhoothaddam.in/api/webhooks/razorpay`, events `payment.captured`, `order.paid`, `payment.failed`, same secret.
Site: `site.json → paymentsOpen: false` keeps the waitlist. `true` shows Pay now (signed in) → Razorpay → polls the server ~2 min. Nothing is unlocked by the browser.

## Go-live switch + sessions (Dec 2026)
- **`PAYMENTS_OPEN`** (Render env, default off): server-side switch. Off → `POST /api/orders` / `create-order` answer 503 "Payments are not open yet", even with live keys, so nobody can buy by calling the API directly. Verify-payment, webhook and restore-access always stay on, so a payment already in flight is honoured. Go-live = `PAYMENTS_OPEN=true` on Render **and** `paymentsOpen: true` in `src/data/site.json`.
- **`GET /api/config`** → `{ paymentsOpen, emailSignIn, googleSignIn }` (no secrets). The site shows the email-code form automatically once `RESEND_API_KEY` + `MAIL_FROM` are set — no site.json change needed.
- **Sliding sessions:** `GET /api/me` extends the session to 30 days from now (at most once a day) and re-issues the cookie; never past 180 days from sign-in; revoked/expired sessions never come back.
- Site: a signed-in action that gets 401 → "Your session ended…" on `/login`, then back to the same page (`?next=`). A request slower than 3 s shows "Waking up the server, one moment…"; course pages ping `/api/config` on open to wake the API early.

## Instant access, devices, sign-out, admin orders (Dec 2026)
- **Instant access:** `verify-payment` (and the webhook's `payment.authorized`) captures an authorized payment immediately — only for the order's exact server-side amount — then grants access in the same transaction. No waiting for Razorpay auto-capture.
- **Max 4 devices:** a 5th sign-in signs out the least recently used session. `GET /api/sessions` (device label + date, no tokens), `POST /api/sessions/:id/revoke`, `POST /api/auth/signout-all`.
- **Sign out:** the session row is revoked and the HttpOnly cookie cleared; the site also forgets the account locally (header hint, notes) and turns off Google's auto-select.
- **Admin → Orders:** `GET /api/admin/orders` — buyer, product, amount, status, Razorpay payment id, plus paid revenue.

## Course delivery (Dec 2026) — publish lessons without a deploy
Lesson **structure** (modules, titles, free preview) stays in `src/data/courses.json`. Lesson **delivery** lives in the database (`migrations/006_course_delivery.sql`):
- `lesson_media` — the lesson's video (R2 folder + key version + duration), `draft`/`live`, optional `release_at` unlock date. Written by `scripts/encode-lesson.mjs` as **draft** (only admins can watch, with a DRAFT badge). Publish / unpublish / set the unlock date in **/admin → Content**. A re-upload makes a new version and goes back to draft. (`lesson-videos.json` is now only a legacy fallback.)
- `lesson_progress` — position + completed per student and lesson. The player resumes where they left off, saves every ~15 s and on pause, and marks done at 95% or "Mark as done". Done stays done.
- `lesson_resources` — files per lesson in the private bucket (`resources/<lesson>/<file>`), added with `node waitlist-api/scripts/upload-resource.mjs m1-l1 "C:\path\file.blend" "Title"`. Shown as short-lived links only to people who can watch the lesson.

| Endpoint | |
|---|---|
| `POST /api/lessons/:id/stream` | adds `scheduled` (+ `releaseAt`) and `draft` (admin preview) |
| `GET /api/progress?course=c1` · `POST /api/progress {lessonId, position, completed}` | progress (signed in; only lessons you can watch) |
| `GET /api/lessons/:id/resources` | download links (or just a count when locked) |
| `GET /api/admin/content` · `POST /api/admin/content/:lessonId {status?, releaseAt?}` | admin content control (audit-logged) |

Access rule (one place, `decide()` in `accounts/lessons.js`): no video / draft → coming; unlock date ahead → scheduled; free preview → everyone; else signed in + entitlement. Admins can watch drafts and scheduled lessons.

## Attachments + Downloads page (Dec 2026)
Files for viewers: project files, templates, skill files, PDFs. A file belongs to one lesson (`m1-l2`) or the **whole course** (`course:c1`), stored in the private bucket under `resources/<lesson or course-c1>/<file name>`.
- **Upload from the browser:** `/admin → Content → Attachments` — pick "Whole course" or a lesson, choose the file (≤ 500 MB), Upload. The browser sends the file **straight to R2** with a 15-minute signed link; the API then checks it arrived and records it. Delete removes the record and the file. Programs (`.exe .bat .sh .msi …`) are refused — zip them. All audit-logged.
- **Or from the PC:** `node waitlist-api/scripts/upload-resource.mjs course:c1 "C:\path\skills.zip" "Skills pack"` (or a lesson id).
- **Students:** `/downloads` lists every file — course-wide first, then by lesson. Enrolled students (and admins) get short-lived links; others see the list locked. Free-preview lesson files are open to everyone. The lesson page still shows its own files.

| Endpoint | |
|---|---|
| `GET /api/courses/:courseId/downloads` | grouped files; links only if allowed |
| `POST /api/admin/resources/upload-url {target, fileName, size}` | 15-min PUT link to the private bucket |
| `POST /api/admin/resources {target, key, title}` · `GET /api/admin/resources` · `POST /api/admin/resources/:id/delete` | record / list / delete |

**R2 setup for browser uploads:** the API's R2 token on Render must be **Object Read & Write** (scoped to the `bhoothaddam-lessons` bucket only), and the bucket's CORS rule must allow `PUT`:
`[{"AllowedOrigins":["https://bhoothaddam.in","https://www.bhoothaddam.in"],"AllowedMethods":["GET","HEAD","PUT"],"AllowedHeaders":["*"],"MaxAgeSeconds":86400}]`
(With a read-only token, uploads from the admin page fail and only the PC script works.)

## Live follower counts — `GET /api/stats` (Dec 2026)
Public, cached 1 hour on the server (browsers 10 min). The site shows these numbers with a "● Live" badge, falling back to `site.json → stats` for anything not configured. Keys stay on the server.

| Render env | Count | Notes |
|---|---|---|
| `YOUTUBE_API_KEY` (+ optional `YOUTUBE_HANDLE`, default `@bhoothaddam-3d`) | YouTube subscribers | Google Cloud API key with YouTube Data API v3 enabled. Restrict it to that API. |
| `META_ACCESS_TOKEN` + `IG_USER_ID` | Instagram followers | Instagram must be a Business/Creator account linked to the Facebook Page; use a long-lived Page access token from a Meta app (permissions: `instagram_basic`, `pages_read_engagement`). |
| `META_ACCESS_TOKEN` + `FB_PAGE_ID` | Facebook followers | Same token. |

The startup log line shows e.g. `stats youtube+instagram+facebook`. A failing source keeps its last good number; tokens are redacted from logs.

## Player deterrents + accounts without phone numbers
- Lesson player: pauses and covers the video when the page loses focus / is hidden / on Print Screen or Win+Shift+S; moving watermark (email + account code) every 6 s plus a faint tiled watermark. **A website cannot fully block screenshots or screen recording** — only DRM (Widevine/FairPlay, a paid service) blacks out captures, and only on some devices; a phone camera always works. The watermark makes any leak traceable to the account.
- Accounts are email / Google only: the profile asks for a name only, and waitlist numbers are no longer copied onto accounts. (The pre-launch waitlist form still asks for WhatsApp; it disappears once payments open.)
- `site.json → courseLaunch` ("2026-12-07"): "Videos go live on 7 December" on the course and checkout pages until that day.
