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
