## 2026-11-29 — WaveCenter's own door moves ticket statuses and hands Dane his card (#253)

WaveCenter is moving off the old copy of Spirality's ticket code onto its own
"door", one small piece at a time. This piece is the two moves that carry the
rules protecting Dane's attention.

- **Moving a ticket (`status`)** now works through WaveCenter's own door. It
  will not put a ticket into either of Dane's two statuses ("Needs your input"
  and "Ready to launch"); it points the caller to `ask` instead. Moving into a
  machine status takes Dane's name off the ticket, and the move is read back
  so a move that did not stick says so.
- **Handing a ticket to Dane (`ask`)** checks his card first: his own words,
  a 50-100 word explanation, and a last line naming his move (Merge, Close or
  Reply) with a reason. A card that is not in that shape is refused before
  anything is written. Then the card is posted, the ticket moves into his
  status, and he is assigned, all read back.
- It will not mark a ticket "Ready to launch" without a passing review, will
  not ask him when his own comment is the newest one (he already answered),
  and will not post a second card on one he has not answered yet.

Why it matters: these are the rules that keep Dane's two statuses his and
keep him from being asked the same thing twice. Every refusal has its own
test. Nothing changes for the loops yet; they switch to the new door in a
later ticket, which will be a one-word change.
