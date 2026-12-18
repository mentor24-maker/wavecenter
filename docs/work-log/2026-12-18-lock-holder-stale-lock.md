## 2026-12-18 — WaveCenter's lanes clear a stale lock again, on their own code (#317)

Each lane keeps a small "I am running" lock so two copies never run at once. After a restart, the process number in that lock can be reused by some unrelated program, and the old check ("is that number alive?") then believed the lane was still running and skipped every pass, forever. That bug is why the lanes were moved onto Spirality's runner on 12/11.

WaveCenter's own runners now check that the process is alive **and** is the same kind of runner for the same lane. If not, the lock is cleared with one line in the log and exactly one runner takes over (a short second lock makes two simultaneous starters take turns). The shared pull lock gets the same check. Seven tests run the real shell code. This is the first of four slices of WC-357; moving the lanes back is a later slice.
