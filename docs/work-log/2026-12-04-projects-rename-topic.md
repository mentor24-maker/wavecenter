## 2026-12-04 — Call each Topic a Project on screen and in code (#286)

Inside the Projects section, each "Topic" is now called a "Project", on every
screen (headings, buttons, empty-state and error text) and in the code (file
names, function names, styles). Tags keep the name Tags; threads and posts keep
their names.

Addresses moved too: a project's page is now `/projects/items/<id>` instead of
`/projects/topics/<id>`. Old addresses, including the original `/forum/topics/...`
ones, redirect permanently in one step, so bookmarks still work.

Nothing in the database changed. The tables, columns and the stored scoring
action names still say "forum topic"; renaming those is the next slice, after
this one merges.
