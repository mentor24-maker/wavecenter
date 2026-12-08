# WaveCenter data model

What WaveCenter stores, in plain words. The tables: `tasks`;
`member_settings`, which holds each member's "Launch AI Agents" switch;
`member_profiles`, each member's own profile;
`task_files`, the files attached to tasks, whose stored copies live in a
private file-storage bucket; `task_comments`, each task's Discussion; the
game layer's two, `game_scoring_rules` and `engagements`; and the four that
hold roles and permissions, `roles`, `permissions`, `role_permissions` and
`member_roles`; the two that hold teams, `teams` and `team_members`;
the two that hold teams' meetings, `meetings` and `meeting_invites`;
`evolution_entries`, the record of how WaveCenter looked after each change;
`messages`, what admins write to members; and `proposals`, ideas for a
change that could become a task.
The exact definition is the migrations in `supabase/migrations/`
(`20261011120000_tasks.sql` made the table; `20261011200000_tasks_tool.sql`
added `tool`; `20261012180000_ai_agents.sql` added `priority`,
`agent_selected` and the `member_settings` table;
`20261012230000_agent_handoff.sql` added `agent_ticket_url`;
`20261013040000_task_files.sql` added `task_files` and the `task-files`
bucket; `20261027120000_game_layer.sql` added the game layer, and
`20261027130000_game_layer_cascades.sql` fixed how it treats deletes;
`20261028120000_member_profiles.sql` added `member_profiles`;
`20261028130000_task_comments.sql` added `task_comments`;
`20261028150000_comment_files.sql` let a file belong to a comment;
`20261029120000_member_roles.sql` added roles and permissions;
`20261029180000_member_role_private.sql` hid the role-lookup helper from the
API; `20261029210000_member_permissions.sql` added the member permissions and
let every member list the members; `20261031120000_teams.sql` added teams
and the team permissions; `20261031130000_evolution.sql` added
`evolution_entries` and the `evolution` bucket; `20261031150000_messages.sql`
added `messages` and the Message members permission;
`20261101120000_evolution_prompt.sql` gave each Evolution change Dane's own
words and the link to where he said them;
`20261102140000_evolution_task_link.sql` linked each Evolution card to its
task; `20261102210000_proposals.sql` added `proposals`;
`20261112130000_task_comments_shared_live.sql` let every member read and post
comments, and made the Discussion live); this page
explains them.

## The `tasks` table

One row is one task: something a member means to do, is doing, or has done.

| Column | What it holds |
|---|---|
| `id` | The task's permanent, unique identifier. Made automatically. |
| `title` | What the task is, in a few words. Required, and cannot be blank. |
| `notes` | Anything longer: detail, links, thoughts. Optional. |
| `owner_id` | **The member the task belongs to.** Filled in automatically with whoever is signed in. |
| `status` | **Where the task stands:** `proposed`, `todo`, `doing` or `done`. An admin's new task starts at `todo`; anyone else's starts at `proposed` and waits for an admin to approve it (`approve_task`), which makes it `todo`. A proposed task's status cannot change any other way, and it cannot be ticked for or handed to AI agents. No other values are accepted. |
| `parent_task_id` | **The bigger task this one is part of**, if any. Empty for a top-level task. |
| `project_id` | **The project the task belongs to**, if any. Empty for a task in no project. Whoever may change the task may change it; deleting the project empties it and scores nothing. |
| `points` | **What the task is worth**: its **final score**, a whole number, never empty and never below zero. The database sets it (see "A task's final score" below): the average of the owner's score, the AI score and the other members' votes. Locked once the task is done. |
| `owner_points` | **The owner's score**: the points the task's owner gave it, kept apart so members' votes can never overwrite it (Dane, 2026-11-03: the owner's score is one half of the final score). Empty means "not set": an owner's 0 counts as not set (Dane, 2026-11-04, "8A"). The database keeps it (`tasks_owner_points`, `tasks_owner_points_set`): whenever the owner's own change names the points, even the number already shown, that number is the owner's score; a vote or an AI rating never touches it, and nobody writes it directly. Tasks that existed before it got their points as they stood, votes' average included (Dane, "7A"). It is one of the three parts of the final score. |
| `position` | Where the task sits in its list, so members can put tasks in their own order. |
| `created_at` | When the task was made. |
| `updated_at` | When it last changed. Kept current automatically on every change. |
| `completed_at` | When it was marked `done`. Stamped automatically, and cleared if the task is reopened. |
| `priority` | **How urgent the task is:** `urgent`, `high`, `normal` or `low`, the same four ClickUp uses. Starts at `normal`. |
| `agent_selected` | **The member has ticked this task for AI agents to work on.** Starts unticked. A done task cannot be ticked, and finishing a task unticks it. |
| `agent_ticket_url` | **The Loop Queue ticket the task was handed to**, if any. Empty until the hand-off lane files it; while set, the task shows "With AI agents" and a link. Kept when the ticket goes Live and the task is done, as the record of who did it; cleared if the ticket is closed without being built, or the task is reopened. |
| `tool` | **Which tool last changed the task.** WaveCenter's own app is `wavecenter`, which is also the starting value and what every task made before this column existed got. Never blank. |

### Every change goes through core, and names its tool

No screen, script or tool writes to this table directly. They all call the
functions in `core/` (Dane's decision D on the extension model, 2026-10-11;
see `docs/EXTENSION_MODEL.md`):

- `createTask`, `updateTask` and `deleteTask` in `core/tasks.ts` are the only
  way to make, change or delete a task. A task can only be put under a parent
  the member can see (their own), and never under one of its own sub-tasks,
  so the tree cannot loop. The to-do list itself only offers one level of
  sub-tasks for now; that is a limit of the screen, not of the table.
- `setPoints` and `awardPoints` in `core/points.ts` are the only way to change
  a task's points. `updateTask` refuses to touch them. Each one reports what
  changed: the points before, after, the difference, and the tool.

Every one of these functions takes the name of the tool making the change and
refuses with a plain message if it is missing. The name is saved in `tool`, so
every record says where its last change came from. This is the first step
towards member-built tools: when they arrive, they get points the same way
WaveCenter's own app does, through core, never by editing the number.

Two changes to the same task's points at the same moment cannot quietly
cancel each other out: a points change only saves if the points and the
status are still what it read, and otherwise says "try again" and saves
nothing.

### Points rules

Dane settled these on 2026-10-27, in his own words. They answer the three
questions this document used to leave open.

1. **Points are never below zero.** "No, points can't be negative in terms of
   the initial proposal. There will be ways to assign negative values in other
   ways, such as feedback, but an initial suggested score would be inherently
   positive." `core/points.ts` refuses a negative number with a plain message,
   and the table itself refuses one too (`tasks_points_not_negative`). Zero is
   allowed; it is where every task starts.
2. **A done task's points are locked.** "Yes, points locked on completion.
   (for now) However, there will be many ways to add or subtract points
   related to a task. We're just gettingg started." `setPoints` and
   `awardPoints` refuse a done task and save nothing, and the to-do list shows
   a done task's points without the box to change them. Reopening the task
   unlocks them again, the same way reopening clears its ticket. (Dane did not
   mention reopening; this is the build's reading of "locked on completion".)
3. **The member who adds a task sets its suggested value.** "The person who
   adds a 'proposal', which is what these ToDo list items are gets to set a
   suggested value. Others can vote on the value separately." Only a task's
   owner, the member who added it, can change it directly (row-level
   security). That number is the task's **owner's score** (`owner_points`,
   above), always the owner's to change.
4. **Who sets points (since 2026-11-04).** Nobody types them: they are the
   task's final score, below. Until then the members' votes' average
   replaced the owner's number (Dane, 2026-10-27).

### A task's final score

Dane, 2026-11-03: "We will average the AI score and the human score to
arrive at the final score. Later, we will add a third factor, which is the
average of all the other users' scores." On 2026-11-04, answering "B" and
"A" on "Factor ratings do not set a task's points yet: connect them": "Since
the voting is working, the final score is going to be the average of three
scores: Owner's score, AI score, Average of other users' scores".

A task's `points` are the plain average of the parts it has, a whole number
with a half rounding up:

- **the owner's score** (`owner_points`; empty is "not set" and left out);
- **the AI score**: the newest AI rating's `ai_score` (below);
- **the others' score**: the average of the points votes of every member
  *other than the owner*, a half rounding up. The owner's own points vote
  does not count here (it still counts for priority).

A part the task does not have is left out, so a task is never stuck; with
none at all it is 0. Before the AI has rated a task its points are
**provisional**, and the task page says so ("AI: not yet"). Worked example:
AI 12 and owner 10, with no votes, make 11.

The database applies the rule itself in the same save as every change to a
part (`20261104140000_final_task_score.sql`): `tasks_points_final` on every
change to a task, `ai_task_ratings_apply` when a rating lands, and
`task_votes_apply` when a vote is cast or withdrawn. `private.task_final_points`
is the rule; `finalScore` and `othersScore` in `core/taskScore.ts` are the
same rule. A change made by the rule is not scored as the owner's.

**A done task's points stay locked**: a new rating, a vote or an owner's
change leaves them as they were. Reopening the task gives it its final score
again. Each task's page shows the working in one line, such as
"AI 12, owner 10, final 11".

The game layer's scoring rules (what each recorded action earns) are a
separate thing from a task's points: an admin sets those on the Game
management screen (see "Who may change the scoring rules" below).

Adding or subtracting points in other ways (feedback, for example) comes
later as records of their own, not as edits to this number.

### Votes on a task: `task_votes`

Dane, 2026-10-27: "allow all users to vote on all tasks in terms of priority
and point values ... The actual value will be the average of all users'
votes. (for now)" On the ticket he settled three questions: the votes go on
the task list for now (a Game Layer page later), every member sees every
task including its details and files, and once there are votes the average
replaces the owner's own points and priority. **Since 2026-11-04 that holds
for priority only**: other members' points votes are the others' score, one
part of the task's final score (above), and never replace the owner's.

| Column | What it holds |
|---|---|
| `task_id` | The task voted on. If the task is deleted, its votes go with it. |
| `member_id` | Who voted. Filled in automatically; one vote per member per task. |
| `points` | Their points vote: a whole number from zero up, or empty. |
| `priority` | Their priority vote: urgent, high, normal or low, or empty. |
| `tool` | Which tool saved it. |
| `created_at`, `updated_at` | When it was first cast and last changed. |

A member can vote on points, on priority, or both; voting again replaces
their vote, and they can withdraw either part or the whole vote.

**How the average is worked out** (`core/votes.ts`):

- **Points:** the plain average of the points votes, rounded to the nearest
  whole number, with a half rounding up (4 and 5 make 5).
- **Priority:** each word counts as a number (urgent 4, high 3, normal 2,
  low 1), the average is rounded the same way, and turned back into a word.
  High and Low make Normal; High and Normal make High. (This counting rule was
  the spec's proposal; Dane answered the ticket without changing it.)
- A part nobody has voted on keeps the owner's own value.
- **A done task's points stay locked.** Votes on a done task are kept and
  shown, but they do not change it.

**The database applies the average**, in the same save as the vote: a
member voting on someone else's task may not change that task themselves.
It follows exactly the rule in `core/votes.ts`. Each vote cast, changed or
withdrawn is also an engagement for the voter (`voted_on_task`, 1 point).

Row-level security was on from the moment `task_votes` was made. Every
signed-in member reads every vote; a member adds, changes and withdraws only
their own. Signed-out visitors see nothing.

### Handing tasks to AI agents

A member ticks the tasks AI agents may work on and turns on the **Launch AI
Agents** switch. Agents take the ticked tasks highest priority first, and
within a priority the oldest first (Dane, 2026-10-12: "in priority, then
chronological order"). That order is worked out in one place,
`agentOrder` in `core/agents.ts`, so the screen and the agents can never
disagree about it.

The switch lives in `member_settings`, one row per member:

| Column | What it holds |
|---|---|
| `owner_id` | The member the settings belong to. |
| `agents_on` | **The "Launch AI Agents" switch.** Off until the member turns it on. A member with no row yet counts as off. |
| `tool` | Which tool last changed the row, as on `tasks`. |
| `updated_at` | When it last changed. Kept current automatically. |

When the switch is on, the hand-off lane on the Mac Mini (tool
`loop-handoff`; `docs/LOOP_ENGINEERING.md`, "The hand-off lane") files the
first ticked task in that order as a Loop Queue ticket and records its link
in `agent_ticket_url`, making the task `doing`. A task with a link is no
longer in line, so it is never handed off twice; the write that records the
link only lands if the task still has none. When the ticket goes Live the
task becomes `done`; when it is closed as `wont-do` or `deferred` the task
goes back to `todo`, unticked, with a note saying why. Only three functions
in `core/agents.ts` change the link: `handOffTask`, `completeHandOff` and
`returnHandOff`.

The switch only changes through `setAgentsOn` in `core/agents.ts`. Row-level
security was on from the moment this table was made: a member reads and
changes only their own row, and a signed-out visitor gets nothing.
`npm run check:tasks-rls` proves it for this table too.

### A member's profile

Each member has a profile page, `/profile`: a display name, an avatar, a
short bio and who may see them. It follows WaveCenter's privacy promise
(https://wavecenter.com/privacy-and-security-first/): a profile starts
**completely anonymous**, and a member reveals more only when they choose
to. It lives in `member_profiles`, one row per member:

| Column | What it holds |
|---|---|
| `owner_id` | The member the profile belongs to. |
| `display_name` | The name they go by, up to 50 characters. Empty means none: they are shown by their avatar alone. |
| `avatar` | One of WaveCenter's built-in avatars (wave, sun, moon, star, leaf, mountain, flame, shell). Starts as the wave. No photo uploads yet. |
| `bio` | A short bio, up to 280 characters, or empty. |
| `visibility` | `anonymous` (the start: nobody sees anything but the avatar), `private` (only the member) or `public` (other signed-in members see the name and bio). A member with no row yet counts as anonymous. |
| `tool` | Which tool last changed the row, as on `tasks`. |
| `updated_at` | When it last changed. Kept current automatically. |

Only the member can read their own row. Other signed-in members see a
member's profile on `/members/<id>` (WC-238, #209), which honours their
visibility choice: see [A member's profile page:
`member_profile(member)`](#a-members-profile-page-member_profilemember)
below. Masks, Filters and vendor access from the privacy article are later
work.

The profile only changes through `saveProfile` in `core/profiles.ts`, which
checks every field; the database checks the same limits. Row-level security
was on from the moment this table was made: a member reads and changes only
their own row, and a signed-out visitor gets nothing.
`npm run check:tasks-rls` proves it for this table too.

### Roles and permissions

Every member has a role, and each role has a set of permissions (Dane,
2026-10-28; on 2026-10-29 he chose the first slice: stored and shown, and an
admin changes roles). **The task permissions count** (Dane, 2026-11-26,
WC-248): `core/tasks.ts` and the tasks row-level security both ask them,
as "Who can see what" below says. **The member permissions count too**
(2026-10-29): `member.read` decides who may list the members, and
`member.edit` decides who gets the buttons on the Members page.

| Table | What it holds |
|---|---|
| `roles` | The five roles, each with a name and a plain-words description: **admin**, **editor**, **contributor**, **reviewer**, **viewer**. |
| `permissions` | What a role may be allowed to do. It starts with **read task**, **create task**, **edit task** and **delete task** (stored as `task.read`, `task.create`, `task.edit`, `task.delete`), plus **view members** and **change member roles** (`member.read`, `member.edit`, added by `20261029210000_member_permissions.sql`), **manage game scoring** (`game.edit`, added by `20261031140000_game_scoring_admin.sql`), **message members** (`member.message`, added by `20261031150000_messages.sql`), **edit Home boxes** (`home.edit`, added by `20261102130000_home_boxes.sql`), **manage website** (`site.edit`, `20261124120000_site_pages.sql`), and **edit anyone's task** and **delete anyone's task** (`task.edit.any`, `task.delete.any`, `20261128170000_task_role_permissions.sql`), which tell "your own task" from "anyone's". It is meant to grow: a new permission is a new row, added by a migration. |
| `role_permissions` | Which role has which permission. Admin and editor have all six task ones, so they change and delete anyone's task; contributor reads, creates, edits and deletes (their own tasks; `task.delete` was added for them in WC-248, so they keep deleting their own as before); reviewer and viewer only read. Every role views members; only admin changes member roles, manages game scoring and edits Home's boxes; every role messages members. |
| `member_roles` | Each member's role, with the tool and the admin that last changed it. A member with no row is a **contributor**, which is what every member was before roles existed. Dane's account was made admin when the table was made. |

Every signed-in member can read the first three tables; nobody can change
them from the browser. A member can read their own `member_roles` row; an
admin can read them all. Nobody writes `member_roles` directly: a role
changes only through the database function `set_member_role`, which refuses
anyone who is not an admin, refuses a change that would leave WaveCenter
with no admin, and refuses a change that names no tool. `setMemberRole` in
`core/members.ts` applies the same rules before it asks.

The rules above ask a helper, `private.member_role`, what a member's role
is. It lives in the `private` schema, which the API does not expose, so no
member can call it to look up someone else's role. (It first lived in
`public`, where any signed-in member could call it; the second migration
moved it.)

The **Members** page (`/members`, in the menu for admins only) lists every
member through the function `list_members`, which any role with
`member.read` may call (every role, to start; it was admins only until
2026-10-29). It
shows each member only as their profile allows other members to see them:
their avatar (none if their profile is private) and their name only if
their profile is public. No email address leaves the database. The list has
a filter row (name, role), headings that sort (Member, Joined, Role), and an
Actions column with the buttons the viewer's role may use (`memberActions`
in `core/members.ts`): today, an admin's role picker and Message envelope
(see "Messages to members" below). Adding and removing
members is left out for now (Dane, 2026-10-29). Below the list, a table
shows which role has which permission. A role without `member.read` that
opens the page is told so.

### Messages to members: `messages`

An admin writes to a member from the Members page (Dane, 2026-10-30). Each
message is saved, then emailed to the member through Brevo (his choice,
2026-11-30, WC-315, replacing Resend, chosen 2026-10-30); the email comes
from a WaveCenter address with no reply-to address.

| Column | What it holds |
|---|---|
| `sender_id`, `recipient_id` | Who wrote it and who it is for. |
| `subject`, `body` | The message, plain text: up to 200 and 10,000 characters. |
| `tool` | The tool that sent it (`wavecenter` for the Members page). |
| `email_status` | `pending` until the server reports how the email went: `sent` or `failed`. A failed email still leaves the message saved, and the form says so. |
| `emailed_at`, `created_at` | When it was emailed and when it was written. |

Row-level security was on from the moment the table was made. The sender and
the recipient read a message; **nobody else does**, and nobody writes the
table directly. A message is saved only through the database function
`send_message`, which refuses a role without `member.message`, an empty
subject or message, and a message that names no tool; `sendMessage` in
`core/messages.ts` applies the same rules first. `send_message` hands back
only the new message's id, to every caller, an admin too: **no member's
session is ever handed an email address.** To email the message, the server
looks the recipient's address up itself through `message_recipient_email`,
which only the server-only service key may call (`app/lib/messageAddressBook.ts`),
and which answers only for a still-pending message the named sender sent.
Every member's message is emailed this way (since 2026-11-01).
One member may have at most 20 messages emailed an hour; past that the
lookup refuses (code `WC429`) and the message stays saved, unemailed. It
counts every message the sender saved in the hour, whatever its email
status, so a burst of sends fired at once cannot slip past it. The
email names its sender (their display name only when their profile is
public) and has no reply-to address: the recipient answers in WaveCenter
(Dane's "A", 2026-11-01).
The email result is recorded only through `record_message_email`, by the
sender, once. Every message saved for another member is also an engagement
for its sender (`send_a_message_to_another_member`, worth what Game > Manage
says), recorded by the `messages_score` trigger in the same save; a note to
oneself earns nothing. Members read their messages in Comm, under Async
(`/comm?mode=async`, WC-234); they were first shown on Profile > Messages
(#172), and Profile now points to Comm.

### Private contact settings: `member_contact_settings`

A member's own settings for each of their contacts (WC-342; a contact is
every other member, for now). One row per (`member_id`, `contact_id`), with
the `tool` that last changed it. **No row means every setting is off.**

| Column | What it holds |
|---|---|
| `ding_on_message` | "Hear a ding when you receive a message from them". Off to start. |

Row-level security was on from the moment the table was made: a member reads
and writes only the rows they own. **The contact cannot read them, and
neither can an admin.** A row about yourself is refused, and nothing deletes
a row from the app (off is a value). Rules are in `core/contactSettings.ts`.
The member switches them on Your profile, under "Your contacts" (WC-343).

A later setting is one more column, added to the trigger's "did it change".
`ding_on_message` is a **Filter** (what reaches me). The three Dane named
next (see my name, see my bio, may message me) are **Masks** (what the
contact may see or do); they are not built, and a Mask will also need
something that enforces it where the contact reads, without letting them
read this table.

Switching a setting is an engagement (`changed_a_contact_setting`), recorded
by the `member_contact_settings_score` trigger in the same save.

### Chats: `chats`, `chat_members` and `chat_messages`

Live chat between members (Dane, 2026-11-12: "So two WaveCenter users could
chat with each other in real-time in a dedicated window"; any two members,
for now; "Chat's next to and about tasks would be ideal"). **This is
separate from "Messages to members" above:** a message is one-way, has a
subject and is emailed; a chat is a back-and-forth conversation that stays
in WaveCenter and is never emailed. Neither table touches the other.

| Table | Column | What it holds |
|---|---|---|
| `chats` | `id` | One conversation. |
| | `task_id` | The task it is about, or empty for a plain chat. Deleting the task keeps the chat and empties this. |
| | `created_by`, `created_at` | Who started it, and when. |
| `chat_members` | `chat_id`, `member_id`, `joined_at` | Who is in each chat. A list, not two columns, so group chats can come later without a rebuild; today every chat has two. |
| | `last_read_at` | When this member last read this chat; empty means never. Set only through `mark_chat_read`. |
| `chat_messages` | `chat_id`, `sender_id`, `body` | What was said, in which chat, by whom: plain text, 1 to 4,000 characters, trimmed. |
| | `tool`, `created_at` | The tool that sent it, and when. |

Row-level security was on for all three from the moment they were made. A
member reads a chat, who is in it and what was said **only when they are in
that chat**; nobody else does, an admin included, and nobody writes any of
the three directly. Two database functions are the only way in, and
`core/chat.ts` applies the same rules first:

- `start_chat(other_member, about_task)` hands back the chat between the
  caller and the other member about that task (or about none): the one
  already there, whichever of the two started it, or a new one. It refuses a
  chat with yourself, a member who does not exist, and a task the caller may
  not read.
- `send_chat_message(chat, body, tool)` saves a message from the caller. It
  refuses a member who is not in the chat, an empty or over-long message,
  and a message that names no tool.
- `mark_chat_read(chat)` sets the caller's own `last_read_at` in that chat
  to now, and hands back the time. It never touches anyone else's, and
  refuses a member who is not in the chat. It is not scored: reading a chat
  is not an engagement a member chooses.

A message is **unread** for a member when it is newer than their
`last_read_at` (or they have never read the chat) and they did not send it;
your own messages never count. `core/chat.ts` holds the rule
(`isUnreadChatMessage`), and the database repeats it in `my_chat_unread()`,
which hands the caller each of their chats with unread messages and how
many. It runs as the caller, so row-level security keeps it to their own
chats. The header's Chat link shows how many chats have unread messages
(hidden at 0, "9+" above 9), live; the chat list shows each one in bold with
its count.

Every chat message saved is an engagement for its sender (`sent_a_chat_message`,
"Sent a chat message", worth what Game > Manage says: 4 to start, by the
formula in `docs/GRANULAR_SCORING_ALGORITHM.md`), recorded by the
`chat_messages_score` trigger in the same save: if the points cannot be
written, the message is not saved either. `chat_messages` is in Supabase's
live-update feed (the `supabase_realtime` publication), so a chat window can
show a new message the moment it is saved; the feed obeys the same read
rule. There is no editing or deleting a chat message, and no "seen" mark
for the sender (not planned yet).

### Teams: `teams` and `team_members`

A team is a named group of members (Dane, 2026-10-30). Every role may view
the teams (`team.read`, **View teams**); admins and editors make, change and
delete them and change who is on them (`team.edit`, **Manage teams**; Dane
chose "B" on 2026-10-30).

| Table | What it holds |
|---|---|
| `teams` | One row per team: `name` (up to 80 characters), `slug` (the team's short web-address name: lowercase letters, digits and single hyphens, up to 60, **unique**), `description` (optional, up to 500), the `tool` that last changed it, who made it (`created_by`, stamped by the database) and when. |
| `team_members` | Which member is on which team, with the tool and the member who added them and when. Deleting a team removes its rows here and never a member account; deleting a member account removes theirs. |

Row-level security was on from the moment both tables were made. Any role
with `team.read` reads them; only a role with `team.edit` adds, changes or
deletes a row. The check asks a helper, `private.may`, which, like
`private.member_role`, the API does not expose. Every change goes through
`core/teams.ts` (`createTeam`, `updateTeam`, `deleteTeam`, `addTeamMember`,
`removeTeamMember`), which applies the same rules first, checks the slug, and
names the tool. Making a team is an engagement for the member who made it
(`made_a_team`, 1 point to start), recorded by the table's trigger
`teams_score` in the same save. Each saved change to a team's name, slug or
description is an engagement for the member who made the change
(`changed_a_team`, 1 point), recorded in the same save by its own trigger,
`teams_score_change`; a save that changes nothing earns nothing. Deleting a
team is an engagement for the member who deleted it (`deleted_a_team`, 1
point to start), recorded by the trigger `teams_score_delete` in the same
delete; its member links going with it earn nothing. Adding a
member to a team is an engagement for the member who added them, never the
member added (`added_a_member_to_a_team`, 1 point to start), recorded in the
same save by the trigger `team_members_score`
(`supabase/migrations/20261102131000_score_added_a_member_to_a_team.sql`).
Removing one is an engagement for the member who removed them
(`removed_a_member_from_a_team`, 1 point to start), recorded in the same
delete by the trigger `team_members_score_removed`
(`supabase/migrations/20261102132000_score_removed_a_member_from_a_team.sql`).
Neither earns anything when nobody is signed in (the service key).

The **Team Manager** page (`/teams`, "Teams" in the menu) lists the teams and,
for each one, its members through the function `list_team_members`. Like
`list_members`, it shows each member only as their profile allows: their
avatar unless their profile is private, and their name only if it is public.
No email address leaves the database. `npm run check:tasks-rls` proves all of
this, on the test database for an unmerged change (`npm run db:test`).

### Teams' meetings: `meetings` and `meeting_invites`

A meeting is one team's planned get-together on one date at one time (Dane,
2026-11-22, WC-204). Every role that may view teams (`team.read`) sees every
meeting and who is invited. Only a **member of the meeting's team** plans,
changes or deletes it and invites people, and they may invite anyone with a
WaveCenter account (Dane chose "B" on WC-204). Since WC-297 (Dane,
2026-11-29) an invitation is **sent and answered**: see "Sending and
answering an invitation" below. Nothing about meetings is scored.

| Table | What it holds |
|---|---|
| `meetings` | One row per meeting: its `team_id`, `title` (up to 120 characters), `meets_on` (the date) and `start_time`, both **Mountain time as typed**, with no time zone, so 10:00 shows as 10:00 on the date chosen; `venue` (optional, up to 300: "Zoom", "Google Meet", a link or a room), `notes` (optional, up to 2,000), the `tool` that last changed it, who made it (`created_by`, stamped by the database) and when. A meeting never moves to another team. Deleting a team deletes its meetings. |
| `meeting_invites` | Which member is invited to which meeting, with the tool and the member who invited them (`invited_by`, stamped by the database) and when. Their answer, `response`: `pending` (every invitation starts there), `accepted` or `declined`, and `responded_at`, when it last changed (stamped by the database). `notified_at`: when the invitation went to their WaveCenter inbox, null until then, so nobody is sent the same invitation twice. A member is invited once at most. Deleting a meeting or a member account removes its rows here. |

Row-level security was on from the moment both tables were made. Reading
asks `private.may('team.read')`; every change asks `private.on_team` (is
the signed-in member on this team?) or `private.on_meeting_team` (on the
team that holds this meeting?), helpers the API does not expose. Not even an
admin plans a meeting for a team they are not on. Every change goes through
`core/meetings.ts` (`createMeeting`, `updateMeeting`, `deleteMeeting`,
`setMeetingInvites`), which applies the same rules first, checks the fields,
and names the tool.

The **Meeting Manager** sits beside the Team Manager table on `/teams`: a
team dropdown, a month calendar marking the dates that have a meeting, and a
pop-up for each date. Each invitee shows with their answer, and an invitee
answers their own invitation there. `npm run check:tasks-rls` proves the
rules, on the test database for an unmerged change (`npm run db:test`).

#### Sending and answering an invitation (WC-297)

When a meeting is saved, each member that save **newly** invited, except
the meeting's **owner** (the member who made it, `created_by`) and the
member saving, is sent the invitation: one message in their WaveCenter inbox
(Comm) and one email to their address on file, the same words in both
(`core/meetings.ts` `sendMeetingInvitations`). Members invited before that
save are not sent it again. The inbox message is a row in `messages` with
its `meeting_id` set, made only through the database's
`send_meeting_invitation` (a member of the meeting's team, an invited member
who is not the owner, once per invitation); `messages_score` passes over
those rows, so an invitation scores nothing. The email goes the way every
message's email goes (`message_recipient_email` with the server-only
service key, its 20-an-hour limit included, then `record_message_email`).
The pop-up names anyone who was not emailed, and why; the meeting and its
invitations stay saved.

The email has three buttons, **Accept**, **Decline** and **Pending**. Each
opens `/meetings/<id>?answer=<answer>` in WaveCenter. A member who is not
logged in is sent to log in first, and comes straight back to that page
with the same answer picked (`next` on `/sign-in`, or a ten-minute cookie
across a Google log-in; only a meeting's answer page is ever accepted,
`safeReturnPath`). One click on Confirm saves the answer (Dane: "two
clicks after opening the email"). Only the invitee changes their own
`response` (a column grant on `response` and `tool`, and a policy on their
own row), through `respondToMeeting`.

### Home's box words: `home_boxes`

The words in two of Home's boxes, About WaveCenter and What is a DEO, are
edited from Home itself (Dane, 2026-11-01; he chose "B": only those two for
now, since the other boxes show lists WaveCenter fills in by itself). A role
with `home.edit` (**Edit Home boxes**, admins only to start) sees a small
pencil in each box's lower right; it opens the same rich-text editor as a
task's Discussion.

| Column | What it holds |
|---|---|
| `box` | Which box: `about` or `deo`. One row per box, at most. |
| `body` | The words, in the comment rich-text format (`core/richText.ts`): plain words with marks for bold, italic, lists and links, never HTML. Up to 2,000 characters, and never only spaces. |
| `tool` | The tool that last changed them (`wavecenter` for Home). |
| `updated_by`, `updated_at` | Who changed them last and when, stamped by the database. |

A box with no row shows the words it was built with, which live in
`core/homeBoxes.ts`. Row-level security was on from the moment the table was
made: every signed-in member reads it; only a role with `home.edit` adds or
changes a row, checked by `private.may`. Nobody deletes a row from the
browser. `saveHomeBox` in `core/homeBoxes.ts` applies the same rules first and
names the tool.

### Earned-points token sizes: `token_sizes`

When a member earns points, a small coloured disc (a **token**) will spin as
it floats up to their point total in the header (Dane, 2026-11-03; the
animation is a later ticket). This table says what the discs look like. It
is edited in the **Tokens** section of Game → Manage by a role with
`game.edit` (**Manage game scoring**, admins to start); no new permission.

| Column | What it holds |
|---|---|
| `id` | The size's own id. |
| `name` | A short name, such as Small. Up to 40 characters. |
| `diameter` | How wide the disc is, in pixels: a whole number from 8 to 64. |
| `color` | Its colour, as a `#rrggbb` hex code in lowercase. |
| `min_points` | Its **point level**: the fewest points that show this size, 1 or more. No two sizes share one. |
| `tool` | The tool that last changed it (`wavecenter` for Game → Manage, `migration` for the starting sizes). |
| `updated_by`, `updated_at` | Who changed it last and when, stamped by the database. |

An amount of points shows the largest size whose level it reaches, and an
amount below every level shows the smallest size (`tokenSizeFor` in
`core/tokens.ts`). Three sizes are seeded: Small (1 point up), Medium (5 up)
and Large (20 up). Row-level security was on from the moment the table was
made: every signed-in member reads it; only a role with `game.edit` adds,
changes or removes a size, checked by `private.may`. `core/tokens.ts`
applies the same rules first and names the tool. Changing a size earns no
points yet.

### Files attached to a task

A member can attach files to a task: a logo, a screenshot, a document. Each
file has two halves. The **stored copy** sits in a private Supabase Storage
bucket called `task-files`, never on the web host's own disk (engineering
rule 5), in a folder named after its owner:
`<owner id>/<task id>/<random id>-<file name>`. The **record** is one row in
`task_files`:

| Column | What it holds |
|---|---|
| `id` | The file's permanent identifier. |
| `task_id` | The task it is attached to. If the task is deleted, the row goes with it. |
| `owner_id` | The member it belongs to. Filled in automatically. |
| `path` | Where the stored copy is. It must sit in its owner's folder for its own task. |
| `name` | The file's name as the member chose it. Never blank. |
| `content_type` | What kind of file it is, for example `image/png`. Pictures show as thumbnails. |
| `size_bytes` | How big it is. At most 10 MB; the bucket refuses anything bigger too. |
| `tool` | Which tool attached it. |
| `comment_id` | The Discussion comment it is attached to, or empty for a file on the task itself. If the comment is removed, the row goes with it. |
| `created_at` | When it was attached. |

Files only change through `core/files.ts`: `attachFile`, `removeFile`,
`removeCommentWithFiles` and `deleteTaskWithFiles`. They keep the two halves in step. A record is only
written for a copy that is already stored, and if the record cannot be
written the copy is deleted again. Removing a file, or deleting its task,
deletes the stored copy, not just the record.

A file goes from the browser straight to storage, using a one-time upload
link the server asks for as the signed-in member. No key reaches the
browser, and a big file never passes through the web server (Vercel refuses
requests over about 4.5 MB; this way also works on any host). Viewing a file
uses a signed link that stops working after an hour; the bucket has no
public links at all.

Row-level security was on from the moment `task_files` was made, and the
bucket has its own rules: every signed-in member can see and open every
file attached to a task (since 2026-10-27), but a member adds and deletes only
their own files, only in their own folder, and only on their own tasks.

A file can also be attached to a Discussion comment (Dane, 2026-10-27:
"allow links and attachments"). Its stored copy sits in the task's comments
folder, `<owner id>/<task id>/comments/<random id>-<file name>`, and its row
names the comment. It shows under the comment, not in the task's own file
list. Whoever can see the comment can see its row and open its stored copy,
which since 2026-11-12 means every signed-in member. A file can be attached
only to the member's own comment, on the same task, and only on their own
task.
Removing the comment, or deleting the task, deletes its files' stored copies
too, not just the rows.

### A task's Discussion: `task_comments`

Every task has a Discussion: a thread of comments, oldest first, where the
story of the task is told (Dane, 2026-10-27). For now it holds only what
people and agents write; changes to the task are not added to it
automatically (Dane chose that). One row is one comment:

| Column | What it holds |
|---|---|
| `id` | The comment's permanent identifier. |
| `task_id` | The task it is about. If the task is deleted, its comments go with it. |
| `owner_id` | The member it belongs to. Filled in automatically. |
| `body` | What it says, as plain words in a small rich-text format: `**bold**`, `*italic*`, lines starting `- ` or `1. ` for lists, and `[words](https://…)` links (core/richText.ts). Never blank, at most 10,000 characters. It is never treated as HTML, and a link only works for http:, https: or mailto:, so nothing typed into a comment can run in the browser. |
| `tool` | Which tool wrote it, or last edited it. |
| `created_at` | When it was posted. |
| `updated_at` | When it was last edited. Kept up to date automatically. |

A comment written through WaveCenter's own screens (the tool `wavecenter`)
counts as **Human**; one written through any other tool counts as **AI**.
That rule lives in one place, `commentAuthorKind` in `core/comments.ts`, so
the screen and any future agent path agree. Comments only change through
`core/comments.ts`: `addComment`, `editComment` and `removeComment`. An edit
can change only the words (and the tool that changed them): a comment never
moves to another task or another author. Posting a comment is an engagement
for the member who wrote it (`posted_a_comment`, 1 point to start), recorded
by the table's trigger `task_comments_score` in the same save. Editing its
words earns its writer "Edited a comment" (`edited_a_comment`), recorded by
`task_comments_score_edit`. Deleting a comment on its own earns its writer
"Deleted a comment" (`deleted_a_comment`, 1 point), recorded by the database
inside the same delete (`task_comments_score_delete`); a comment that goes
because its task was deleted earns nothing, since deleting the task was the
engagement.

Row-level security was on from the moment `task_comments` was made. At
first a member read and added comments only on their own tasks. Since
2026-11-12 (`20261112130000_task_comments_shared_live.sql`, WC-172) **every
signed-in member reads every comment and may comment on any task**, in their
own name only; a member still edits and deletes **only their own** comments
(Dane chose this: "every member reads every comment and may post on any task.
Members still edit and remove only their own comments").

`task_comments` is in the `supabase_realtime` publication, so a task's
Discussion updates live: Supabase Realtime tells each open page about a new,
edited or deleted comment, checking row-level security for every listener. A
delete sends only the comment's id, never its words. See
docs/INFRASTRUCTURE.md, "Live updates".

### Who can see what

Row-level security (the database's own rule about which rows each person may
touch) was turned on in the same step that created the table, so there was
never a moment without it. **Every signed-in member can read every task**,
open and done, with its details and files (Dane, 2026-10-27: "All users will
have access to the entire todo list — past, present, and future"); the rule
asks for `task.read`, which every role has. What else a member may do on
tasks is their role's task permissions (WC-248):

| Role | Add a task | Change / delete their own | Change / delete anyone's |
|---|---|---|---|
| admin, editor | yes | yes | yes |
| contributor | yes | yes | no |
| reviewer, viewer | no | no | no |

Adding needs `task.create`, and the task is always in the member's own
name. Changing your own needs `task.edit` and deleting it `task.delete`;
anyone's needs `task.edit.any` or `task.delete.any`. Two things stay the
owner's alone, whatever the role: **a task's points** (a trigger,
`tasks_points_owner_only`, refuses anyone else naming them, so the owner's
score is always the owner's own; votes, the AI rating and the service key
still move them), and **who owns it** (`tasks_owner_kept`: nobody signed in
changes a task's owner). A sub-task hangs only under a task of the same
owner. An editor cannot yet delete another member's task that has files
attached, because the files sit in the folder of whoever attached them and
only they may delete them there; `deleteTaskWithFiles` says so and deletes
nothing. On anyone's task every member can vote. A visitor who is not
signed in gets nothing at all.

The server holds one key (the "service role" key) that can see everything. It
never goes to the browser.

This is proved, not assumed: `npm run check:tasks-rls` makes two throwaway
members, has each write a task, checks that each can read the other's but
neither can change or delete it (tasks, settings and attached files alike),
makes one more member per role and checks the table above for each, straight
at the table and through core,
that neither can read, change or delete the other's Discussion comments or
the files attached to them, that
each votes only through their own vote and the average lands on the task,
that only an admin lists members or changes a role, that only an admin
sends a message and only its sender and recipient read it, and
then deletes them both along with their files.

## The game layer: `game_scoring_rules` and `engagements`

Dane, 2026-10-27: "nothing happens within WaveCenter that isn't tracked and
scored." This is the first piece of that, modelled on Normie's game layer.

- **`game_scoring_rules`** is the list of kinds of engagement and what each
  is worth: made a task, changed a task, finished a task, deleted a task,
  attached a file, removed a file, handed a task to AI agents, switched AI
  agents on or off, changed your profile, voted on a task, posted a comment,
  made a team, deleted a team.
  Each has a name, a
  description, exactly what counts, and its points. Every kind is worth 1 point except finishing a task, worth 5.
  An admin changes them on the Game management screen (below). Members vote
  on what each is worth (`scoring_rule_votes`, below); their votes are shown
  beside the admin's value but do not count yet. Each rule also records which tool and which member last
  changed it.
- **`engagements`** is the ledger: one row for every thing a member does,
  saying who is credited, which kind it was, the points it earned, the tool
  that did it and the task it was about, with the time. The points are copied
  from the rule at that moment, so changing a rule later never rewrites what
  someone already earned. A row about a deleted task stays. The one way past
  points move is a **rescore** (below), and even that never edits a row: it
  adds correction rows.

**The database writes the ledger itself.** Every time a task, an attached
file, the AI agents switch, a profile or a message is saved, the database records the engagement
in the same step as the save. The two go through together or not at all: if
the engagement cannot be written, the save fails and the screen says so. No
tool, and no page, can choose how many points something is worth, and a
change that somehow went around core is still recorded. The rules for which
kind a change is live in `core/game.ts`, and the database follows the same
rules. A change the database makes on its own while doing something else
(letting go of a deleted task's sub-tasks, removing a deleted task's files)
is part of that one engagement, not extra ones.

**Two loops that do not pay.** A save that changes nothing (a task, a
profile, or the AI agents switch saved just as it was) records nothing; the
time of the save and the tool that made it do not count as changes. A task
earns "Finished a task" only the first time it becomes done: reopening it
and finishing it again is "Changed a task". The database reads the ledger
to tell whether a task has finished before.

**Who can see what.** Every signed-in member can read the scoring rules. A
member can read **only their own** engagements and their own points total.
Nobody can add, change or delete a ledger row through the website or the
API, not even their own; only the database's save step writes there.
Row-level security was on from the moment each table was made.

The `/game` page shows the rules, the member's total and their latest
engagements, with times in Mountain time.

**Rescoring past points while scoring is provisional**
(`20261103160000_rescore_past_points.sql`). Early in a DEO nobody knows yet
what actions are worth, so early points are guesswork (Dane, 2026-11-03). The
Admin page's **Rescore past points** brings points already earned to what
each action is worth today. For each member and each ticked action, what it
should have credited is the times they really did it × its points today; the
difference from everything already credited for it is added as **one
correction row** in `engagements`: the same kind, `points` = the difference
(negative when a value went down), tool `rescore`, and a `rescore_id`. A real
action's `rescore_id` is empty. Because earlier corrections are counted, a
second rescore straight after changes nothing. A correction is not an action:
counts of actions (the `engagements` count in `engagement_totals`) leave it
out, while the points total still adds it in. The `/game` activity list shows
it as "Rescored Made a task".

- **`rescores`**: one row per rescore that changed something: who ran it,
  when, with which tool, how many correction rows and how many points (net).
  Only a role with "Manage game scoring" reads it; only `apply_rescore`
  writes it.
- **`game_settings`**: a single row. `scoring_provisional` is true until an
  admin makes the DEO's points final on the Admin page ("Scoring phase",
  with FINAL typed to confirm), and that is permanent (Dane, 2026-11-03,
  "Permanent"). `scoring_final_at` and `scoring_final_by` say when and who.
  `make_scoring_final()` is the switch ("Manage game scoring" only, and
  only once); a trigger refuses any change back to provisional, any change
  to when or who, and deleting the row once final, even with the service
  key. The one change allowed is who going to nothing, when that admin's
  account is deleted, so the row never points at an account that is gone. Reopening it, if ever needed, is a migration on Dane's written word.
  Every member reads the phase through `scoring_phase()`, which adds the
  name of who made it final if their profile is public; `/game` says
  whether points are provisional or final. Nobody writes the table
  directly through the API.
- `rescore_tallies()` gives the preview its figures (every member's points,
  added up per action) and `apply_rescore()` adds the corrections in one
  step. Both refuse anyone without "Manage game scoring", and
  `apply_rescore` also refuses once scoring is no longer provisional.

Row-level security was on from the moment both new tables were made.

This does not yet change a task's own `points`: what a task is worth and what
a member has earned are kept separate for now. The leaderboard exists
(`/game/leaderboard`, #208, and the Leaderboard module, #210): see [The
leaderboard: `leaderboard()`](#the-leaderboard-leaderboard) below. Levels
and rewards are later tickets (Dane, 2026-10-30: "Hold off on levels and
rewards").

### Granular and globular scores

Dane, 2026-11-01, named the game layer's two basic types of score:

- **Granular scores** are for tiny, mechanical actions that can be
  discretely identified and tracked. They register automatically and need
  no thought from the member: making a task, attaching a file, voting. They
  are the rows of `game_scoring_rules`, one granular value per kind of action. How
  each kind's value is worked out: `docs/GRANULAR_SCORING_ALGORITHM.md`.
  Each row also stores the four factor scores that formula reads:
  `effort` (0 to 3), `value` (0 to 3), `rarity` (0 to 2) and `farm_risk`
  (0 to 3), all four or none; none means "not scored yet". Added by
  `20261102180000_scoring_factors.sql`, under the table's existing
  row-level security: every member reads them, and only an admin changes
  them, through `set_scoring_factors` or `add_scoring_rule`. The Admin page's
  **Recalculate action points** works out every action's points from them and
  saves the changed ones only when an admin clicks **Put these live**.
  Each row also stores one sentence per factor saying why the action got
  that score: `effort_reason`, `value_reason`, `rarity_reason` and
  `farm_risk_reason`, plain text, null meaning "no reason written yet".
  Added by `20261103120000_scoring_factor_reasons.sql` under the same
  row-level security; the Admin page shows them when a factor's number is
  clicked. They change no points. An admin writes or changes them on
  Game → Manage ("why" beside each factor), through
  `set_scoring_factor_reasons`, or gives them when adding an action through
  `add_scoring_rule`; both refuse a role without `game.edit`, trim each
  reason, store a blank one as null and refuse one over 300 characters
  (`20261103140000_edit_factor_reasons.sql`).
- **Globular scores** are values that need thought to assess accurately and
  defensibly against other globular scores, such as what a given task is
  worth. A task's `points` is one; the owner, AI and final scores for a
  task are designed in `docs/GLOBULAR_SCORING_ALGORITHM.md`. The AI's
  ratings have their own tables, below.

### The leaderboard: `leaderboard()`

Game → Leaderboard (Dane, 2026-11-25, "Create Leaderboard") ranks every
member by four scores: **Granular** (the sum of their `engagements`, the
number My Points shows), **Globular** (the sum of `points` on their tasks
with status `done`), **Tasks** (how many tasks they have finished, a count,
not points) and **Total** (Granular + Globular; the board is ranked by it).

Members may read only their own engagements and their own profile, so the
board reads everyone's totals through one function,
`leaderboard()` (`20261125120000_leaderboard.sql`). It is `security
definer` (it runs with the owner's rights, past row-level security) and
returns, per member, only those totals, whether the row is the caller's own
(`you`), and what their profile lets other members see, by the same rule as
`list_members()` and `evolution_credits()`: the name only for a Public
profile, the avatar never for a Private one. Never a bio, privacy setting
or any single engagement, and a member's id only as the link to their
profile page, on the row of a Public member with a name (`member_id`,
added by WC-238; see below). Signed-out visitors are refused.
It returns one JSON array, not rows, so the API's 1,000-row limit can never
cut the board short. No table or row-level security changed. The ranking
(ties share a rank) is `rankLeaderboard` in `core/leaderboard.ts`.

**The Leaderboard module (WC-237).** A website page (`site_pages`) can hold
a fifth kind of module, `leaderboard`, beside heading, text, picture and
button. It is stored in `layout_sections` like the others, with one setting,
`heading` (plain words, default "Leaderboard"); no column or table changed,
and a page saved before it reads exactly as it did. When a page with one is
drawn, the server calls the same `leaderboard()` with the visitor's own
session and shows the top ten (`topOfLeaderboard`), rank, name and Total
only, with a link to `/game/leaderboard`. A visitor who is not signed in is
never read for: the module shows only "Sign in to see the leaderboard", no
names and no scores (Dane's answer, 2026-11-25).

**The home page (WC-301).** `site_pages.is_home` (true or false, false to
start) marks the one page a signed-in member sees at `/` instead of the Home
dashboard (`20261129160000_site_pages_home.sql`). A partial unique index
keeps at most one row true, and a check keeps it true only on a published
page, so the home page cannot go back to a draft. A role with Manage website
(`site.edit`) changes it through `set_site_home_page(page)`, which clears the
old home page and marks the new one in one step (null clears it). The
function runs as the caller, so row-level security still applies. Anyone
who may read a published page may read which one is home.

### A member's profile page: `member_profile(member)`

`/members/<id>` (WC-238, "Member profile page, linked from leaderboard
names"; Dane's "3) B" on WC-236) shows one member's profile to another,
read only. A member's `member_profiles` row stays theirs alone, so the page
reads it through `member_profile(member)`
(`20261126120000_member_profile_page.sql`), `security definer` like
`leaderboard()` and under the same rule:

| The member's profile | What comes back |
|---|---|
| Public | avatar, display name and bio |
| Anonymous, or never saved | the avatar alone |
| Private, or no such member | nothing (`null`), the two alike |

Never the privacy setting itself and never anything for a signed-out
visitor. Because Private and unknown look the same, the page says one thing
for both ("private, or there is no member at this address") and never
confirms that a hidden member exists. What the page shows is `shownProfile`
in `core/profiles.ts`; which names link is `cardCredit`'s `profileLink`,
true only where a Public name shows. The leaderboard sends `member_id` for
exactly those rows, so an Anonymous or Private row has no link and its id
is nowhere on the page. Evolution cards follow the same rule but stay
unlinked for now: `evolution_credits()` sends no id.

### Social media links: `member_social_links`

A member lists their social media sites on `/profile` (WC-326; Dane's
choices on the ticket: "1. A" a fixed list of sites, "2. B" each link has its
own show/hide switch). One row per link in `member_social_links`
(`20261206200000_member_social_links.sql`), owned by the member, with
row-level security on from the start: a member reads and changes only their
own rows. A link holds a site (X, Instagram, Facebook, LinkedIn, YouTube,
TikTok, GitHub, Mastodon, Bluesky, Threads or Other website), an `https://`
address, a `shown` switch (off until the member turns it on) and the tool
that saved it. At most 20 links a member. The rules live in
`core/socialLinks.ts`; the table repeats them as checks.

`save_social_links(links, tool)` replaces the member's whole list in one
step, so a save is all or nothing. Other members never read the table.
`member_profile(member)` sends `social_links` (site and address only) for a
**Public** profile and only for the links switched on; an Anonymous profile
sends none and a Private one sends nothing at all. So a link is seen only
when the profile is Public **and** the link is switched on. No points are
earned for links.

### The AI's task ratings: `ai_task_ratings` and `ai_task_model_ratings`

From the globular design Dane approved (`docs/GLOBULAR_SCORING_ALGORITHM.md`,
#146, 2026-11-03). The AI rates each task on four factors, each a whole
number from 1 to 5: **scope** (how much there is to do), **difficulty** (how
hard it is to get right), **relevance** (how closely it serves the mission)
and **demand** (how much it is wanted). The formula turns the four into the
task's **AI score**: S × D × (R + M) × 4, rounded to a whole number with a
half rounding up, and never less than 1, so it runs from 8 to 1,000. (Until
2026-12-06 the formula was ÷ 5 and ran 1 to 50: WC-328 multiplied every task
point by 20, `TASK_POINTS_SCALE` in `core/taskFactors.ts`. Its migration
worked each stored `ai_score` out again with the new formula, multiplied
every owner's score, task's points and points vote by 20 once, and kept the
old values in `points_before_scale` and `owner_points_before_scale` on
`tasks` and `points_before_scale` on `task_votes`, with `points_scaled_at`
marking each row done so a second run changes nothing.) Members
do not rate factors (Dane's rule, 2026-11-03).

Two models rate every task, separately (the design, "Which models"). One
**rating pass** is kept in two tables, as the design's "How its reasons are
kept" lists it.

**`ai_task_ratings`**, one row per pass:

| Column | What it holds |
|---|---|
| `task_id` | The task rated. If the task is deleted, its ratings go with it. |
| `scope`, `difficulty`, `relevance`, `demand` | Each the plain average of the models' ratings, not rounded (2.5 is allowed), from 1 to 5. |
| `ai_score` | The formula's number for those averages. The table refuses any other number, so the AI can never set its own score. |
| `instruction_version` | The version of the instructions the models were given. Required. |
| `fingerprint` | A fingerprint of what the AI read (title, details and the rest), so anyone can tell whether the task has changed since. Required. |
| `tool` | Which tool saved it. |
| `created_at`, `seq` | When it was rated, and the order passes were saved in, which breaks a tie between two saved at the same moment. |

**`ai_task_model_ratings`**, one row per model in a pass:

| Column | What it holds |
|---|---|
| `rating_id` | The pass it belongs to. |
| `model` | The AI model's exact id, such as `claude-opus-5-5`. Each model rates a task once per pass. |
| `scope`, `difficulty`, `relevance`, `demand` | That model's four ratings, each a whole number from 1 to 5. |
| `scope_reason`, `difficulty_reason`, `relevance_reason`, `demand_reason` | One sentence per rating saying which test the task meets and why. Every one is required, up to 300 characters. |

**A pass is saved whole, by `record_ai_task_rating`, or not at all.** The
server hands it each model's ratings and reasons; the database works out the
averages and the AI score itself, and refuses the whole pass if any part is
off the scale or blank (a reason of only spaces, tabs or line breaks counts
as blank). `checkAiTaskRating` in `core/taskFactors.ts` checks the same
limits first.

**A pass is never changed.** A new rating adds a new pass, so how a task's
AI score moved can always be read back; the newest pass, by `created_at`
then `seq`, is the task's current rating (`currentAiTaskRating`). Nobody can
add, change or delete a row straight at the tables, not even the server's
service key, and a trigger refuses any change even from the database's own
owner. Deleting the task is the one thing that removes its passes.

**The AI rating lane fills them** (`core/aiTaskRater.ts`, run every 30
minutes on the Mac Mini by `npm run rate-tasks`, through Claude Code signed
in with Dane's plan): it rates open tasks that have no rating, or whose
fingerprint or instruction version has changed since their newest pass, and
saves each pass with the service key, tool `wavecenter-ai-rating`. Once a
pass lands, its AI score is a part of the task's final score (above).

Row-level security was on from the moment both tables were made
(`20261104120000_ai_task_factor_ratings.sql`). Every signed-in member reads
every pass, so anyone can audit the AI. No member saves one, even on their
own task; only the AI rating lane on the Mac Mini does, with the service key. Signed-out
visitors see nothing.

### The AI rating lane's reports: `ai_rating_passes`

The AI rating lane on the Mac Mini (`scripts/rate_tasks.mjs`, every 30
minutes, through Claude Code under Dane's plan; Dane, 2026-11-04: "go with
the Mini") leaves one row per pass, which the Admin page's "AI task ratings"
reads:

| Column | What it holds |
|---|---|
| `started_at`, `finished_at` | When the pass ran. |
| `signed_in_with` | Which Claude sign-in it used, such as `claude.ai (max plan)`. Never a key or an email. |
| `rated` | How many tasks it rated and saved. |
| `failed` | Each task it could not rate, as a list of `task_id`, `title` and `reason`; nothing was saved for those. |
| `waiting` | Open tasks still needing a rating after it (each pass rates at most 10). |
| `up_to_date` | Open tasks whose rating was already up to date. |
| `error` | Set when the whole pass failed (for example Claude Code was not signed in, or an API key was in its environment), so it rated nothing. |
| `tool`, `seq` | Which tool saved it, and the order rows were saved in. |

Row-level security was on from the moment the table was made
(`20261104150000_ai_rating_passes.sql`). Every signed-in member reads the
reports; only the server's service key adds one (or deletes one: the
database check clears its own); nobody changes one. Signed-out visitors see
nothing. When the newest report is over an hour old, or there is none, the
Admin page says plainly that the lane has stopped.

### Who may change the scoring rules

Dane, 2026-10-30: an admin sets what each action is worth, and "if an admin
user adds a score, it is immediately active". Only a role with **manage game
scoring** (`game.edit`; admin only to start) may, on `/game/manage`, linked
from the Game page for admins only.

- **Changing a rule** (its name, description, what counts, and its points)
  goes through `changeScoringRule` in `core/game.ts` and then the database
  function `update_scoring_rule`. Both refuse any other role, points that are
  not a whole number from 0 up, a blank name, and a change that names no tool.
  The new value counts from the very next engagement. Engagements already
  earned keep the points they were given, because each one copied its points
  when it happened.
- **Adding an action** goes through `addScoringRule` and `add_scoring_rule`.
  Dane chose (option B) that admins may add new actions, but a new one is
  **not active**: nothing in WaveCenter records it yet, so it earns nothing
  until an agent wires it to a function, a database trigger and a test. The
  screen marks it "Not active yet". Its kind comes from its name ("Wrote a
  comment" → `wrote_a_comment`), and neither may already be taken.
- **Changing an action's factors** goes through `changeScoringFactors` and
  `set_scoring_factors`, admin only. It changes no points by itself.
- **Putting the formula's values live** (Admin → Recalculate action points)
  goes through `applyGranularPoints`, which saves each changed row through
  `changeScoringRule`, so it has the same rights and the same checks.
- **Nobody deletes a rule**, and nobody writes the table directly through the
  API, not even an admin.

Every active action names where it comes from (`SCORING_TRIGGERS` in
`core/game.ts`): the core function that triggers it, the database trigger
that records it, and the test that proves it. The screen shows all three, and
a test fails if any action is missing one or names something that does not
exist.

### Members' votes on what an action is worth: `scoring_rule_votes`

The start of the canon's "continuously voted valuation repository" (the
scoring game plan's sub-task 6, `docs/SCORING_GAME_PLAN.md`). Any signed-in
member may say what each kind of action (each scoring rule, such as "Voted
on a task") should be worth, on the Game page's "How points are earned"
table.

- **One row per member per action:** the member, the rule's kind, a whole
  number of points from 0 up, the tool that saved it, and when it was first
  cast and last changed. A member has at most one vote per action: voting
  again changes it. A member may withdraw it, which deletes the row.
- **Who may do what.** Row-level security was on from the moment the table
  was made. Every signed-in member reads every vote, because the Game page
  shows their average. A member casts, changes and withdraws only their own.
  A visitor who is not signed in reads and writes nothing. A vote on an action
  that has no rule is refused, and if a rule were ever removed its votes would
  go with it.
- **What the page shows.** Beside each rule: the admin's value (the rule's
  `points`, what the action earns today), the members' average (a whole
  number, a half rounding up, the same as a task's points votes), or "No
  votes yet", and the member's own vote with a box to change it. The rules
  are in `core/game.ts`: `castScoringRuleVote` checks and saves a vote,
  `summarizeScoringRuleVotes` works out each average.
- **Collected, not yet counted.** A vote changes nothing an action earns, and
  never touches the ledger: points already earned keep what they were given,
  and the next engagement still earns the admin's value. How the votes count
  in an action's worth waits for Dane's decision. Casting a vote is not
  scored as an engagement either.

## Evolution: `evolution_entries`

One row per change merged into `main` (each first-parent commit), with a
screenshot of the screen that change touched, taken as the screen looked at
that moment with the real tasks, members and points of the time (Dane,
2026-10-30). The pictures live in a private file-storage bucket, `evolution`.
Both are written only by `npm run evolution` (`scripts/evolution_capture.mjs`)
on the Mac Mini, with the service key; that script's header says how it
rebuilds "the data as it stood" and what it cannot show.

| Column | What it holds |
|---|---|
| `commit_sha` | The change's full commit id on `main`. One row per change. |
| `merged_at` | When it merged. |
| `pr_number` | Its pull request number, if it had one (the first commit did not). |
| `title` | The pull request's title, which is the ticket's name, word for word. |
| `ticket_url` | The ClickUp ticket the pull request links to, if it named one. |
| `page` | The address photographed, such as `/game`. Empty for a change with no screen. |
| `screenshot_path` | The picture's name in the `evolution` bucket (`<commit>.png`, or `<commit>-<fingerprint>.png` for a retake). Set only when the picture is stored. |
| `capture_state` | `captured` (picture stored), `no screen` (the change touched no page, or its picture came out exactly the same as the card before it; a text-only entry left off the scroller, not a failure) or `failed`. |
| `failure_reason` | Why a `failed` change has no picture, in plain words (for example, that change would not build). |
| `prompt` | Dane's own words that asked for the change, word for word: the WaveCenter task's title and notes when the ticket came from a WaveCenter task, otherwise the "Dane's words" part of the ticket's first card. Empty when none are on record; the card then says briefly what changed. |
| `thread_url` | Where he said them: the WaveCenter task (`/tasks/<id>`) or the ClickUp ticket. Set only with `prompt`. |
| `task_id` | The WaveCenter task behind the change. The capture sets it from the ticket's "WaveCenter task:" line (leaving it out when that task no longer exists); `npm run evolution:tasks` fills it for older cards. The card credits that task's owner and shows its points. If the task is deleted, the card keeps going with no task. |
| `captured_at` | When the row was last written. |

The Evolution view shows only `captured` changes, each labeled with
`prompt`. A card with a `task_id` also shows who made the change and its
points (Dane, 2026-11-01), read through `evolution_credits()`: for each such
card, the task's `points`, its owner's avatar unless their profile is
Private (as on the Members page), and their display name only when their
profile is Public. It never returns the bio or the privacy setting, and refuses a
signed-out visitor. Which of those the card shows is `cardCredit` in
`core/profiles.ts`, the placeholder for the permissions settings to come. `npm run evolution -- words` fills `prompt` and `thread_url` on
rows recorded before they existed, without retaking any picture.

Every card has a task behind it (Dane, 2026-11-01: "I thought all cards had
to have a task associated with it"). `npm run evolution:tasks`
(`scripts/evolution_backfill_tasks.mjs`; `--dry-run` writes nothing) links a
card that came from a WaveCenter task to that task, and gives every other
card (a chat request, a founding commit) a new task: done, 0 points, owned
by Dane, dated at the change's merge, its notes holding his words when the
card has them, and named with the tool `evolution-backfill`. It makes them
through `evolution_backfill_task`, a database function only the service key
may call, which saves the task and the card's link together or not at all
and records no engagement: nobody made a task that day, so nobody is
credited for one. Pictures of the past leave those tasks out, since they did
not exist then. Dane sets real points later from the task page.

The table refuses a `captured` row without its stored picture and a `failed`
row without a reason (engineering rule 6). Row-level security is on from the
migration that made the table: signed-in members read every row and every
picture; signed-out visitors read nothing; nobody adds, changes or deletes
either from the browser. `check:tasks-rls` proves each of those.

## Proposals: `proposals`

One row is one proposal: an idea for a change that could become a task, if
it passes muster (Dane, 2026-11-02). It is its own record, kept apart from
`tasks` ("a proposal is really a different animal"), so it can be reshaped
without touching tasks; it has nothing to do with a task's Proposed status.
To start it has a task's fields, and later steps of the series change them
and add the process that turns a proposal into a task. The rules live in
`core/proposals.ts`; the Proposals page (`/proposals`) is its first screen.

| Column | What it holds |
|---|---|
| `id` | The proposal's own id. |
| `title` | What is proposed, in a few words. Never blank. |
| `notes` | Details, if any. |
| `owner_id` | The member who made it; set by the database to whoever is signed in. |
| `status` | `todo`, `doing` or `done`, as for a task, without Proposed. |
| `parent_proposal_id` | A proposal this one sits under, or empty. Deleting the parent keeps this one, at the top level. |
| `project_id` | The project it is about, or empty. Deleting the project keeps the proposal, with no project. |
| `points` | What the member who made it says it is worth: a whole number, never below zero. |
| `position` | Its place in the list. |
| `priority` | `urgent`, `high`, `normal` or `low`, the same four as a task. |
| `tool` | The tool that last changed it, such as `wavecenter`. |
| `created_at`, `updated_at` | When it was made and last changed; the database stamps both. |

Row-level security is on from the migration that made the table: every
signed-in member reads every proposal; a member adds, changes and deletes
only their own; signed-out visitors read nothing. Making a proposal scores
`made_a_proposal` for the member who made it (the `proposals_score`
trigger); changing one scores `changed_a_proposal` (the
`proposals_score_changed` trigger,
`supabase/migrations/20261123170000_score_changed_a_proposal.sql`, extended
to the project field by
`supabase/migrations/20261207130000_proposals_project_id.sql`), and deleting
one scores `deleted_a_proposal` (the `proposals_score_delete` trigger,
`supabase/migrations/20261123180000_score_deleted_a_proposal.sql`).
`check:tasks-rls` proves each rule.

A proposal may say which project it is about (WC-333). Its owner picks it on
the Proposals page, and that project's page lists it in the Proposals pod.
Only the owner can set it, by the same rule as every other field, and setting
or clearing it counts as changing the proposal. The database clearing it
because the project was deleted records nothing.

## Projects and their tags: `projects`, `project_tags`, `project_tag_relations` and `project_tag_links`

Projects (`/projects`) is where members curate topics, tags and threads to
discuss ideas, aiming at proposals (Dane, 2026-11-04). Its first section
(WC-178, 2026-11-15) is two lists side by side: Topics on the left, Tags on
the right, each with a fold-out Add box over a table. A topic and a tag have
the same shape, so the two tables have the same columns. The rules live in
`core/projects.ts`.

| Column | What it holds |
|---|---|
| `id` | The entry's own id. |
| `name` | The topic or tag, 1 to 80 characters. Unique in its own table, ignoring capitals and the spaces around it; a topic and a tag may share a name. |
| `created_by` | The member who added it; set by the database to whoever is signed in. Deleting their account keeps the entry and empties this. |
| `tool` | The tool that added it, such as `wavecenter`. |
| `created_at` | When it was added; the database stamps it. |

A topic also has its own page and can be changed and deleted (WC-183,
2026-11-22), so `projects` has five more columns:

| Column | What it holds |
|---|---|
| `slug` | The topic's short web-address name: lower-case letters, digits and single hyphens, at most 80 characters, unique. Made from the name when a topic is added without one ("Voting Rules!" becomes `voting-rules`, then `voting-rules-2` if that is taken). |
| `description` | One plain line, at most 500 characters; empty when none. |
| `details` | Rich text in the task comments' format (`core/richText.ts`): plain words with marks for bold, italic, lists and links, never HTML. At most 10,000 characters; empty when none. |
| `parent_id` | The topic it sits under, or empty. A topic is never its own parent, nor under one of its own sub-topics at any depth. Deleting a parent leaves its sub-topics in place with no parent. |
| `updated_at` | When it was last changed; the database stamps it. |

A tag also has its own page and can be changed and deleted (WC-186,
2026-11-22). Dane chose "B" on the ticket: a tag has the same fields as a
topic, so `project_tags` gains `slug`, `description`, `details` and
`updated_at`, with the same rules as the topic columns above (a tag's slug is
unique among tags, and is `tag` if the name leaves nothing). In place of a
parent, a tag has **related tags**, kept in their own table:

**`project_tag_relations`**: two tags that belong together.

| Column | What it holds |
|---|---|
| `tag_id` | One of the two tags. Always the smaller of the two ids. |
| `related_tag_id` | The other tag. Always the larger id. |
| `created_by` | The member who related them; set by the database to whoever is signed in. |
| `created_at` | When they were related; the database stamps it. |

A relation is two-way and stored **once**: relate Voting to Budget and
Budget shows Voting too, read from the same row. Keeping the smaller id first
means the same pair can never be stored twice, and a tag can never be related
to itself. Deleting either tag deletes the relation. A tag's edit page saves
its words and its related tags together through `project_tag_save()`, which
runs as the member and saves all or nothing.

Row-level security is on from the migration that made each table: every
signed-in member reads every topic, tag and relation, and adds a topic or tag
in their own name; signed-out visitors read nothing. A topic's name, slug,
description, details and parent are changed, and the topic deleted, only by
the member who added it or an admin (Dane's choice "A" on WC-183); a tag's
name, slug, description and details the same way (WC-186). Nothing else
about either can be changed. A relation is added or removed only by a member
who may change one of its two tags. Threads are below.
`check:tasks-rls` proves each rule.

**`project_tag_links`**: a topic carrying a tag (WC-249, 2026-11-26).

| Column | What it holds |
|---|---|
| `topic_id` | The topic. |
| `tag_id` | The tag it carries. |
| `created_by` | The member who attached it; set by the database to whoever is signed in. |
| `created_at` | When it was attached; the database stamps it. |

One row per topic-and-tag pair, never twice. Every signed-in member reads
every pair. Tagging a topic is changing it, so only the topic's adder or an
admin attaches or removes a tag (`attachTopicTag` and `detachTopicTag` in
`core/projects.ts`), from the topic's edit page; a pair is never changed, only
attached or removed. Only existing tags are attached. Deleting the topic or
the tag deletes its pairs. The topic's page lists its tags as links, and each
tag's page lists the topics that carry it. Scoring for attaching a tag is a
later ticket.

A topic's details page sets its parent two ways (WC-185): a "Parent topic"
dropdown on the topic itself, and an "Adopt a sub-topic" dropdown that moves
another topic under it. Both write `parent_id` alone, through
`setTopicParent` in `core/projects.ts`, and both follow the rule above: the
moved topic's adder or an admin. The dropdowns never offer a choice that
would make a loop, and the page lists the topic's sub-topics.

### A topic's discussion board: `project_threads` and `project_posts`

Each topic has its own discussion board (WC-317, 2026-12-01). The
Discussion pod on the topic's page opens it and says how many threads it
has. The Reporting pod there counts its threads, its replies and the
different members who posted (WC-334).

**`project_threads`**: one thread under one topic.

| Column | What it holds |
|---|---|
| `id` | The thread's id. |
| `topic_id` | The topic it is under. Deleting the topic deletes its threads. |
| `title` | Its title, 1 to 120 characters. Fixed once started. |
| `created_by` | The member who started it; set by the database to whoever is signed in. Empty once their account is deleted. |
| `tool` | The tool that started it (`wavecenter` for the app). |
| `created_at`, `updated_at` | When it was started and last changed; the database stamps both. |

**`project_posts`**: one post in one thread.

| Column | What it holds |
|---|---|
| `id` | The post's id. |
| `thread_id` | The thread it is in. Deleting the thread deletes its posts. |
| `body` | The words, in the rich-text format task comments use (`core/richText.ts`): plain words, never HTML. At most 10,000 characters. |
| `created_by` | The member who wrote it; set by the database. Empty once their account is deleted. |
| `tool` | The tool that wrote it, or last edited it. |
| `opening` | True for the thread's first post, its opening message; set by the database, never by the member. |
| `created_at`, `updated_at` | When it was posted and last changed; the database stamps both. |

Every signed-in member reads every thread and post, and may start a thread
or reply, in their own name; a signed-out visitor reads nothing. A thread
and its opening post are saved together by `project_thread_start()`, the only
way a thread is made (members have no right to insert a thread directly), so
a thread is never left without its opening message. A member edits only their
own posts (only the words). A reply is deleted by its writer or an admin.
The opening post is never deleted on its own: deleting it is deleting the
thread, which an admin may do any time and its starter may do while every
post in it is theirs. The rules are in `core/projectThreads.ts`; row-level
security repeats each one, and `check:tasks-rls` proves them.

Starting a thread scores `started_a_project_thread` for its starter (the
`project_threads_score` trigger), and a reply scores
`replied_in_a_project_thread` for its writer (the `project_posts_score`
trigger); the opening post earns nothing of its own. Both were added by
`supabase/migrations/20261201190000_score_forum_threads_and_replies.sql`
under their earlier names, and renamed to these by
`supabase/migrations/20261204180000_rename_forum_to_projects.sql`.

### A team's discussion board: `team_threads` and `team_posts`

Each team has its own discussion board (WC-327, 2026-12-06), opened from the
Discussion pod on the team's page (`/teams/<id>`). The two tables have the
same columns as `project_threads` and `project_posts` above, except that
`team_threads.team_id` (the team it is under; deleting the team deletes its
threads and their posts) takes the place of `topic_id`. They are separate
tables, not the project ones made to hang off either a project or a team, so
the project board and its tests are untouched.

The rules are the project board's, with one addition: a role must have "View
teams" (`team.read`, every role to start with) to read, start a thread or
reply, the same as on the Team Manager. A thread and its opening post are
saved together by `team_thread_start()`, the only way a team thread is made.
Starting a thread and replying earn the same two granular actions a project
board does (`started_a_project_thread`, `replied_in_a_project_thread`),
recorded by `team_threads_score()` and `team_posts_score()`. The rules are in
`core/teamThreads.ts`; row-level security repeats each one, and
`check:tasks-rls` proves them.

## Why the four fields are there from day one

WaveCenter starts as a simple to-do list, but the list is a seed (CLAUDE.md).
A to-do list only needs a title and a tick box. These four are there because
of where it is going:

- **Owner.** In a DEO every act of engagement is credited to the member who
  performed it. A task with no owner is work nobody gets credit for. Adding
  owners later would mean guessing who did the old work.
- **Status.** The project management tool (roadmap step 2) is built on tasks
  moving through stages. `done` is also the moment a contribution becomes
  something to credit, which is why `completed_at` is recorded.
- **Parent task.** Step 5 breaks Dane's plan into tasks with defined points.
  A plan is a tree: big tasks made of smaller ones. With a parent on every
  task, the tree already exists in the data. If a parent task is deleted, its
  children stay and simply become top-level, so no member's record of work
  disappears with someone else's deletion.
- **Points.** Points on the first to-do item are the earliest form of the
  whitepaper's engagement ledger. Today the number is just stored; nothing
  calculates it.

## How this grows

These are later tickets, not designs. Each one is a **new table that points
at `tasks`**, so none of them needs this table rebuilt.

- **What each kind of engagement is worth.** The whitepaper says members vote
  on what each kind of engagement is worth, so values settle at their natural
  level. The votes table now exists (`scoring_rule_votes`, above): members'
  votes on each kind of action are collected and shown, not yet counted.
  Next, the votes count in each kind's value. A task would then gain a
  "kind" column, and its `points` would be set from the valuation instead of
  typed in.
- **Reputation.** Voting weight is earned tokens multiplied by a reputation
  score that cannot be transferred. Reputation belongs to a member, not a
  task, so it lives in its own table keyed by member and is built up from
  their completed tasks.
- **Member-to-member engagement.** Once others are invited in, work happens
  between members: reviewing, helping, inviting. Those become engagement
  records naming who did what for whom, each able to point at the task it
  was about.

- **Human, AI and final scores, and the guess game.** The plan for scoring
  every task and game action from the owner's score, members' votes and an
  AI score, and for members guessing those scores (deviance and DQ), is in
  [SCORING_GAME_PLAN.md](SCORING_GAME_PLAN.md).

Votes are a plain average "for now". Weighting a vote by tokens and
reputation (above) is a later change to how the average is worked out, not
to the votes table.
