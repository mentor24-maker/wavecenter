## 2026-12-26 — Label and size WaveCenter's form boxes the same way everywhere (#344)

Before, most boxes on WaveCenter told only a screen reader what they were for.
Everyone else had to guess from grey example words that vanish as soon as you
type. Now every box has a name you can see: Add Task shows Title, Details,
Parent, Priority, Project and Files, and the filter bars on Tasks, Members,
Projects, Tags, Comm and Discussion have short labels too.

The boxes are also one style (WaveCenter's own colours), as wide as what goes
in them, and a tick box sits to the left of its words. Published website pages
and the page editor are left exactly as they were. A new check stops a box
with no label from being added; boxes inside table rows, which take their name
from the column heading, are listed with the reason.

**Review round 1 (fixes):** the Add Project, Add Tag and chat message boxes now
show their label instead of hiding it, and the check no longer counts a hidden
label. The signed-out picture pages (Home signed out, Reset Password) are left out
of the new box rules and look as on `main` again (checked in a browser, light and
dark). The Start a Thread, project and tag edit boxes are sized to what goes in.
The lists inside task rows keep their old size, because the new box rules now sit
before every screen's own rules.

**Review round 2 (fixes):** the project and tag edit pages no longer scroll
sideways on a phone (their grid column may now shrink), the Start a Thread title
is sized to what goes in instead of the full width, and the Add buttons beside
New Project's and New Tag's Name line up with the box instead of stretching.
