# Enrollment & video-access contract

Status: **implemented** (payments in Razorpay TEST mode, behind `site.json → paymentsOpen`; see waitlist-api/README.md). Original note: Today the site only runs a waitlist (`src/core/enrollment.ts` mock). No payment, no real auth, no videos.
When payments are added, the UI must not change — only the providers behind `src/core/auth.ts`, `src/core/enrollment.ts`, `src/core/stream.ts`.

## 1. Rules (non-negotiable)
1. **The server is the single source of truth.** The browser never decides who is enrolled.
2. **Enrollment flips to `enrolled` ONLY after the payment provider's server-side confirmation (webhook)** is received and verified (signature check). Never from a redirect/return URL, a query string, localStorage, or anything the client sends.
3. **Idempotent and retry-safe.** The same payment can enroll a user at most once; the same webhook delivered N times has the effect of once.
4. **No half-enrolled users.** Payment record + enrollment record are written in ONE database transaction. A failed/abandoned payment leaves `not_enrolled` or `payment_failed`, never a partial grant.
5. **The client confirms, it doesn't assume.** After checkout it polls the server until a terminal state.
6. **There is always a way back in:** "Restore access" for a user who paid but isn't in.

## 2. States (exactly what `EnrollmentState` and `StatusPanel` implement)
| State | Meaning | UI today |
|---|---|---|
| `not_enrolled` | Nothing on record | "Join the waitlist" + form |
| `waitlisted` | Left name + WhatsApp (**today's terminal state**) | "You're on the waitlist ✓" |
| `payment_pending` | Order created, webhook not received yet | "Confirming your payment… don't pay again" + "Check again" |
| `payment_failed` | Provider reported failure / order expired | "Payment didn't complete — nothing was unlocked" + "Restore access" |
| `enrolled` | Verified entitlement exists | "You're in ✓" + "Start lesson 1" |

Allowed transitions: `not_enrolled → waitlisted | payment_pending`, `waitlisted → payment_pending`, `payment_pending → enrolled | payment_failed`, `payment_failed → payment_pending` (retry = new order, new idempotency key), `enrolled` is terminal (refunds are handled server-side by revoking the entitlement).
Use the Preview bar (dev server or `?preview`) to see every state today.

## 3. Checkout flow (future)
1. Client calls `enroll({ productId, … })` → server creates an **order** (`order_id`, `user_id`, `product_id`, amount from server-side price table, `status=created`) and returns the provider's checkout payload. **Prices come from the server's table (mirrors `site.json → pricing`); the client never sends an amount.**
2. User pays at the provider. The provider redirects back — **this redirect proves nothing**.
3. Provider POSTs a webhook to `POST /api/webhooks/<provider>`. Server: verify signature → load order by provider order id → inside one transaction: if order already `paid`, return 200 (idempotent); else mark `paid`, insert `entitlements(user_id, course_id, order_id UNIQUE)`, return 200. Unique constraint on `order_id` / provider payment id makes duplicates harmless.
4. Client, after the redirect, shows `payment_pending` and calls `confirm(courseId)` (→ `GET /api/enrollment/:courseId`) with backoff (e.g. 2s, 3s, 5s … up to ~2 min). Stops on `enrolled` or `payment_failed`. If still pending at the limit, show "Check again" + "Restore access" (it keeps polling safely — never re-charges).
5. Double-click / second tab / back button: creating an order twice for the same user+product while one is `created`/`pending` returns the existing order (idempotency key = `user_id + product_id + attempt`).

## 4. Restore access
`restoreAccess({ email?, whatsapp?, paymentRef? })` → server looks the payment up **at the provider** by reference (not by trusting the client), and if a verified paid order exists without an entitlement, creates it via the same transactional path as the webhook. Returns a generic message either way (don't reveal whether an email has an account). Rate-limited.

## 5. Video delivery (built: encrypted HLS in a private Cloudflare R2 bucket)
- **Never a file.** No MP4 in `public/`, no file URL in page source, no `<video src="….mp4">`. `assertStreamUrl()` in `src/core/stream.ts` rejects anything that isn't an `.m3u8` manifest.
- **Encrypted at rest.** `waitlist-api/scripts/encode-lesson.mjs` (ffmpeg) cuts each lesson into 6-second pieces at 720p + 360p, **AES-128 encrypted** with a fresh random key and a new IV per piece. The key goes only to the database (`lesson_keys`), never to R2 or git. The bucket is **private** (no public URL).
- `getLessonStream(lessonId)` → `POST /api/lessons/:id/stream`. Server checks: lesson is a free preview, or signed in **and** an active entitlement for its course. Then `{ status:'ready', kind:'hls', url }` (the API's master playlist), else `needs_signin` / `locked` / `coming`.
- **Every request re-checks access:** master playlist, each variant playlist and the **key** (`GET /api/lessons/:id/key`) are API endpoints behind the same check. Piece links in the variant playlist are **presigned R2 URLs that expire in 3 hours**. A shared link stops working; a downloaded piece without the key is unplayable.
- Free-preview lessons are open to everyone (marketing); every paid lesson is gated identically.
- Player: hls.js sends the login cookie only to the API (playlists + key), never to R2. `controlsList="nodownload noremoteplayback nofullscreen"`, right-click disabled, own fullscreen button that fullscreens the box so the watermark stays visible.
- **Watermark:** the viewer's email floats faintly over the video and moves every 12 s. It can't stop screen recording (nothing can) but makes a leak traceable to the account.
- Limits (honest): no DRM. A signed-in, enrolled viewer with developer tools can extract the key for lessons they're allowed to watch. The protection is against link sharing, downloaders and non-paying viewers, plus traceable leaks.
- The UI hint `useLessonAccess()` only chooses which message to show. It is not security.

## 6. Out of scope right now
- 1-on-1 scheduling/booking (the payment path exists; booking does not).
- DRM. Live Razorpay keys until the owner says go.

## 7. Backend checklist (when you build it)
Tables: `users`, `orders`, `entitlements (UNIQUE order_id)`, `waitlist`. Endpoints: auth (email OTP / Google), `GET /api/enrollment/:courseId`, order create, webhook, `POST /api/lessons/:id/stream`, restore-access. Secrets only in server env, never in the client bundle.
