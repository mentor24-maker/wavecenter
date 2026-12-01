## 2026-11-30 — WaveCenter's own health check replaces the old doctor and loop tests (#271)

`npm run doctor` is the Mac Mini's health check. It asks Doppler which key
names WaveCenter holds (never the values) and says, for each key WaveCenter
needs, whether it is there. Then it asks the tracker whether the GitHub
repository it records is the one the loops open pull requests in.

Until today that check ran from the old copy of Spirality's code in the
`loop/` folder. Now it is WaveCenter's own code (`scripts/doctor.mjs` and
`scripts/door/doctor.mjs`), with a new door command,
`npm run wavecenter -- repo-check`. It also checks every key in one pass:
the website's keys and every lane's tracker sign-in. One key the old check
wrongly expected (a tracker sign-in for the website) is gone.

The old copy's own tests (`npm run test:loop`) are gone from the build gate.
The parts WaveCenter uses are already tested by WaveCenter's own tests; the
pull request lists which test replaces which.

Run for real on the Mini, the new check found two keys that are not in
Doppler yet: the Resend email key and the Supabase access token. They are
WC-310, which asks Dane for them, since only he can make a real key.
