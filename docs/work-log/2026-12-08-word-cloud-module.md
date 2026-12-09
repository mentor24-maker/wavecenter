## 2026-12-08 — Create a word cloud module (#309)

The website builder has a new module, **Word cloud**, beside Poll and Quiz.
You type words (or paste a list), give each a weight from 1 to 10 that sets its
size, pick one of 20 Google fonts, and choose colours, thickness, spacing and
whether some words stand upright. It looks the same in the editor, the
phone, tablet and desktop previews, and on the published page.

Not in this version: AI suggesting the weights. Dane chose to build the cloud
first; that is its own ticket, WC-349.

Because the font comes from Google Fonts, a visitor's browser asks Google for
it when a page holds a word cloud.

Database: no change.
