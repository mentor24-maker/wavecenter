## 2026-12-04 — Rename Forum menu item to Projects (#285)

The main section in the menu is now called **Projects**, not Forum, and its
pages live under `/projects`. Old `/forum` links (bookmarks, website buttons)
still work: they jump permanently to the same page under `/projects`.

Behind the scenes the section's own code names changed too (the page folder,
the `core` files, the helper functions and the style classes now say
"project"). Nothing in the database changed: its tables, functions and the
stored names of the scoring actions still say `forum_`, because renaming them
would touch every point already earned. The four scoring actions keep their
member-facing names ("Added a forum topic" and the like) for the same reason:
those names are stored in the database and a later ticket can change them with
a migration.
