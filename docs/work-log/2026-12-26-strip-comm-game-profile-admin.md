## 2026-12-26 — Show Comm, Game, Profile and Admin results in the message strip (#349)

This is the last of the message-strip moves. Comm, Game and its Manager, Your
Profile, Admin, the Website list and page details, a meeting's answer page and
the editable words on Home now report in the one strip at the top of the page,
the same as Proposals, Members, Projects, Teams and Tasks.

What you will notice: saving your bio says "Your profile was saved." at the top
and closes by itself; an error says what was not saved and stays until you close
it. A chat message the server refuses keeps your words in the box and shows the
reason beside the box as well as at the top, because you are at the bottom of
the chat. Recalculate, Rescore and its new preview show "Working…" while they
run, and every way they end (done, refused, connection lost) takes the line away
and says how it ended. Pop-ups (Make Points Final, the Game Manager's big text
box, the Message pop-up) show their result inside themselves while open.

What stayed as it was: lists a tool shows row by row (what a rescore would
change), Sign in / Register / Forgot Password / Reset Password (their error
stays beside the form), the page editor and published pages (their stylesheet
is untouched), and every sign-in, role and database check.

Checked with made-up members on a local test database in a real browser, light
and dark, including a slowed step and a cut-off one.

**Fixes after review (same PR).** Two different actions whose names start the same way ("rescore" and "rescore-preview", or two game rules) no longer share an error, so none shows twice. A vote's result on Game now shows inside the "How Points Are Earned" pop-up that covers the page. Closing the Message pop-up no longer wipes the "saved but not emailed" notice. Game Manage's text box and Home's box words no longer keep an old error after Cancel.

**Third round of review fixes.** In Game Manage, clicking another cell while a refused edit is open no longer throws away what was typed; only Escape or a save that works closes it. The Message pop-up no longer brings back an old error after a send with no subject. Voting inside the "How Points Are Earned" pop-up no longer scrolls the page behind it.
