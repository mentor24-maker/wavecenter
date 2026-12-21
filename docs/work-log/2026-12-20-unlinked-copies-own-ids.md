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

After review: deleting a saved section used twice on the open page said the
page had unsaved changes, and saving then could lose new poll votes. The
screen now takes the same name tags the delete stored, so nothing looks
unsaved and votes stay with their poll.
