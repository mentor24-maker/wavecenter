## 2026-12-06 — Rerun Dane's AI rating backfill after the task points rescale (#292)

Task points were made 20 times larger (WC-328). This step then had the AI
score Dane's tasks that had no current rating, and set their points. No code
changed; it ran against the live database.

- The AI rated 88 tasks; none failed.
- Finished-task total: 29,950 before this run, 41,720 after.
- It is above the 25,000 to 35,000 expected because 73 finished tasks had
  been sitting at 0 points. They are now worth 14,103 points between them.
- Automatic points: 4,402. Task points to automatic points is about 9.5 to 1.
- A second run changed nothing.
