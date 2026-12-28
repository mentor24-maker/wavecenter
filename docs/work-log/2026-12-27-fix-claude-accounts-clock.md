## 2026-12-27 — Fix the Claude accounts test that fails since 5 PM December 27 (#366)

One test went red for every pull request at 5:00 PM Mountain on December 27.
The test pretends it is December 25, but one step of the account-switching
script looked at the real clock instead, so a time stamp the test had just
written looked like it was already in the past and was thrown away. The script
now hands the pretend clock to every step. On the Mini's lanes no pretend clock
is set, so they use the real clock exactly as before. The test and its dates
are unchanged, and it passes today.
