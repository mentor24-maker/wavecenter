## 2026-12-07 — Add a poll module to the website builder (#299)

Pages built in the website manager can now ask a question. A manager adds a
**Poll** with 2 to 10 answers. A signed-in member votes once, and the results
take the poll's place on the same page: that is the "results page" Dane asked
for. A visitor who is not signed in sees the question and a note to sign in.

The database holds the rules too, so nobody can vote twice, vote as someone
else, change a vote or see who voted for what. Voting earns no points yet.
