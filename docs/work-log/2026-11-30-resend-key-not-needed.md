## 2026-11-30 — Add the two missing email keys so the doctor passes (#277)

WaveCenter's key check, `npm run doctor`, was failing on the Mac Mini because
two keys were not in Doppler. One of them, the Supabase access token the merge
lane uses to push the account-email designs, has since been added. For the
other, the Resend email key, Dane said "not yet for Resend only, switching to
Brevo (WC-315)". So the doctor's list now marks the Resend key as not needed
for now, with his words beside it, and the check passes. The key still shows
on the doctor's table so it is not forgotten, and the email setup guide says
Resend is on hold.
