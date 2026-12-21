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

Deleting a saved section now works differently. It is off while the page has
unsaved changes or an upload still running, and the page says why. After a
delete the editor no longer guesses the hidden name tags for itself: it loads
the page exactly as the server stored it, quizzes' right answers included. If
that page cannot be read back, the editor asks for a reload and keeps Save off.
