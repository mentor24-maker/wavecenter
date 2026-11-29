## 2026-11-28 — Plan moving every other ticket command to WaveCenter's own door (#243)

Dane decided on WC-269 that WaveCenter gets its own door to the tracker, written for WaveCenter and talking to it only through its API, not a copy of Spirality's code. The first piece (WC-274) read and set a ticket's Type. Everything else the lanes do to a ticket (reading it, listing the queue, commenting, filing, moving, claiming, recording a pull request) still runs through the old copy of Spirality's code in the `loop/` folder.

This pass listed every one of those commands, and every place WaveCenter's own code leans on the old copy, and turned the move into eleven tickets, WC-279 to WC-289, smallest and safest first: the read-only commands, then the plain writes, then filing, status moves and Dane's card, the pull-request trail, claiming, the lane runners' two helpers, WaveCenter's own settings and secrets wrapper, and then the switch of the skills to the new door. Each waits on the one before, so the build lane takes them one at a time, and each new command runs beside the old one until the switch, so nothing breaks mid-move.

The last ticket, WC-289, is the merge lane (the relay that carries out Dane's `merge`) and removing the old copy. Whether WaveCenter writes that itself or the tracker's side keeps running it is Dane's call, so it is asked on WC-278 and nothing there is built until he answers. The same question covers who marks a ticket "done" when it merges.

No code changed in this pull request; it carries this entry only.
