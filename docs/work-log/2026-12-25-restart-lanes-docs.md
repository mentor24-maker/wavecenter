## 2026-12-25 — Document how to restart WaveCenter's lanes safely

A change to the lanes' runner scripts does nothing until the lanes are
restarted, and that has now been needed twice in three days (WC-373 and
WC-378). The loop guide says how to do it without cutting off a pass: how to
tell a lane is really idle (the status command says "a pass is working" even
for a sleeping lane), which other jobs the installer reloads, and where to see
that the new code is running. It also records that the lanes were restarted on
2026-12-25 for the one-model limit fix. Only documents changed.
