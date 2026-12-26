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
capital letters, the title row and headings, and tabs (below). Buttons,
dialogs, forms, messages and tables follow in WC-383 to WC-389.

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
