## 2026-11-30 — Make 'Currently working tasks' a website module (#268)

The website manager has a new module, **Currently working tasks**, set up the
same way as Recently completed tasks. Put it on any website page and it shows
the same list as Home's "Currently working tasks" box: every task someone is
working on right now, in the task list's order, each one a link to the task.

Home's box and the module now get their tasks from the same place, so they can
never show different tasks. Home looks the same as before.

Website pages are open to anyone. So, as with the Leaderboard and Recently
completed modules, a visitor who is not signed in sees only a note asking them
to sign in, and never a task title. When nothing is being worked on, the module
says so. When the tasks cannot be loaded, it says that too, so the module is
never just an empty box. Its one setting is the heading, which can be changed
or cleared.
