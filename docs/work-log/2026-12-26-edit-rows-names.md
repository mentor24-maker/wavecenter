## 2026-12-26 — Keep edit rows with their own row, and stop cut-off names (#352)

The Projects and Tags tables on the Projects screen had fixed column widths that
left the name column only a few pixels wide on a 1024-pixel screen, so names were
cut off or one row grew very tall. The columns now size to their words, long names
wrap in every column (even one 40-letter word, as a project's parent or a tag's
related tag), dates and the Actions buttons stay on one line, and a table that is
still too wide scrolls inside its own box instead of pushing the page sideways.

Review found the Delete button hidden at 1024 pixels wide, so the Projects and Tags
lists now stack (one above the other) until the window is 1200 pixels wide, which
gives each table room for whole names. Ordinary names break between words; only a
word too long for its column splits.

I also checked every sortable table that can open a row for editing (Tasks,
Proposals, Teams, scoring rules, token sizes). Each already keys its open row by
the record's own id, so sorting moves the open edit with its row. Projects and Tags
edit on their own page, so nothing is open in the table.
