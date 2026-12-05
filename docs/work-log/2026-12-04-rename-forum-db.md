## 2026-12-04 — Rename the forum database tables and point kinds to projects (#287)

The last step of renaming the Forum to Projects. The menu item and the words
on screen already said Projects; underneath, the database still called
everything "forum". One database change now renames the six tables, the
helper functions behind them, and the four scoring actions ("Added a forum
topic" and its three siblings) to project names.

Nothing was rebuilt: every table was renamed where it stands, so every
project, tag, thread and reply, and every point already earned for them,
carries over. The change counts the earned points for each action before and
after and refuses to finish if the numbers differ. I tried it on test data
first: the same rows and the same points came out under the new names. It
has not touched the live database; it is applied when Dane says merge.

The code, the database checks and the docs use the new names too, and so do
the reasons shown on the Game screen, so nothing but the names of old,
already-applied database files and the past work log says "forum" any more.

Review fixes: members' votes on the four actions keep their original
"changed" times (the migration counts votes before and after, and checks
none was restamped); the safety check names the four old keys instead of
refusing any key containing "forum"; and the migration ends by telling the
data service to reload.
