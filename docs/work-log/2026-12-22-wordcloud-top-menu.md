## 2026-12-22 — Add a top menu to Wordcloud module (#330)

The Word cloud's settings panel was one long scroll. It now has a row of four
tabs across the top: Keywords (the words list and paste box), Discovery
(finding more words from documents and the web), Settings (turned words,
spacing, arrangement) and Style (font, colours and the box look). Dane picked
the Settings contents. Nothing new is saved, and switching tabs keeps anything
typed, because the hidden tabs stay in place behind the scenes.

**Review fix:** the tab labels were white on white in light mode (the tab buttons never set a text colour). They now use the page's own text, field and line colours, so they read in both light and dark mode.
