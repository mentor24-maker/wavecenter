/**
 * The bot check on the signed-out forms (Cloudflare Turnstile, WC-320).
 * Plain TypeScript, no framework, so it can be tested on its own.
 *
 * Two keys. The **site key** is public: it goes into the page, which shows
 * Cloudflare's check and puts the answer (a one-time token) into the form.
 * The **secret key** lives only in Supabase's settings, never here: Supabase
 * checks the token with Cloudflare before it sends an email or logs anyone
 * in. Setup: docs/TURNSTILE_SETUP.md.
 */

/** The form field Turnstile writes its token into. */
export const TURNSTILE_FIELD = "cf-turnstile-response";

/** Cloudflare's script for the check, loaded only on pages that show it. */
export const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * The site key, read when a request arrives (not at build), or null when
 * this copy of WaveCenter has none. With none, the forms show no check and
 * work exactly as before, which is how the code can ship before the keys exist.
 */
export function turnstileSiteKey(env: Record<string, string | undefined> = process.env): string | null {
  const key = env.TURNSTILE_SITE_KEY?.trim();
  return key ? key : null;
}

/**
 * The token a submitted form carries, for Supabase's `captchaToken`, or
 * undefined when it has none. A missing token is not refused here: Supabase
 * decides. That keeps log-in working while the site key is live but
 * Supabase's check is not switched on yet.
 */
export function captchaToken(formData: { get(name: string): unknown }): string | undefined {
  const token = formData.get(TURNSTILE_FIELD);
  return typeof token === "string" && token.trim() ? token.trim() : undefined;
}
