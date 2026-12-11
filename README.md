# Bhoothaddam website (revamp)

Vite + React + TypeScript. Deploys on Render (static site, auto-deploy on push to `main`). No GitHub Pages.

## Run
```
npm install
npm run dev        # local
npm run build      # vite build + prerender (per-page titles, Open Graph tags, sitemap.xml)
```
Render settings: Build `npm install && npm run build` · Publish directory `dist`.
`npm run build` writes a real HTML file per route (`dist/v/<slug>/index.html` etc.), so deep links and WhatsApp previews work without a rewrite rule.

## Round 4 (29 Nov 2026): courses architecture + premium pass
- **Public site unchanged in speed:** still static + prerendered. The course app (`src/app/`, `src/core/`) is **code-split** (`React.lazy`) and only downloaded on `/courses`, `/course/:slug`, `/lesson/:id`, `/checkout/:slug`, `/account`. A nav link "Courses" (prefetches on hover) is the only change to the public header.
- **Interfaces with mock providers (no real data):** `src/core/auth.ts`, `src/core/enrollment.ts`, `src/core/stream.ts` (`getLessonStream` stub → always locked). Swap the one `export const …` line in each file to plug in real providers later.
- **Prices:** `site.json → pricing` only (course ₹999, founding ₹499 first 20, 1-on-1 ₹499/30 min, bundle ₹1,299). Components never hardcode them. Display only: **no payment code of any kind**. (Services pages stay price-free.)
- **Course data:** `src/data/courses.json` (placeholder modules/lessons: title, duration, free-preview/locked flags). The 10 module titles and 30 lesson titles are **my draft placeholders** – rewrite them to your real syllabus. No lesson video exists; locked/placeholder states are labelled honestly ("date TBA", "new lessons added weekly").
- **Checkout = waitlist only** (name + WhatsApp → Formspree, or the visitor's email app until `formEndpoint` is set).
- **Contract:** `ENROLLMENT-CONTRACT.md` (server-confirmed, idempotent, restore-access, HLS-only streaming). The UI already matches its 5 states.
- **Preview mode:** on the dev server, or after visiting any URL with `?preview`, a yellow bar lets you sign in (fake) and flip every enrollment state. Mock only; delete `PreviewBar` when real auth lands.
- **Views rule (round 3):** per-video view counts are never rendered; only overall `stats.totalViews` ("4.7M+"). `igViews` stays in `videos.json`, unused.
- **Honesty block** appears on every course page (no guarantees; verified numbers only: IG followers + 4.7M+ total views). I left the single "2.7M reel" out because round 3 forbids per-video views; add one line in `Honesty()` if you want it.
- **New dependency:** `hls.js` (loaded lazily, only when a real stream exists). Run `npm install` to update the lockfile.

## Round 2 (29 Nov 2026) – what changed
- **English is the default**; EN / తెలుగు toggle in the header and footer, remembered in localStorage. Prerendered titles/OG are English-first with Telugu alongside.
- **Facebook (Bhoothaddam D)** is in every handle row: header, hero buttons, footer, Services, About, JSON-LD. `site.json` → `facebook` (share link) and `facebookCanonical`. Followers: `stats.facebookFollowers`.
- **Draggable lens hero** (`src/LensStage.tsx`): a real frame from the latest Short (its YouTube thumbnail, or its `still`), with a magnifying glass you drag over it (finger, mouse or arrow keys). Inside the glass the same frame is drawn 2.2× bigger. No 3D library.
- Design (Dec 2026 redesign): dark editorial look, turmeric accent `#f5b301`, Anek Telugu for headings, Inter + Noto Sans Telugu for text. Real numbers as type (`site.json` → `highlights`), thumbnails cropped to the picture (no YouTube bars), first-person copy. Sounds are off until the visitor turns them on in Settings.
- **Reveal bug guarded**: the observer watches the unclipped `<section>` and adds `.in` to the inner `.reveal` (never observe an element that hides itself). Mobile hero bottom padding stays 64px.
- **Real stills:** drop JPGs in `public/stills/` and set `"still": "/stills/name.jpg"` on a video in `videos.json`. It is used for cards, the hero lens and the poster. No stills are included; without one, the YouTube thumbnail is used.

## Merging into your live repo (commit d070364b)
Your repo already has changes this zip doesn't know about. **Keep your versions of:** `src/data/videos.json` (real reel URLs), `public/favicon.svg`, `public/robots.txt`, `.oxlintrc.json`, `.gitignore`. For `package.json` only add `"hls.js": "^1.5.17"` to dependencies, then `npm install`. Take everything else. If you keep your `videos.json`, nothing breaks: `still` is optional.

## The two files you edit
- `src/data/site.json` – links, email, **channel stats** (followers, subs, top-reel views, `asOf` date), Formspree endpoint, the six sponsorship formats and the refusals list.
- `src/data/videos.json` – one entry per video. **Newest first**: the first published entry is shown as "Latest video" on Home.

Add a video = add one object:
```json
{ "id": "B07", "slug": "my-slug", "status": "published", "format": "short", "category": "tech", "featured": true,
  "title": { "te": "…", "en": "…" }, "ytId": "YOUTUBE_ID", "igUrl": "https://instagram.com/reel/…", "igViews": 1234,
  "summary": { "te": "…", "en": "…" },
  "facts": [ { "value": "940", "unit": "nm", "label": { "te": "…", "en": "…" } } ],
  "sources": [ { "name": "IMD", "url": "https://…" } ] }
```
- `category`: body · tech · engineering · nature · everyday · stories
- `format`: `short` (9:16) or `long` (16:9) · `status`: `published` or `coming`
- Empty `ytId` shows a "Watch on Instagram" button instead of an embed. YouTube embeds load only on click.

## Before launch
1. **Form:** create a Formspree form and paste its URL into `formEndpoint` in `site.json`. Until then the form opens the visitor's email app addressed to contact@bhoothaddam.in.
2. **Placeholders:** every video has an empty `ytId`, and `igUrl` points at the profile. Add real IDs and reel links. Facts/sources are empty except the TV-remote example (typical IR values, marked "verify") – fill in sourced numbers before publishing.
3. **B01 YouTube views:** not on file, so none are printed. Verify before adding.
4. **Existing repo:** this zip is the full project. Merge with your repo rather than overwriting blindly:
   keep your own `public/favicon.svg` if it differs from the one here, and bring over any Astryx imports you still want.
5. `public/og.png` is the 1200×630 share image (English only) used for WhatsApp/Instagram link previews of every page without its own video thumbnail. Replace it with a designed one any time; keep the same size and name.

## Notes
- Hero: the lens over a real video frame (see above). UI sounds are synthesised in `src/sound.ts` (no audio files), off by default: pop on taps, boing on theme flip, ding / slide-whistle in the brief checker on Services. The sound setting is remembered.
- No prices anywhere – every pricing spot is "Contact us to discuss your project" (mailto).
