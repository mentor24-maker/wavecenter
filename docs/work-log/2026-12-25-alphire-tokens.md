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

**Send-back fixes (review round 1).** The Timeline slider's rules (`.evolution-*`), which a published page draws, are back at exactly the values they had on `main`; the first build had moved seven of them to shared sizes, which made a published page with timeline entries 5.7px taller. The test now also requires every look name to have a dark value (its own, or by pointing at a name that has one; the dark blue heading bar and its white text are listed as the same in both modes), and three more readability pairs are held: the error red on the Add Task box and on the done row, and the link colour on the done row.

### Round 2 (review send-back)

- Published pages follow the reader's text size again: WaveCenter keeps its own `--space: 1rem`, and every rule that used it on main uses it now (a line-by-line check against main finds none lost).
- The shared colour names (`--bg-surface`, `--link-ink`, `--border-light`, `--ink-secondary` and the like) now give the right colour inside nested boxes, the Add Task box and Home, because they are worked out again on each element.
- The readability test now works names out the way a browser does and also reads the look names in the Add Task box and on Home.
- On narrow Tasks, a title shares its line with the AI tick box again at any text size.


**Send-back fixes (review round 3).** The writing box that task comments and the page editor's Text module share (`.comment-editor`, the preview, and the emoji list) is back at exactly the values it had on `main`, so the page editor's module settings look as they did; round 2's comparison had not opened a module's settings. The Home pencil's room is `2.6rem` again, so it follows the reader's text size. Five more shared names that point at the look names (`--ink-error` and four `--btn-secondary-*` ones) now follow the box they are in, and the test follows pointers in the shared file too. The readability test tries all seven text colours in the Add Task box and on Home, and the light warning colour was darkened to pass 4.5 to 1. The dimming behind dialogs keeps a plain fallback for older browsers.
