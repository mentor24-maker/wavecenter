## 2026-12-25 — Give every WaveCenter screen one clear title and tidy headings (#338)

Every screen now starts the same way: one plain title, the screen's main button
at its right, and, where pages nest, a small trail above it that leads back
(Projects › the project's name › Edit, Teams › the team's name › Discussion,
Admin › Website › the page's name). Titles like "Edit project: Name" and
"Discussion: Name" are gone; the name moved into the trail.

Section headings used to be small spaced capitals. They are now ordinary
headings in three steps (title, section, sub-section). Every heading, button,
form label, column heading and open-or-close toggle is written in Title Case.
A new check in `npm run verify` reads the screens' source and fails when one is
not, so it stays that way.

The Game menu (My Points, Leaderboard, Manage) and Comm's Sync and Async are now
one and the same tab bar, drawn as links.

What did not change, on purpose: published website pages (including Home when a
page is set as home), the page editor, the signed-out picture pages and Home's
glass boxes keep their old sizes and capitals.

### Rework after review (2026-12-25)

Review found the capital-letter check was missing words it should have caught.
It now also reads words inside bold or span tags, in template strings, passed
through props such as `heading=` and `submitLabel=`, and kept in lists
(`label:`, `title:`). Everything it then found was put in Title Case (for
example "Your Finished Tasks", "Add a Proposal", "Parent Project"), and the
last word of a label is always capitalised ("Email You Registered With"). The
"Add Proposal" and "Create Team" buttons now sit in the title row beside the
title, and the website page's trail shows Admin › Website › the page's name. The
guide's notes on the signed-out pages were corrected to say what actually changed.

### Second send-back (2026-12-25)

Review found a few more labels still in lower case ("Featured Content", "Confirm My Answer", "Added By"), and help text that had wrongly been capitalised. All fixed; the hints beside Slug and Description are back to sentence case, and "Message Yourself" is capitalised only in its heading. The Title Case check now also reads words kept in `.ts` files, template strings inside conditions, and words passed to the column-heading helper, and it skips hints; each has a test sample. The Members permissions names stay as written because a database test matches them; that is listed in the Alphire UX doc.

### Third send-back (2026-12-25)

Review found the last lower-case words on Game > Manage ("Use This Text", "Name of the New Action", "Why the New Action Has Its Effort Score", "What Counts"), on Projects ("New Project's Name", "New Tag's Name") and on the score pop-up ("Farm Risk" as a heading, though the name stays as written in sentences). All fixed, plus "Other Website" in the social links list. The small names above a value, the Profile choices and the permission names are listed as exceptions in the guide. The automatic check now also reads the `core/` folder, the save-button words, a text pop-up's title, and lists of names keyed by field, each with a sample in its test.

### Last round: four small letters (Dane chose "A", 2026-12-25)

Four spots still had a small letter. The box for writing why a new action got its score, and the hover text on the letter F, now say "Farm Risk". The two arrows on the meeting calendar are now named "Previous Month" and "Next Month" for screen readers. Nothing else changed.
