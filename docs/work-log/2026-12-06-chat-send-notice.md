## 2026-12-06 — Send notice of chats to email of invited party. (#288)

In Comm's live (Sync) chat window there is now a **Send Notice** checkbox just
above the Send button. Tick it and, after your message is saved, the other
people in the chat get a short email saying you sent them a chat message in
WaveCenter, with a link to open the chat and answer while it is still live. The
email never contains what you wrote, and a member whose name is private stays
anonymous in it. The box is not on the Async form or the task page's chat box,
and it unticks itself after each send.

If the email cannot go out (email not set up, the email service says no, or you
have hit the 20-emails-an-hour limit), you are told in plain words that the
message was sent but the notice was not. The message is never lost or sent twice.

Behind it, a new database function finds the other members' addresses for the
server only, and only when the sender is in the chat; no member's browser ever
sees an address. A small log table (with row-level security on from the start)
counts notices toward the same hourly limit as emailed messages.

**Review fixes (same day).** The hourly email allowance now counts every address a notice goes to, not one per notice, so a group chat can no longer slip 9 emails past each count. Notices and the Message form now share the one 20-an-hour allowance in both directions, and two notices sent at the same moment can no longer both get past it. The notices also go out together, so a slow email service cannot make a saved message look unsent.
