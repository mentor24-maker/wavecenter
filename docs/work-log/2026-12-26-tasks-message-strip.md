## 2026-12-26 — Show Tasks screens' results in WaveCenter's message strip (#348)

This is the second slice of Dane's message-strip work. The strip that Proposals
and Members already use now serves the Tasks screens too: the task list, a
task's own page, its Discussion, attached files, the Project box and the chat
about a task.

What changed: every save there (adding, editing, changing priority or points,
voting, ticking Done or the AI box, attaching or removing a file, posting or
deleting a comment, choosing a project, starting a chat) now shows its result in
the strip at the top, naming the task ("Priority of “Write the plan” set to
High."). An error stays until you close it or try the same thing again; a
success closes after four seconds. If another message pushes an error out of the
strip, it is written again beside its row, so a failed save is never lost.
Deleting asks in its own question first, which still says why a refusal
happened; the strip only adds the success.

Why it matters: a save in the middle of a long list no longer prints its answer
somewhere you cannot see. Things that are facts about the page (a list that
could not be loaded, why you may not add) stay in the page.

Checked in a real browser with made-up tasks, light and dark.

### Review fixes (same day)

Review sent this back with four faults, now fixed. A failed project change no longer shows twice on a task's page: the Discussion's results have their own name, so only the Discussion draws them. A comment that was saved but whose file failed now says it posted and a file is missing, and tick-all no longer claims nothing was handed over when most tasks were. After a failed add, the Add Task heading folds the form shut again. "Saving…" on a row now floats over the row's corner instead of adding a line, so a click is not moved out from under the pointer by a saving score. "Saving…" is also drawn for Add, the Launch AI Agents switch, tick-all, the Project box and the page's Discussion.

### Second send-back (review round 2)

Five more faults were fixed, then walked in a real browser, light and dark:

- A refused file's red error no longer lingers after the task (or comment) it was meant for is stored.
- A score or vote saved by clicking away now clears its old error when the result arrives, so the click that caused the save still lands on the task title.
- A member who is not an admin and adds a task whose file fails is still told an admin must approve it.
- Tick-all's "Saving…" and its kept errors now show over the table's header row, in view.
- The task page's Project box, Chat and Discussion are marked, so a result in one never moves the reader's place when they post a comment lower down.

Known limit: at the very top of the page, a save result that lands in the middle of a slow click can still shift the rows, because the strip takes its own room there by design.

### Review round 3

- A score refused in the browser no longer makes the page jump under your click. A result from a save made as you click away now waits until just after you let go (`app/lib/pointerHold.ts`); a save made with the Tab key still reports at once.
- Tick-all's "Saving…" in the table's header bar is readable in light mode (white on the header's blue).
- Opening a chat that already exists now says "is open" instead of "started", which is true both times.

### Review round 4

- After a refused score, a click on Done, the AI box or the bin button in the same row now works the first time. Only the message waits for the release of the click; the row's controls are switched back on as soon as the save has its answer (`app/tasks/TaskList.tsx`).
- A right-click, or a press whose release never arrives, no longer holds a message back for three seconds. Only the main button counts, and a context menu or the window losing focus clears a press (`app/lib/pointerHold.ts`, with two new tests).
