## 2026-12-25 — Opus 5.6 is refused as a model for WaveCenter's lanes: add it to the list of models a lane may run on (#336)

WaveCenter keeps a short list of the Claude models a lane (one of the automatic helpers that builds and reviews work) may be set to. Opus 5.6 was not on it, so choosing it by name was refused and the lane quietly ran on Claude's default instead. It is now on the list, first, and the four older models are still there.

A second list, the model families a usage limit can name, was built from the first and would have shown "opus" twice. It now shows each family once. New tests check that Opus 5.6 is accepted, the older ones still are, and an unknown model is still refused.

Nothing changes for any lane until Opus 5.6 is actually picked on the Settings page (that page is a separate ticket, SP-761).
