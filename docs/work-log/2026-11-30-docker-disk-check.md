## 2026-11-30 — Check the Mac Mini Docker machine's data disk for errors (#276)

The Mac Mini runs every test database inside a small virtual machine
(Colima). On 30 November, about 13:45, that machine's disks stopped
answering and the test database and the Evolution lane both failed (WC-309
got them going again with a restart). On the way back up, the machine's data
disk said it had errors on record and should be checked.

This pass checked it. At 18:28 Mountain time Docker was stopped inside the
machine, the data disk was taken offline, and the standard Linux disk checker
(`e2fsck`) went through it. It found and fixed only small leftovers from the
sudden stop: one file that was half-deleted, and about 16 MB of space still
marked as used that was actually free. A second, read-only check right after
found nothing at all. The machine was restarted, the disk now mounts with no
warning, and `npm run db:test` passed on it.

What it did not find is a cause. The disk's own record shows two errors: one
on 23 November at 21:02 (while deleting a file) and one on 30 November at
13:47, the moment of the outage itself. The second is the disk going away
underneath the machine, which a disk check cannot explain; the leftovers it
fixed are the result of that stop, not the reason for it. The system disk
had the same note on record and was already checked automatically when the
machine started at 18:14; it reads clean too.

No code changed. If the read failures come back, `colima restart` is still
the fix, and the ticket says where to look next.
