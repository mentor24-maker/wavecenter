## 2026-11-28 — Steps left after a merge get lost: file them as tickets (#238)

WC-257 changed WaveCenter's emails, but the change only reaches members once
someone pastes the new templates into the live email service. That step was
written in one sentence of the merge card and in a doc, and nowhere else.
When the ticket went Live it left the board, the step was forgotten, and Dane
kept getting the old-style emails.

Spirality's rulebook already said "work that is left after the merge gets its
own ticket", but WaveCenter's own loop instructions never picked it up. Now
they do, at every step: the spec and intake passes file the live step as its
own ticket when they write the spec; the build pass files any step still left
before it opens a pull request and names it in the pull request; and the
review pass sends back any pull request that mentions such a step with no
ticket for it. The follow-up ticket sits in Queued with a "Waits on" line, so
it is visible on the board straight away but no builder can pick it up until
the pull request it follows has merged.
