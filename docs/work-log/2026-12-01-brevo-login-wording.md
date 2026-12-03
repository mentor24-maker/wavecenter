## 2026-12-01 — Email guide: Brevo SMTP login can be the account's own email (#279)

While following the email guide, Dane saw his own email address as Brevo's
SMTP "Login", but the guide said the Login is never your own email. It
can be: older Brevo accounts (like WaveCenter's, made in 2023) use the
account's own email, while newer ones get an address ending
`@smtp-brevo.com`. The guide now says to copy the Login exactly as Brevo
shows it, whichever form it takes, so the next person is not stopped by the
same doubt. Wording only; nothing on Brevo or Supabase changed, and no real
address was added to the public guide.
