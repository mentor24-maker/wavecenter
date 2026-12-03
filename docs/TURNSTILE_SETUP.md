# Switching on the bot check (Cloudflare Turnstile)

A click-by-click guide for Dane. When it is done, WaveCenter's four
signed-out forms (register, log in, resend the confirmation email, forgot
password) show a small Cloudflare check, and Supabase refuses any attempt
that did not pass it. Bots can no longer make WaveCenter send email to any
address they type, which is what got the old Brevo account suspended
(WC-320, WC-321).

**Words used here.** A *CAPTCHA* is a check that a visitor is a person, not a
program. *Turnstile* is Cloudflare's free one; most visitors never click
anything, it checks quietly. It has two keys: the *site key* is public (it
goes into the page, like a username), and the *secret key* is private (like a
password; only Supabase ever holds it).

**The order matters.** The site key goes into the website first, the secret
into Supabase second. Supabase's one switch covers password log-in too, so if
it were switched on before the forms show the check, every member who logs in
with a password would be locked out. Switching off goes the other way round:
Supabase first.

Three steps. Allow about 15 minutes. Only Dane does them: they need his
Cloudflare, Vercel and Supabase sign-ins, and the secret key is never typed
into a terminal or pasted into a chat.

---

## Step 1. Cloudflare: make the Turnstile site

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) (a free
   account is enough; any Cloudflare account works, the domain does not need
   to be on Cloudflare).
2. In the left menu, click **Turnstile** (under "Protect & Connect" or
   "Application security", depending on the menu), then **Add widget**
   (older screens: **Add site**).
3. Widget name: `WaveCenter`.
4. Hostnames: add `wavecenter.com` and `vercel.app`. A hostname here
   covers every address under it, so `wavecenter.com` covers
   `app.wavecenter.com`, and `vercel.app` covers the pull request previews
   (`app-wavecenter-git-<branch>-dane-of-earth.vercel.app`). Previews use the
   live Supabase accounts, so without `vercel.app` here, password log-in,
   register and password reset would all fail on every preview once step 3
   is done.
   If Cloudflare refuses `vercel.app`, leave it out and say so on the
   WC-321 ticket: the live site still works, but password log-in will not
   work on previews (Continue with Google still will).

   **What stops working on a local copy once step 3 is done.** Cloudflare's
   test keys work only against a *local* Supabase (see the end of this
   guide). A local copy run with Doppler's `dev` settings talks to the
   **live** Supabase, which refuses a test token, so password log-in,
   register and reset fail there; use Continue with Google, or a local
   Supabase. The same goes for `npm run check:tasks-rls`: it logs test
   members in to the live Supabase by password with no token
   (`scripts/check_tasks_rls.mjs`), so it stops working while the check is
   on. `npm run db:test` is not affected: it uses the private test
   database, where the check is off.
5. Widget mode: **Managed** (Cloudflare's recommended choice; it only asks a
   visitor to click when it is unsure).
6. "Would you like to opt for pre-clearance": **No**.
7. Click **Create**. The next page shows the **Site Key** and the **Secret
   Key**. Leave this page open; step 2 needs the first, step 3 the second.

## Step 2. Vercel: the site key, then a redeploy

1. Open the Vercel project `app-wavecenter` → **Settings** →
   **Environment Variables**.
2. Add one: Key `TURNSTILE_SITE_KEY`, Value the **Site Key** from step 1
   (it starts `0x`). Environments: **Production** and **Preview**. Click
   **Save**. (Not `NEXT_PUBLIC_`: the app reads it on the server and hands it
   to the page.)
3. Vercel bakes settings in when it builds (engineering rule 4), so the new
   key does nothing until a redeploy: **Deployments** → the newest
   Production deployment → **⋯** → **Redeploy** → **Redeploy**. Wait until it
   says **Ready**.
4. Check the forms. In a private window open
   [app.wavecenter.com/sign-in](https://app.wavecenter.com/sign-in). Under the
   password box you should see a small Cloudflare box that says "Success!"
   (or asks you to tick it). Log in with your email and password: you land on
   the home page, as before. Open
   [app.wavecenter.com/forgot-password](https://app.wavecenter.com/forgot-password)
   and [app.wavecenter.com/register](https://app.wavecenter.com/register):
   each shows the same box.

   If a page says **"The bot check could not load"**, a browser blocker is
   stopping `challenges.cloudflare.com`; try another browser before going on.
   Do not do step 3 until the box shows on all three pages.

## Step 3. Supabase: the secret key switches the check on

1. Open the Supabase project **wavecenter** →
   [Authentication → Attack Protection](https://supabase.com/dashboard/project/dewzjgnydxwwblfuvyhb/auth/protection)
   (older dashboards: Authentication → Settings → Bot and Abuse Protection).
2. Turn on **Enable Captcha protection**. Provider: **Turnstile by
   Cloudflare**. Captcha secret: the **Secret Key** from step 1. Click
   **Save**.
3. Check it, in a private window: log in at
   [app.wavecenter.com/sign-in](https://app.wavecenter.com/sign-in) with your
   email and password. You land on the home page. Then on
   [app.wavecenter.com/forgot-password](https://app.wavecenter.com/forgot-password)
   ask for a reset link for your own address: the page says the link is on its
   way, and the email arrives.

Then open a pull request preview (any open pull request's Vercel link) and
log in there with your password too: it should work the same. If it is
refused, `vercel.app` is missing from step 1's hostnames.

If log-in says **"The bot check did not pass, so you are not logged in"**
every time, the secret does not match the site key: copy the Secret Key from
Cloudflare again, or switch off (below) and ask an agent session to look.

## Switching it off

1. Supabase first: Attack Protection → turn off **Enable Captcha
   protection** → **Save**. From that moment forms work without the check.
2. Then, if the box should disappear too: Vercel → Environment Variables →
   delete `TURNSTILE_SITE_KEY` → redeploy. With no site key, the forms look
   and work exactly as they did before WC-320.

Never do these the other way round: a site with no box and Supabase still
asking for a token refuses every password log-in.

## Not covered by the check

- **Continue with Google**: Supabase does not ask for a token there; Google
  does its own checks.
- Forms only signed-in members can use (profile, set a new password): bots
  cannot reach them.

## For agent sessions: testing on a local copy

`supabase/config.toml` is never edited for this (any edit there pushes the
account emails to live at merge, and `npm run db:test` logs in with a
password and no token). Use a throwaway copy of the local stack
(memory: "Throwaway Supabase stack") with, in its copy of `config.toml`:

```toml
[auth.captcha]
enabled = true
provider = "turnstile"
secret = "1x0000000000000000000000000000000AA"   # Cloudflare's always-pass test secret
```

and run the app with `TURNSTILE_SITE_KEY=1x00000000000000000000AA`
(Cloudflare's always-pass test site key, which works on `localhost`). Swap
the secret for `2x0000000000000000000000000000000AA` (always fails) to see
every form's "did not pass" message. Cloudflare publishes these test keys in
its Turnstile docs, "Testing".
