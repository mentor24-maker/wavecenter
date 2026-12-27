## 2026-12-27 — Walk every WaveCenter screen in a browser against the shared rulebook (slice A: fit fixes) (#354)

Dane chose slice A of this ticket: the fit fixes only. What changed:

- A team's member list on Teams, and a task's own page, no longer run past the edge of a phone. A long unbroken task title now wraps, and a row opened under a team stays inside the visible box.
- Members' and Projects' "Clear the Filters" no longer sits past the edge of a 360px phone.
- The Attach button can now be reached with the Tab key and shows a focus ring.
- The meeting day pop-up is centred in the window instead of sitting at the bottom.
- Pressing Escape three times during a save can no longer shut Edit Text or the Meeting form; one shared helper now holds the key there and in the confirm dialog.
- The Message form's boxes have a set width instead of 100%.

Checked in a real browser on a local stand-in with made-up data at 390 and 360 pixels. The browser walk of every screen and the new checks stay in the later slices.
