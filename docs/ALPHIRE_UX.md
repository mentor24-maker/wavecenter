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
WC-384 to WC-389. WC-385 took section 6, form boxes (below).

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
- **Dane's own choices keep their look**: the folded, darker Add Task box, grey
  done rows with a black title, the dark blue table headings.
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
  `btn-primary`) and the two Attach labels (a `label`, so the picker still
  opens from the keyboard); real links to another page stay links. Left alone:
  three numbers that open something (member count, points, factor score; named
  in `NOT_A_KIND`), and, because published pages share them, the header, the
  emoji toggle and the Timeline slider's Close.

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
  never moves that row on screen; a long unbroken title wraps so the × stays on screen. Accepted (Dane, 2026-12-26): a strip that took its own room and closes after the reader scrolled down may shift the list by about one line in a browser that does not steady the page itself (scroll anchoring); the worked-on row is still held in place (a score token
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
- **Still to come (WC-388 was split in three):** names never cut short on
  Projects and Tags (8.5).
- **Exception to 8.1: the Actions heading is centred** on every table that has one
  (Dane, 2026-10-31).
- **Exception to 8.7: read, not edited.** My Points' tables, the point previews and
  the roles grid take the look but do not sort. The Leaderboard stays in rank order.
- A 40-character word wraps instead of pushing the page sideways (10.3).
