## 2026-12-06 — Set Teams up similar to Projects (#291)

Every team now has its own page and its own discussion board, the same way every project does. On the Teams page, a team's name is now a link: click it and you land on that team's page, which shows its description, its members (only as much of each as their profile allows), who made it and when, and the same six boxes a project page has. The Discussion box opens the team's board, where any member who may see teams can start a thread, reply, and edit their own posts; the rules for deleting are the same as on a project board.

Why it mattered: Dane described teams and projects as "two different axes upon which to organize people". Until now a team was only a row in a table. Now people can talk inside a team.

Under the hood: team boards got their own two database tables rather than sharing the project ones, so nothing about project boards can break. Starting a team thread and replying earn the same two points that project boards earn. Sub-teams and tags were left out on purpose, per Dane's answer on the ticket.
