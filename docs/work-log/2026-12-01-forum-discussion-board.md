## 2026-12-01 — Build a basic discussion forum (#280)

Every Forum topic now has its own discussion board. On a topic's page, the
Discussion box used to say only that threads had not been built; now it is a
link to the topic's board and says how many threads there are. On the board,
any member can start a thread (a title and an opening message), and the
topic's threads are listed with the newest activity first. Opening a thread
shows every post oldest first, with a box to reply at the bottom. Posts use
the same formatting as task comments (bold, italic, lists, links), and
nothing typed into one can run as code in someone's browser.

Members can change and delete their own replies; an admin can delete any
reply. The first message of a thread only goes when the whole thread is
deleted, which an admin can always do, and the member who started it can do
until someone else replies. Deleting a topic now also deletes its
discussions, and the delete question says so.

The rules live in WaveCenter's core with their own tests, and the database
repeats every one, proved by ten new checks on the private test database.
Points for starting a thread and replying, which Dane asked for, come next
as their own ticket (WC-318), so they can be checked on their own.
