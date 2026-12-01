/**
 * The app's `Mailer` (core/messages.ts): sends an email through Brevo, by its
 * plain HTTPS API (https://developers.brevo.com/reference/sendtransacemail),
 * so it works on any host (engineering rule 11). Dane chose Resend on
 * 2026-10-30, then Brevo's free plan on 2026-11-30 (WC-315: "Let's roll with
 * the Brevo option"), because Resend's free plan would not add
 * `wavecenter.com`.
 *
 * Server only. The key, `BREVO_API_KEY`, is read when a message is sent and
 * never goes to the browser (engineering rule 3). Without it, there is no
 * mailer, and the Message form says the message was saved but not emailed.
 * A send Brevo refuses throws, so it is never reported as sent (rule 6).
 *
 * The email comes from a WaveCenter address (`MESSAGE_FROM`; Dane chose
 * `noreply@wavecenter.com` on 2026-11-01) and has no reply-to address: any
 * member may send, so a reply must not land in Dane's inbox or show anyone's
 * address. The text core writes names the sender and says to answer in
 * WaveCenter (Dane's "A", 2026-11-01). The domain is authenticated in Brevo
 * by docs/EMAIL_SETUP.md.
 *
 * `npm run email:test` (scripts/lib/emailTest.mjs) builds its request with
 * `brevoRequest` below, so the test email and a member's message are the
 * same call.
 */
import type { Mailer } from "../../core/messages.ts";

export const DEFAULT_FROM = "WaveCenter <noreply@wavecenter.com>";
export const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

/** `WaveCenter <noreply@wavecenter.com>` → Brevo's sender: `{ name, email }`. A bare address has no name. */
export function parseSender(from: string): { name?: string; email: string } {
  const m = from.trim().match(/^(.*?)\s*<([^<>\s]+)>$/);
  if (!m) return { email: from.trim() };
  const name = m[1].trim().replace(/^"(.*)"$/, "$1");
  return name ? { name, email: m[2] } : { email: m[2] };
}

/** The one HTTPS request that sends an email through Brevo. No reply-to is ever set. */
export function brevoRequest(
  key: string,
  email: { from: string; to: string; subject: string; text: string; html?: string },
): { url: string; init: RequestInit } {
  return {
    url: BREVO_URL,
    init: {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: parseSender(email.from),
        to: [{ email: email.to }],
        subject: email.subject,
        textContent: email.text,
        ...(email.html ? { htmlContent: email.html } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    },
  };
}

/** The Brevo mailer, or null when this copy of WaveCenter has no key for it. */
export function brevoMailer(): Mailer | null {
  const key = process.env.BREVO_API_KEY;
  if (!key) return null;
  const from = process.env.MESSAGE_FROM || DEFAULT_FROM;
  return {
    async send({ to, subject, text, html }) {
      const { url, init } = brevoRequest(key, { from, to, subject, text, html });
      let res: Response;
      try {
        res = await fetch(url, init);
      } catch {
        throw new Error("The email service could not be reached.");
      }
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        console.error(`mailer: Brevo refused an email: HTTP ${res.status} ${detail.split(key).join("[key hidden]").slice(0, 300)}`);
        throw new Error(`The email service refused the email (HTTP ${res.status}).`);
      }
    },
  };
}
