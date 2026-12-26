## 2026-12-26 — Color Save green, Delete red, and one main button blue (#341)

Every button now says what it does by its colour. Save and go-ahead buttons
(Save, Approve, Put These Live, Rescore These, Make Points Final) are green.
Buttons that remove something (Delete, Remove, Yes, Delete) are red. Each
screen has at most one blue button, the main thing to do there (Add Proposal,
Create Team, Make Page, Add Task, Log In). The rest (Edit, Cancel, Clear
Filters, Send, Post) are plain outlined buttons. Buttons inside a table row are
the small size.

That is 123 buttons across 43 files. The checklist of buttons still waiting
(`scripts/lib/buttons.pending.json`) shrank from 209 to 86. The page
editor and the published page modules were left alone on purpose, so the
public website looks exactly as before. Nothing any button does was changed.

**Review fixes (round 2).** The Delete button had been pushed out of sight in
the Projects and Tags tables because its column was too narrow; both Actions
columns are wider now. The red and blue buttons on Home (and the blue Add
button in the Add Task box) now get a different shade when you point at them,
where before the hover looked identical; a test holds this and the text
contrast. Save and Cancel (and Send and Cancel) now match in height in the
forms; the small size is kept for both in the Game token table's row.
