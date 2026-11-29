## 2026-11-29 — Make links in 'Your finished task' link to appropriate location (#252)

On Game > My Points, the "Your finished tasks" table used to show each task's
name and points as plain text. Now the name is a link that opens the task's
own page in a new tab, so My Points stays where it was. The points number is a
button that opens a small pop-up, titled with the task's name, showing how
those points were worked out: the AI's rating of each factor (click one to
read the AI models' reasons), the AI score, the owner's score, the other
members' score when there is one, and the final score with its sum. It is the
same breakdown, word for word, as the task page's "How this task is scored".

The pop-up scrolls inside itself on a small screen, and closing it leaves the
finished-tasks table open. If the scores could not be read, it says so rather
than showing zeros. Nothing about how points are worked out has changed; this
only makes them easier to check.
