## 2026-12-27 — Move Members, Teams and Admin screens onto the shared text and spacing steps (#359)

Fourteen rules for the Members table, the Teams table, the grants table and the
Admin screens (rule table, scoring table cells, colour table, recalculation
table, factor dialog, the website page form) used sizes typed straight into the
stylesheet. They now use the shared steps (`--text-*`, `--space-*`), the nearest
one in each case, so a change to the shared steps reaches these screens too. The
biggest shift measured in a changed value is about 2.4px. The safety-net count
in the test was lowered to match (text sizes 20 to 17, spacing values 113 to
98), so the number can only keep going down. Published pages, the page editor
and rules shared with other screen groups were left for their own tickets.
The colour swatch in the colour table now sits inside a slightly thicker
padding, so the swatch itself is a few pixels smaller; its outer size is the
same.
