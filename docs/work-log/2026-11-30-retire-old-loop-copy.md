## 2026-11-30 — Merge lane and old loop copy: build what Dane decides (#272)

WaveCenter used to carry a copy of Spirality's ticket tools in a folder
called `loop/`. Over the last few tickets (WC-274 to WC-295) WaveCenter got
its own door to the tracker, `npm run wavecenter`, including its own merge
lane, so the copy sat unused. Dane chose on WC-278 to retire it completely,
and this change does that.

- The `loop/` folder and the `clickup` npm script are gone, along with three
  tests whose only job was to prove the new door matched the old one during
  the switch.
- The merge lane's pre-merge step (which applies database changes to the
  live site just before a merge) keeps working; its path test now checks the
  path from the new merge lane's own folder instead of the old copy's.
- The check that guards the skills now fails on any mention of the old door,
  so no lane can be sent back to a command that no longer exists.
- `CLAUDE.md` and `docs/LOOP_ENGINEERING.md` say every ticket touch goes
  through `npm run wavecenter`.

Why it matters: WaveCenter and Spirality stay clearly separate, as Dane
asked. There is now one door, written for WaveCenter, and nothing in the
repository leans on Spirality's code.
