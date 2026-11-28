## 2026-11-28 — Email designs never reach the live project: push them on merge (#237)

The new look for WaveCenter's three account emails (WC-257) was merged, but
it only lived in the repository: the live Supabase project, which actually
sends the emails, still had Supabase's plain defaults, because getting the
designs there was a hand-paste step nobody had done. Dane noticed on
2026-11-27 when a reset email arrived looking plain.

Now the relay does it on every merge that changes an email design or its
subject. Just before merging, after the existing database step, it sends the
three designs, their subjects and the sender name to the live project and
reads each one back. If anything does not match, nothing is merged and the
ticket says which piece failed. `npm run emails:check` shows whether live
matches the repository, and `npm run emails:push` sends it by hand, for the
first sync.

It needs one new secret in Doppler, a Supabase personal access token
(`SUPABASE_ACCESS_TOKEN`), which is not there yet. Until it is, merges that
do not touch emails go through as before, and a merge that does touch one
stops and says the token is missing.
