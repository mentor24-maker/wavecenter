## 2026-11-28 — Show each member only the task controls their role allows (#235)

The second half of making roles count on tasks. The first half (#220) taught
the database to refuse what a role may not do; this one makes the Tasks
screen match, so the screen and the database tell the same story.

- A **viewer** or **reviewer** no longer sees an Add Task box they could never
  use. In its place one line says why: "Your role (Viewer) can read tasks but
  not add them."
- A **contributor** keeps what they had: adding tasks, and changing and
  deleting their own.
- An **editor** or **admin** now actually gets the edit, delete, Done,
  priority and parent controls on every member's task, not only their own.
- The score box stays on the owner's own task, for everyone.
- If WaveCenter cannot read someone's role, it says so and hides the add and
  edit controls, rather than guessing and showing them.

Why it matters: an offered button that is always refused looks broken, and a
permission that the screen never offers is one nobody can use. The rules sit
in one small helper with a test for each of the five roles, so the next
screen that needs them can ask the same question.
