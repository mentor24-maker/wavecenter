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
