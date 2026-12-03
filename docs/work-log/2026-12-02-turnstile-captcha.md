## 2026-12-02 — Bots can make WaveCenter send email: add a CAPTCHA to sign-up and password reset (#284)

Anyone, including a program, could type any address into WaveCenter's
signed-out forms and make it send email. A form like that is why Brevo
suspended sending on Dane's old account. This change adds a free bot check
from Cloudflare (Turnstile) to the four signed-out forms: register, resend
the confirmation email, forgot password, and log in.

Nothing changes yet. The check only appears once the public "site key" is
set on the live site, and Supabase only starts demanding it once the
private "secret key" is put into Supabase. Those two steps are the next
ticket, WC-321, which follows the new guide `docs/TURNSTILE_SETUP.md`. Log-in
is covered too because Supabase's one switch covers password log-ins, so
without it every password log-in would stop working the moment the check
went on.

When the check refuses someone, each form now says so in plain words
("The bot check did not pass, so no email was sent. Try again.") and never
pretends an email went out. A refused try can be made again straight away,
without reloading the page. Tested on a throwaway local copy of Supabase
with Cloudflare's test keys: with an always-failing key, no form sent a
single email.
