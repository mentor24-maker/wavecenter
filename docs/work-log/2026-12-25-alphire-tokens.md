## 2026-12-25 — Name WaveCenter's own colors and shared sizes in one place (#337)

WaveCenter's screens now draw their text sizes, gaps and control sizes from the
same named values the other Alphire apps use, while keeping WaveCenter's own
colours, font and corners. Every colour that used to be typed into a rule (the
shadows, overlays and the few fixed shades) now has a name, and the shared
colour names (text, borders, buttons, messages, tables) each have a WaveCenter
value for light and for dark mode. A new sea green is there for Save buttons
later on; nothing uses it yet.

Why it matters: the next eight tickets restyle titles, buttons, forms and tables
onto the shared rules, and they need these names to exist and be checked first.
A new test in the build fails if a shared value is edited (and names it), if a
look name loses its light or dark value, if any text/background pair drops below
the readable 4.5-to-1, or if a colour is typed into a rule again.

The header, Home's picture, the signed-out pages, published website pages and the
page editor keep their present sizes, along with the plain element rules they
share. Compared in a real browser, light and dark, with made-up data: no colour
changed anywhere, and a published page with all 14 module kinds and the editor
came out identical. Only some sizes and gaps on Home, Tasks, Members, Projects and
Game moved to the nearest shared step.
