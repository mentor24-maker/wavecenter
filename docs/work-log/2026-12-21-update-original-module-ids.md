## 2026-12-21 — Saving a page can rename modules that Update the original then spreads (#328)

A page could hold a saved section twice: one copy following the original and,
below it, a copy unlinked to edit on its own. Saving the page gave the lower
copy's poll or quiz a brand-new internal name. Pressing "Update the original"
from that copy then wrote the new name into the saved section, and every page
following it lost sight of the votes and answers already recorded.

Now the new name still carries the old one inside it, so "Update the original"
puts the old name back and the recorded results stay where people can see them.
The two copies still count their votes separately. Pages that were already saved
with the old kind of new name are not repaired by this.
