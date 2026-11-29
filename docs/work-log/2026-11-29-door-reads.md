## 2026-11-29 — WaveCenter's own door reads a ticket, its comments and files (#246)

Every lane starts each pass by reading its ticket: the header lines, the
comments, and any files Dane attached. That reading still went through the
old copy of Spirality's code. Dane asked (WC-269) for WaveCenter to have its
own door, written for WaveCenter and talking to the tracker only through its
API, so this is the first piece of moving the everyday commands onto it.

Four read commands now exist on `npm run wavecenter`: `get`, `task-name`,
`comments` and `attachments`. They print exactly what the old commands print.
That was checked by comparing old and new side by side on 30 live tickets, and
none differed. So when the skills switch over later, only one word changes.
Nothing uses them yet, and they never write to the tracker. The only thing
they save is attachment files, and each saved file is checked on disk.

**After review sent it back.** If the connection dropped while a file was
still arriving, `attachments` crashed with a stack trace instead of saying
which file failed, and never tried the files after it. Now it says "the file
did not arrive whole", keeps going with the next file, and exits 1 naming the
one that failed. The same guard now covers reading a ticket, so a cut-off
answer gives a plain reason instead of a crash. Two small things were tidied
too: a machine's sign-off line written with escape marks is now taken off the
comment the same way it is spotted, and the warning printed when a ticket's
file list can't be read now uses the old command's exact words.
