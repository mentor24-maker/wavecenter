## 2026-12-25 — Draw every WaveCenter button in one of four shared kinds (#PR)

WaveCenter now has the four kinds of button the shared screen rules ask for,
drawn once in the stylesheet: a plain outlined button, a blue main button, a
green Save button and a red Delete button, each in two sizes, each with its own
hover, its own dimmed colour when switched off (not a fade) and a clear outline
when reached by keyboard. Dane picked this as the first slice of the ticket, so
no screen looks different yet; the next slices move each screen's buttons onto
the kinds.

It also adds a check that reads every button in the app and fails for a new one
that has no kind and is not on the written list of controls that are
deliberately not a kind (icon buttons, sort buttons, the calendar's days and so
on). The 209 buttons that still need moving are counted per file in a list that
can only get shorter, so the work cannot quietly slip backwards.
