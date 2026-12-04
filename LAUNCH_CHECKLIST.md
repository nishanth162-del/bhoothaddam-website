# Course launch checklist (for Ash / Ash's agent)

Branch: `launch-payments` (not merged). It contains: encrypted lesson video on Cloudflare R2 + watermark, Razorpay payments (orders, checkout, verify-payment, webhook, restore-access), audit log, PII-safe logs. 36 tests pass (`npm test --prefix waitlist-api`).
Database: Supabase migrations **001–005 are already applied**. Do not re-run them by hand unless told; they are re-run safe.
Rules: never print or commit secrets. Secrets go only in Render → `bhoothaddam-waitlist-api` → Environment. Never push straight to `main` without the owner's OK — `main` auto-deploys to bhoothaddam.in.

## A. Merge + deploy (test mode)
1. Open a PR `launch-payments` → `main`. Review the diff. Do not change `src/data/site.json → paymentsOpen` (keep `false`).
2. **Before merging**, set on Render (`bhoothaddam-waitlist-api` → Environment), then save:
   - `RAZORPAY_KEY_ID` = the owner's **test** key id (`rzp_test_…`)
   - `RAZORPAY_KEY_SECRET` = the matching test secret
   - `RAZORPAY_WEBHOOK_SECRET` = a new long random string (same value goes in step 3)
3. Razorpay dashboard (**Test mode**) → Settings → Webhooks → Add:
   URL `https://api.bhoothaddam.in/api/webhooks/razorpay` · events `payment.captured`, `order.paid`, `payment.failed` · secret = the value from step 2.
4. Merge the PR. Render redeploys the site and the API.
5. Check the API log line after deploy starts with `accounts:` and ends `payments ON (test)` (no "webhook OFF").
6. Smoke checks (expected result in brackets):
   - `curl https://api.bhoothaddam.in/healthz?deep=1` → `{"ok":true,"db":true}`
   - `curl -X POST https://api.bhoothaddam.in/api/orders -H "Origin: https://bhoothaddam.in" -H "Content-Type: application/json" -d '{"productId":"course"}'` → 401 "Please sign in first."
   - `curl -X POST https://api.bhoothaddam.in/api/webhooks/razorpay -H "Content-Type: application/json" -d '{}'` → 400 "bad signature"

## B. One test payment on the real site
`paymentsOpen` is false on the live site, so test with a temporary preview, or briefly set `paymentsOpen: true` in a test branch deployed to a Render preview — **not** on main.
- Sign in → course checkout → Pay now → Razorpay **Test Mode** → test card `5267 3181 8797 5449`, any future expiry, any CVV, OTP `123456`.
  (Netbanking opens a popup; UPI shows only a QR in test mode.)
- Expect: "You're in ✓". In `/admin` → Accounts, that user shows "Course ✓".
- In Razorpay Test dashboard → Webhooks, the delivery shows **200**.
- Supabase: `orders` has one `paid` row; `audit_log` has `order_created` + `payment_captured`.

## C. Lesson video (free tier, Cloudflare R2)
1. Cloudflare → R2 → create bucket `bhoothaddam-lessons`, public access **off**.
2. Bucket → Settings → CORS policy:
   `[{"AllowedOrigins":["https://bhoothaddam.in","https://www.bhoothaddam.in"],"AllowedMethods":["GET","HEAD","PUT"],"AllowedHeaders":["*"],"MaxAgeSeconds":86400}]`
3. R2 → Manage API tokens → two tokens scoped to that bucket:
   - **Object Read & Write** (this bucket only) → Render: `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` — write is needed for uploading attachments from /admin
   - **Object Read & Write** → owner's PC only, in `waitlist-api/.env.local` (git-ignored)
4. Run `migrations/006_course_delivery.sql` once. Owner's PC: `node waitlist-api/scripts/encode-lesson.mjs m1-l1 "C:\path\lesson.mp4"` → it lands as a **draft** → watch it on `/lesson/m1-l1` as admin → **/admin → Content → Publish**. No commit or deploy needed.
5. Check: `/lesson/m1-l1` plays for anyone (free preview); a paid lesson plays only for a user with access, with their email watermark.

## D. Go live (only when the owner says go)
0. Render → `bhoothaddam-waitlist-api` → `PAYMENTS_OPEN=true` (server switch; until then `POST /api/orders` answers 503 even with live keys). The site flag `paymentsOpen` must ALSO be flipped (step 4).
1. Razorpay account activation (KYC) approved.
2. Razorpay **Live mode** → generate live keys → put them on Render replacing the test ones (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`).
3. Live-mode webhook (same URL + events) with its own new secret → `RAZORPAY_WEBHOOK_SECRET` on Render.
4. PR: `src/data/site.json` → `"paymentsOpen": true`. Merge.
5. Owner makes one small real purchase; confirm "You're in ✓", `/admin`, Supabase `orders`, webhook 200.
6. Regenerate the old test key secret in Razorpay (it was shared in chat).

## Optional
- Email-code sign-in: Resend account, verify the sending domain, Render `RESEND_API_KEY` + `MAIL_FROM`, then `site.json → emailSignIn: true`.
- 1-on-1 scheduling/booking is not built (payment works; booking is manual).

Docs: `waitlist-api/README.md` (every endpoint + env var), `ENROLLMENT-CONTRACT.md` (rules).
