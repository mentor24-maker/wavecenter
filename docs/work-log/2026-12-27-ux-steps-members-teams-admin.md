## 2026-12-27 — Move Members, Teams and Admin screens onto the shared text and spacing steps (#359)

Ten rules for the Members table, the Teams table, the grants table and the
Admin scoring screens (rule table, recalculation table, factor dialog) used
sizes typed straight into the stylesheet. They now use the shared steps
(`--text-*`, `--space-*`), the nearest one in each case, so a change to the
shared steps reaches these screens too. The biggest shift is 4px. The safety-net
count in the test was lowered to match (text sizes 22 to 19, spacing values 130
to 120), so the number can only keep going down. Published pages, the page
editor and rules shared with other screen groups were left for their own tickets.
