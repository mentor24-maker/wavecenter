## 2026-12-23 — WaveCenter's lanes move to the other Claude account at the cutoff (#332)

Until now, when a lane found its Claude account at the usage cutoff it simply
slept until the reset, even though a second Claude account sat unused. Now the
lane's runner looks at every stored account (the Doppler secrets named
`CLAUDE_CODE_OAUTH_TOKEN_<ACCOUNT>`), starts with the one `CLAUDE_ACCOUNT`
names, and checks its usage. If it is at the cutoff, the runner notes that in a
small shared file in the log folder (account names and reset times only, never
a token) and tries the next one. Only when every account is over does the lane
sleep, until the earliest reset. A pass that Claude's own limit closes marks
its account out the same way. With no accounts stored, nothing changes. The log
line under each START now says which account the pass signed in to.
