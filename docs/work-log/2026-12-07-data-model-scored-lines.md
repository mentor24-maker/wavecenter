## 2026-12-07 — Correct stale 'not scored yet' lines in the data model (#298)

The data model document told readers that some actions earned no points when
they already did. It now says that adding or removing a team member, changing
or deleting a proposal, and starting or replying to a project thread are all
scored, and names the database file that does each. Anyone reading it,
person or agent, can trust it on these. Nothing in the app changed.
