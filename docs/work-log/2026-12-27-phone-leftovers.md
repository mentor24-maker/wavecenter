## 2026-12-27 — Fix the phone leftovers found in the WC-402 walk: filters, names, widths (#364)

On a phone, the Members, Projects and Tasks filter bars wrapped onto several
rows. Now the search box, a "Filters (n)" button and Clear stay on one row, and
the other boxes (role, parent, priority, status, points, creator) fold into a
small panel under the button. The header's member name now wraps instead of
being cut off with "…". The Messages and Game rules tables lost their fixed
minimum width.

Looked at in a real browser this time (390 and 360 pixels wide, signed in,
with a few tasks): the filter bars fit on one row and their panels open
cleanly, nothing scrolls sideways, and no ordinary word splits. The look found
one slip of ours: the long header name ran into "Log Out" because the link
style forbids wrapping; that is fixed. The Game rules table's fixed column widths still scrolled inside their box,
so Dane was asked, and said "stack it". On a phone each scoring action is now a
card: Name, Kind, Points, Factors, Description, What Counts and Status one
under another, each with its column name above it. Walked in a browser at 390
and 360 pixels: the table is exactly as wide as the screen and nothing scrolls.
The price is that the column-heading sort buttons are hidden on a phone; the
search box still works. Rule 8.4 is now met.
