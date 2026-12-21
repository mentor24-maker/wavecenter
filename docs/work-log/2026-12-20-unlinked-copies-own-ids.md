## 2026-12-20 — Unlinking both copies of a saved section makes Edit open wrong one (#324)

A page could hold the same saved section twice. After unlinking both copies,
clicking Edit on the lower one opened the upper one, and changes went there.
The two copies still shared the same hidden name tags for their modules.

Now the copy being unlinked gets its own tags when another editable copy
already has them (also when the saved section is deleted, which turns every
copy into a plain one). A copy that was already editable keeps its tags, so
poll votes and quiz results recorded there stay there. "Update the original"
from a copy with new tags puts the original's tags back, so pages following
the saved section keep showing their results.
