## 2026-12-18 — Give WaveCenter's lanes their own read-only Doppler token (#318)

Until now every automated pass (build, review, intake, merge) read WaveCenter's secrets using the Mac Mini's own Doppler login, which can read every project's secrets. A pass only ever needs WaveCenter's. This change lets each pass use a narrower key instead: a Doppler token that can see only `wavecenter/dev`.

The project settings gain a new line, `dopplerLaneTokenFile`, naming the file that holds that key. At the start of each pass the lane reads the file and hands the key to that pass alone; it is never printed or kept anywhere else. Each pass log now says in one line which it used. If the file is missing, empty or unreadable, the pass still runs on the machine's own login and the log says so plainly.

This is slice 2 of 4. Moving the key file on the Mini and reinstalling the lanes comes next (WC-359), and that is when the real log line is checked.
