# Alphire UX in WaveCenter

WaveCenter's screens follow the Alphire UX rulebook, the one set of rules for
how every Alphire app looks and reads. It is in a private repository, on the
Mini at `/Users/daneofearth/WebApps/alphire-ux/docs/RULEBOOK.md`. Cite a rule as
"Alphire UX 2.1".

**The deal** (Dane, 2026-12-25: *"yes, shared rules but let each app keep its
own colors"*): how a screen works, its sizes and its spacing follow the
rulebook; WaveCenter keeps its own colours (the aquamarine boxes that deepen as
they nest, the dark-gold hairlines, dark mode), its font and its corners. A
colour word in the rulebook (green for Save, red for Delete, blue for the main
action) says which kind of button it is; the shade is WaveCenter's. No Alphire
colour is brought in.

WC-381 took section 2, the base values. WC-382 took sections 1, 4 and 5:
capital letters, the title row and headings, and tabs (below). WC-383 takes section 3,
buttons (below), in slices. Dialogs, forms, messages and tables follow in
WC-384 to WC-389. WC-385 took section 6, form boxes (below). WC-389, slice A, wrote the rule-by-rule table ("Every rule, sections 1 to 10", below); the browser walk is WC-402 (WC-399, slice A, fixed Teams and a task's page) and the written-out sizes WC-400.

## Where the values live

| File | What it holds |
|---|---|
| `app/alphire-tokens.css` | alphire-ux's `css/tokens.css`, byte for byte. **Never edited here.** Imported first, in `app/layout.tsx`. |
| `app/globals.css`, first `:root` block | WaveCenter's own names: `--space` (1rem, kept in rem so published pages follow the reader's text size), the four box levels (`--level-0` to `--level-3`), `--add-*` (the Add Task blue), `--done-*` (the done row's grey), `--icon-badge`, the header's picture and shade, Home's glass, and the translucent blacks, whites and shades used for shadows and overlays |
| `app/globals.css`, second `:root` block | the **look names**: each shared colour, the font and the corners, given WaveCenter's own value, pointing at the names above |
| `app/globals.css`, dark `prefers-color-scheme` block | the dark value of everything that differs by mode |

**Shared as they are** (the same as Alphire's): text sizes, line heights,
spacing, control and field sizes, and the radius and colour names WaveCenter
does not list as look names. **Look** (WaveCenter's own): `--ink-*`,
`--border-*`, `--bg-*`, `--status-*`, `--focus-ring-color`, `--tab-selected`,
`--mark-bg`, `--btn-*` colours, `--message-*`, `--table-*`, `--font-sans`, and
`--radius-sm`, `--radius-input`, `--radius-btn`, `--radius-container`. The exact
list is `LOOK_COLOURS` and `LOOK_OTHER` in `scripts/lib/alphireUx.test.mjs`.

Examples: `--bg-page` is `--level-0`, `--ink-primary` is `--fg`,
`--ink-secondary` is `--muted`, `--link-ink` and `--btn-blue` are `--accent`,
`--border-light` is `--line`, `--bg-input` is `--field`, `--table-head-bg` is the
dark blue bar `#015f80`, `--btn-danger-flat` is `--error`. `--btn-green` is a
sea green (light `#1e7a55`, dark `#5fd6a3`), plainly not the accent; the text
on it is `--btn-text` (`--on-accent`), 5.3 to 1 in light mode and 9.2 to 1 in
dark.

## What `npm run verify` checks (`scripts/lib/alphireUx.test.mjs`)

- The shared file matches the recorded commit and SHA-256 fingerprint, and each
  shared value matches the recorded list (`scripts/lib/alphireUx.recorded.json`),
  so changing one value fails the test and **names** it.
- Only look names are given WaveCenter's value, and every one has one, in light
  and in dark mode. Changing a look value to another readable colour passes.
- Each text and background pair meets 4.5 to 1, on every box level it sits on,
  in both modes (the list is `ON_SURFACE` and `PAIRS` in the test).
- No rule writes a colour out. Listed exceptions: none (`COLOUR_EXCEPTIONS`).
- The rows of the rule table below that name `scripts/lib/alphireByHand.test.mjs` (WC-401): button kinds, heights, shape and focus (3.2 to 3.6), the title and its line (4.1 to 4.5), tabs (5.1, 5.3), form boxes (6.4, 6.5), sort buttons (8.7), dialogs (9.1 to 9.3), breakpoints (10.4), images and clickable elements (10.6). It reads `app/globals.css` and the source with the TypeScript parser. Where a rule is held on purpose it names the exception and its reason in the test (`OWN_H1`, `FILLS_ITS_HOLDER`, `LAYOUT_ONLY_IN_BREAKPOINT`); a name that is no longer needed fails the test (`OWN_H1`: the file has no `<h1>`; `FILLS_ITS_HOLDER`: the rule is no longer `width: 100%`; `FIXED_WIDTH_DIALOGS`, `LAYOUT_ONLY_IN_BREAKPOINT`: likewise), so each list only shrinks.

## Exceptions (held at their present values)

- **The header bar and its picture, Home's picture and glass boxes, the
  signed-out picture pages**: their colours and pixel sizes are unchanged
  (`.site*`, `.brand`, `.mark`, `.who`, `.way-in`, `.landing`, `.unread-badge`).
- **Published website pages** (`/site/<address>`, which can also be Home) and
  **the page editor** (`/admin/website/[id]/edit`) take their sizes from the
  same stylesheet, so every rule they can reach keeps its present size,
  including the plain element rules (`h1` to `h3`, `label`, `input`, `button`,
  `ul.plain`, `.note`, `.error`, `.quiet`...) and the Timeline slider's
  `.evolution-*` rules, which a published page draws. Those move to the shared sizes
  in the tickets that restyle titles, buttons, forms and tables, each of which
  must show a published page unchanged. Checked by comparing computed styles
  of a page built from all 14 module kinds, light and dark, before and after.
  **Compared on 2026-12-27 (WC-408)**: main before the Alphire work (`86929da`)
  against main at `3129229` (after #358 to #366), every element's computed
  styles, on a local stand-in with made-up data, at 1440 and 390 pixels, light
  and dark, as a visitor and as a signed-in member, at normal and large
  (24px) browser text. The page held all 14 module kinds (heading, text,
  image, button, leaderboard, completed tasks, latest members, timeline, poll,
  word cloud, quiz, video, video table, working tasks), each checked to draw
  something (the video and video table with real YouTube addresses, the table
  scrolling), plus an answered poll and an answered quiz. Modules are named by
  their section, not by CSS class. Heading, text, picture, button, video,
  video table and word cloud have no difference at all. The only value that
  differs inside any module is `overflow-wrap`, `normal` to `anywhere`, on the
  note lines and "Sign in" links of the leaderboard, completed tasks, working
  tasks, latest members, timeline, poll and quiz modules (the shared `.note`
  rule, WC-402). It only changes where a word longer than its box breaks.
  In the page header "Log out" became "Log Out", about 2px wider. Home's own
  boxes, buttons and headings moved onto the shared steps by design: box
  padding 17.6px / 18.4px to 16px, box and section headings 13.6px to 13.12px,
  the visually hidden page title 28px to 24px, and the landing page's Log In
  button from 38.4px tall with 16px words to 32px tall with 13.12px words.
- **Dane's own choices keep their look**: the folded, darker Add Task box, grey
  done rows with a black title, the dark blue table headings.
- **Counted but not changed yet**: every other written-out font size and spacing value is counted by `SIZE_CEILING` in `scripts/lib/alphireUx.test.mjs`. The rules left out of the count are the ones named in `SIZE_EXCEPTIONS`: the header, Home and landing pictures, the Timeline slider, and everything published (`.site` and the `.site-*` modules: video, button, poll, leaderboard, section, headings and the rest). The admin form `.site-page-form` is not published, so it is counted. Shared element rules (label, input and the like) are counted but held: a later ticket must not move them onto a step without comparing a published page's computed styles. A `:not(...)` part of a selector never makes it an exception.
- Sizes that no shared step covers stay as written: the header's 3.25rem name,
  the landing page's headline, and sizes set by the screen (`vw`, `cqw`, `ch`).
- Corners stay WaveCenter's: `--radius` (10px) and its own `--radius-chip`,
  `--radius-pod`, `--radius-wide`, `--radius-lg`.

## Titles, headings and tabs (WC-382: Alphire UX 1, 4 and 5)

- **One title row per screen**, `app/TitleRow.tsx`: the plain title (`<h1>`,
  24px, weight 800), the screen's main button at the right, and at most one
  line under it (`.page-desc`). Where pages nest it draws a trail above the
  bare title: Projects › the project's name › Edit; Teams › the team's name ›
  Discussion; Admin › Website › the page's name; Game › How Points Work.
  The Tasks page keeps its Launch AI Agents switch at the right of its row.
- **Three heading levels under the title:** `h2` a section (`--text-lg`, 700),
  `h3` a sub-section (`--text-base`, 700). No spaced capitals.
- **One tab bar**, `.tabs`: links with `aria-current="page"`. The Game menu
  (My Points, Leaderboard, Manage) and Comm's Sync and Async both use it.
- **Exception:** the Members permissions table's column names (`PERMISSIONS` in `core/members.ts`, such as "Read task") are also stored in and matched against the database by a migration test, so they stay as written. Help text beside a field (class `hint`) stays in sentence case (1.2).
- **Exception:** the small names above a value (`<dt>`, such as "Last finished", "Made by", "AI score", "Related tags", "Triggered by") and the three choices on Your Profile ("Private: Only you see your name and bio.") are read as short sentences, not headings, and stay as written. So does "Task points ÷ automatic points" (`core/pointsRatio.ts`), which sits inside a sentence a test matches.
- **What the Title Case check reads:** every `.tsx` and `.ts` file under `app/` and `core/`, apart from published-page words (`core/website.ts`, the `site*` files, `app/site/`, the page editor) and the files named in `KEPT_AS_THEY_WERE` in `scripts/lib/screenTitles.test.mjs`. It reads words handed over as `saveLabel`, a text pop-up's `title` (also as a template), a `*_LABELS` list and `sortHeading`.
- **Title Case** (1.1 to 1.3, `scripts/lib/titleCase.mjs`) for headings,
  buttons, links drawn as buttons, `<summary>` toggles, column headings,
  labels, legends, captions and an icon button's `title`. `npm run verify`
  checks them (`scripts/lib/screenTitles.test.mjs`, which reads the source
  with the TypeScript parser). A small word that is part of the verb ("Log
  **In**") is capitalised by hand; the check cannot tell. The last word of a
  label is always capitalised (1.3). The check also reads words inside
  `<strong>` or `<span>`, in template strings, and handed over through a
  prop (`heading=`, `submitLabel=`, `label=`) or a `label:`, `title:` or
  `heading:` entry (Alphire UX 1.4, WC-382 rework). When something is filled
  in while the app runs, the words around it are checked and the filled-in part
  is not.
- **A panel's main button sits in the title row.** A panel that owns the
  state ("Add Proposal", "Create Team") draws its button there through
  `app/TitleAction.tsx`, which puts it in the title row's button area once the
  page runs in the browser. The browser
  tab keeps the one title, "WaveCenter".

**Exceptions (these keep their old look and words):** a published website page
(`/site/<address>`, also Home when a page is marked as home), the page editor
`/admin/website/[id]/edit` and every file under `app/site/`: all wear
`.keeps-look`, which holds the old `h1` to `h3` values (1.75rem title, small
spaced capitals for `h2`, the browser's own `h3`). The signed-out picture pages
(`.landing`) and Home's glass boxes (`.home-page .dashboard`) hold the same
values, so Home's boxes keep their large titles. The wording of the
signed-out pages and Home's boxes was changed to Title Case along with the
rest (for example "The Hub of the DEO Movement"); the sign-in, register and
forgot-password titles went from 28px to 24px. The held rule is `:where(.keeps-look, .landing, .home-page .dashboard)`
in `app/globals.css`.

## Buttons (WC-383, slice A: Alphire UX 3)

Dane chose slice A on the ticket: the four kinds, two sizes and the check
came first (slice A); the screens move onto them in the slices after (green
Save, red Delete, one blue per screen). The row-action icons and the text
links drawn as small buttons are done (WC-392): see the last bullet.

- **Four kinds** (3.2), drawn in `app/globals.css` after `button:disabled`:
  `btn` (outlined: the box's own colour, black text, gold border; hover
  `--bg-hover`), `btn btn-primary` (the one main action, `--btn-blue`),
  `btn btn-save` (Save and go-ahead, `--btn-green`) and `btn btn-danger`
  (what removes, `--btn-danger-flat`). **Two sizes** (3.3): 32px
  (`--btn-height`, `--btn-pad-x`), and `btn-sm` 24px (`--btn-height-sm`,
  `--btn-pad-x-sm`, `--text-xs`) in a table row. Text `--text-sm`, weight 600,
  1px border, `--radius-btn`, never wrapping.
- **Hover, disabled and focus** on every kind. Hover is the kind's own
  `-hover` colour. Disabled is a colour (`-disabled`), never a fade (3.5): the
  old `opacity: 0.5` is turned off on `.btn`. Focus is a 2px
  `--focus-ring-color` outline, 2px off (3.6).
- **Measured** (text `--btn-text` on the fill; light / dark): blue 7.1 / 10.2,
  hover 9.7 / 11.6; green 5.3 / 9.2, hover 7.6 / 11.2; red 8.2 / 8.5, hover
  12.0 / 10.2; outlined text on its hover 12.6 / 10.1. A disabled button's
  text is deliberately dim (about 2 to 1 on its fill, as the rulebook allows
  for a control that cannot be used). The pairs are held in
  `scripts/lib/alphireUx.test.mjs`, also in the Add Task box and on Home,
  where the blue follows the box's own accent.
- **Not a kind** (3.11), each named in `NOT_A_KIND` in
  `scripts/lib/buttons.test.mjs` with its reason: icon buttons (`icon-button`,
  `home-box-pencil`), table sort buttons (`sort`), section toggles
  (`section-toggle`), the Timeline slider's arrows and handle
  (`evolution-arrow`, `evolution-thumb`), a Game table cell (`cell-edit`),
  the calendar's days (`calendar-day`), the emoji picker's emojis
  (`emoji-choice`), the word cloud's tabs and the factor dialog's reason
  cells, and three numbers that open something (`member-count`, `points-open`,
  `factor-score`: they read as the number). The header's links are links, not
  buttons.
- **The check** (`scripts/lib/buttons.test.mjs`, in `npm run verify`) reads
  every `<button>` in `app/` with the TypeScript parser. One with no kind
  and not on that list fails, **except** the ones counted in
  `scripts/lib/buttons.pending.json`, per file: buttons not yet moved onto a
  kind. That list only shrinks; the test fails if a count is too low too, so
  each later slice lowers it and it ends empty.
- **Colouring (WC-391, slice B):** 123 buttons moved onto the kinds. Green
  (`btn-save`) for Save and go-ahead (Save, Approve, Put These Live, Rescore
  These, Make Points Final, Confirm My Answer, Change Email, Save New Password);
  red (`btn-danger`) for what removes (Delete, Remove, Yes, Delete); **at most
  one blue** (`btn-primary`) per screen: Add Proposal, Create Team, Make Page,
  Add Task, and the one main button on Log In, Register and the reset-link page;
  everything else is outlined (Edit, Cancel, Clear Filters, Send, Post).
  A button in a table row or beside a comment takes `btn-sm`.
- **Row actions and links (WC-392).** Edit and Delete in the tables on
  Proposals, Teams, Meetings, Projects, Tags and Tasks are `icon-button`s with
  a Lucide-style 1px icon from `app/Icon.tsx` and an aria-label; the bin is red
  on every screen (`button.icon-button.danger`). Text links that do something
  are `btn btn-sm`, including the meeting answers (the chosen one adds
  `btn-primary`) and the two Attach labels (a `label` around a hidden file box, so Tab
  cannot reach the picker yet: WC-399); real links to another page stay links. Left alone:
  three numbers that open something (member count, points, factor score; named
  in `NOT_A_KIND`), and, because published pages share them, the header, the
  emoji toggle and the Timeline slider's Close.

## Every rule, sections 1 to 10 (WC-389, slice A)

Written on 2026-12-27 from the code and the tests, with no browser (Dane chose
slice A on WC-389). The test in `scripts/lib/alphireRuleTable.test.mjs` (in
`npm run verify`) fails if a rule from 1.1 to 10.10 is missing from the table
or listed twice; if a **Met** row names no file that exists; if a file named in
any row is missing; or if an **Open** row names no follow-up ticket. The words:

- **Met**: a check in `npm run verify` fails if the rule breaks. The check is named.
- **By hand**: done, and written down in this file or a ticket, but nothing checks it yet.
- **Exception**: held on purpose, with its reason and who chose it.
- **Open**: not yet met or not yet looked at. WC-408 (published pages), WC-409 (phone leftovers), WC-412 (icon buttons and row actions), WC-413 (trails on nested pages), WC-415 (the Teams calendar outside a wrap), WC-416 (text under the title) or WC-400 (written-out sizes) settles it.

| Rule | What it asks | Status | What checks it | Notes |
|---|---|---|---|---|
| 1.1 | Title Case on buttons, headings, labels, tabs | Met | `scripts/lib/screenTitles.test.mjs` | Held exceptions: the Members permission names, small `<dt>` names, published pages |
| 1.2 | Sentences, names and software words stay as written | By hand | `scripts/lib/screenTitles.test.mjs` | The test reads only the listed words, not whole sentences; an error sentence in Title Case would pass. WC-401 looked: whether a sentence is a sentence is a judgement a test cannot make, so it stays by hand. WC-407 read the sentences in the errors, empty lists and dialogs it opened (below): each was a sentence. Still by hand. |
| 1.3 | The word-by-word rule | By hand | `scripts/lib/screenTitles.test.mjs` | The test catches a missing capital, not an extra one ("The Name Of The Thing" passes). The rule is `scripts/lib/titleCase.mjs`. WC-401 looked: telling an extra capital from a name ("WaveCenter", "DEO") needs a list of names that does not exist, so it stays by hand. WC-407 read every heading, summary and table heading on 21 screens: no extra capital found. Still by hand. |
| 1.4 | The label check fails when it finds far fewer labels | Met | `scripts/lib/screenTitles.test.mjs` | Fails under 300 labels found |
| 2.1 | No colour or size written into a rule | Open | `scripts/lib/alphireUx.test.mjs` | Colours: met, the test fails on one. Sizes: the test counts written-out font sizes (20 now) and spacing values (113 now) outside the exceptions and fails if either count grows or shrinks without `SIZE_CEILING` being updated; each screen group moves onto the steps in its own ticket (WC-400 slice 1 wrote the test, changing no screen; WC-403 moved Tasks and Projects, 22 to 20 and 130 to 113) |
| 2.2 | The shared names and values are the same | Met | `scripts/lib/alphireUx.test.mjs` | The copy matches the recorded commit and fingerprint, from alphire-ux d03515e. The rulebook has since dropped `--border-light` and changed `--border-strong` and two secondary-button borders (645b647); WaveCenter sets its own border colours, so nothing on screen differs |
| 2.3 | A new colour gets a name first | Met | `scripts/lib/alphireUx.test.mjs` | Only look names are redefined; no colour written in a rule |
| 2.4 | Text readable on what it sits on | Met | `scripts/lib/alphireUx.test.mjs` | 4.5 to 1 on every box level, both modes |
| 2.5 | The system font | Exception | `scripts/lib/alphireUx.test.mjs` | WaveCenter keeps its own `--font-sans` (Dane, 2026-12-25) |
| 2.6 | An app's own tokens come after the shared ones | Met | `scripts/lib/alphireUx.test.mjs` | The shared file loads first |
| 2.7 | Dark borders, 4.5 to 1 against their background | Exception | `scripts/lib/alphireUx.test.mjs` | WaveCenter keeps its gold hairline: it measures 3.0 to 4.1 to 1 on the box levels in light mode and 3.5 to 6.0 in dark, the 3 to 1 bar web accessibility sets for outlines. Dane chose "keep as exception" (WC-410, 2026-12-27). Nothing on screen changes |
| 3.1 | Every button is `btn` plus a kind | Open | `scripts/lib/buttons.test.mjs` | 77 buttons in 15 files are still counted as not moved (`buttons.pending.json`), most in the page editor and published pages, which are held: WC-408 |
| 3.2 | The four kinds | Met | `scripts/lib/alphireByHand.test.mjs` | A button reading Save must be `btn-save`, one reading Delete or Remove `btn-danger`; the removal question's red button and outlined Cancel are held. The test reads the words in a button, including both sides of `{pending ? "Saving…" : "Save"}` and a prop named `saveLabel` or `submitLabel` (read as Save); it cannot tell that a button with other words has the right kind |
| 3.3 | Two heights | Met | `scripts/lib/alphireByHand.test.mjs` | `.btn` is `--btn-height` (32px) and `.btn-sm` `--btn-height-sm` (24px); a kind sets only colour names, and a height is set only in the one base `.btn` rule and the one base `.btn-sm` rule, outside any `@media`. Exceptions: `.calendar-head button` makes the Teams month arrows (`btn btn-sm`) 26px tall, not 24px; any other `<box> button` rule must be listed in the test |
| 3.4 | Shape: text size, weight, border, never wrapping | Met | `scripts/lib/alphireByHand.test.mjs` | `.btn`: `--text-sm`, weight 600, 1px border, `--radius-btn`, `white-space: nowrap`; `.btn-sm`: `--text-xs`; no button rule lets the words wrap. Exceptions: `.calendar-head button` makes the Teams month arrows 24px text (not `--text-xs`); `.project-tag-list button` makes the tag remove button 14.4px text (not `--text-sm`). Narrow-screen exception: at 480px and below `.table-search .btn` uses `font-size: inherit` (8.10), so it is not `--text-sm` there |
| 3.5 | Disabled is a colour, never a fade | Met | `scripts/lib/buttons.test.mjs` | |
| 3.6 | Focus is visible | Met | `scripts/lib/alphireByHand.test.mjs` | `.btn:focus-visible` is a 2px `--focus-ring-color` outline; no rule for a button removes the outline (`outline: none`, `0` or `0px`, `outline-style: none`, `outline-width: 0`) |
| 3.7 | One main action per screen, in the title row | By hand | WC-391 (Buttons section above) | One blue per screen was set by hand; nothing counts them. WC-407 counted the blue main buttons on 27 screens: never more than one (Add Proposal, Create Team, Make Page); no screen has two. |
| 3.8 | An icon-only button is a square with an aria-label | Met | `scripts/lib/buttons.test.mjs` (the size), `app/globals.css` | Every `icon-button` is `--icon-btn-size` (32px) with the `--radius-sm` corner, and `--icon-btn-size-sm` (24px) with a 1rem icon inside a table cell (`td .icon-button`). The corner × of a pop-up (`dialog-close`) stays 32px even when the pop-up is drawn inside a cell. WC-407 found every icon-only button square and named (an aria-label or a tooltip); WC-412 set the sizes. The test reads the sizes; `scripts/lib/formLabels.test.mjs` does not read the names |
| 3.9 | A choice in a dialog is blue, a Save is green | By hand | WC-391 (Buttons section above) | WC-407 opened 104 dialogs on the walk (Delete questions, the Game Manage text boxes, the Explore pop-ups, the message form): a go-ahead was green or red and Cancel outlined; no dialog offers an Overwrite, Replace or Duplicate choice, so no blue choice exists to check. Still by hand. |
| 3.10 | Row actions are icons | By hand | WC-392 (Buttons section above) | WC-412 turned Game Manage's Sizes table row buttons (Preview, Edit, Remove) and the Projects and Tags tables' View link into icons from the one icon set (`app/Icon.tsx`: `view`, `preview`, `edit`, `delete`). Words stay on purpose: the How Points Are Earned table's "Vote" and "Withdraw" (`app/game/RuleVoteCells.tsx`), because they sit in the vote form and a bare icon would not say what they do. Comm's Restore on a trashed message is the restore icon, 24px with a tooltip, like Trash Every other table's row actions are icons |
| 3.11 | A control that is not a kind is listed with its reason | Met | `scripts/lib/buttons.test.mjs` | `NOT_A_KIND` |
| 4.1 | One title row, one `<h1>` | Met | `scripts/lib/alphireByHand.test.mjs` | The `<h1>` is `--page-title-size` (24px), weight 800, and no screen draws its own `<h1>` except the held ones (`OWN_H1`: the signed-out pages, Home, and Tasks, which keeps its Launch AI Agents switch beside the title; the test fails a file in that list that no longer has an `<h1>`). No rule ending in `h1` (inside a breakpoint too, and `font:` as well as `font-size`) may resize it, other than the held looks |
| 4.2 | The bare title, with a trail where pages nest | Met | `scripts/lib/screenTitles.test.mjs`, `scripts/lib/alphireByHand.test.mjs` | The second test fails a `TitleRow` title with a colon, arrow or dash in it. WC-407 looked at every nested page; WC-413 gave Member Profile (Game › Leaderboard), Meeting Invitation (Teams) and Admin > Website > Edit sections (Admin › Website › the page) the same trail, and the old bottom or back links went. Edit sections still asks before leaving with unsaved changes, from the trail too. |
| 4.3 | At most one line under the title, 150 characters | Open | `scripts/lib/alphireByHand.test.mjs` | The check reads only what `TitleRow` draws (one `.page-desc`; a written-out `description` over 150 characters fails) and Comm's mode help (`commMode.ts`). WC-416 shortened Projects, Members, Teams (Team Manager), Your Profile and Admin > Website to one `TitleRow` line each, 150 characters or fewer (measured: Admin > Website 110, Teams 85 as an admin and 77 as a member, Projects 82, Profile 78, Members 76 as an admin and 71 as a member; Profile's "not set up yet" note sits inside its panel, not under the title); the longer explanations moved down beside the lists they explain. Admin > Website > Edit sections (238 characters) keeps its look on purpose and was left out of WC-416: a held exception under that ticket's scope, and no other ticket is due to change it. It still does not meet the rule; Teams' "what a team is" sentence now sits in the Teams panel. |
| 4.4 | Three heading levels, none bigger than the title | By hand | Titles, headings and tabs section above | WC-407 measured the headings on 27 screens at 1440px: the title is 24px; no h2, h3 or h4 is bigger (17.6px at most), and there are never more than three levels. Still by hand. |
| 4.5 | No spaced capitals, no pill as a heading | Met | `scripts/lib/alphireByHand.test.mjs` | No `h1` to `h3` rule sets capitals, spaced letters or a pill shape; the held published pages, signed-out pages and Home's boxes are left out |
| 4.6 | A busy screen's toolbar sits under the title row | By hand | Tables section above | WC-407 looked at the filter bars on Tasks and Members (in screenshots): each sits under the title row, inside the screen's body, and none is in the title row. Still by hand. |
| 5.1 | A tab bar is its own row under the title | Met | `scripts/lib/alphireByHand.test.mjs` | Every `.tabs` is a named `<nav>` with its own bottom line and gap under it. The test cannot tell the row sits directly under the title |
| 5.2 | A tab's size, weight and underline | By hand | `app/globals.css` (`.tabs`) | WC-407 measured the tabs on Game (My Points, Leaderboard, Manage) and Comm: 14.4px, selected 700 and the rest 500, 8px above and below, a 3px underline that is the accent when selected and clear otherwise; the same on each. Still by hand. |
| 5.3 | Tabs reachable from the keyboard | Met | `scripts/lib/alphireByHand.test.mjs` | Tabs are links (the test fails anything in a tab bar that is not a `Link` or `<a>` with an `href`), none is taken out of the Tab order or has its ring hidden, and the open one carries `aria-current` |
| 6.1 | A permanent label on every box | Met | `scripts/lib/formLabels.test.mjs` | Boxes in table rows are named by their column and an aria-label |
| 6.2 | Short settings beside, text boxes above | By hand | WC-385 (Form boxes section above) | `app/Field.tsx` draws both |
| 6.3 | Labels and boxes left-aligned | By hand | WC-385 (Form boxes section above) | WC-407 read the alignment of every label on 27 screens (none is centred or right-aligned) and looked at the forms in screenshots at 1024px: labels sit left, above or beside their boxes. Still by hand. |
| 6.4 | A box sized to what goes in it | Met | `scripts/lib/formLabels.test.mjs`, `scripts/lib/alphireByHand.test.mjs` | No box, or a rule for a class put on a box, is `width: 100%` except those named with a reason in `FILLS_ITS_HOLDER` (in-row boxes and fill-the-panel boxes, WC-385), and the width classes are used. The Message form's boxes use the long width (WC-399 slice A) |
| 6.5 | Box style | Met | `scripts/lib/formLabels.test.mjs`, `scripts/lib/alphireByHand.test.mjs` | The shared box rule has the 1px `--border-light` border, `--radius-input`, `--field-pad-y`/`--field-pad-x` and `--bg-input`; a width class sets only widths; no box rule removes the focus ring. Published pages, the editor and the signed-out pages keep the plain rules |
| 6.6 | Nothing overlaps or is pushed out of view | By hand | | Walked in a browser as an admin at 390px and 360px (WC-402 slice A, 34 screens, with 80-letter words in every text box), then by WC-407 at 1440px and 1024px, light and dark, as an admin, a member and a visitor on 36 routes (420 views): none scrolls sideways, nothing sits past the window's edge outside a table's own scroll, and no two buttons, links or boxes overlap. 104 dialogs opened (Delete questions, Game Manage text boxes, Explore pop-ups, the message form): each stays in the window. Left as they are: the Roles and Permissions table on Members scrolls inside its own box at 1024px (allowed by 8.4), and a visitor is sent to Log in on every signed-in screen. Phones' leftovers: WC-409 |
| 6.7 | Radios and checkboxes: control on the left | By hand | WC-385 (Form boxes section above) | |
| 6.8 | A label wraps one simple control | By hand | `app/Field.tsx` | |
| 6.9 | The right control; every filter can be cleared | By hand | Tables section above | Clear button on every table with a search |
| 6.10 | Label wrapping is a setting of each form and table | Exception | | The rulebook says it is built later in each app; not built here |
| 7.1 | One strip between the header and the page | Exception | `app/lib/messageStrip.test.ts` | Held: in a row or a long list the strip floats over (Dane, 2026-12-26); Sign In and its siblings keep the error beside the form |
| 7.2 | After a Save, a small card that fades | Exception | `app/lib/messageStrip.test.ts` | WaveCenter shows the saved news in the strip, which closes after four seconds (Dane, 2026-12-26) |
| 7.3 | An error says what happened and names the thing | By hand | `app/lib/messageStrip.test.ts` | WC-407 read the errors it caused: a project saved with no name says what happened and names the thing ("The new project was not saved. A project needs a name, and it cannot be blank."); a bad email says "Your email address was not changed. That does not look like an email address. Nothing was changed."; a refused read of tasks (made by taking the permission away on the test database) says "The tasks could not be loaded: permission denied for table tasks. Nothing has been lost; try reloading". All say what happened; the last shows the database's own wording. Not every error on every screen was caused, so it stays by hand. |
| 7.4 | An empty list says what it would hold and why | By hand | CLAUDE.md engineering rule 7 | WC-407 opened Tasks, Projects, Proposals, Teams, My Points, Comm and Profile as a new member with no data: each empty list says what it would hold and what to do (for example "No proposals yet: nobody has proposed a change. Click Add Proposal to make the first one."). Still by hand. |
| 7.5 | When one action can mean two things, ask | By hand | | No screen has this today |
| 7.6 | Words never cut through | By hand |  | Projects and Tags names wrap (WC-388, PR #352). WC-409 opened Members, Game, Projects and Tasks at 390px and 360px in a browser: no ordinary word splits and no table cell is cut off. A single word longer than its column (an email address, say) still breaks, on purpose, rather than push the page sideways |
| 7.7 | Say each thing once; closing a dialog is Cancel | By hand | `scripts/lib/dialogs.test.mjs` | The test reads the corner × and Escape, not the word |
| 7.8 | No stale screens | By hand | | WC-407 opened every screen the header and the pages' own links reach (36 routes) and found none showing old code; /chat now leads to Comm. Still by hand. |
| 8.1 | One table look; Actions heading left-aligned | Exception | | The Actions heading is centred (Dane, 2026-10-31) |
| 8.2 | A filter row above the heading row | By hand | Tables section above | |
| 8.3 | A table sits in a `.table-wrap` | Exception | Tables section above | Every data table on 27 screens sits in a `.table-wrap` (WC-407). The one exception is the month calendar in Teams' Meeting Manager panel (`table.calendar`, WC-415): it is a seven-column grid of date buttons, not data to scan, and it is about 340px tall. A wrap's `max-height: 75vh` is less than that once the window is under about 453px tall (a phone on its side), so a wrap would trap the month in a small inner scroll (seen in a browser at 452, 400 and 360px tall; at 640 and 900px the wrap adds no scroll, border or fixed heading). The calendar fits the panel without sideways overflow from 320 to 1440px. Any other table still goes in a wrap. |
| 8.4 | The page never scrolls sideways; no fixed `min-width` | By hand | | No page scrolls sideways at 390px or 360px on 34 screens (WC-402 slice A fixed the facts lists, the Add a Tag box, long headings, the chat list, project details, tags, linked tasks and thread titles). `table.rule-table` (67rem) and `table.messages` (34rem) keep their `min-width` above 40rem, where they scroll inside their own box; on a phone (40rem and below) they lose it (WC-409) and the Comm messages table stacks into one card per message (walked by the review at 390px and 360px: cards fit, no split word) and the Game rules table stacks into one card per action, each cell under its own column name (Dane, WC-409: "stack it"), walked at 390px and 360px: the table's box is exactly as wide as the screen and nothing scrolls. The column headings (and so sorting by column) are removed from the page on a phone, so Tab never lands on a hidden button; search still works |
| 8.5 | A name is never cut short | By hand |  | Projects and Tags names wrap in every name column (WC-388, PR #352). The header's member name wraps instead of being cut with an ellipsis, and Log out moves under it on a phone rather than squeezing the name into letters (WC-409, seen at 390px and 360px with a 35-character email as the name; it first ran into "Log Out" because `a.quiet` forces no-wrap, now fixed; round 4: the wrap and right-alignment are on the base `.who .account` rule and the "WaveCenter" word beside the logo is hidden with the small logo at 45rem (720px) and below, so the name sits on one line from 481px to 1024px, checked at 768, 700, 600, 540, 481, 390 and 360px with a name and a points total) |
| 8.6 | Search, filters and sort on a list that can grow | By hand | `app/tableFilter.test.ts` | Proposals, Teams, Website pages and the scoring rules |
| 8.7 | Sorting is a button with `aria-sort` | Met | `scripts/lib/sortHeading.test.mjs`, `scripts/lib/alphireByHand.test.mjs` | A sort heading is a button with `aria-sort`; no sort rule removes the shared button focus ring. Read-only tables are held (Tables section above) |
| 8.8 | A new list takes the shape of the one beside it | By hand | Tables section above | Tags follow Projects; Website pages follow Teams |
| 8.9 | No `style=""` | Exception | | Left: published modules, the page editor, a score token's size and colour from data |
| 8.10 | A filter bar is one row, never wraps | By hand | `app/tableFilter.test.ts` | Proposals, Teams, Website pages and the scoring rules are one row at 390px and 360px. On Members, Projects and Tasks the search box, a "Filters (n)" button and Clear sit on one row at 480px and below; the other boxes fold into the panel (`app/PhoneFilters.tsx`, WC-409). Comm's Show, Starred Only and Show Trash and the task Discussion's Show fold the same way (WC-409 round 3; walked by the review at 390px and 360px: one row, panels on screen). Walked in a browser at 390px and 360px on all three, panel closed (one row, 63px to 81px tall) and open (a box under the button) |
| 9.1 | A dialog is as wide as what is in it | Met | `scripts/lib/alphireByHand.test.mjs` | A dialog's width is `max-content`, `fit-content` or `auto`; the removal question is `max-content`, at most 75vw. Three keep a fixed width on purpose, named with reasons in `FIXED_WIDTH_DIALOGS` (`points-dialog`, `evolution-full`, `explore-dialog`) and failing the test once they stop |
| 9.2 | A form in a dialog never scrolls sideways | Met | `scripts/lib/formLabels.test.mjs`, `scripts/lib/alphireByHand.test.mjs` | The shared dialog-form rule is `max-width: 100%` and not `overflow: auto` or `scroll`; no dialog-form rule scrolls sideways |
| 9.3 | Box background, corner ×, Escape | Met | `scripts/lib/dialogs.test.mjs`, `scripts/lib/alphireByHand.test.mjs` | The removal question sits on `--level-1`, draws the corner ×, and is a modal dialog (Escape closes it); every dialog is painted with a box level. The Timeline's Screenshot dialog keeps its Close link (held for published pages) |
| 10.1 | One line-icon family | By hand | `app/Icon.tsx` | |
| 10.2 | `!important` is a smell | Exception | | One rule: the phone stack of a published page's sections (held) |
| 10.3 | Every text box survives a 40-character word | By hand | | Every visible text box on 34 screens was filled with an 80-letter word at 390px and 360px, light and dark (WC-402 slice A): the page stayed in the window each time. WC-407 did the same at 1440px and 1024px, light and dark, on 22 screens and in 8 dialogs, filling 132 boxes: the page and each dialog stayed in the window each time |
| 10.4 | Layout never lives only inside a breakpoint | Met | `scripts/lib/alphireByHand.test.mjs` | A `display`, `position`, `flex-direction` or `grid-template-columns` set inside a width breakpoint must also be set outside one, or be named in `LAYOUT_ONLY_IN_BREAKPOINT` with its reason (eight phone-only hides and stacks today) |
| 10.5 | An opening section is a `<details>` or has `aria-expanded` | By hand |  | No code swaps its own HTML. WC-401 looked: a test would have to tell an opening section from any other state change, so it stays by hand until a screen adds one |
| 10.6 | Real buttons and links; images have alt text | Met | `scripts/lib/alphireByHand.test.mjs` | An `<img>` has `alt`; a `div`, `span` or similar with a click handler has a `role`; an `<a>` has an `href` or a `role` |
| 10.7 | A container's style never reaches the user's own text | By hand | Titles, headings and tabs section above | Comments and descriptions keep their own formatting; WC-407 looked at the headings that carry a user's own words (a project's name, a task's title, a team's name): none has a text-transform, so they show as written. |
| 10.8 | Focus, selection and hover are marked | By hand | `scripts/lib/buttons.test.mjs` | The test covers buttons only: WC-407 tabbed through the first 14 controls on Tasks, Projects, Teams, Members, Game and Proposals: every focused control shows a ring. Hover was not measured. |
| 10.9 | A page of links is a grid of tiles | By hand | `app/globals.css` (`.dashboard`) | Home's boxes; WC-407 looked at it at 1440px: a grid of boxes with an icon, a heading, a sentence and a link. The Leaderboard and Latest Members boxes stretch to the row's height with empty space; left by hand. |
| 10.10 | Phones | Exception | | The rulebook has not decided it; WaveCenter keeps what it has and adds nothing new |

## Taking newer shared values

1. From this repository's folder, on the Mini:

   ```bash
   git -C /Users/daneofearth/WebApps/alphire-ux fetch origin
   git -C /Users/daneofearth/WebApps/alphire-ux log -1 --format=%H origin/main -- css/tokens.css
   git -C /Users/daneofearth/WebApps/alphire-ux show origin/main:css/tokens.css > app/alphire-tokens.css
   shasum -a 256 app/alphire-tokens.css
   ```

2. Put the commit and the fingerprint in `COPIED_FROM` at the top of
   `scripts/lib/alphireUx.test.mjs`, and regenerate
   `scripts/lib/alphireUx.recorded.json` from the new file's `--name: value`
   pairs.
3. Run `npm run verify`, then look at Tasks, Members, Projects, Game and Home
   in light and dark mode, and a published page.

A value that is wrong for every app is changed in alphire-ux first, then copied
here. This repository is public: the base values may be copied here; the
rulebook's text and files stay in the private repository.

## Look names follow the box they are in

A name set on `:root` that points at another name is worked out once, at the
root. So the look names that point at `--surface`, `--accent`, `--line`,
`--muted` or `--error` are set again in the `*` rule in `app/globals.css`;
every element then works them out from the values it really has (a nested box,
the Add Task box, Home). A new look name that points at one of those five must
be added there; the test says so if it is not.

## Dialogs (WC-384: Alphire UX 9)

- **One removal question**, `app/ConfirmDialog.tsx`: a modal dialog (so Escape
  closes it, the keyboard stays inside, and focus goes back to the button that
  opened it), as wide as its words (`width: max-content`, floor 20rem, never
  past 75vw: 9.1), on the box background (`--level-1`, 9.3), with the corner ×
  (`app/DialogClose.tsx`, an `icon-button`, listed as such in the button check).
  The red button says what it does ("Delete Task"); Cancel is outlined and holds
  the focus when it opens. It names the thing and says what goes with it, read
  from the database's `on delete` rules: a task's comments, votes, AI ratings
  and files go, its sub-tasks stay as tasks of their own; a comment's files go;
  a project's threads and posts go; a tag's links to items and to related tags
  go; a meeting's invitations go; a team's meetings (with their invitations)
  and its discussion threads and posts go, its members keep their accounts; a
  website page's sections, poll votes and quiz attempts go.
- It asks for: a task, a comment, an attached file, a team, a team member, a
  meeting, a proposal, a project, a tag, a reply, a thread, a token size and a
  website page. A refusal keeps the question open and says why, and nothing was
  removed. While the removal is under way it will not close.
- **No browser boxes**: `scripts/lib/dialogs.test.mjs` fails on `window.confirm`,
  `window.alert` or `window.prompt` anywhere in `app/` except the page editor
  (held at its present look). The comment editor's link button asks in an Add
  Link dialog.
- **Every dialog has the corner ×** (Message, Edit Text, Points, Explore,
  Meeting, factor reasons, Make Points Final), checked by the same test. A
  dialog still refuses to close while a save is under way.
- **Making points final** keeps its own typed-word confirmation and its
  "This cannot be undone" warning.
- **Exception (held at its present look):** the Timeline's full-size Screenshot
  dialog (`app/tasks/Evolution.tsx`) is also drawn on published website pages,
  which must not change, so it keeps its own Close link for now.
- Moving a message to the trash can be undone, so it does not ask.

## Form boxes (WC-385: Alphire UX 6)

- **A label you can see on every box** (6.1), `app/Field.tsx`: the label wraps
  the one box, so a click on it reaches the box and a screen reader reads it.
  Above a text box or a list of phrases, beside a short setting (6.2). The grey
  words inside an empty box are only an example. Add Task shows Title, Details,
  Parent, Priority, Project and Files (still folded behind its heading, still in
  its darker blue box; Enter in Title still adds the task). The filter bars on
  Tasks, Members, Projects, Tags, Comm, a task's Discussion and Your Finished
  Tasks, the add-member list on Teams, the Edit Text dialog and the comment
  boxes (`CommentEditor`'s `visibleLabel`) all carry one.
- **Sized to what goes in** (6.4): classes `w-number`, `w-short`, `w-long`
  (`--field-w-*`), never wider than the container; a search box in a filter bar
  is at most `--field-w-long`.
- **One box style** (6.5) in WaveCenter's colours: 1px `--border-light`,
  `--radius-input`, `--field-pad-y` and `--field-pad-x`, `--bg-input`; the border
  turns `--ink-primary` on focus, with the ring; a locked box is muted. The rules
  are written `:where(main:not(.keeps-look))` and leave out `.landing`, so
  **published pages, the page editor and the signed-out picture pages (Home signed
  out, Reset Password) keep the plain element rules** and look as before. The
  block sits before every screen's own rules, so a screen's rule of equal weight
  (`.task select`) still wins.
- **Tick boxes and switches** put the control on the left of its words (6.7).
  **A form dialog never scrolls sideways** (9.2): `main:not(.keeps-look) dialog form`.
- **The check** (`scripts/lib/formLabels.test.mjs`, in `npm run verify`) reads
  every `<input>`, `<select>` and `<textarea>` in `app/` and fails for one with
  no visible label, unless its file is in `NAMED_BY_CONTEXT`: boxes in a table
  row or cell, named by the column heading (and an aria-label). That count only
  shrinks. Left for later slices, not changed here: the sizes of those in-row
  boxes, and the other forms (Profile, Sign In, Teams) that already had a label.

## Messages (WC-386, slice A: Alphire UX 7)

Slice A covers Proposals and Members. Projects, Teams and Tasks follow in
WC-394, WC-395 and WC-396.

- **One strip** between the header and the page (7.1), drawn by
  `app/MessageStrip.tsx` (`MessageProvider` around a screen's `<main>`). The
  rule for showing and clearing is plain TypeScript in `app/lib/messageStrip.ts`
  with its own tests: an error stays until its × or until the same action is
  tried again; a success closes after four seconds; one message shows at a time.
- **An error is never lost.** When another message takes the strip, the error
  is written again, in the error colour, beside the form it came from
  (`KeptErrors`), until its × or that action is tried again. When that form or row
  is gone (cancelled, deleted, filtered away) the strip draws it itself.
- **Working lines** ("Saving…") are kept apart from results and clear in a
  `finally`, so every way a step can end clears them (`track`, `WorkingLine`).
- **Each message names its thing**: the proposal's title, the member's name.
- **Exception to 7.2 (a card after a Save):** a save inside a row or a long
  list shows its result in the strip, which sticks to the top of the window. At
  the top of the page it takes its own room and covers nothing; scrolled down it
  floats over the list, and an old error drawn above the row being worked on
  never moves that row on screen; a long unbroken title wraps so the × stays on screen. Accepted (Dane, 2026-12-26): a strip that took its own room and closes after the reader scrolled down may shift the list by about one line in a browser that does not steady the page itself (scroll anchoring); the worked-on row is held in place, except in one case on Proposals: saving an edit while a refused Add form is still open above it, in a browser that does not steady the page itself, can move that row by about a line (a score token
  no longer scrolls up to the total either: the total just updates) and the result is still in view.
- **Exception: a pop-up.** A modal dialog covers the strip, so while one is open
  the strip is drawn inside it (`DialogStrip`) and the page strip steps aside, so a
  result shows once, where the reader can see it. This covers the Message pop-up,
  Make Points Final, the Game Manager's large text box and the Meetings pop-up.
  A refusal inside Delete / Remove questions stays in that question
  (`ConfirmDialog`).
- **Comm, Game, Profile, Admin and the rest (WC-387)** use the same strip:
  Comm's messages and chats, the Game vote and Manager tables, Your Profile's four
  forms, Admin's scoring tools, the Website list and page details, a meeting's
  answer page, and Home's editable box words. Recalculate, Rescore and Rescore's
  new preview run under one working line (`trackStep`) that every way of ending
  clears; the lists they show row by row stay in the page as content.
- **Exception: a chat message that was not sent.** Its words stay in the box and
  its error stays beside the box as well as in the strip, because the reader is at
  the bottom of a long chat, not the top. It has its own ×. Only the chat's send box
  does this.
- **Exception: Sign in, Register, Forgot Password and Reset Password** keep their
  error beside the form (the visitor has no header, and no strip, yet).
- Colours are WaveCenter's: the existing `.error` box and `--message-success`.
  Published pages do not use any of these classes, so none of their rules moved.

## Tables (Alphire UX 8, WC-388)

- **One look.** Every table sits in a `.table-wrap` that scrolls inside itself
  (sideways and down) with the dark blue heading row fixed at the top
  (8.1 to 8.4). Colours are WaveCenter's: `--table-head-bg` and `--table-head-ink`.
- **One sort heading.** `app/SortHeading.tsx` draws a heading as a button with an
  arrow and `aria-sort` (8.7). Tasks, Members, Messages, Projects, Tags, finished
  tasks, Proposals, Teams, Website pages, the scoring rules and token sizes all use
  it, with the helpers in `app/tableSort.ts`. A table opens in the order it did
  before.
- **Search (8.6):** Proposals, Teams, Website pages and the scoring rules have a
  search box (`app/TableSearch.tsx`, matching in `app/tableFilter.ts`), a Clear
  button that resets every filter and returns focus to the box, and a "Showing N of M"
  line. The bar is one row at every width (8.10): the box never narrows below 16ch,
  and Proposals' status and priority sit in a "Filters (n)" panel. A row open for
  editing (including half-changed factors or a save still running) stays in the
  list whatever the search says, and a hidden row draws no kept error, so the
  strip shows it. The Filters panel opens under its button, uses WaveCenter's own
  surface colours and closes on Escape or a click elsewhere. A successful add
  clears the filters so the new row shows. Search matches the words on screen.
- **Names (8.5, PR #352):** Projects and Tags stack below 1200px and every name
  column wraps. WC-409 looks at the other tables.
- **Exception to 8.1: the Actions heading is centred** on every table that has one
  (Dane, 2026-10-31).
- **Exception to 8.7: read, not edited.** My Points' tables, the point previews and
  the roles grid take the look but do not sort. The Leaderboard stays in rank order.
- A 40-character word wraps instead of pushing the page sideways (10.3).
