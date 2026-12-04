// Terms, Privacy, Refund & Cancellation. Written from what the site actually does (Google sign-in, Razorpay,
// encrypted course video, progress, 4-device limit). Business details live in site.json → legal.
// Policy (owner, 5 Dec): all sales final, lifetime access. Business name everywhere = "Bhoothaddam" only.
import { useEffect, type ReactNode } from 'react';
import { site, Link } from './lib';

type Legal = { operator: string; city: string; updated: string };
const L = (site as unknown as { legal: Legal }).legal;
const mail = <a href={`mailto:${site.email}`}>{site.email}</a>;

function Doc({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} — Bhoothaddam`; }, [title]);
  return (
    <section><div className="wrap narrow legal">
      <h1 className="h1s">{title}</h1>
      <p className="muted small">Last updated: {new Date(L.updated).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} · Operated by {L.operator}, {L.city}, India · Contact: {mail}</p>
      {children}
      <p className="muted small">See also: <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link> · <Link to="/refunds">Refund &amp; cancellation</Link></p>
    </div></section>
  );
}

export function Terms() {
  return (
    <Doc title="Terms of use">
      <h2>1. What you're buying</h2>
      <p>Bhoothaddam sells online courses (recorded video episodes with downloadable files, called "skill files") and 1-on-1 video sessions. Prices are shown in Indian Rupees on the course and checkout pages and are charged through Razorpay. <b>Once bought, it's yours for life:</b> lifetime access to the course you paid for, with no renewal or subscription, including episodes and updates added to it later. <b>All sales are final</b> — see the <Link to="/refunds">refund policy</Link>.</p>
      <h2>2. Your account</h2>
      <p>You sign in with Google. One purchase is for one person. You can be signed in on up to 4 devices at once; signing in on a fifth signs out the device used least recently. Don't share your account.</p>
      <h2>3. Allowed use</h2>
      <p>Videos, skill files and other course material are for your personal learning and for making your own videos. You may not download, record, copy, re-upload, resell or share the course videos or files. Each video carries a watermark tied to your account; accounts that leak course material are closed without a refund.</p>
      <h2>4. Release dates</h2>
      <p>Some episodes are released on a schedule. The course page shows which episodes are available and when the rest unlock.</p>
      <h2>5. No guarantees</h2>
      <p>We share what worked for us, with real numbers, but we can't guarantee followers, views, income or any other result.</p>
      <h2>6. 1-on-1 sessions</h2>
      <p>After you pay for a 1-on-1 we email you within 24 hours to agree a time. Sessions are 30 minutes over video call. You can move your session once if you tell us at least 24 hours before; a missed session without notice is not rescheduled.</p>
      <h2>7. Changes and contact</h2>
      <p>We may update these terms; the date above shows the latest version. Questions: {mail}. These terms are governed by the laws of India.</p>
    </Doc>
  );
}

export function Privacy() {
  return (
    <Doc title="Privacy policy">
      <h2>What we collect</h2>
      <ul>
        <li><b>Account:</b> your name and email address from Google when you sign in.</li>
        <li><b>Purchases:</b> what you bought, the amount, date and Razorpay's order/payment IDs. Card, UPI and bank details are handled by Razorpay; we never see or store them.</li>
        <li><b>Learning progress:</b> which episodes you watched and where you stopped, so you can continue.</li>
        <li><b>Sign-in sessions:</b> a secure sign-in cookie and the browser/device type (for the 4-device limit and the "your devices" list).</li>
        <li><b>Waitlist (if you joined before launch):</b> the name and WhatsApp number you gave.</li>
      </ul>
      <h2>How we use it</h2>
      <p>To give you access to what you bought, keep your progress, prevent account sharing and piracy (your email appears as a watermark on course videos you watch), answer support requests, and contact you about your purchase. We don't sell your data and don't use advertising trackers on the course pages.</p>
      <h2>Who processes it</h2>
      <p>Google (sign-in), Razorpay (payments), Supabase (database), Render (servers) and Cloudflare (video and file storage).</p>
      <h2>Your choices</h2>
      <p>You can sign out of all devices from your account page. To get a copy of your data or delete your account, email {mail}; purchase records may be kept as long as tax law requires.</p>
      <h2>Cookies</h2>
      <p>We use one essential sign-in cookie, plus your language, theme and sound preferences saved in your browser.</p>
    </Doc>
  );
}

export function Refunds() {
  return (
    <Doc title="Refund & cancellation policy">
      <h2>All sales are final</h2>
      <p>Bhoothaddam courses and 1-on-1 sessions are digital and are delivered the moment you pay, so <b>we do not offer refunds or cancellations</b> once a purchase is complete. Please read the course page, the syllabus and the free preview (where available) before you buy.</p>
      <h2>Lifetime access</h2>
      <p>What you buy is yours for life: no expiry, no renewal, and every episode or update later added to that course is included at no extra cost.</p>
      <h2>Payment errors are always fixed</h2>
      <p>If you were charged twice for the same order, or money left your account but you didn't get access, that isn't a refund request — it's our error. Use "Restore access" on your account page with the Razorpay payment ID, or email {mail}. If access can't be given, the duplicate or failed charge is returned to the original payment method through Razorpay (usually 5–7 working days).</p>
      <h2>1-on-1 sessions</h2>
      <p>Not refundable. You can move your session once with at least 24 hours' notice.</p>
      <h2>Delivery</h2>
      <p>Everything is delivered online on this website; course access starts right after payment. Nothing is shipped.</p>
    </Doc>
  );
}
