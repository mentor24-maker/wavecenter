## 2026-12-08 — Add the ability to add emojis to both Sync and Async Comm (#307)

There is now an emoji button beside the message box in both halves of Comm.
Async messages (the email-like ones) can also be formatted with bold, italic,
lists and links, using the same editor as task comments.

The emailed copy of a message leaves the formatting symbols out, so nobody's
inbox shows stray `**`. It still keeps each link's address, lists and blank
lines. Nothing about how messages are stored changed.
