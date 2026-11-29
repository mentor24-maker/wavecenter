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
