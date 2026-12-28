"use client";

/**
 * The Team Manager table: every team with its slug, description and how many
 * members it has. Clicking a team's name opens its own page (WC-327); clicking its member count opens the member list here. A manager
 * (the page decides, from core's mayManageTeams) also gets Create team, and
 * Edit and Delete on each row, and adds and removes members; the database
 * still refuses a change the viewer may not make.
 *
 * Every save waits for the server's answer. Its result shows in the message
 * strip (app/MessageStrip.tsx), naming the team or member. A refused save keeps what was
 * typed and says why; nothing is called saved unless the database took it
 * (engineering rule 6).
 */
import ConfirmDialog from "../ConfirmDialog";
import { Field } from "../Field";
import Icon from "../Icon";
import Link from "next/link";
import { Fragment, useId, useState, useTransition, type FormEvent } from "react";
import { AVATARS } from "../../core/profiles.ts";
import { TEAM_DESCRIPTION_MAX, TEAM_NAME_MAX, TEAM_SLUG_MAX, type Team, type TeamInput } from "../../core/teams.ts";
import { KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import SortHeading, { type ColumnSort } from "../SortHeading";
import { nextColumnSort, sortRows } from "../tableSort";
import TableSearch from "../TableSearch";
import { matchesSearch, noMatchText } from "../tableFilter";
import TitleAction from "../TitleAction";
import {
  addTeamMemberAction, createTeamAction, deleteTeamAction, removeTeamMemberAction, updateTeamAction, type TeamSaveResult,
} from "./actions";

export type TeamView = Team & { members: { memberId: string; avatar: string | null; name: string; you: boolean }[] };
/** A member a manager may add to a team. */
export type Candidate = { memberId: string; name: string; label: string };

/** Example teams (from the first Teams page, #72), offered as ideas while there are none. */
const EXAMPLE_TEAMS = ["UX Design", "Community", "App Pipeline", "Blockchain", "Privacy", "Security", "Infrastructure"];

const UNREACHABLE = "Could not reach WaveCenter, so nothing was saved. Check your connection and try again.";

/** Run a server action, turning a lost connection into a plain failure. */
async function attempt(action: () => Promise<TeamSaveResult>): Promise<TeamSaveResult> {
  try {
    return await action();
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

type TeamSortKey = "name" | "slug" | "description" | "members";

const teamValue = (t: TeamView, key: TeamSortKey): string | number => {
  switch (key) {
    case "name": return t.name;
    case "slug": return t.slug;
    case "description": return t.description ?? "";
    case "members": return t.members.length;
  }
};

const symbolOf = (avatar: string | null) => AVATARS.find((a) => a.id === avatar)?.symbol ?? "👤";

export default function TeamManager({
  teams,
  manage,
  candidates,
  candidatesError,
}: {
  teams: TeamView[];
  manage: boolean;
  candidates: Candidate[] | null;
  candidatesError: string | null;
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const messages = useMessages();
  const columns = 4 + (manage ? 1 : 0);
  const [sort, setSort] = useState<ColumnSort<TeamSortKey>>(null);
  const [query, setQuery] = useState("");
  // The team open for editing stays whatever the search says, so what was typed in it is never thrown away.
  const matching = teams.filter((t) => t.id === editing || matchesSearch(query, t.name, t.slug, t.description, t.members.length));
  const shown = sortRows(matching, sort, teamValue);
  const heading = (key: TeamSortKey, label: string, className?: string, firstAscending = true) => (
    <SortHeading label={label} columnKey={key} sort={sort} className={className}
      onSort={(k) => setSort(nextColumnSort(sort, k as TeamSortKey, firstAscending))} />
  );

  return (
    <div className="panel">
      <h2>Teams</h2>
      <p className="note">Teams are groups of members who focus on specific parts of the WaveCenter project.</p>
      {manage && !creating && (
        <TitleAction>
          <button className="btn btn-primary" type="button" onClick={() => setCreating(true)}>Create Team</button>
        </TitleAction>
      )}
      {manage && creating && (
        <TeamForm
          heading="Create a Team"
          initial={{ name: "", slug: "", description: "" }}
          submitLabel="Save Team"
          save={(input) => createTeamAction(input)}
          scope="team:new"
          onDone={(saved) => { setCreating(false); if (saved) setQuery(""); if (saved) messages.success("team:new", `Team “${saved}” saved.`); }}
        />
      )}

      {teams.length === 0 ? (
        <p className="note" role="status">
          No teams yet.{" "}
          {manage ? "Click Create Team to make the first one." : "An admin or an editor can make the first one."}{" "}
          Some example teams: {EXAMPLE_TEAMS.join(", ")}.
        </p>
      ) : (
        <>
        <TableSearch label="Search" noun="team" query={query} onQuery={setQuery} onClear={() => setQuery("")}
          filtered={query.trim() !== ""} shown={matching.length} total={teams.length} />
        <div className="table-wrap">
        <table className="game members teams">
          <thead>
            <tr>
              {heading("name", "Team")}
              {heading("slug", "Slug")}
              {heading("description", "Description")}
              {heading("members", "Members", "num", false)}
              {manage && <th scope="col" className="actions">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={columns} className="note no-match"><div className="no-match-text">{noMatchText("team", [`the words “${query.trim()}”`])}</div></td></tr>
            )}
            {shown.map((t) => (
              <Fragment key={t.id}>
                {editing === t.id ? (
                  <tr>
                    <td colSpan={columns}>
                      <TeamForm
                        heading={`Edit ${t.name}`}
                        initial={{ name: t.name, slug: t.slug, description: t.description ?? "" }}
                        submitLabel="Save Changes"
                        save={(input) => updateTeamAction(t.id, input)}
                        scope={`team:${t.id}`}
                        onDone={(saved) => { setEditing(null); if (saved) messages.success(`team:${t.id}`, `Team “${saved}”: changes saved.`); }}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr data-message-scope={`team:${t.id}`}>
                    <td>
                      <Link href={`/teams/${t.id}`}>{t.name}</Link>
                    </td>
                    <td><code>{t.slug}</code></td>
                    <td className="note">{t.description ?? "—"}</td>
                    <td className="num">
                      <button
                        type="button"
                        className="link member-count"
                        aria-expanded={open === t.id}
                        aria-label={`${open === t.id ? "Hide" : "Show"} the ${t.members.length} ${t.members.length === 1 ? "member" : "members"} of ${t.name}`}
                        onClick={() => setOpen(open === t.id ? null : t.id)}
                      >
                        {t.members.length}
                      </button>
                    </td>
                    {manage && (
                      <td>
                        <RowActions
                          team={t}
                          onEdit={() => setEditing(t.id)}
                          onDeleted={() => messages.success(`team:${t.id}`, `Team “${t.name}” deleted.`)}
                        />
                      </td>
                    )}
                  </tr>
                )}
                {open === t.id && editing !== t.id && (
                  <tr>
                    <td colSpan={columns}>
                      <TeamMembers team={t} manage={manage} candidates={candidates} candidatesError={candidatesError} />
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

/** The fields of a team. A refused save keeps what was typed and says why. */
function TeamForm({
  heading,
  initial,
  submitLabel,
  save,
  scope,
  onDone,
}: {
  heading: string;
  initial: { name: string; slug: string; description: string };
  submitLabel: string;
  save: (input: TeamInput) => Promise<TeamSaveResult>;
  /** What the strip files this form's messages under. */
  scope: string;
  /** `saved` is the team's name as saved, or false when cancelled. */
  onDone: (saved: string | false) => void;
}) {
  const messages = useMessages();
  const [fields, setFields] = useState(initial);
  const [pending, startTransition] = useTransition();
  const id = useId();

  function submit(e: FormEvent) {
    e.preventDefault();
    messages.retry(scope);
    // Started outside the transition: React holds a transition's updates back until it ends.
    const saving = messages.track(scope, "Saving…", () => attempt(() => save({ name: fields.name, slug: fields.slug, description: fields.description })));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) onDone(fields.name.trim());
      else messages.error(scope, `Team “${fields.name.trim() || "untitled"}” was not saved. ${result.error}`);
    });
  }

  return (
    <form className="stack team-form" onSubmit={submit} aria-label={heading}>
      <h3>{heading}</h3>
      <label htmlFor={`${id}-name`}>Name</label>
      <input id={`${id}-name`} required maxLength={TEAM_NAME_MAX} value={fields.name}
        onChange={(e) => setFields({ ...fields, name: e.target.value })} />
      <label htmlFor={`${id}-slug`}>Slug</label>
      <input id={`${id}-slug`} maxLength={TEAM_SLUG_MAX} value={fields.slug} placeholder="made from the name if left blank"
        onChange={(e) => setFields({ ...fields, slug: e.target.value })} />
      <span className="note">Lowercase letters, digits and hyphens, for example <code>design-team</code>.</span>
      <label htmlFor={`${id}-description`}>Description</label>
      <textarea id={`${id}-description`} maxLength={TEAM_DESCRIPTION_MAX} rows={3} value={fields.description}
        onChange={(e) => setFields({ ...fields, description: e.target.value })} />
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
      <div className="line">
        <button className="btn btn-save" type="submit" disabled={pending}>{pending ? "Saving…" : submitLabel}</button>{" "}
        <button type="button" className="btn" disabled={pending} onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** Edit and Delete for one team. Delete asks once more before it goes. */
function RowActions({ team, onEdit, onDeleted }: { team: TeamView; onEdit: () => void; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);

  // A refusal stays in the question, which says why; the team is still there.
  async function remove(): Promise<string | null> {
    const result = await attempt(() => deleteTeamAction(team.id));
    if (!result.ok) return `Not deleted. ${result.error}`;
    onDeleted();
    return null;
  }

  return (
    <>
      <button type="button" className="icon-button" aria-label={`Edit ${team.name}`} title="Edit" onClick={onEdit}><Icon name="edit" /></button>
      <button type="button" className="icon-button danger" aria-label={`Delete ${team.name}`} title="Delete" onClick={() => setConfirming(true)}><Icon name="delete" /></button>
      {confirming && (
        <ConfirmDialog title="Delete Team" onConfirm={remove} onClose={() => setConfirming(false)}>
          <p>Delete the team &ldquo;{team.name}&rdquo;? Its members keep their accounts. Its meetings, with their invitations, and all its discussion threads and posts are deleted with it. It cannot be brought back.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** A team's members, each as their profile allows; a manager adds and removes them. */
function TeamMembers({
  team,
  manage,
  candidates,
  candidatesError,
}: {
  team: TeamView;
  manage: boolean;
  candidates: Candidate[] | null;
  candidatesError: string | null;
}) {
  const [picked, setPicked] = useState("");
  const messages = useMessages();
  const scope = `team-members:${team.id}`;
  const [pending, startTransition] = useTransition();
  const [removing, setRemoving] = useState<{ memberId: string; name: string; you: boolean } | null>(null);
  const onTeam = new Set(team.members.map((m) => m.memberId));
  const addable = (candidates ?? []).filter((c) => !onTeam.has(c.memberId));

  function change(action: () => Promise<TeamSaveResult>, done: string, failed: string) {
    messages.retry(scope);
    const saving = messages.track(scope, "Saving…", () => attempt(action));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        setPicked("");
        messages.success(scope, done);
      } else messages.error(scope, `${failed} ${result.error}`);
    });
  }

  return (
    <div className="team-members" data-message-scope={scope}>
      {removing && (
        <ConfirmDialog
          title="Remove Member"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            // Wait for the answer: a refusal stays in the question and says why; the member stays on the team.
            const result = await attempt(() => removeTeamMemberAction(team.id, removing.memberId));
            if (!result.ok) return `Not removed. ${result.error}`;
            messages.success(scope, `${removing.you ? "You were" : `${removing.name} was`} removed from “${team.name}”.`);
            return null;
          }}
        >
          <p>Remove {removing.you ? "yourself" : removing.name} from the team &ldquo;{team.name}&rdquo;? {removing.you ? "You keep" : "They keep"} {removing.you ? "your" : "their"} account and can be added again.</p>
        </ConfirmDialog>
      )}
      <h3>Members of {team.name}</h3>
      <p className="note">Members show only what their profile lets others see: their avatar, and their name if their profile is public.</p>
      {team.members.length === 0 ? (
        <p className="note" role="status">
          Nobody is on this team yet.{manage ? " Add a member below." : ""}
        </p>
      ) : (
        <ul className="team-member-list">
          {team.members.map((m) => (
            <li key={m.memberId}>
              <span aria-hidden="true">{symbolOf(m.avatar)}</span> {m.name}
              {m.you && <span className="note"> (you)</span>}
              {manage && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={pending}
                    aria-label={`Remove ${m.you ? "you" : m.name} from ${team.name}`}
                    onClick={() => setRemoving(m)}
                  >
                    Remove
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {manage &&
        (candidatesError !== null ? (
          <p className="error" role="alert">The member list could not be loaded, so no one can be added right now: {candidatesError}</p>
        ) : addable.length === 0 ? (
          <p className="note">Every member is already on this team.</p>
        ) : (
          <form
            className="filters"
            aria-label={`Add a member to ${team.name}`}
            onSubmit={(e) => {
              e.preventDefault();
              const who = addable.find((c) => c.memberId === picked)?.name ?? "The member";
              change(() => addTeamMemberAction(team.id, picked), `${who} was added to “${team.name}”.`, `${who} was not added to “${team.name}”.`);
            }}
          >
            <Field label="Member">
              <select value={picked} onChange={(e) => setPicked(e.target.value)} disabled={pending}>
                <option value="">Pick a member…</option>
                {addable.map((c) => (
                  <option key={c.memberId} value={c.memberId}>{c.label}</option>
                ))}
              </select>
            </Field>
            <button className="btn" type="submit" disabled={pending || !picked}>{pending ? "Saving…" : "Add to Team"}</button>
          </form>
        ))}
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </div>
  );
}
