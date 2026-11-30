## 2026-11-29 — Check the first lane passes run on WaveCenter's own door (#264)

WC-288 moved every lane's skill from the old door (Spirality's code, `npm run clickup`) to WaveCenter's own (`npm run wavecenter`). The only way to prove that worked was to watch the lanes' first real passes after the merge, so this ticket did that. No code changed.

- **Build lane, 21:23 MT:** claimed WC-290, opened PR #263 and moved it to In review, every ticket command on the new door.
- **Review lane, 21:22 MT:** passed WC-305 and moved it to Ready to launch on the new door. One card was refused by the card-shape check (a link that would die at merge), which is the check working; the fixed card posted.
- **Intake lane, 22:47 MT:** asked the new door for Requested tickets, found none, and had nothing to move.

None of them failed, so no fix ticket was needed. The findings are a comment on WC-288. The merge lane (the relay) stays on the old door until its own ticket moves it.
