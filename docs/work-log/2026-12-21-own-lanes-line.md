## 2026-12-21 — Add the own-lanes line so Spirality cannot take WaveCenter's lanes (#329)

The "lanes" are the background workers on the Mini that build, review and
merge WaveCenter's tickets. On 2026-12-11 Spirality's installer moved them
onto Spirality's code without WaveCenter being asked. Spirality has since
added a way to say "this project runs its own lanes", and this adds that line
to WaveCenter's settings file. Spirality's installer now refuses to install,
remove or rename WaveCenter's lanes, even when told to take them over.

WaveCenter's own command tool rejects any setting it does not know, so it had
to learn the new one in the same change, or every command would have stopped.
It also rejects a blank value, which would have switched the guard off
without anyone noticing.

The same line also stops two other Spirality tools (release naming and lane
sign-in setup) from acting on WaveCenter. Nothing in WaveCenter uses them.
