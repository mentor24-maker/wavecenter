"use client";

/**
 * The to-do list: add a task with details, a parent, a priority, a project and files;
 * edit its title and details, tick it off, reopen, delete, set points and
 * priority, put a task under another one, and attach files to it (pictures
 * show as small thumbnails). On the heading's line, the "Launch AI
 * Agents" switch, whose explanation pops up on hover or focus; on every open task, a box that hands it to AI agents, with
 * a tick-all box in the header row. A task the hand-off lane has filed as a
 * Loop Queue ticket shows "With AI agents" and a link to it. Each task opens
 * a Discussion thread of comments (Discussion.tsx). Every change is a server
 * action that goes through core (app/tasks/actions.ts).
 *
 * A save that fails says so next to where it happened and keeps what was
 * typed, including when the network is down and the server never answered
 * (engineering rule 6). Every empty section says why it is empty (rule 7).
 *
 * The list shows in columns under a header row. Clicking Title, Priority,
 * Points or Created sorts by it; the filter bar above narrows by text,
 * priority, status, points and creator. Both work on the tasks already loaded
 * (listView.ts), and sub-tasks stay under their parent either way.
 *
 * Every member's tasks are listed, each saying whose it is (Dane,
 * 2026-10-27). Each member sees only the controls their role allows
 * (WC-254, listView.ts rowControls): the Add task box with Create task, and
 * edit and delete controls on their own tasks with Edit task / Delete task or
 * on anyone's with Edit anyone's task / Delete anyone's task. On anyone's task they can
 * vote on its points and priority, and see the average and how many have
 * voted (core/votes.ts). Once a task has priority votes, their average is its
 * priority, so its owner's priority box gives way. Its points are its final
 * score (core/taskScore.ts): the average of the owner's own score, the AI
 * score and the other members' votes. The owner's box holds the owner's own
 * score, which only the owner changes, with the final score beside it.
 *
 * A task added by anyone but an admin is Proposed (core/tasks.ts): it says
 * so, cannot be ticked off or handed to AI agents, and waits for an admin,
 * who sees an Approve button on it. Whoever added it is told so straight away.
 */
import SortHeading from "../SortHeading";
import ConfirmDialog, { removalReason } from "../ConfirmDialog";
import Icon from "../Icon";
import { KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import { afterPointerUp, watchPointer } from "../lib/pointerHold";
import { quoted, type RunSave, type SaveNote } from "./saveNote";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { agentOrder } from "../../core/agents.ts";
import type { TaskComment } from "../../core/comments.ts";
import { TASK_PRIORITIES, type TaskPriority } from "../../core/tasks.ts";
import { othersScore } from "../../core/taskScore.ts";
import { summarizeVotes } from "../../core/votes.ts";
import {
  addTask,
  approve,
  changePoints,
  changePriority,
  chooseForAgents,
  editTask,
  markDone,
  moveUnder,
  removeTask,
  switchAgents,
  vote,
  type SaveResult,
} from "./actions";
import AttachedFiles from "./AttachedFiles";
import { Field } from "../Field";
import PhoneFilters from "../PhoneFilters";
import Discussion from "./Discussion";
import { picked, screenFiles, UNREACHABLE, uploadFiles } from "./upload";
import {
  addBlockedLine,
  DEFAULT_FILTER,
  filterTasks,
  fullDate,
  isFiltering,
  mayAddFromList,
  nextSort,
  noTasksLine,
  PRIORITY_LABEL,
  rowControls,
  sectionTasks,
  statusShowsDone,
  shortDate,
  sortTasks,
  STATUS_FILTERS,
  STATUS_FILTER_LABEL,
  type Filter,
  type ListAccess,
  type RowControls,
  type Sort,
  type SortKey,
} from "./listView.ts";

export interface ListTask {
  id: string;
  title: string;
  notes: string | null;
  status: string;
  /** Its final score (core/taskScore.ts). */
  points: number;
  /** The owner's own score, or null when not set. */
  ownerPoints: number | null;
  parentTaskId: string | null;
  priority: TaskPriority;
  agentSelected: boolean;
  /** The Loop Queue ticket the task was handed to, if any. */
  agentTicketUrl: string | null;
  /** The member who created it. */
  ownerId: string;
  createdAt: string;
}

/** A file attached to a task, with a short-lived link to it (null if none could be made). */
export interface ListFile {
  id: string;
  taskId: string;
  /** The Discussion comment it is attached to, or null for the task's own file. */
  commentId: string | null;
  name: string;
  image: boolean;
  url: string | null;
}

/** What a task's points are, on hover (core/taskScore.ts). */
const FINAL_SCORE_TITLE = "The final score: the average of the owner's score, the AI score and other members' votes. Open the task to see how.";

/** One member's vote on a task; either part may be missing. */
export interface ListVote {
  taskId: string;
  memberId: string;
  points: number | null;
  priority: TaskPriority | null;
}

/** The member's "Launch AI Agents" switch; `on` is null if it could not be read. */
export interface AgentsSwitch {
  on: boolean | null;
  error: string | null;
}


/** What the strip files the add box's, the switch's and tick-all's messages under; a row's are "task:<id>:<action>". */
const NEW_SCOPE = "tasks:new";
const AGENTS_SCOPE = "tasks:agents";
const ALL_SCOPE = "tasks:all";
const rowScope = (taskId: string) => `task:${taskId}`;

/** The add form when empty: no details, no parent, no project, Normal priority. */
const EMPTY_DRAFT = { title: "", notes: "", parentTaskId: "", priority: "normal" as TaskPriority, projectId: "" };

export default function TaskList({
  heading,
  intro,
  tasks,
  agents,
  files,
  comments,
  votes,
  userId,
  admin,
  access,
  projects,
}: {
  /** The page heading, drawn on one line with the switch. */
  heading: ReactNode;
  /** The note under the heading line. */
  intro: ReactNode;
  tasks: ListTask[];
  agents: AgentsSwitch;
  /** Every member's votes, or why they could not be loaded. */
  votes: { votes: ListVote[]; error: string | null };
  /** The signed-in member, so the creator filter can say "You". */
  userId: string;
  /** The signed-in member is an admin, so they see Approve on proposed tasks. */
  admin: boolean;
  /** Their role and what it may do, or null when that could not be read: then no add, edit or delete control shows. */
  access: ListAccess;
  /** The projects a task can be put in, or why they could not be loaded. */
  projects: { projects: { id: string; name: string }[]; error: string | null };
  /** Every attached file, or why they could not be loaded. */
  files: { files: ListFile[]; error: string | null };
  /** Every Discussion comment, or why they could not be loaded. */
  comments: { comments: TaskComment[]; error: string | null };
}) {
  const messages = useMessages();
  useEffect(() => watchPointer(), []);
  const [pending, startTransition] = useTransition();
  // A failed add keeps its form open with what was typed (it is never folded out of sight).
  const [addFailed, setAddFailed] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [draftFiles, setDraftFiles] = useState<File[]>([]);
  const [sort, setSort] = useState<Sort>(null);
  const [filter, setFilter] = useState<Filter>(DEFAULT_FILTER);
  // Done starts folded, so the page leads with the work still to do.
  const [doneOpen, setDoneOpen] = useState(false);
  /** The Add Task form starts folded shut, so the page leads with the list. */
  const [addOpen, setAddOpen] = useState(false);

  /** Set the filters. A new status opens Done if it can show done tasks, and folds it if it cannot. */
  function chooseFilter(next: Filter) {
    if (next.status !== filter.status) setDoneOpen(statusShowsDone(next.status));
    setFilter(next);
  }

  /** Open or fold Done. Opening it while the filter hides every done task switches to Any status. */
  function toggleDone() {
    if (doneOpen) return setDoneOpen(false);
    setDoneOpen(true);
    if (!statusShowsDone(filter.status)) setFilter({ ...filter, status: "all" });
  }

  /** Run one save and tell the message strip how it went. Resolves true only on a confirmed save. */
  function run(scope: string, action: () => Promise<SaveResult>, note: SaveNote): Promise<boolean> {
    // A save made on blur clears its old error when its result arrives (note.late), so nothing moves between the press and the release of the click that caused it.
    if (!note.late) messages.retry(scope);
    // Started here, outside the transition: React holds a transition's own updates back until it ends, which would hide "Saving…".
    const saving = messages.track(scope, "Saving…", async (): Promise<SaveResult> => {
      try {
        return await action();
      } catch {
        return { ok: false, error: UNREACHABLE };
      }
    });
    return new Promise((resolve) => {
      // The transition ends as soon as the save has its answer, so the row's controls are enabled again at once.
      startTransition(async () => { await saving; });
      saving.then(async (result) => {
        // A save made on blur starts as the pointer goes down: hold only its message until just after the release and the click.
        if (note.late) {
          await afterPointerUp();
          messages.retry(scope);
        }
        if (result.ok) messages.success(scope, note.done);
        else if (!note.asked) messages.error(scope, `${note.failed} ${result.error}`);
        resolve(result.ok);
      });
    });
  }

  /** Add the task, then attach any files picked for it. */
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) return;
    // A parent deleted since it was picked shows as "Not a sub-task", so send that.
    const parentTaskId = topLevel.some((p) => p.id === draft.parentTaskId) ? draft.parentTaskId : null;
    // The same for a project deleted since it was picked.
    const projectId = projects.projects.some((p) => p.id === draft.projectId) ? draft.projectId : null;
    const sent = { ...draft, parentTaskId, projectId };
    const name = quoted(draft.title);
    let proposed = false;
    let stored = false;
    // Cleared only on a confirmed save; a failed one keeps every field as typed.
    const added = await run(NEW_SCOPE, async () => {
      const result = await addTask(sent);
      if (result.ok && result.proposed) proposed = true;
      // The task is stored: a refused file's old error is no longer about anything pending.
      if (result.ok) {
        stored = true;
        messages.retry(`${NEW_SCOPE}:files`);
      }
      if (!result.ok || !result.id || !draftFiles.length) return result;
      // The task exists now, so clear the form even if a file fails: adding again would make it twice.
      setDraft(EMPTY_DRAFT);
      const attached = await uploadFiles(result.id, draftFiles);
      setDraftFiles([]);
      return attached;
    }, {
      key: "add",
      // Read after the save ends, once `stored` and `proposed` are known: a stored task with a file missing is a part-success.
      get failed() { return stored ? `Task ${name} was added${proposed ? " as Proposed (an admin needs to approve it before work starts)" : ""}, but not every file was attached.` : `Adding task ${name} did not finish cleanly.`; },
      get done() { return proposed ? `Task ${name} added as Proposed. An admin needs to approve it before work starts.` : `Task ${name} added.`; },
    });
    setAddFailed(!added);
    if (added) {
      setDraft(EMPTY_DRAFT);
      setDraftFiles([]);
    }
  }

  /** Pick files for the task being added. A file over 10 MB is refused straight away. */
  function pickForNew(e: ChangeEvent<HTMLInputElement>) {
    const { ok, refused } = screenFiles(picked(e));
    setDraftFiles((now) => [...now, ...ok]);
    const scope = `${NEW_SCOPE}:files`;
    messages.retry(scope);
    if (refused.length) messages.error(scope, `Files for the new task were not attached. ${refused.join(" ")}`);
  }

  const done = tasks.filter((t) => t.status === "done");
  const open = tasks.filter((t) => t.status !== "done");
  // The AI agents, the tick boxes and the parent lists are about the member's own tasks.
  const own = tasks.filter((t) => t.ownerId === userId);
  const ownOpen = own.filter((t) => t.status !== "done");
  const topLevel = own.filter((t) => !t.parentTaskId);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const hasChildren = new Set(tasks.map((t) => t.parentTaskId).filter(Boolean));
  const inLine = agentOrder(own);
  const placeInLine = new Map(inLine.map((t, i) => [t.id, i + 1]));
  const filesByTask = new Map<string, ListFile[]>();
  // A comment's files show in its Discussion, not in the task's own list.
  const filesByComment = new Map<string, ListFile[]>();
  for (const f of files.files) {
    if (f.commentId) filesByComment.set(f.commentId, [...(filesByComment.get(f.commentId) ?? []), f]);
    else filesByTask.set(f.taskId, [...(filesByTask.get(f.taskId) ?? []), f]);
  }
  const commentsByTask = new Map<string, TaskComment[]>();
  for (const c of comments.comments) commentsByTask.set(c.taskId, [...(commentsByTask.get(c.taskId) ?? []), c]);
  const votesByTask = new Map<string, ListVote[]>();
  for (const v of votes.votes) votesByTask.set(v.taskId, [...(votesByTask.get(v.taskId) ?? []), v]);
  const withAgents = ownOpen.filter((t) => t.agentTicketUrl).length;
  // Tick-all covers the tasks still waiting; one already handed over stays with its ticket, and a proposed one waits for approval.
  const mayChangeOwn = rowControls(access, true).edit;
  const tickable = mayChangeOwn ? ownOpen.filter((t) => !t.agentTicketUrl && t.status !== "proposed") : [];
  const mayAdd = mayAddFromList(access);
  const allTicked = tickable.length > 0 && tickable.every((t) => t.agentSelected);
  const someTicked = tickable.some((t) => t.agentSelected);
  const filtering = isFiltering(filter);
  const { shown, contextOnly } = filterTasks(sortTasks(tasks, sort), filter);
  const shownOpen = sectionTasks(shown, contextOnly, (t) => t.status !== "done");
  const shownDone = sectionTasks(shown, contextOnly, (t) => t.status === "done");
  const creators = [...new Set(tasks.map((t) => t.ownerId))].sort((a, b) => (a === userId ? -1 : b === userId ? 1 : 0));

  // A failed add is never folded out of sight: its error keeps the form open.
  const addShown = addOpen || addFailed;

  const row = (t: ListTask, inSection: ListTask[], sub = false) => {
    const taskVotes = votesByTask.get(t.id) ?? [];
    const myVote = taskVotes.find((v) => v.memberId === userId) ?? null;
  return (
    <TaskRow
      // A fresh row whenever the saved values change, so the boxes show them.
      key={`${t.id}:${t.title}:${t.notes}:${t.points}:${t.priority}:${t.parentTaskId}:${myVote?.points}:${myVote?.priority}`}
      task={t}
      owner={t.ownerId === userId ? "you" : `member ${t.ownerId.slice(0, 8)}`}
      mine={t.ownerId === userId}
      controls={rowControls(access, t.ownerId === userId)}
      votes={taskVotes}
      myVote={myVote}
      votesError={votes.error}
      sub={sub}
      context={contextOnly.has(t.id)}
      parentTitle={t.parentTaskId && !inSection.some((s) => s.id === t.parentTaskId) ? byId.get(t.parentTaskId)?.title : undefined}
      // A parent belongs to the same member as the task under it (core/tasks.ts), so an editor moving another member's task picks from that member's.
      parents={hasChildren.has(t.id) ? null : tasks.filter((p) => !p.parentTaskId && p.ownerId === t.ownerId && p.id !== t.id)}
      files={filesByTask.get(t.id) ?? []}
      comments={comments.error ? null : commentsByTask.get(t.id) ?? []}
      commentFiles={filesByComment}
      userId={userId}
      admin={admin}
      place={agents.on ? placeInLine.get(t.id) : undefined}
      pending={pending}
      run={(action, note) => run(`${rowScope(t.id)}:${note.key}`, action, note)}
    />
    );
  };

  /**
   * A section's top-level tasks, each followed by its sub-tasks in that
   * section, indented. This list only makes one level, but a deeper tree
   * (from another tool) still shows every task rather than dropping some.
   */
  const section = (list: ListTask[]) => {
    const ids = new Set(list.map((t) => t.id));
    const shown = new Set<string>();
    const walk = (t: ListTask, sub: boolean): ReactNode[] => {
      if (shown.has(t.id)) return [];
      shown.add(t.id);
      return [row(t, list, sub), ...list.filter((c) => c.parentTaskId === t.id).flatMap((c) => walk(c, true))];
    };
    const tree = list.filter((t) => !t.parentTaskId || !ids.has(t.parentTaskId)).flatMap((t) => walk(t, false));
    // Anything still unshown sits in a loop of parents; show it rather than hide it.
    return [...tree, ...list.filter((t) => !shown.has(t.id)).flatMap((t) => walk(t, false))];
  };

  /** A header that sorts the list: shows the sort and its direction, and says so to screen readers. */
  const sortHeader = (key: SortKey, label: string) => (
    <SortHeading as="span" label={label} columnKey={key} sort={sort} className={`col-${key}`} onSort={(k) => setSort(nextSort(sort, k as SortKey))} />
  );

  /** The header row of a section: column names, the sortable ones as buttons. */
  const head = (tickAll: ReactNode, scope?: string) => (
    <li className="task head" role="row" data-message-scope={scope}>
      <span className="cell" role="columnheader">{tickAll}<small>AI</small></span>
      {sortHeader("title", "Title")}
      {sortHeader("priority", "Priority")}
      {sortHeader("points", "Points")}
      {sortHeader("created", "Created")}
      <span className="col-parent note" role="columnheader">Parent</span>
      <span className="col-actions note" role="columnheader">Actions</span>
      {/* Tick-all's working line and older errors sit with its box, over the header and never in it, so the rows below stay where they are. */}
      {scope && <HeadNotes scope={scope} />}
    </li>
  );

  /** Said when the filters leave a section empty, with a way out (rule 7). */
  const noMatch = (which: string) => (
    <p className="note">
      No {which} tasks match this filter.{" "}
      <button type="button" className="btn btn-sm" onClick={() => chooseFilter(DEFAULT_FILTER)}>Clear the Filter</button>
    </p>
  );

  return (
    <>
      <div className="title-row">
        {heading}
        {/* The explanation pops up only while the switch is hovered or
            focused (Dane, 2026-10-29); errors always show (rule 6). */}
        <section className="agents" aria-label="AI agents" data-message-scope={AGENTS_SCOPE}>
          {agents.on === null ? (
            <p className="error" role="alert">
              Could not read whether AI agents are on: {agents.error}. Agents are treated as off; try reloading the page.
            </p>
          ) : (
            <>
              <label className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={agents.on}
                  disabled={pending}
                  aria-describedby="agents-explain"
                  onChange={() => run(AGENTS_SCOPE, () => switchAgents(!agents.on), {
                    key: "agents",
                    failed: `The Launch AI Agents switch was not turned ${agents.on ? "off" : "on"}.`,
                    done: `Launch AI Agents turned ${agents.on ? "off" : "on"}.`,
                  })}
                />
                <span>Launch AI Agents</span>
              </label>
              <div className="explain" id="agents-explain" role="tooltip">
                <p>{agentsLine(agents.on, inLine.length, withAgents)}</p>
                <p>Turning this off stops new hand-offs; tasks already with the AI agents carry on until they are finished.</p>
              </div>
            </>
          )}
          <WorkingLine scope={AGENTS_SCOPE} />
          <KeptErrors scope={AGENTS_SCOPE} />
        </section>
      </div>
      {intro}

      {!mayAdd ? (
        <p className="note add-blocked">{addBlockedLine(access)}</p>
      ) : (
      <form onSubmit={add} className="add box level-3" aria-labelledby="add-task-heading" data-message-scope={NEW_SCOPE}>
        <h2 id="add-task-heading">
          <button type="button" className="section-toggle" aria-expanded={addShown} aria-controls="add-task-fields" onClick={() => { setAddFailed(false); setAddOpen(!addShown); }}>
            <span aria-hidden="true">{addShown ? "▾" : "▸"}</span> Add Task
          </button>
        </h2>
        {addShown && (
          <div id="add-task-fields" className="add-fields">
            <div className="line">
              <Field label="Title">
                <input
                  className="w-long"
                  placeholder="Add a task and press Enter"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                />
              </Field>
              <button className="btn btn-primary" type="submit" disabled={pending || !draft.title.trim()}>Add</button>
            </div>
            <Field label="Details">
              <textarea
                className="w-long"
                placeholder="Optional: what the task involves"
                rows={2}
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </Field>
            <div className="line">
              <Field label="Parent">
                <select
                  className="w-short"
                  value={draft.parentTaskId}
                  onChange={(e) => setDraft({ ...draft, parentTaskId: e.target.value })}
                >
                  <option value="">Not a sub-task</option>
                  {topLevel.map((p) => (
                    <option key={p.id} value={p.id}>Sub-task of: {p.title}</option>
                  ))}
                </select>
              </Field>
              <Field label="Priority">
                <select
                  className="w-short"
                  value={draft.priority}
                  onChange={(e) => setDraft({ ...draft, priority: e.target.value as TaskPriority })}
                >
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>{PRIORITY_LABEL[p]} priority</option>
                  ))}
                </select>
              </Field>
              <Field label="Project">
                <select
                  className="w-short"
                  value={draft.projectId}
                  onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}
                >
                  <option value="">No project</option>
                  {projects.projects.map((p) => (
                    <option key={p.id} value={p.id}>Project: {p.name}</option>
                  ))}
                </select>
              </Field>
              <div className="field">
                <span className="field-label">Files</span>
                <label className="btn btn-sm attach">
                  Attach
                  <input type="file" multiple className="sr-only" aria-label="Attach files to the new task" disabled={pending} onChange={pickForNew} />
                </label>
              </div>
            </div>
            {projects.error && (
              <p className="error" role="alert">
                The projects could not be loaded: {projects.error}. A task added now has no project; reload to choose one.
              </p>
            )}
            {draftFiles.length > 0 && (
              <p className="note">
                To attach when you add:{" "}
                {draftFiles.map((f, i) => (
                  <span key={i} className="chip">
                    {f.name}{" "}
                    <button type="button" className="btn btn-sm" aria-label={`Do not attach "${f.name}"`} onClick={() => setDraftFiles((now) => now.filter((_, j) => j !== i))}>×</button>
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
        <WorkingLine scope={NEW_SCOPE} />
        <KeptErrors scope={NEW_SCOPE} />
      </form>
      )}
      {files.error && (
        <p className="error" role="alert">
          Attached files could not be loaded: {files.error}. They have not been lost; try reloading the page.
        </p>
      )}
      {comments.error && (
        <p className="error" role="alert">
          Discussion comments could not be loaded: {comments.error}. They have not been lost; try reloading the page.
        </p>
      )}
      {votes.error && (
        <p className="error" role="alert">
          Votes could not be loaded: {votes.error}. No vote has been lost, but voting is off until you reload the page.
        </p>
      )}

      {tasks.length === 0 ? (
        <p className="note">{noTasksLine(access)}</p>
      ) : (
        <>
          <form className="filters task-filters" aria-label="Filter tasks" onSubmit={(e) => e.preventDefault()}>
            <Field label="Search">
              <input
                type="search"
                placeholder="Words in the title or details"
                value={filter.text}
                onChange={(e) => setFilter({ ...filter, text: e.target.value })}
              />
            </Field>
            <PhoneFilters count={(filter.priority !== DEFAULT_FILTER.priority ? 1 : 0) + (filter.status !== DEFAULT_FILTER.status ? 1 : 0) + (filter.minPoints.trim() !== "" || filter.maxPoints.trim() !== "" ? 1 : 0) + (filter.creator !== DEFAULT_FILTER.creator ? 1 : 0)}>
              <Field label="Priority">
                <select
                  value={filter.priority}
                  onChange={(e) => setFilter({ ...filter, priority: e.target.value as Filter["priority"] })}
                >
                  <option value="all">Any priority</option>
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Status">
                <select
                  value={filter.status}
                  onChange={(e) => chooseFilter({ ...filter, status: e.target.value as Filter["status"] })}
                >
                  {STATUS_FILTERS.map((s) => (
                    <option key={s} value={s}>{STATUS_FILTER_LABEL[s]}</option>
                  ))}
                </select>
              </Field>
              <span className="range">
                <Field label="Fewest Points">
                  <input
                    type="number"
                    step="1"
                    inputMode="numeric"
                    placeholder="From"
                    value={filter.minPoints}
                    onChange={(e) => setFilter({ ...filter, minPoints: e.target.value })}
                  />
                </Field>
                <Field label="Most Points">
                  <input
                    type="number"
                    step="1"
                    inputMode="numeric"
                    placeholder="To"
                    value={filter.maxPoints}
                    onChange={(e) => setFilter({ ...filter, maxPoints: e.target.value })}
                  />
                </Field>
              </span>
              <Field label="Created By">
                <select
                  value={filter.creator}
                  onChange={(e) => setFilter({ ...filter, creator: e.target.value })}
                >
                  <option value="all">Created by anyone</option>
                  {creators.map((id) => (
                    <option key={id} value={id}>Created by {id === userId ? "you" : `member ${id.slice(0, 8)}`}</option>
                  ))}
                </select>
              </Field>
            </PhoneFilters>
            {filtering && (
              <button type="button" className="btn btn-sm" onClick={() => chooseFilter(DEFAULT_FILTER)}>Clear Filters</button>
            )}
          </form>
          {filtering && (
            <p className="note" role="status">
              Showing {shown.length - contextOnly.size} of {tasks.length} tasks
              {[...shownOpen, ...shownDone].some((t) => contextOnly.has(t.id)) && "; a dimmed task is shown only because a sub-task of it matches"}.
            </p>
          )}

          <h2>Open</h2>
          {!open.length ? (
            <p className="note">Nothing open — every task is done.</p>
          ) : (
            <>
              {mayChangeOwn && (
                <p className="note hint">Tick the AI box on each of your tasks agents should work on; the top box ticks every open task of yours.</p>
              )}
              {shownOpen.length ? (
                <ul className="tasks" role="table" aria-label="Open tasks">
                  {head(
                    <input
                      type="checkbox"
                      aria-label={allTicked ? "Untick every task for AI agents" : "Tick every open task for AI agents"}
                      checked={allTicked}
                      ref={(el) => { if (el) el.indeterminate = someTicked && !allTicked; }}
                      disabled={pending || !tickable.length}
                      onChange={() => run(ALL_SCOPE, () => chooseForAgents(tickable.map((t) => t.id), !allTicked), {
                        key: "all",
                        failed: `${allTicked ? "Taking your open tasks back from" : "Handing your open tasks to"} AI agents did not finish cleanly.`,
                        done: `Your ${tickable.length} open task${tickable.length === 1 ? "" : "s"} ${allTicked ? "taken back from" : "handed to"} AI agents.`,
                      })}
                    />,
                    ALL_SCOPE,
                  )}
                  {section(shownOpen)}
                </ul>
              ) : (
                noMatch("open")
              )}
            </>
          )}
          {!done.length ? (
            <>
              <h2>Done</h2>
              <p className="note">Nothing done yet. Tick the Done box at the right end of a task&rsquo;s row when you finish it.</p>
            </>
          ) : (
            <>
              <h2>
                <button type="button" className="section-toggle" aria-expanded={doneOpen} aria-controls="done-tasks" onClick={toggleDone}>
                  <span aria-hidden="true">{doneOpen ? "▾" : "▸"}</span> Done ({done.length})
                </button>
              </h2>
              {doneOpen && (
                <div id="done-tasks">
                  {shownDone.length ? (
                    <ul className="tasks" role="table" aria-label="Done tasks">
                      {head(null)}
                      {section(shownDone)}
                    </ul>
                  ) : (
                    noMatch("done")
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

/** The switch's pop-up status line: what the agents will do, in plain words. */
function agentsLine(on: boolean, ticked: number, handed: number): string {
  const count = `${ticked} ticked task${ticked === 1 ? "" : "s"}`;
  const busy = handed ? ` ${handed} task${handed === 1 ? " is" : "s are"} with them now.` : "";
  if (on && ticked) {
    return `Agents are on. ${count[0].toUpperCase()}${count.slice(1)} waiting: they are handed over one at a time, highest priority first, then oldest first.${busy}`;
  }
  if (on) return `Agents are on, but no tasks are waiting for them. Tick a task's AI box to hand it over.${busy}`;
  if (ticked) return `Agents are off. ${count[0].toUpperCase()}${count.slice(1)} will wait until you turn them on.${busy}`;
  return `Agents are off. Tick the tasks you want AI agents to work on, then turn this on.${busy}`;
}

function TaskRow({
  task,
  owner,
  mine,
  controls,
  votes,
  myVote,
  votesError,
  sub,
  context,
  parentTitle,
  parents,
  files,
  comments,
  commentFiles,
  userId,
  admin,
  place,
  pending,
  run,
}: {
  task: ListTask;
  /** Whose task it is, in words: "you" or "member 1a2b3c4d". */
  owner: string;
  /** The signed-in member's own task. */
  mine: boolean;
  /** Which controls their role allows on it (listView.ts rowControls). */
  controls: RowControls;
  /** Every member's votes on it. */
  votes: ListVote[];
  /** The signed-in member's own vote on it, if any. */
  myVote: ListVote | null;
  /** Set when votes could not be loaded: then nobody can vote until a reload. */
  votesError: string | null;
  /** Shown indented under its parent. */
  sub: boolean;
  /** Shown only because a sub-task of it matches the filter, so dimmed. */
  context: boolean;
  /** Set when the parent sits in the other section, so the link is still visible. */
  parentTitle?: string;
  /** Tasks this one may go under, or null when it has sub-tasks of its own. */
  parents: ListTask[] | null;
  /** The files attached to it. */
  files: ListFile[];
  /** Its Discussion comments, or null when they could not be loaded. */
  comments: TaskComment[] | null;
  /** Every comment's files, by comment id. */
  commentFiles: Map<string, ListFile[]>;
  userId: string;
  /** The signed-in member is an admin, so a proposed task shows Approve. */
  admin: boolean;
  /** Its place in the agents' line, shown while agents are on. */
  place?: number;
  pending: boolean;
  run: RunSave;
}) {
  const name = quoted(task.title);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? "");
  const [expanded, setExpanded] = useState(false);
  const [discussing, setDiscussing] = useState(false);
  const [askingDelete, setAskingDelete] = useState(false);
  // The owner's box holds their own score (an owner's 0 is "not set"), not the final score.
  const ownScore = String(task.ownerPoints ?? 0);
  const [points, setPointsText] = useState(ownScore);
  const [votePoints, setVotePoints] = useState(myVote?.points == null ? "" : String(myVote.points));
  const attachBox = useRef<HTMLInputElement>(null);
  const done = task.status === "done";
  const proposed = task.status === "proposed";
  const summary = summarizeVotes(votes);
  // The tally's points are the others' score, the same number the task page shows: the owner's own points vote is left out (core/taskScore.ts).
  const others = othersScore(task.ownerId, votes);
  // Once members vote on the priority, the average decides it and the owner's box gives way (core/votes.ts).
  const priorityByVote = summary.priorityVotes > 0;

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (title.trim() === task.title && notes.trim() === (task.notes ?? "")) return setEditing(false);
    if (await run(() => editTask(task.id, title, notes), { key: "edit", failed: `Task ${name} was not saved.`, done: `Task ${name}: changes saved.` })) setEditing(false);
  }

  function cancelEdit() {
    setTitle(task.title);
    setNotes(task.notes ?? "");
    setEditing(false);
  }

  const [firstLine, ...moreLines] = (task.notes ?? "").split("\n");

  async function savePoints(e?: FormEvent) {
    e?.preventDefault();
    if (points.trim() === ownScore) return;
    const value = Number(points);
    const saved = await run(async () =>
      points.trim() === "" || !Number.isInteger(value)
        ? { ok: false, error: `Points must be a whole number, like 0, 3 or 10; "${points}" is not one.` }
        : changePoints(task.id, value), { key: "points", late: true, failed: `Your score for ${name} was not saved.`, done: `Your score for ${name} saved as ${value}.` });
    // A refused number goes back to what is stored; the message says why.
    if (!saved) setPointsText(ownScore);
  }

  /** Save the member's points vote; an emptied box withdraws it. */
  async function saveVotePoints(e?: FormEvent) {
    e?.preventDefault();
    const was = myVote?.points == null ? "" : String(myVote.points);
    if (votePoints.trim() === was) return;
    const value = Number(votePoints);
    const saved = await run(async () =>
      votePoints.trim() === ""
        ? vote(task.id, { points: null })
        : !Number.isInteger(value)
          ? { ok: false, error: `A points vote must be a whole number, like 0, 3 or 10; "${votePoints}" is not one.` }
          : vote(task.id, { points: value }),
      { key: "vote-points", late: true, failed: `Your points vote on ${name} was not saved.`, done: votePoints.trim() === "" ? `Your points vote on ${name} withdrawn.` : `Your points vote on ${name} saved as ${value}.` });
    if (!saved) setVotePoints(was);
  }

  return (
    <li className={["task", done && "done", sub && "sub", context && "context"].filter(Boolean).join(" ")} role="row" data-message-scope={rowScope(task.id)}>
      <span className="cell" role="cell">
        {mine && controls.edit && !done && !proposed && !task.agentTicketUrl && (
          <input
            type="checkbox"
            className="ai"
            aria-label={task.agentSelected ? `Take "${task.title}" back from AI agents` : `Hand "${task.title}" to AI agents`}
            checked={task.agentSelected}
            disabled={pending}
            onChange={() => run(() => chooseForAgents([task.id], !task.agentSelected), {
              key: "agents",
              failed: `Task ${name} was not ${task.agentSelected ? "taken back from" : "handed to"} AI agents.`,
              done: `Task ${name} ${task.agentSelected ? "taken back from" : "handed to"} AI agents.`,
            })}
          />
        )}
      </span>
      {editing ? (
        <form onSubmit={saveEdit} className="col-title edit" role="cell">
          <input aria-label="Task title" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
          <textarea
            aria-label={`Details of "${task.title}"`}
            placeholder="Details (optional)"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <span>
            <button className="btn btn-save btn-sm" type="submit" disabled={pending || !title.trim()}>Save</button>{" "}
            <button type="button" className="btn btn-sm" onClick={cancelEdit}>Cancel</button>
          </span>
        </form>
      ) : (
        <span className="col-title" role="cell">
          <Link href={`/tasks/${task.id}`} className="title">{task.title}</Link>
          {proposed && <span className="badge proposed" title="Waiting for an admin to approve it before work starts"> Proposed</span>}
          {place && <span className="badge"> AI #{place}</span>}
          {task.agentTicketUrl && (
            <span className="badge">
              {" "}
              {done ? "Was with AI agents" : "With AI agents"} ·{" "}
              <a href={task.agentTicketUrl} target="_blank" rel="noreferrer">ticket</a>
              {done && " · reopening it forgets this ticket, so ticking it again files a new one"}
            </span>
          )}
          {parentTitle && <span className="note"> · sub-task of &ldquo;{parentTitle}&rdquo;</span>}
          {task.notes && (
            <span className="details">
              {expanded ? task.notes : firstLine}
              {moreLines.length > 0 && (
                <>
                  {" "}
                  <button type="button" className="btn btn-sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                    {expanded ? "Less" : "More"}
                  </button>
                </>
              )}
            </span>
          )}
        </span>
      )}
      <span className="col-priority" role="cell">
        {controls.edit && !priorityByVote ? (
          <select
            aria-label={`Priority of "${task.title}"`}
            value={task.priority}
            disabled={pending}
            onChange={(e) => {
              const next = e.target.value as TaskPriority;
              void run(() => changePriority(task.id, next), { key: "priority", failed: `Priority of ${name} was not saved.`, done: `Priority of ${name} set to ${PRIORITY_LABEL[next]}.` });
            }}
          >
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
            ))}
          </select>
        ) : (
          <span title={priorityByVote ? "The average of members' votes" : undefined}>{PRIORITY_LABEL[task.priority]}</span>
        )}
      </span>
      {/* A done task's points are locked (core/points.ts), and only the owner may set their own score:
          otherwise the column shows the task's points, its final score, with no box to change it. */}
      {done || !controls.points ? (
        <span className="col-points" role="cell" title={done ? undefined : FINAL_SCORE_TITLE}>
          <span className="points">{task.points}</span>
          <span className="unit note">pts</span>
        </span>
      ) : (
        <form className="col-points" role="cell" onSubmit={savePoints}>
          <input
            aria-label={`Your score for "${task.title}"`}
            title="Your own score for this task"
            className="points"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={points}
            onChange={(e) => setPointsText(e.target.value)}
            onBlur={() => savePoints()}
          />
          <span className="unit note">pts</span>
          {String(task.points) !== ownScore && (
            <span className="note" title={FINAL_SCORE_TITLE}> final {task.points}</span>
          )}
        </form>
      )}
      <span className="col-created note" role="cell">
        <time dateTime={task.createdAt} title={fullDate(task.createdAt)}>{shortDate(task.createdAt)}</time>
        <span className="owner">by {owner}</span>
      </span>
      <span className="col-parent" role="cell">
        {!controls.edit ? (
          <span className="note">{task.parentTaskId ? "Sub-task" : "—"}</span>
        ) : parents ? (
          <select
            aria-label={`Make "${task.title}" a sub-task of`}
            value={task.parentTaskId ?? ""}
            disabled={pending}
            onChange={(e) => {
              const parent = parents.find((p) => p.id === e.target.value);
              void run(() => moveUnder(task.id, e.target.value || null), {
                key: "parent",
                failed: `Task ${name} was not moved.`,
                done: parent ? `Task ${name} made a sub-task of ${quoted(parent.title)}.` : `Task ${name} is no longer a sub-task.`,
              });
            }}
          >
            <option value="">Not a sub-task</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>Sub-task of: {p.title}</option>
            ))}
          </select>
        ) : (
          <span className="note">Has sub-tasks</span>
        )}
      </span>
      <span className="col-actions" role="cell">
        {/* Done sits here, away from the AI box at the left edge, so one is not ticked for the other. */}
        {admin && proposed && (
          <button
            type="button"
            className="btn btn-save btn-sm approve"
            aria-label={`Approve "${task.title}"`}
            disabled={pending}
            onClick={() => run(() => approve(task.id), { key: "approve", failed: `Task ${name} was not approved.`, done: `Task ${name} approved.` })}
          >
            Approve
          </button>
        )}
        <label
          className="done-box"
          title={proposed ? "Proposed: an admin approves it before it can be ticked off" : controls.edit ? undefined : mine ? "Your role may not change tasks" : `Only ${owner} can tick this off`}
        >
          <input
            type="checkbox"
            aria-label={done ? `Reopen "${task.title}"` : `Mark "${task.title}" done`}
            checked={done}
            disabled={pending || !controls.edit || proposed}
            onChange={() => run(() => markDone(task.id, !done), {
              key: "done",
              failed: `Task ${name} was not ${done ? "reopened" : "marked done"}.`,
              done: `Task ${name} ${done ? "reopened" : "marked done"}.`,
            })}
          />
          <span aria-hidden="true">Done</span>
        </label>
        {controls.edit && (
        <button
          type="button"
          className="icon-button"
          aria-label={editing ? `Editing "${task.title}"` : `Edit "${task.title}"`}
          title="Edit"
          disabled={editing}
          onClick={() => setEditing(true)}
        >
          <Icon name="edit" />
        </button>
        )}
        {/* Attaching files and the list's Discussion button stay on the member's own tasks, as before (WC-254 changes only edit and delete). */}
        {mine && (<>
        <button
          type="button"
          className="icon-button"
          aria-label={`Attach files to "${task.title}"`}
          title="Attach Files"
          disabled={pending}
          onClick={() => attachBox.current?.click()}
        >
          <Icon name="attach" />
        </button>
        <input
          ref={attachBox}
          type="file"
          multiple
          hidden
          tabIndex={-1}
          aria-hidden="true"
          disabled={pending}
          onChange={(e) => {
            const chosen = picked(e);
            if (chosen.length) void run(() => uploadFiles(task.id, chosen), {
              key: "files",
              failed: `Files for ${name} were not all attached.`,
              done: `${chosen.length === 1 ? `File “${chosen[0].name}”` : `${chosen.length} files`} attached to ${name}.`,
            });
          }}
        />
        <button
          type="button"
          className="icon-button discuss"
          aria-label={`${discussing ? "Close" : "Open"} the discussion on "${task.title}"${comments?.length ? ` (${comments.length} comment${comments.length === 1 ? "" : "s"})` : ""}`}
          aria-expanded={discussing}
          title="Discussion"
          disabled={comments === null}
          onClick={() => setDiscussing(!discussing)}
        >
          <Icon name="discuss" />
          {comments && comments.length > 0 && <span className="count" aria-hidden="true">{comments.length}</span>}
        </button>
        </>)}
        {controls.delete && (
        <button
          type="button"
          className="icon-button danger"
          aria-label={`Delete "${task.title}"`}
          title="Delete"
          disabled={pending}
          onClick={() => setAskingDelete(true)}
        >
          <Icon name="delete" />
        </button>
        )}
        {askingDelete && (
          <ConfirmDialog
            title="Delete Task"
            onClose={() => setAskingDelete(false)}
            onConfirm={async () => {
              // A refusal keeps this question open and says why; the task stays where it is.
              return removalReason(
                (action) => run(action, { key: "delete", failed: `Task ${name} was not deleted.`, done: `Task ${name} deleted.`, asked: true }),
                () => removeTask(task.id),
              );
            }}
          >
            <p>Delete &ldquo;{task.title}&rdquo;? Its comments, votes, ratings and attached files are deleted with it. Any sub-tasks stay, as tasks of their own.</p>
          </ConfirmDialog>
        )}
      </span>
      {files.length > 0 && (
        <div className="full" role="cell">
          <AttachedFiles files={files} removable={mine} pending={pending} run={run} of={`task ${name}`} />
        </div>
      )}
      <div className="full votes" role="cell">
        <span className="tally">
          {votesError
            ? "Votes could not be loaded"
            : summary.voters === 0
            ? "No votes yet"
            : [
                others.score === null ? "No points votes from other members" : `Others' average ${others.score} pts (${others.votes} vote${others.votes === 1 ? "" : "s"})`,
                summary.priority === null ? "no priority votes" : PRIORITY_LABEL[summary.priority],
                `${summary.voters} vote${summary.voters === 1 ? "" : "s"}`,
              ].join(" · ")}
          {done && others.votes > 0 && " (done, so its points stay locked at the value it finished with)"}
        </span>
        {votesError ? (
          <span className="note">Voting is off until the page is reloaded.</span>
        ) : (
          <form className="my-vote" aria-label={`Your vote on "${task.title}"`} onSubmit={saveVotePoints}>
            {/* On their own task the owner's points come from their own score box, so a points vote would count for nothing (core/taskScore.ts). */}
            <span className="note">{mine ? "Your points come from your own score box. Your priority vote:" : "Your vote:"}</span>
            {!mine && (
            <input
              aria-label={`Your points vote on "${task.title}"`}
              className="points"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              placeholder="pts"
              value={votePoints}
              disabled={pending}
              onChange={(e) => setVotePoints(e.target.value)}
              onBlur={() => saveVotePoints()}
            />
            )}
            <select
              aria-label={`Your priority vote on "${task.title}"`}
              value={myVote?.priority ?? ""}
              disabled={pending}
              onChange={(e) => {
                const next = (e.target.value || null) as TaskPriority | null;
                void run(() => vote(task.id, { priority: next }), {
                  key: "vote-priority",
                  failed: `Your priority vote on ${name} was not saved.`,
                  done: next ? `Your priority vote on ${name} saved as ${PRIORITY_LABEL[next]}.` : `Your priority vote on ${name} withdrawn.`,
                });
              }}
            >
              <option value="">No priority vote</option>
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
              ))}
            </select>
            {myVote && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={pending}
                onClick={() => run(() => vote(task.id, { points: null, priority: null }), { key: "vote-withdraw", failed: `Your vote on ${name} was not withdrawn.`, done: `Your vote on ${name} withdrawn.` })}
              >
                Withdraw My Vote
              </button>
            )}
          </form>
        )}
      </div>
      {discussing && comments && (
        <div className="full" role="cell">
          <Discussion
            taskId={task.id}
            taskTitle={task.title}
            comments={comments}
            files={commentFiles}
            userId={userId}
            canAttach={mine}
            pending={pending}
            run={run}
          />
        </div>
      )}
      <RowNotes scope={rowScope(task.id)} />
    </li>
  );
}

/** Tick-all's working line (over the header, like a row's) and its older errors. */
function HeadNotes({ scope }: { scope: string }) {
  const { state } = useMessages();
  return (
    <>
      {state.working.filter((w) => w.scope === scope).map((w) => (
        <span key={w.scope} className="note row-working" role="status">{w.text}</span>
      ))}
      <div className="full row-notes" role="cell">
        <KeptErrors scope={scope} />
      </div>
    </>
  );
}

/** A row's working line, and its older errors the strip no longer shows (nothing at all when there are none). */
function RowNotes({ scope }: { scope: string }) {
  const { state } = useMessages();
  return (
    <>
      {/* Over the row, not in it: a line added to the row would push the rows below it down. */}
      {state.working.filter((w) => w.scope.startsWith(scope)).map((w) => (
        <span key={w.scope} className="note row-working" role="status">{w.text}</span>
      ))}
      <div className="full row-notes" role="cell">
        <KeptErrors scope={scope} />
      </div>
    </>
  );
}
