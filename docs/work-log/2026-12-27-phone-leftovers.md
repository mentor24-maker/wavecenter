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
style forbids wrapping; that is fixed. The Game rules table's fixed column
widths still scroll inside their box, so rule 8.4 stays Open until Dane says
whether that counts as an Exception.
