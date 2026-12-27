## 2026-12-27 — Move forms, dialogs and message strips onto the shared text and spacing steps (#361)

WaveCenter's stylesheet still had many sizes written out as plain lengths. This change moves one group, the forms, the dialogs (message, text, confirm, link, factor, meeting) and the error and success message strips, onto the shared steps, so a later change to the steps reaches them too. Most values were already identical to a step. The safety-net test now allows 8 written-out font sizes and 71 spacing values once merged with the other screen groups, down from 22 and 130, so the count can only keep shrinking.

Review found that six rules are shared with published pages (the error box) and the page editor (the Add Link pop-up), which the ticket says to leave for the group that owns them. Those six are back on their original values, so those screens look exactly as before.
