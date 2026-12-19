## 2026-12-18 — Reinstall WaveCenter's build, intake, review and merge lanes from WaveCenter's checkout (#319)

WaveCenter's build, intake, review and merge lanes had been running
Spirality's scripts since 12/11, when Spirality's installer took them over.
This change moves the lanes' Doppler sign-in file to a WaveCenter-named place
(`~/.config/wavecenter/lanes.doppler-token`, readable by Dane's user only) and
writes down in `docs/LOOP_ENGINEERING.md` where the lanes run from and how to
check it. The reinstall itself reloads the build lane, so it cannot be run from
inside a lane; it is left to a hand-run session (named on the ticket).
