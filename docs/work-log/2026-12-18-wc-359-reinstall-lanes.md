## 2026-12-18 — Reinstall WaveCenter's build, intake, review and merge lanes from WaveCenter's checkout (#319)

WaveCenter's build, intake, review and merge lanes have run Spirality's
scripts since 12/11, when Spirality's installer took them over. This change
only writes down, in `docs/LOOP_ENGINEERING.md`, where the lanes should run
from and how to check it. On the Mini, the build pass copied the lanes'
Doppler sign-in file to a WaveCenter-named place
(`~/.config/wavecenter/lanes.doppler-token`, readable by Dane's user only);
that copy is not part of this pull request.

The lanes are not moved yet. The reinstall reloads the build lane, so it
cannot run from inside a lane; a hand-run session does it after this merges,
then checks one pass of each lane. Dane chose his own Claude sign-in token for
WaveCenter ("B"); he makes it with `claude setup-token` and a hand-run session
stores it in `wavecenter/dev`.
