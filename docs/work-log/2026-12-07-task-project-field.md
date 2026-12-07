## 2026-12-07 — Give tasks a project field and fill the Development pod (#295)

A task can now say which project it belongs to. You pick one when adding a
task, or set and clear it on the task's own page. Each project's page then
lists its tasks in the Development pod, most urgent first, where it used to
say that a task has no project field. This is the first of the links that
fill a project's page with real work.

Deleting a project keeps its tasks and just empties their project. Left
alone, the database would have counted that emptying as the task's owner
changing the task and given them a point, so it was taught not to.
