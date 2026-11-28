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
5. `public/og.png` is a simple generated share image (English only). Replace with a designed 1200×630 one.

## Notes
- Hero: Three.js lens (lazy-loaded, pauses off-screen, honours reduced-motion). UI sounds are synthesised in `src/sound.ts` (no audio files): pop on taps, boing on theme flip, ding / slide-whistle in the brief checker on Services. Header sound toggle is remembered.
- No prices anywhere – every pricing spot is "Contact us to discuss your project" (mailto).
