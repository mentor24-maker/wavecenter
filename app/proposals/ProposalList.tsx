"use client";

/**
 * The Proposals table: every member's proposals with their status, priority,
 * points, and who made each and when. Add proposal opens a form for a new
 * one; on the member's own proposals, Edit and Delete. Every change is a
 * server action that goes through core (app/proposals/actions.ts); the
 * database still refuses a change to someone else's proposal.
 *
 * Every save waits for the server's answer. A refused save keeps what was
 * typed and says why, including when the network is down and the server
 * never answered; nothing is called saved unless the database took it
 * (engineering rule 6). Results go to the message strip, naming the proposal
 * (app/MessageStrip.tsx). An empty table says why it is empty (rule 7).
 */
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import Link from "next/link";
import { KeptErrors, useMessages } from "../MessageStrip";
import { Fragment, useId, useState, useTransition, type FormEvent } from "react";
import { PROPOSAL_STATUSES, type ProposalStatus } from "../../core/proposals.ts";
import { TASK_PRIORITIES, type TaskPriority } from "../../core/tasks.ts";
import { fullDate, PRIORITY_LABEL, shortDate } from "../tasks/listView.ts";
import SortHeading, { type ColumnSort } from "../SortHeading";
import { nextColumnSort, sortRows } from "../tableSort";
import TableSearch from "../TableSearch";
import { matchesSearch, noMatchText } from "../tableFilter";
import TitleAction from "../TitleAction";
import { addProposal, editProposal, removeProposal, type ProposalFields, type ProposalSaveResult } from "./actions";

export interface ListProposal {
  id: string;
  title: string;
  notes: string | null;
  status: ProposalStatus;
  points: number;
  priority: TaskPriority;
  projectId: string | null;
  createdAt: string;
  mine: boolean;
  /** "you", or how another member is named. */
  owner: string;
}

const STATUS_LABEL: Record<ProposalStatus, string> = { todo: "To do", doing: "Doing", done: "Done" };

const UNREACHABLE = "Could not reach WaveCenter, so nothing was saved. Check your connection and try again; what you typed is still here.";

/** Run a server action, turning a lost connection into a plain failure. */
async function attempt(action: () => Promise<ProposalSaveResult>): Promise<ProposalSaveResult> {
  try {
    return await action();
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** A project as the forms and the table name it. */
export type ProjectChoice = { id: string; name: string };

type ProposalSortKey = "title" | "status" | "priority" | "points" | "made";

/** A proposal's value in a column. Status and priority sort in their own order (To do, Doing, Done; Urgent down to Low), not A to Z. */
function proposalValue(p: ListProposal, key: ProposalSortKey): string | number {
  switch (key) {
    case "title": return p.title;
    case "status": return PROPOSAL_STATUSES.indexOf(p.status);
    case "priority": return TASK_PRIORITIES.indexOf(p.priority);
    case "points": return p.points;
    case "made": return p.createdAt;
  }
}

/** `projects` is null when the list could not be read; the page says why. */
export default function ProposalList({ proposals, projects }: { proposals: ListProposal[]; projects: ProjectChoice[] | null }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const messages = useMessages();
  const columns = 6;
  const [sort, setSort] = useState<ColumnSort<ProposalSortKey>>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProposalStatus | "">("");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "">("");
  const filterId = useId();
  const filtered = query.trim() !== "" || statusFilter !== "" || priorityFilter !== "";
  const clearFilters = () => { setQuery(""); setStatusFilter(""); setPriorityFilter(""); };
  // The row open for editing stays whatever the filters say, so what was typed in it is never thrown away.
  const matching = proposals.filter((p) =>
    p.id === editing ||
    ((statusFilter === "" || p.status === statusFilter) &&
      (priorityFilter === "" || p.priority === priorityFilter) &&
      matchesSearch(query, p.title, p.notes, p.owner, STATUS_LABEL[p.status], PRIORITY_LABEL[p.priority], p.points,
        p.projectId ? projects?.find((t) => t.id === p.projectId)?.name : null)));
  const shown = sortRows(matching, sort, proposalValue);
  const noMatch = noMatchText("proposal", [
    ...(query.trim() ? [`the words “${query.trim()}”`] : []),
    ...(statusFilter ? [`the status ${STATUS_LABEL[statusFilter]}`] : []),
    ...(priorityFilter ? [`the priority ${PRIORITY_LABEL[priorityFilter]}`] : []),
  ]);
  const heading = (key: ProposalSortKey, label: string, className?: string, firstAscending = true) => (
    <SortHeading label={label} columnKey={key} sort={sort} className={className}
      onSort={(k) => setSort(nextColumnSort(sort, k as ProposalSortKey, firstAscending))} />
  );

  return (
    <div className="panel">
      <h2>Every Proposal</h2>
      {!adding && (
        <TitleAction>
          <button className="btn btn-primary" type="button" onClick={() => { setAdding(true); }}>Add Proposal</button>
        </TitleAction>
      )}
      {adding && (
        <ProposalForm
          heading="Add a Proposal"
          projects={projects}
          initial={{ title: "", notes: "", points: 0, priority: "normal", projectId: "" }}
          submitLabel="Add Proposal"
          save={(fields) => addProposal(fields)}
          scope="proposal:new"
          onDone={(saved) => { setAdding(false); if (saved) clearFilters(); if (saved) messages.success("proposal:new", `Proposal “${saved}” added.`); }}
        />
      )}

      {proposals.length === 0 ? (
        <p className="note" role="status">
          No proposals yet: nobody has proposed a change. Click Add Proposal to make the first one.
        </p>
      ) : (
        <>
        <TableSearch label="Search" noun="proposal" query={query} onQuery={setQuery} onClear={clearFilters}
          filtered={filtered} shown={matching.length} total={proposals.length}
          filterCount={(statusFilter ? 1 : 0) + (priorityFilter ? 1 : 0)}>
          <label htmlFor={`${filterId}-status`}>Status</label>
          <select id={`${filterId}-status`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as ProposalStatus | "")}>
            <option value="">Any status</option>
            {PROPOSAL_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <label htmlFor={`${filterId}-priority`}>Priority</label>
          <select id={`${filterId}-priority`} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | "")}>
            <option value="">Any priority</option>
            {TASK_PRIORITIES.map((pr) => <option key={pr} value={pr}>{PRIORITY_LABEL[pr]}</option>)}
          </select>
        </TableSearch>
        <div className="table-wrap">
        <table className="game members proposals">
          <thead>
            <tr>
              {heading("title", "Proposal")}
              {heading("status", "Status")}
              {heading("priority", "Priority")}
              {heading("points", "Points", "num", false)}
              {heading("made", "Made", undefined, false)}
              <th scope="col" className="actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={columns} className="note no-match"><div className="no-match-text">{noMatch}</div></td></tr>
            )}
            {shown.map((p) => (
              <Fragment key={p.id}>
                {editing === p.id ? (
                  <tr>
                    <td colSpan={columns}>
                      <ProposalForm
                        heading={`Edit “${p.title}”`}
                        projects={projects}
                        initial={{ title: p.title, notes: p.notes ?? "", points: p.points, priority: p.priority, status: p.status, projectId: p.projectId ?? "" }}
                        submitLabel="Save Changes"
                        save={(fields) => editProposal(p.id, fields)}
                        scope={`proposal:${p.id}`}
                        onDone={(saved) => { setEditing(null); if (saved) messages.success(`proposal:${p.id}`, `Proposal “${saved}”: changes saved.`); }}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr data-message-scope={`proposal:${p.id}`}>
                    <td>
                      <b>{p.title}</b>
                      {p.projectId && projects && (
                        <span className="note block">
                          Project: <Link href={`/projects/items/${p.projectId}`}>{projects.find((t) => t.id === p.projectId)?.name ?? "not found"}</Link>
                        </span>
                      )}
                      {p.notes && <span className="note block">{p.notes}</span>}
                    </td>
                    <td>{STATUS_LABEL[p.status]}</td>
                    <td>{PRIORITY_LABEL[p.priority]}</td>
                    <td className="num">{p.points} <span className="note">pts</span></td>
                    <td className="note">
                      <time dateTime={p.createdAt} title={fullDate(p.createdAt)}>{shortDate(p.createdAt)}</time>
                      <span className="block">by {p.owner}</span>
                    </td>
                    <td className="member-actions">
                      {p.mine ? (
                        <RowActions
                          proposal={p}
                          onEdit={() => setEditing(p.id)}
                          onDeleted={() => messages.success(`proposal:${p.id}`, `Proposal “${p.title}” deleted.`)}
                        />
                      ) : (
                        <span className="note" title={`Only ${p.owner} can change this proposal`}>—</span>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        </div>
        </>
      )}
    </div>
  );
}

/** The fields of a proposal. A refused save keeps what was typed and says why. */
function ProposalForm({
  heading,
  projects,
  initial,
  submitLabel,
  save,
  scope,
  onDone,
}: {
  heading: string;
  projects: ProjectChoice[] | null;
  initial: ProposalFields;
  submitLabel: string;
  save: (fields: ProposalFields) => Promise<ProposalSaveResult>;
  /** What the strip files this form's messages under. */
  scope: string;
  /** `saved` is the title as saved, or false when cancelled. */
  onDone: (saved: string | false) => void;
}) {
  const messages = useMessages();
  const [fields, setFields] = useState(initial);
  const [pointsText, setPointsText] = useState(String(initial.points));
  const [pending, startTransition] = useTransition();
  const id = useId();

  function submit(e: FormEvent) {
    e.preventDefault();
    messages.retry(scope);
    const points = pointsText.trim() === "" ? 0 : Number(pointsText);
    startTransition(async () => {
      const result = await messages.track(scope, "Saving…", () => attempt(() => save({ ...fields, points })));
      if (result.ok) onDone(fields.title.trim());
      else messages.error(scope, `Proposal “${fields.title.trim() || "untitled"}” was not saved. ${result.error}`);
    });
  }

  return (
    <form className="stack proposal-form" onSubmit={submit} aria-label={heading} noValidate>
      <h3>{heading}</h3>
      <label htmlFor={`${id}-title`}>Title</label>
      <input id={`${id}-title`} required value={fields.title} onChange={(e) => setFields({ ...fields, title: e.target.value })} />
      <label htmlFor={`${id}-notes`}>Details (Optional)</label>
      <textarea id={`${id}-notes`} rows={3} value={fields.notes} onChange={(e) => setFields({ ...fields, notes: e.target.value })} />
      {projects && (
        <div className="line">
          <label htmlFor={`${id}-project`}>Project</label>{" "}
          <select id={`${id}-project`} value={fields.projectId} onChange={(e) => setFields({ ...fields, projectId: e.target.value })}>
            <option value="">No project</option>
            {projects.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      )}
      <div className="line">
        <label htmlFor={`${id}-points`}>Points</label>{" "}
        <input id={`${id}-points`} className="points" type="number" min="0" step="1" inputMode="numeric" value={pointsText}
          onChange={(e) => setPointsText(e.target.value)} />{" "}
        <label htmlFor={`${id}-priority`}>Priority</label>{" "}
        <select id={`${id}-priority`} value={fields.priority} onChange={(e) => setFields({ ...fields, priority: e.target.value as TaskPriority })}>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
          ))}
        </select>
        {fields.status && (
          <>
            {" "}
            <label htmlFor={`${id}-status`}>Status</label>{" "}
            <select id={`${id}-status`} value={fields.status} onChange={(e) => setFields({ ...fields, status: e.target.value as ProposalStatus })}>
              {PROPOSAL_STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </>
        )}
      </div>
      <KeptErrors scope={scope} />
      <div className="line">
        <button className="btn btn-save" type="submit" disabled={pending || !fields.title.trim()}>{pending ? "Saving…" : submitLabel}</button>{" "}
        <button type="button" className="btn" disabled={pending} onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** Edit and Delete for one of the member's own proposals. Delete asks once more before it goes. */
function RowActions({ proposal, onEdit, onDeleted }: { proposal: ListProposal; onEdit: () => void; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);

  // A refusal stays in the question, which says why; the proposal is still there.
  async function remove(): Promise<string | null> {
    const result = await attempt(() => removeProposal(proposal.id));
    if (!result.ok) return `Not deleted. ${result.error}`;
    onDeleted();
    return null;
  }

  return (
    <>
      <button type="button" className="icon-button" aria-label={`Edit “${proposal.title}”`} title="Edit" onClick={onEdit}><Icon name="edit" /></button>
      <button type="button" className="icon-button danger" aria-label={`Delete “${proposal.title}”`} title="Delete" onClick={() => setConfirming(true)}><Icon name="delete" /></button>
      {confirming && (
        <ConfirmDialog title="Delete Proposal" onConfirm={remove} onClose={() => setConfirming(false)}>
          <p>Delete &ldquo;{proposal.title}&rdquo;? The proposal is removed for good.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
