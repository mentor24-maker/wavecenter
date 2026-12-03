/**
 * The logic behind `npm run email:test`: one test email through Brevo's
 * plain HTTPS API, built by the same `brevoRequest` `app/lib/mailer.ts` uses
 * for a member's message, reported in plain words. A refused send is a
 * failure with Brevo's own reason (engineering rule 6). The key is passed in
 * and never appears in any message.
 */
import { brevoRequest } from '../../app/lib/mailer.ts';

/**
 * The key `npm run email:test` sends with: Brevo's, from Doppler. One place
 * names it, so the script and the "missing" sentence cannot drift apart
 * (WC-315's review found the script still reading Resend's old key).
 */
export const KEY_NAME = 'BREVO_API_KEY';

/** The Brevo key from an environment (process.env in the script). */
export function keyFromEnv(env) {
  return env[KEY_NAME];
}

/** The address after `--to`, or an error sentence. */
export function parseTo(argv) {
  const i = argv.indexOf('--to');
  const to = i >= 0 ? argv[i + 1] : undefined;
  if (!to || to.startsWith('--')) return { error: 'Say who to send it to: npm run email:test -- --to you@example.com' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { error: `"${to}" does not look like an email address.` };
  return { to };
}

/**
 * Send one test email. Returns { ok: true, id } when Brevo accepted it, or
 * { ok: false, reason } with a plain sentence when it did not.
 */
export async function sendTestEmail({ key, to, from, fetchImpl = fetch }) {
  if (!key) {
    return { ok: false, reason: `${KEY_NAME} is missing from Doppler (wavecenter, dev), so no email can be sent. Add it as docs/EMAIL_SETUP.md step 3 says.` };
  }
  const { url, init } = brevoRequest(key, {
    from,
    to,
    subject: 'WaveCenter test email',
    text: 'This is a test email from WaveCenter (npm run email:test). If you can read it, email is working.',
  });
  let res;
  try {
    res = await fetchImpl(url, init);
  } catch {
    return { ok: false, reason: 'Brevo could not be reached. Check the internet connection and try again.' };
  }
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) {
    const why = (body && (body.message || body.code)) || 'no reason given';
    return { ok: false, reason: `Brevo refused the email (HTTP ${res.status}): ${redact(why, key)}` };
  }
  if (!body || !body.messageId) return { ok: false, reason: 'Brevo answered without a message id, so it is not certain the email was sent.' };
  return { ok: true, id: body.messageId };
}

/** Belt and braces: never echo the key, even if a reply quotes it. */
function redact(text, key) {
  return key ? String(text).split(key).join('[key hidden]') : String(text);
}
