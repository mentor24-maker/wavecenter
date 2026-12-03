## 2026-11-30 — Constrain width of the WaveCenter Evolution slider (#273)

The Evolution slider, the row of change cards with round arrows on each side, could be wider than the box holding it. On a website page (and Home is drawn as one), the page's column stretched to fit every card side by side, so the whole page scrolled sideways and the arrows had nothing to scroll.

One CSS rule fixes it: the slider now takes the width of whatever box it sits in, and no more. Only the row of cards scrolls, between its arrows, in a one-column section or one of two, three or four columns, on a phone, a tablet or a desktop, and in the editor's device preview. The cards, the arrows and the full-size picture look the same as before.

Checked by drawing the real slider with ten sample cards in a headless browser at phone, tablet and desktop widths. Before the fix a phone-width page measured 1348 pixels wide. After it, the page is never wider than the screen, and the arrows still step through the cards and grey out at each end.
