## 2026-11-30 — Evolution pictures have stopped: the Mac Mini cannot take them (#275)

From about 1:45 PM, the Mac Mini could not take any Evolution pictures, so the
last three merged changes were missing from the Evolution row on Home.

It was not a space limit. The Mac had 65 GB free, and the virtual machine that
runs Docker (the small Linux computer inside the Mac that holds every test
database) was only a third full. Instead, that machine had lost touch with its
own disks: every read inside it failed, even starting a command line, so
nothing that needed a test database could run.

Restarting the Docker machine fixed it. The test database recovered on its
own, `npm run db:test` passed, and `npm run evolution -- missing` caught up
the three missing changes (one picture, two with no screen to photograph).

On the way back up, the Docker machine's data disk said it had recorded an
error and should get a disk check. That check means stopping Docker for a few
minutes, so it is its own ticket, WC-314, "Check the Mac Mini Docker machine's
data disk for errors". No code changed in this pull request; it carries only
this note.
