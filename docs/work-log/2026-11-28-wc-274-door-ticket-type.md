## 2026-11-28 — WaveCenter's own door reads and sets Type, Started By, How It Ended (#241)

Every ticket in the tracker has three labels: its **Type** (feature, fix, operational, documentation), who **Started** it (operator, client or an agent session) and **How It Ended** (done, won't do, duplicate, test). WaveCenter's ticket commands were an old copy of Spirality's code, made before those labels existed, so nothing WaveCenter runs could read or set them.

Dane decided on WC-269 that WaveCenter gets its own door to the tracker, written for WaveCenter and talking to it only through its public API, not a copy of Spirality's code. This is its first piece: a small tracker client in `scripts/door/` and two commands, `npm run wavecenter -- ticket-type` to read the three labels and `set-type` to change them. A change is always read back, and if what comes back is not what was written, the command says which label did not stick and fails, so a failed save never looks like a success. A label value that is not on the list is refused before anything is sent.

Tested against a fake tracker in the test suite, and on the real tracker: WC-274 now reads `Type: feature`.
