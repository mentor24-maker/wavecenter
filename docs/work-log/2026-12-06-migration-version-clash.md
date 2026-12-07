## 2026-12-06 — Refuse two database migration files that share a version number (#294)

Each database change is a file whose name starts with a number, and the
database records that number to remember the change was made. Two files with
the same number cannot both be recorded. Until now nobody heard about it until
the database tool failed with an error that was hard to read.

Now the everyday check (`npm run verify`, which also runs on every pull
request) fails and names the files. The merge step checks too, including
against files that reached `main` after the work started, and stops before
touching the live database.
