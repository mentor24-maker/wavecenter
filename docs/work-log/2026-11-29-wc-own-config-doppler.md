## 2026-11-29 — WaveCenter reads its own settings and secrets without the old loop copy (#260)

WaveCenter's own commands used to borrow three things from the old copy of Spirality's code: the piece that reads WaveCenter's settings file, the step that fetches its keys from Doppler (the password safe), and the door the Evolution pictures used to post notes on tickets. Dane's rule is that WaveCenter and Spirality stay clearly separate, so WaveCenter now has its own of each.

- A new settings reader, written for WaveCenter, reads `spirality.project.json`. The lane runners, the installer, WaveCenter's ticket door and the Evolution pictures all use it. It gives exactly the same answers as before; a typo in the file is refused by name.
- `npm run wavecenter` now fetches its keys with a plain Doppler step of its own. Each lane still signs in to the tracker as its own seat.
- The Evolution pictures post their notes, alert tickets and cards through WaveCenter's own door.
- WaveCenter's very first ClickUp door, unused since the move to the tracker, is removed.

Nothing changes on the website. Spirality's door (`npm run clickup`) stays until the merge-lane ticket moves the last commands over.
