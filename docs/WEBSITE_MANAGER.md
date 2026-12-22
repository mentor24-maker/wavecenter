# The website manager

WaveCenter's own page builder, reached from **Admin → Website**
(`/admin/website`).

Dane, 2026-11-22 (WC-206): "WaveCenter needs it's own page builder along the
lines of Starcaster and Normie. Cannibalize both of those repositories to
develop a new and improved version for WaveCenter. Link to it from the Admin
page for now." On the ticket he chose **A**: start from Normie's leaner
builder, then bring in StarCaster's best parts one ticket at a time.

"Cannibalize" here means code is copied in and adapted, never imported from
those repositories, and nothing in WaveCenter depends on them at runtime.

## The two builders compared

| | Normie | StarCaster |
|---|---|---|
| Size | One 820-line editor (`components/admin-builder-editor.tsx`) and one 1,287-line shape file (`lib/builder-template.ts`) | About 250 files in `components/builder/` plus a 3,766-line editor |
| Storage | One `pages` table: name, slug, template, `layout_sections` as JSON, published flag | Pages, templates, saved sections, themes, media, each in its own tables |
| Page shape | A page is a list of **sections**; each has a layout (single, two-column, three-column, uneven splits), spacing, background and **modules** placed in its cells | The same idea, grown: locked and linked ("canonical") sections, per-device styles, parallax and video backgrounds |
| Modules | About 23 (heading, text, image, button, video, slider, forms, polls…) | Dozens more (blog, CRM, media, agents…), each with its own settings panel, held to `docs/MODULE_UI_DOCTRINE.md` |
| Publishing | `is_published` on the page; a public page is read by slug | Drafts, publish decisions after a save, custom domains |
| Preview | Draft saved to the browser and shown in a preview tab | A built-in phone / tablet / desktop preview |

## What WaveCenter takes, drops and improves

**Takes from Normie:** the storage model (one table of pages, sections as
JSON), the section-and-cell layout list, and the first, simplest modules.
It is small enough to read in an afternoon and port in slices.

**Takes from StarCaster, later:** the device preview, saved sections reused
on many pages (with its lesson from `docs/SAVED_SECTIONS.md`: one flag, one
meaning), and the one-panel-per-module settings doctrine.

**Drops, for now:** blog, CRM, forms, merch, email templates, themes,
custom domains and the media library. Each can return as its own ticket when
Dane asks for it.

**Improves:**

- **Rules live in `core/`** (`core/website.ts`), plain TypeScript with tests,
  never in a screen. Who may manage pages is a permission, **Manage website**
  (`site.edit`), admin only to start.
- **Row-level security from the first migration, checked against the
  member.** Anyone sees a published page; only a role with Manage website
  sees drafts or writes pages. Pages are written as the signed-in member,
  never with the service key, so the database itself checks who may.
- **Text is WaveCenter's rich-text format, never HTML,** so nothing typed into
  a page can run in a visitor's browser. Both older builders store rich text
  as HTML.
- **Every failed save says so, and every empty screen says why** (engineering
  rules 6 and 7).
- **Website work earns points** in the game layer, like every other
  contribution.
- **Standard hosting only** (rule 11): nothing here needs Vercel.

## The steps

Each step is one pull request and its own ticket, tagged `website-manager`.
Each waits on the one before it (the `Waits on:` line), so they build in
order.

| Step | Ticket | What it does | Waits on |
|---|---|---|---|
| 1 | [WC-206](http://mac-mini.local:4180/t/WC-206) | This plan; the Website link on Admin; the page list; making a page (name and address) as a draft | — |
| 2 | [WC-207](http://mac-mini.local:4180/t/WC-207) | Website manager: change, publish and delete a page | WC-206 |
| 3 | [WC-208](http://mac-mini.local:4180/t/WC-208) | Website manager: build a page from sections and layouts | WC-207 |
| 4 | [WC-209](http://mac-mini.local:4180/t/WC-209) | Website manager: first modules for headings, text, pictures and buttons | WC-208 |
| 5 | [WC-210](http://mac-mini.local:4180/t/WC-210) | Website manager: show published pages at their own web address | WC-209 |
| 6 | [WC-211](http://mac-mini.local:4180/t/WC-211) | Website manager: preview a page on phone, tablet and desktop | WC-210 |
| 7 | [WC-212](http://mac-mini.local:4180/t/WC-212) | Website manager: save a section once, reuse it on many pages | WC-208 |
| 8 | [WC-213](http://mac-mini.local:4180/t/WC-213) | Website manager: making and publishing pages earns game points | WC-207 |

## What is built so far (WC-206)

- `site_pages` table (`supabase/migrations/20261124120000_site_pages.sql`):
  id, name, slug (the page's address), `layout_sections` (empty until the
  editor exists), `is_published` (false for a new page), who made it, the
  tool, and when. Row-level security is on from the migration that makes it.
  Only reading and adding are granted; changing and deleting come in WC-207.
- `core/website.ts`: `mayManageWebsite`, `sitePageSlug` (the address a name
  suggests), `addSitePage` (the only way to make a page), with tests in
  `core/website.test.ts`.
- `/admin/website`: the page list and the New page form.

## Built in WC-207: change, publish and delete a page

- `supabase/migrations/20261124130000_site_pages_edit.sql` grants changing a
  page's name, address and published state, and deleting a page, to a role
  with Manage website only; a change stamps `updated_at`. Who made a page,
  when, its tool and its sections cannot be changed this way.
- `core/website.ts`: `changeSitePage` and `deleteSitePage`, under the same
  rules as `addSitePage` (an address another page uses is refused), with
  tests.
- `/admin/website/<id>`: a page's details (name, address, status, made, last
  changed) with Edit, Publish / Back to draft, and Delete with an "are you
  sure" step. The page list's names link to it.

## Built in WC-208: build a page from sections and layouts

- A page is a stack of **sections**, top to bottom. Each has a layout (one
  column; two or three equal columns; or one of Normie's uneven splits, 1 : 2,
  2 : 1, 1 : 5 and 5 : 1), an alignment, space above and below (0 to 160
  pixels), an optional title for the editor's own reference, and one
  background colour or none. Each column of the layout is a **cell**, where
  modules will go (WC-209).
- `core/website.ts`: the section shape, `normalizeSiteSections` (Normie's
  `normalizeLayoutSections`, trimmed to these fields: whatever is stored is
  tidied into a well-formed list and never breaks a screen),
  `siteSectionChanges` (the unsaved changes in words) and
  `saveSitePageSections`, with tests.
- `supabase/migrations/20261124140000_site_pages_sections.sql` grants a role
  with Manage website changing a page's sections, and holds them to at most
  50 sections and 200,000 bytes, the same limits core checks
  (`SITE_SECTIONS_MAX`, `SITE_SECTIONS_BYTES_MAX`; core counts the bytes the
  way the database writes them).
- `/admin/website/<id>/edit`, reached by **Edit sections** on a page's
  screen: add a section with a chosen layout, change its settings, move it
  up or down, remove it, and Save. Unsaved changes are named on screen
  ("1 section added, the order changed") and leaving asks first. A failed
  save says so and keeps the sections on screen.

## Built in WC-213: making and publishing pages earns points

- `supabase/migrations/20261124150000_score_made_a_page.sql` lists two
  actions on Game → Manage, "Made a page" and "Published a page", at 1 point
  each with their factors left for an admin to score, and two triggers on
  `site_pages` that record them inside the same save: making a page credits
  its maker, and a change from draft to published credits the member who
  published it, each naming the tool. A refused save, a rename and a
  service-key write earn nothing (`docs/scoring/granular.md`).

## Built in WC-209: headings, text, pictures and buttons

- Each cell of a section holds **modules**, in order. The first four are a
  **heading** (words, a size from h1 to h4, an optional colour), **text**
  (WaveCenter's rich text: bold, italic, lists and links, never HTML), a
  **picture** (an https: address, a description for anyone who cannot see
  it, and a width as a share of the cell; uploads are a later ticket) and a
  **button** (words, a link, its colours, and whether it opens a new tab).
- `core/website.ts`: the module shape, `normalizeSiteModules` (whatever is
  stored is tidied and never breaks a screen: an unknown type is dropped, a
  cell the layout lacks becomes its first cell, a bad address is cleared),
  `siteImageUrl` and `siteButtonHref` (a picture must be https:; a button
  links only to http:, https: or a WaveCenter address such as `/about`), and
  `siteModulesProblem`, which makes a save refuse a `javascript:` link or an
  http: picture in plain words. Tested in `core/website.test.ts`.
- Modules are saved inside the page's sections (`layout_sections`), so no
  new migration was needed; the 50-section and 200,000-byte limits still hold.
- `/admin/website/<id>/edit`: each cell lists its modules with Edit, up,
  down and Remove, and an Add module picker. Edit opens that module's
  settings panel beside the sections (StarCaster's one panel per module),
  where its cell can be changed too. An address that cannot be saved is
  marked in red as it is typed.

## Built in WC-263: the Latest members module

- A **Latest members** module shows the same box signed-in members see on
  Home: the five newest members, newest first, each with their avatar, their
  name only if their profile shows it, and the day they joined in Mountain
  time, then "All members →" to `/members`. Its one setting is the heading
  above the list (new modules start with "Latest members").
- Home and the module share core's `LATEST_MEMBERS` and `newestMembers`
  (`core/members.ts`), so they never disagree.
- Core's `latestMembersAccess` (`core/website.ts`, tested) decides what a
  visitor sees before anything is read: signed out, a note to sign in and no
  names; a failed sign-in check, a role that could not be read, or a failed
  read, a plain sentence saying so; a role without "View members", a
  sentence naming the role, as on Home.
- The members are read on the server with the visitor's own session
  (`readLatestMembers` in `app/lib/memberRoleStore.ts`, through the
  `list_members` database function), only when the page holds such a module.
  The editor and its device preview read them the same way, with links drawn
  as words so a click never leaves unsaved work. No new table or function.

## Built in WC-210: published pages at their own web address

- A published page shows to anyone, signed in or not, at
  `/site/<address>` (`app/site/[slug]/page.tsx`). It is read with the
  visitor's own session, never the service key; row-level security returns
  published pages only, and `readPublishedSitePage` asks for published rows
  as well, so a member with Manage website sees the same page a visitor does,
  never a draft. Core's `publicSitePage` checks it once more. A section
  reused from a saved original (WC-212) shows the original's current content
  (`readSavedSectionsByIds`, then core's `resolveSiteSections`), as in the
  editor.
- `app/site/SiteSections.tsx` is the one renderer for sections and modules:
  each section a grid of its layout's cells (core's `siteSectionStyle`), each
  module drawn live by `SiteModuleView`. On a phone-width screen every
  section falls to one column. The editor's device preview (WC-211) will use
  the same renderer.
- A draft or an unknown address shows "There is no page at this address"
  with a link Home; a page that could not be read says so; a published page
  with no sections says it has nothing on it yet (rule 7).
- A published page's screen in the manager has **View page**.

## Built in WC-212: save a section once, reuse it on many pages

- A **saved section** (a header, a footer, a banner) is stored once, as the
  **original**, in the new `site_sections` table
  (`supabase/migrations/20261124160000_site_sections.sql`): a name and one
  section's content. What sits on a page is an **instance**: a section in
  the page's own list whose `savedSectionId` names its original.
- StarCaster's lesson, one flag, one meaning: `linked: true` means the
  instance **follows** its original and nothing else. Wherever a page is
  shown, core's `resolveSiteSections` puts the original's current content in
  place of every linked instance, so changing the original changes every page
  that follows it at once, with no page rewritten. `linked: false` is a
  plain copy, which still remembers where it came from.
- In the section editor: **Save as a reusable section** (with a name) on any
  section, which then follows the new original; **Insert a saved section**,
  linked or as a plain copy; a linked section's settings are locked, and
  **Unlink** turns it into a plain copy; on a copy, **Update the original**
  replaces the original's content with this one, after an "are you sure"
  naming how many pages follow it, and links this section to it again.
- Row-level security from the creating migration: a role with Manage website
  reads, saves and changes originals; anyone else reads only one a published
  page follows. Renaming and deleting an original came next (WC-246, below).
- **Rename and Delete** (WC-246), beside the Insert picker, act on the picked
  original. A rename is checked as a new name is (not blank, at most 80
  characters, not another original's name ignoring capitals). Delete first
  says how many pages follow it and asks; on yes, core's `deleteSavedSection`
  rewrites every page that follows it so each linked instance becomes a plain
  copy of the original's current content, and only when every page saved
  does it delete the original. So no page is ever left following an original
  that is gone; if a page did not save, nothing is deleted and the screen
  names the page. There is no undo. The database grants the name change and
  the delete to a role with Manage website only
  (`20261127120000_site_sections_rename_delete.sql`).
- `core/website.ts`: `saveReusableSection`, `changeSavedSection`,
  `renameSavedSection`, `deleteSavedSection`, `copyFollowersOf`,
  `resolveSiteSections`, `insertSavedSection`, `unlinkSiteSection`, with
  tests. **The public page at its own address (WC-210) must read a page's
  sections through `resolveSiteSections`**, or linked sections would show
  their last saved copy instead of the original.
- With modules (WC-209): a saved section carries its modules, and a linked
  section's modules are locked with the rest of it. Each inserted copy gets
  module ids of its own, and a saved section refuses a link or picture
  address a page would refuse, in the same plain words.

## Built in WC-265: a Recently completed tasks module

- A new module, **Recently completed tasks**, in the Add module picker
  beside Heading, Text, Picture, Button and Leaderboard. It shows the same
  list as the box of that name at the bottom of signed-in Home: the five most
  recently completed tasks, newest first, each a link to its task with
  "done <date>" beside it in Mountain time.
- Its one setting is the heading above the list, starting as "Recently
  completed tasks"; an empty heading draws none. No count, team or filter
  settings yet.
- One read, so the two can never disagree: `readRecentlyCompleted` in
  `app/lib/taskReads.ts` (status `done`, newest `completed_at` first, limit
  five, `RECENTLY_COMPLETED` in `core/recentlyCompleted.ts`). Home's box now
  uses it too and looks exactly as before.
- Who sees it follows the Leaderboard module's rule (WC-237): a visitor who
  is not signed in sees no task titles, only "Sign in to see the recently
  completed tasks"; a sign-in check that failed says WaveCenter could not
  check, never "Sign in". The rule is core's `recentlyCompletedAccess`, with
  tests. The public page reads the tasks on the server, only when the page
  has one of these modules, with the visitor's own session (never the service
  key), so row-level security decides which tasks come back.
- No completed task says "No task has been completed yet."; a failed read
  says the tasks could not be loaded and to try again in a minute.
- Stored in `layout_sections` like every module: no new table, no migration.

## Built in WC-307: a Currently working tasks module

- A new module, **Currently working tasks**, in the Add module picker, set
  up the same way as Recently completed tasks (WC-265). It shows the same
  list as the box of that name on signed-in Home: every task with status
  "doing", in the task list's own order, each a link to its task.
- Its one setting is the heading above the list, starting as "Currently
  working tasks"; an empty heading draws none. No count or filter settings:
  Home shows every task in "doing", so the module does too.
- One read, so the two can never disagree: `readCurrentlyWorking` in
  `app/lib/taskReads.ts` (status `doing`, ordered by `position` then
  `created_at`). Home's box now uses it too and looks exactly as before.
- Who sees it follows the same rule as the Leaderboard and Recently completed
  tasks modules: a visitor who is not signed in sees no task titles, only
  "Sign in to see the tasks being worked on"; a sign-in check that failed
  says WaveCenter could not check, never "Sign in". The rule is core's
  `currentlyWorkingAccess` (`core/currentlyWorking.ts`), with tests. The
  public page reads the tasks on the server, only when the page has one of
  these modules, with the visitor's own session.
- No task in "doing" says "No task is being worked on right now."; a failed
  read says the tasks could not be loaded and to try again in a minute.
- Stored in `layout_sections` like every module: no new table, no migration.

## Built in WC-264: a Timeline slider module

- A new module, **Timeline slider**, in the Add module picker. It draws the
  Evolution scroller from Home ("Evolution of WaveCenter"), using the same
  component (`app/tasks/Evolution.tsx`), so it always matches Home's latest
  version. It is never a copy.
- Its settings are a heading (it starts as "Evolution of WaveCenter"; an
  empty heading draws none) and a **timeframe**: All time (the default), Last
  7 days, Last 30 days, Last 90 days or Last year. The days are counted back
  from the moment the page is viewed and compared with each change's merge
  date. All time shows every card Home shows.
- Dane chose "C" on the ticket: no filter by task type for now. WaveCenter
  tasks have no type field yet. If one is added later, the filter is its own
  ticket.
- The rules are pure and tested: `SITE_TIMELINE_TIMEFRAMES`,
  `siteTimelineSince` and `siteTimelineKeeps` in `core/website.ts`, and
  `timelineCards` and `timelineEmptyNote` in `app/tasks/evolutionView.ts`.
  A timeframe the module does not have is refused on save in plain words. A
  stored one is tidied to All time on read.
- Who sees it follows the Leaderboard module's rule (WC-237). A visitor who
  is not signed in sees only "Sign in to see the timeline of changes to
  WaveCenter", and nothing is read for them, so no link to a screenshot (the
  `evolution` bucket is private) is ever made. The public page reads the
  changes on the server through `readTimelineModule`
  (`app/lib/evolutionReads.ts`), which is the same read as Home's
  `loadEvolution`. It reads only when the page has one of these modules,
  and it uses the visitor's own session.
- An empty slider says why: no changes recorded yet, none that altered a
  screen (Home's own note), or none merged in that timeframe. A failed read
  gives the reason. In the editor's cell it says how many changes it holds,
  so a click on a thread link never leaves unsaved work. The preview shows
  the scroller itself.
- Stored in `layout_sections` like every module: no new table, no migration.

## Built in WC-301: a page can be the home page

Dane, 2026-11-29: "Set up the website manager to allow an given page to be
marked as the home page. Then, rather than display the current hard-coded
home page, display the page assempled in the website manager." He chose "C"
on the ticket: only members who are signed in see it.

- A published page's details screen has **Make this the home page**. The
  page list marks it "Home page", and its details say so. **Stop being the
  home page** takes the mark off.
- There is only ever one home page. Marking a new one takes the mark off the
  old one in the same step (`set_site_home_page` in the database).
- A draft cannot be the home page: publish it first. The home page cannot
  go back to a draft either, so its Back to draft button is hidden until it
  stops being the home page. Deleting the home page leaves none.
- Signed in, `/` shows the home page exactly as its own `/site/<address>`
  shows it, modules included. Both addresses read a page through one shared
  file, `app/site/readSitePage.ts`.
- `/` shows the Home dashboard as before when no page is marked, when the
  home page has nothing on it yet, or when it could not be read (logged on
  the server). So the front door is never blank.
- Signed out, `/` is still the landing page with its log-in form.
- Only a role with Manage website (`site.edit`) may choose the home page.
  Core refuses anyone else (`setSiteHomePage` in `core/website.ts`), and so
  does the database.
- Migration: `20261129160000_site_pages_home.sql` adds `site_pages.is_home`.

**A page named "Home" is not the home page until it is marked.** The name
and the address do nothing; only **Make this the home page**, on the page's
details screen (click its name in Admin → Website, not its section editor),
marks it. On 2026-11-30 Dane built and published a page "Home" at `/home`,
never marked it, and `/` kept showing the dashboard, so the feature looked
broken. Nothing on the Website screens says that no page is marked, and a
failed home-page read is only logged on the server; Dane chose to leave
both as they are for now (2026-11-30). When "my home page isn't showing"
comes up, first check whether a page is marked: read `site_pages` for
`is_home` (how: [INFRASTRUCTURE.md](INFRASTRUCTURE.md), "Reading live data
from a session"), and remember a signed-out visitor always gets the landing
page (Dane's "C").

## Built in WC-313: style settings for every module

Dane, 2026-12-01: "We need a basic set of style settings for every module,
similar to how Starcaster does it. We can start with just the basics:
Background, borders, padding, margin, alignment."

- Every module's panel has a **Style** group, the same for every type:
  background (a colour, or none), border (width 0 to 20 pixels, 0 for none;
  its colour; corner rounding 0 to 40), padding on all four sides and margin
  above and below (each 0 to 160 pixels, the same ceiling as a section's
  spacing), and alignment (follow the section, left, centre or right).
- A styled module is drawn inside its own box carrying that style
  (`siteModuleStyle` in `core/website.ts`, drawn by
  `app/admin/website/SiteModuleView.tsx`), so the editor, the phone, tablet
  and desktop preview and the public page look the same.
- A module keeps a `style` only when something differs from no style at
  all. A module made before this change has none, gets no box, and draws
  exactly as it did. Putting every field back to nothing drops the style.
- Colours are only `#rrggbb` and every size is a whole number of pixels in
  range, so nothing typed into a style can carry CSS onto a visitor's page.
  A stored value out of range is tidied when the page loads
  (`normalizeSiteModuleStyle`); one sent to Save is refused in plain words
  (`siteModuleStyleProblem`), and nothing is saved.
- The unsaved-changes list names a style change ("the style of 1 module
  changed").
- No migration: the sections are stored as JSON and the database checks
  only their count and size, which stay as they were.
- Not yet: per-screen styles, shadows, background pictures, gradients, and
  a style for a whole layout column rather than the modules in it (that
  came next, in WC-319).

## Built in WC-319: style settings for every column

Dane, 2026-12-02: "Style controls were added to the modules within the
pods. Now add them to the containers around them." Asked which box the
"pod" is, he answered **A**: each column (cell) inside a section.

- Under each section's settings, every column has its own **Style**
  (for example "Left column style"), with exactly the fields a module's
  Style group has (WC-313): background, border width, colour and rounding,
  padding on four sides, margin above and below, and alignment. The fields
  are one shared component (`app/admin/website/[id]/edit/StyleFields.tsx`),
  so a module and a column can never drift apart. A section that follows a
  saved original cannot be styled here, like its other settings.
- A section keeps `cellStyles`, by cell name, only for a column whose style
  differs from no style. A section saved before this change has none and
  draws exactly as it did. `siteCellStyle` in `core/website.ts` turns a
  column's style into CSS; the public page and the phone, tablet and
  desktop preview put it on the `site-cell` box, and the editor draws each
  column's modules inside a box with the same style. A module inside keeps
  its own style. A module's "Follow the section" alignment now follows its
  column's alignment when the column has one.
- **When the layout changes**, a style for a column the new layout does not
  have is **dropped** (`siteCellStylesInLayout`), and the read-back does the
  same. Modules move to the first column instead, but a style belongs to its
  column's box, and moving it would overwrite the first column's own.
  "Undo unsaved changes" brings it back before a save.
- A value sent to Save that the tidy-up would change (a colour not
  `#rrggbb`, a size out of range, a column the layout lacks) is refused in
  plain words ("Section 1: The left column: The padding at the top "999"
  cannot be used. ..."), and nothing is saved; a saved section is checked
  the same way.
- The unsaved-changes list names a column style change ("the style of 1
  column changed").
- No migration: the database checks only the sections' count and size.
- Not yet: per-screen styles, shadows, background pictures, gradients, and
  border or padding for a whole section.

## Built in WC-336: a Poll module

Dane: "Add a poll module to the website builder. This will also need to
include a results page. After a user takes a poll, then they an see the
results of it."

- **Add module → Poll**: a question and 2 to 10 answers, which the panel
  adds, removes and reorders. A blank question or answer, or too few or too
  many answers, is refused on save.
- A signed-in member votes once. The results (count, percentage and a bar for
  each answer, their own marked, and the total) then take the poll's place on
  the same page; that is the "results page". A visitor who is not signed in
  sees the question and answers with "Sign in to vote", and no results.
- A poll is one module on one page. A saved section holding a poll, reused on
  two pages, is two polls with their own votes.
- Each answer has its own id, so rewording it keeps its votes. Removing an
  answer hides its votes; they are not counted in the shares.
- Votes are in `site_poll_votes`
  (`supabase/migrations/20261207150000_site_poll_votes.sql`), with the rules
  repeated by the database. Totals come from `site_poll_totals`: counts only.
  The rules are `core/sitePolls.ts`.
- Not yet: votes from signed-out visitors, changing a vote, points for
  voting, closing or exporting a poll.

## Built in WC-337: a Quiz module

Dane: "Add a quiz module. Similar to the poll module, except it has correct
answers. Provide for the various types: True|False, multiple-choice, etc."
This is the first of two slices; quizzes are now built.

- **Add module → Quiz**: a title and 1 to 20 questions, added, removed and
  reordered in the panel. Four types: **True or False**; **Multiple choice**
  (2 to 10 answers, one marked correct); **Choose all that apply** (WC-338: 2 to
  10 answers, one or more ticked correct; right only when exactly those are
  ticked, no part marks); and **Type the answer** (WC-338: 1 to 10 accepted
  answers; right when the typed words match one, ignoring capital letters and
  spaces at the start and end). A new quiz starts with one placeholder True or
  False question.
- A signed-in member takes it once, on a published page, and then sees their
  score ("4 of 5 right"), each question marked right or wrong, and the right
  answer where they missed it. Anyone else sees the questions and a note to
  sign in.
- **The right answers are never in the page.** Saving takes them out of the
  sections and writes them to `site_quiz_keys`, which only website managers can
  read; the module keeps the row's id. A key row is never changed.
- The database marks and records an attempt (`take_site_quiz`), one per member
  per quiz, in `site_quiz_attempts`
  (`supabase/migrations/20261207160000_site_quizzes.sql`). The rules are
  `core/siteQuizzes.ts`.
- Not built: part marks, long written answers, retakes, time limits, a pass mark, points, and a results screen for managers.

## Built in WC-348: a Word cloud module

Dane: "Create a word cloud module". On the AI weights he asked for, he chose
(2026-12-08) to build the cloud now and add them in a later ticket.

- **Add module → Word cloud**: 1 to 100 words (40 characters each), each with a
  weight from 1 to 10 that sets its size. Words are added, removed and
  reordered in the panel, or pasted one per line as `word, weight` (no weight
  means 5). A new cloud starts with five placeholder words.
- A font from a fixed list of 20 Google fonts, loaded from Google Fonts on the
  page that uses it; up to 6 colours the words take in turn; a thickness the
  font has; some words upright or all level; spacing; and heaviest in the
  middle or in the order listed. Background, border, padding, margin and
  alignment are every module's Style group.
- The same words and settings draw the same cloud everywhere. Word sizes are a
  share of the cloud's width (at most 640 pixels), so a phone shows the same
  arrangement, smaller.
- The rules are `core/siteWordClouds.ts`. No table: it is saved in the page.
- Not built: AI suggesting the weights, clicking words, members adding words.

## Built in WC-363: Discovery in the Word cloud

Dane: "upload multiple documents (pdf and docx) and add multiple URLs as
context documents. A tool mines those docs for keywords".

- The Word cloud's panel has a **Discovery** section: up to 10 PDF or Word
  documents (10 MB each) and 10 web addresses, a "how many" box (20, up to
  100), **Find keywords**, a ranked list with checkboxes, and **Add ticked
  words** (added at weight 5; words already in the cloud are not added twice).
- Keywords are counted, not guessed by AI: words and two- or three-word
  phrases by how often they appear, without filler words or bare numbers
  (core/siteWordClouds.ts).
- Documents are read in the browser and never uploaded. The readers are
  `pdfjs-dist` and `mammoth`, loaded only when a document is read.
- Web pages are fetched by the server, for website managers only, and never
  from a private or local address, redirects included
  (app/lib/webPageText.ts). One page per address; no links are followed.
- A word hyphenated over a line end is counted as one, and a very long page
  (over 200,000 characters) says that only its first part was read.
- Nothing but the added words is stored.

## Built in WC-365: searching the web for related words

Dane: "provide a tool to search the web for related topics/terms based on a
given set of already set words".

- In the Word cloud's **Discovery** section, **Search the web for related
  words** lists the cloud's words with checkboxes (**Select all**, **Clear
  all**). **Search the web** sends only the ticked ones, then lists related
  words, most related first, up to the "How many keywords" number. **Add ticked
  words** adds them at weight 5.
- The search is Anthropic's web search tool, with the same key as "Suggest
  weights with AI" (app/lib/anthropicRelatedWords.ts). Each click is billed: at
  most 3 searches ($10 per 1,000 as Anthropic lists it) plus the text the model
  reads. It gives up after 90 seconds.
- If no search actually ran, the panel says so and suggests nothing.
- Nothing but the added words is stored.

## Built in WC-370: a top menu in the Word cloud panel

Dane: "Add a top menu to Wordcloud module" (Keywords, Discovery, Settings,
Style). He chose, for Settings, the layout choices.

- The Word cloud's panel has four tabs: **Keywords** (words and weights, Add
  word, Suggest weights with AI, the paste box), **Discovery** (documents and
  Search the web), **Settings** (Turned words, Spacing, Arrangement) and
  **Style** (Font, Thickness, Word colours, then the shared Style group).
- Keywords is open first. Every tab stays mounted and the others are hidden, so
  typed text and Discovery results survive a switch. Arrow keys, Home and End
  move between tabs.
- Nothing new is saved; other modules' panels are unchanged.

## Built in WC-361: the Video module

- **Add module → Video** shows one video in a cell: a pasted YouTube address,
  or an uploaded .mp4 (at most 50 MB), with title, creator, create date and
  description, all editable.
- Rules in `core/siteVideos.ts`: the address forms accepted, the limits,
  reading YouTube's answers and an .mp4's own tags, and filling fields without
  replacing typed words. Tested in `core/siteVideos.test.ts`.
- The YouTube lookup (`app/lib/youtubeLookup.ts`) runs on the server: title and
  creator from the public oEmbed address, description and date from the public
  watch page. No key. YouTube can change or refuse either at any time; the
  panel then names what to type by hand.
- Uploads go from the browser straight to the public `site-videos` bucket
  (`supabase/migrations/20261220120000_site_videos.sql`); only a role with
  Manage website may add one.
- While a lookup or upload runs, Save (and the two writes to a saved section
  made from this one) is held, so the answer is not lost. A YouTube address
  entered during an upload wins over the upload. A Short pasted as
  `/shorts/…` is drawn tall.
- Not yet: other video sites, other file types, playlists, captions, custom
  thumbnails, converting videos, clearing out old uploads.

## Built in WC-362: the Video display table

- **Add module → Video display table** shows many videos in one cell: a
  heading (may be blank), 1 to 6 columns and 1 to 6 rows, and a **Scrolling**
  switch. A new table is 3 by 2, not scrolling.
- A fixed table shows at most columns × rows videos. The rest are kept, and
  the panel says how many are not shown. A scrolling table has no row limit
  and shows the chosen number of rows at once.
- Each video is a Video module's video without a description.
- A YouTube spot shows the still picture; the player loads when it is clicked.
- On a phone a table shows at most 2 columns.
- In a scrolling table every row is one height, so a long title is cut to two
  lines (hover to read it all).
- Rules in `core/siteVideoTables.ts`, tested in `core/siteVideoTables.test.ts`.
  A lookup or upload names its video by id (`siteVideoTarget`), so a reorder
  or removal while it runs is safe.
- The table sets no limit of its own on the number of videos. A page's
  sections may take 200,000 bytes, and a section saved as reusable has a
  smaller limit of its own, 50,000 bytes (`SITE_SAVED_SECTION_BYTES_MAX`).
- Playing a YouTube spot moves the keyboard's focus to the player, and a
  focused spot draws its ring inside its edge.
