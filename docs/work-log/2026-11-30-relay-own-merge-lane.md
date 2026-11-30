## 2026-11-30 — The relay schedule runs WaveCenter's own merge lane (#270)

The relay is the job on the Mac Mini that merges a pull request after Dane
writes `merge`, and acts on his answers to questions. Until now it ran
the old copy of Spirality's code. Over the last few tickets WaveCenter wrote
its own version, talking to the tracker only through its API. This change
points the schedule at that version. It is one word in
`scripts/run_relay.sh`, and switching back is that same word.

Before the switch, both relays did a dry run (a pass that writes nothing)
on the Mini. They gave the same answer for every ticket. The new one
needed fewer calls to the tracker to get there. The new relay also prints
the old one's last log line, so the relay log looks the same as before. A
check now stops any skill or doc from sending the relay back through the
old door, and the docs say which relay runs WaveCenter's merges.
