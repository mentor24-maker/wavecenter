# core/ — WaveCenter's heart, independent of any framework

Everything that defines WaveCenter as a DEO lives here: the task record, the
points rules, and the rules for who may do what. It is plain TypeScript with
its own tests.

**Nothing in this folder may import Next.js, React, or anything from Vercel.**
That is Dane's condition (2026-10-11) for choosing Next.js at all: the website
in `app/` is the first *client* of this core, and member-built tools are later
clients. If the framework is ever replaced, this folder does not change.
`npm run check:core-boundary` enforces it, and CI runs that check.

## What is here

| File | What it does |
|---|---|
| `tasks.ts` | The task record, and `createTask` / `updateTask` / `approveTask` / `deleteTask`: the only path for making, changing, approving or deleting a task. A task added by anyone but an admin starts as proposed, and only an admin approves it. Each of them takes the member's permissions and refuses what their role may not do: adding needs `task.create`; changing and deleting your own task `task.edit` / `task.delete`, anyone's `task.edit.any` / `task.delete.any` (`taskYouMay`). A parent must belong to the same member as the task under it, and a task can never end up under its own sub-task. Every member may read every task; a `TaskStore`'s `get` returns only the caller's own, and `find` anyone's. |
| `agents.ts` | The "Launch AI Agents" switch (`setAgentsOn`), `agentOrder` (the order agents take ticked tasks in, highest priority first, then oldest first), and the hand-off to the Loop Queue: `handOffTask`, `completeHandOff`, `returnHandOff`. |
| `files.ts` | `attachFile` / `removeFile` / `deleteTaskWithFiles`: files attached to a task. A name, at most 10 MB, a task you can see, and a tool name are required; the stored copy and its record are kept in step, so a failure leaves nothing half-saved. |
| `game.ts` | The game layer: the kinds of engagement and what each is worth (`STARTING_SCORING_RULES`), `engagementKindForTask` (which kind a task change is) and `recordEngagement` (score one engagement from the rules and write it; a tool can never set the points). The database applies the same rules inside every save, so each change and its engagement land together or not at all. |
| `score.ts` | `scoreFinishedTasks`: a member's score from their finished tasks, the number finished and the total of their points. Only a `done` task counts. |
| `members.ts` | Members' roles and what each may do: the five `ROLES`, the expandable `PERMISSIONS`, `STARTING_ROLE_PERMISSIONS` (which role has which), `memberPermissions(role)`, `mayManageMembers(role)` (admins only) and `setMemberRole`: only an admin changes a role, the last admin cannot be made anything else, and the change names its tool. A member with no role recorded is a contributor. The permissions are recorded, not yet enforced on tasks. |
| `points.ts` | `setPoints` / `awardPoints`: the only functions that may change a task's points. `ownerScore`: the owner's score a points value gives (an owner's 0 is "not set"), which the database keeps in `owner_points`. |
| `taskFactors.ts` | Globular scoring of tasks (docs/GLOBULAR_SCORING_ALGORITHM.md): the four factors the AI rates a task on, 1 to 5, with the test for each level (`TASK_FACTOR_TESTS`), `checkTaskFactors` and `checkTaskFactorReasons`, `aiScore` (S × D × (R + M) × 4 (`TASK_POINTS_SCALE`), 8 to 1,000, never less than 1; several models' ratings are averaged first), `modelsDisagreeOn` (factors where the models are 2 or more levels apart), and `recordAiTaskRating` / `currentAiTaskRating` (each rating pass is a new record: every model's ratings and reasons, the averaged ratings, the AI score, the instruction version and a fingerprint of what the AI read; the newest is current). The `ai_task_ratings` and `ai_task_model_ratings` tables check the same limits. |
| `votes.ts` | Members' votes on a task's points and priority: `castVote` (cast, change or withdraw your own), `summarizeVotes`, `votedValues` (the priority votes' average, which becomes the task's priority; the database applies the same rule inside every vote), and `requireNotVotedOn` (an owner cannot type over a voted priority). Points votes are the others' score in `taskScore.ts`. |
| `taskScore.ts` | A task's final score, which is its points: `finalScore` (the average of the AI score, the owner's score and the others' score, the parts it has, a half rounding up), `othersScore` (other members' points votes, never the owner's own), and `taskScore` / `taskScoreLine` (the task page's "AI 240, owner 200, final 220"). The database applies the same rule (`private.task_final_points`). |
| `richText.ts` | The small rich-text format a Discussion comment is written in: `**bold**`, `*italic*`, `- ` and `1. ` lists, and links. `parseRichText` turns a comment into plain objects a client draws (never HTML), `safeHref` lets a link go only to http:, https: or mailto:, `richTextPlain` gives the words a comment shows, `richTextSearchable` adds its link addresses for the search box, `richTextEmail` gives an Async message's words for its email copy, `insertAtCursor` types an emoji into a box, and `applyFormat` / `applyLink` are what the comment box's toolbar buttons do. |
| `website.ts` | The website manager (docs/WEBSITE_MANAGER.md): a page of WaveCenter's website (name, address, published or draft), `mayManageWebsite` (the role's Manage website permission, admins at the start), `sitePageSlug` (the address a name suggests) and `addSitePage`, the only way to make a page: a draft at an address no other page uses. A page is a stack of sections, each with a layout (WC-208): `normalizeSiteSections` tidies whatever is stored, and `saveSitePageSections` saves the list under the same limits the database holds. The `site_pages` table's row-level security repeats who may. |
| `projectThreads.ts` | A project's discussion board (WC-317): `startThread` (a title and the opening post, saved together), `replyToThread`, `editPost` (your own posts only), `deletePost` (a reply: its writer or an admin) and `deleteThread` (an admin, or its starter while every post is theirs; the opening post goes only with its thread), with `mayEditPost` / `mayDeletePost` / `mayDeleteThread` for the screens and `summarizeThreads` for the board's list. `memoryProjectThreadStore.ts` keeps them in memory for the tests. |
| `tool.ts` | Every change names the tool that made it; a change with no tool name is refused. |
| `memoryTaskStore.ts`, `memoryTaskFileStore.ts`, `memoryEngagementStore.ts`, `memoryVoteStore.ts`, `memoryMemberRoleStore.ts` | Keep tasks, files, the engagement ledger, votes and members' roles in memory so the tests can check the rules without a database. Given a ledger, the task and file stores score every change the way the database does. |

Core does not talk to Supabase. Each client hands it a `TaskStore`, a thin
adapter that reads and writes rows and decides nothing (the scripts' one is
`scripts/lib/restTaskStore.mjs`; the website's is `app/lib/taskStore.ts`), and
for files a `TaskFileStore` (the website's is `app/lib/taskFileStore.ts`), and
for votes a `VoteStore` (`app/lib/voteStore.ts`), and for roles a
`MemberRoleStore` (`app/lib/memberRoleStore.ts`). The Game page reads the
ledger through an `EngagementLedger` (`app/lib/engagementStore.ts`); nothing
outside the database writes it. The tests (`*.test.ts`) run in `npm test`.
