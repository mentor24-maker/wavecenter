## 2026-11-30 — Switch WaveCenter email from Resend to Brevo's free plan (#278)

Resend would only add `wavecenter.com` on its paid plan, so Dane chose
Brevo's free plan instead (about 300 emails a day). WaveCenter's sender now
talks to Brevo: members' messages, meeting invitations and the
`npm run email:test` check all go through one shared Brevo request, reading
the key `BREVO_API_KEY`. The key stays on the server, and an email Brevo
refuses is still reported as not sent.

`npm run doctor` now expects `BREVO_API_KEY` in Doppler `dev` and `prd`
instead of the Resend key, so it will say `MISSING` until Dane adds it. The
click-by-click guide, `docs/EMAIL_SETUP.md`, is rewritten for Brevo: prove
WaveCenter owns the domain with records at GoDaddy (editing the one existing
SPF record rather than adding a second), make the API key and the separate
SMTP key Supabase uses for sign-in emails, and how to switch back. Turning
it on for sign-in emails is WC-270.
