## 2026-11-29 — Give 'Your finished tasks' CRUD table sortable columns and filter bar. (#254)

The "Your finished tasks" table on Game > My Points (the pop-up that opens
from the pod's Explore link) used to be a fixed list, newest-finished first.
Now it works like the Members and Forum tables: a box at the top narrows the
list by task title as you type, and each column heading sorts the table when
clicked (click again to reverse it).

It also gained a **Started** column. A task does not record the moment work
on it began, so, as Dane chose on the ticket (option A), Started shows the
day the task was made. The Task column is now capped in width: a long title
wraps onto a second line instead of pushing the dates and points around,
and those stay on one line each.

Nothing about how points are counted changed, and nothing new is read from
the database: the page reads the same finished tasks as before and the
sorting and filtering happen on the screen.
