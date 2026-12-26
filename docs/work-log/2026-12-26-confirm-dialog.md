## 2026-12-26 — Ask before anything is removed on WaveCenter, in one shared dialog (#343)

Before this, deleting a task, a comment, an attached file or a team member happened the moment you pressed the button, and the other deletes asked in two different ways: the browser's grey pop-up, or a question squeezed into the row.

Now every removal asks the same way, in one WaveCenter dialog. It names what you are removing and says what goes with it (for a task: its comments, votes, ratings and files go, its sub-tasks stay). The red button does it; Cancel, the × in the corner, Escape or a click outside change nothing. If the server refuses, the question stays open and says why, and nothing was removed. The link button in the comment editor now asks for its address in a matching dialog instead of the browser's box, and the other dialogs (Message, Edit Text, Points, Explore, Meeting) gained the same × in the corner.

One thing is left as it was on purpose: the Timeline's full-size screenshot, because published website pages draw it too and they must not change. A check now fails the build if anyone brings the browser's own pop-ups back.
