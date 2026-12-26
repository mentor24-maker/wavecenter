## 2026-12-26 — Turn row actions into icons and text links into buttons (#342)

The Edit and Delete actions in the tables on Proposals, Teams, Meetings,
Projects and Tags are now small pencil and bin pictures, like the ones Tasks
already had, drawn from one shared icon set with a thin 1px line. Each has a
name that screen readers read and a tooltip. View stays a word, because a
picture would not say clearly where it leads.

Links that actually do something (Cancel, Clear Filter, Keep It, Close, and
the like) are now small outlined buttons; "Yes, Delete" is a red one. Links
to another page are still links. The header, the emoji button and the
Timeline slider's Close button are left alone, since the slider also shows on
published pages. The list of buttons not yet moved onto a kind got shorter.

After review sent it back: five more links that do something (Withdraw My
Vote, Remove a team member, Clear Dates, Explore, Preview) are now small
buttons. Three numbers that open something (member count, points, factor
score) stay as numbers, named on the check's list with the reason. The bin is
now red on every screen, not blue on some.

Second send-back: the meeting answers (Accept, Decline, Pending) are now three
small buttons, the chosen one in the main blue. The two "Attach" labels (new
task, new comment) now look like small buttons too; they stay labels so the
file picker still opens as before. Docs and the pending-button list updated.
