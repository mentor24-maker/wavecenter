## 2026-12-27 — Add a check for every By hand row of the WaveCenter rulebook table (#356)

Review's second send-back found three rows the checks did not really hold.
A Save button whose words come from a prop (`saveLabel`, `submitLabel`) is now
read as Save, so taking its green off fails the test. A rule that makes a box
full width is now caught by the class name the box carries (the Tasks points
box is named, with its reason). Every item in a tab bar must be a link with an
address. Smaller gaps closed too: `outline: 0px` counts as removing the ring,
and a title resized inside a breakpoint or with the `font:` shorthand fails.
Each fix has a small bad-example test. No screen changes.
