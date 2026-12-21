## 2026-12-20 — Unlinking both copies of a saved section makes Edit open wrong one (#324)

A page could hold the same saved section twice. After unlinking both copies,
clicking Edit on the lower one opened the upper one, and changes went there.
The two copies still shared the same hidden name tags for their modules.

Now each copy gets its own tags as soon as it is unlinked (also when the saved
section is deleted, which turns every copy into a plain one). The upper copy
keeps the original tags, so poll votes and quiz results already recorded still
show on it. A lower copy starts with none of its own, as it already did after
saving.
