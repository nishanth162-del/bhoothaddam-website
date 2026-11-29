// Outside services used by sign-in. Each one reports `ready: false` when its env vars are missing,
// and the matching endpoint answers 503 "not available yet" instead of crashing the whole service.
import { OAuth2Client } from 'google-auth-library';

/** Sends login codes through Resend (resend.com). Env: RESEND_API_KEY, MAIL_FROM (e.g. "Bhoothaddam <login@bhoothaddam.in>"). */
export function createMailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, fetchImpl = fetch } = {}) {
  return {
    ready: !!(apiKey && from),
    async sendLoginCode({ to, code }) {
      const text = `Your Bhoothaddam sign-in code is ${code}\n\nమీ భూతద్దం సైన్-ఇన్ కోడ్: ${code}\n\nIt works for 10 minutes. If you didn't ask for it, ignore this email.`;
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject: `${code} is your Bhoothaddam sign-in code`, text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`Resend HTTP ${r.status}`);
    },
  };
}

/** Verifies Google ID tokens (signature, expiry, audience). Env: GOOGLE_CLIENT_ID. */
export function createGoogleVerifier({ clientId = process.env.GOOGLE_CLIENT_ID } = {}) {
  const client = clientId ? new OAuth2Client() : null;
  return {
    ready: !!clientId,
    async verify(idToken) {
      const ticket = await client.verifyIdToken({ idToken, audience: clientId });
      return ticket.getPayload();
    },
  };
}
