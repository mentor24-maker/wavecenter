"use client";

/**
 * The member table: a filter row (name and role), headings that sort when
 * clicked (Member, Joined, Role, and for an admin Email and Sign-in), and an Actions column holding the buttons
 * the viewer's role may use. Which buttons those are is decided in core
 * (memberActions in core/members.ts) and handed in by the page; the database
 * still refuses an action the viewer may not take. Chat shows on every row
 * but your own: nobody chats with themselves. Filtering and sorting work
 * on the members already loaded (memberView.ts).
 */
import SortHeading from "../SortHeading";
import { useState } from "react";
import { ROLES, type MemberActionKey } from "../../core/members.ts";
import { AVATARS } from "../../core/profiles.ts";
import type { MemberRow } from "../lib/memberRoleStore";
import {
  NO_MEMBER_FILTER,
  filterMembers,
  isFiltering,
  nextSort,
  shownName,
  sortMembers,
  type MemberFilter,
  type MemberSort,
  type MemberSortKey,
} from "./memberView";
import ChatButton from "./ChatButton";
import MessageButton from "./MessageButton";
import RolePicker from "./RolePicker";
import { Field } from "../Field";
import PhoneFilters from "../PhoneFilters";

/** `email` and `signIn` are filled in only for an admin (maySeeMemberEmails); nobody else's page is ever sent them. */
export type MemberTableRow = MemberRow & { joinedLabel: string; email?: string | null; signIn?: string | null };

const roleName = (key: string) => ROLES.find((r) => r.key === key)?.name ?? key;

export default function MemberTable({
  members, me, actions, showEmails = false,
}: { members: MemberTableRow[]; me: string; actions: MemberActionKey[]; showEmails?: boolean }) {
  const [sort, setSort] = useState<MemberSort>(null);
  const [filter, setFilter] = useState<MemberFilter>(NO_MEMBER_FILTER);
  const filtering = isFiltering(filter);
  const shown = filterMembers(sortMembers(members, sort), filter);
  const columns = 3 + (showEmails ? 2 : 0) + (actions.length ? 1 : 0);

  /** A heading that sorts the table (the shared one: app/SortHeading.tsx). */
  const sortHeading = (key: MemberSortKey, label: string) => (
    <SortHeading label={label} columnKey={key} sort={sort} onSort={(k) => setSort(nextSort(sort, k as MemberSortKey))} />
  );

  return (
    <>
      <form className="filters" aria-label="Filter members" onSubmit={(e) => e.preventDefault()}>
        <Field label={showEmails ? "Name or Email" : "Name"}>
          <input
            type="search"
            placeholder={showEmails ? "Filter by name or email" : "Filter by name"}
            value={filter.text}
            onChange={(e) => setFilter({ ...filter, text: e.target.value })}
          />
        </Field>
        <PhoneFilters count={filter.role !== "all" ? 1 : 0}>
          <Field label="Role">
            <select
              value={filter.role}
              onChange={(e) => setFilter({ ...filter, role: e.target.value as MemberFilter["role"] })}
            >
              <option value="all">All roles</option>
              {ROLES.map((r) => (
                <option key={r.key} value={r.key}>{r.name}</option>
              ))}
            </select>
          </Field>
        </PhoneFilters>
        {filtering && (
          <button type="button" className="btn btn-sm" onClick={() => setFilter(NO_MEMBER_FILTER)}>Clear Filters</button>
        )}
      </form>
      {filtering && (
        <p className="note" role="status">Showing {shown.length} of {members.length} members.</p>
      )}

      <div className="table-wrap">
      <table className="game members">
        <thead>
          <tr>
            {sortHeading("name", "Member")}
            {showEmails && sortHeading("email", "Email")}
            {showEmails && sortHeading("signIn", "Sign-in")}
            {sortHeading("joined", "Joined")}
            {sortHeading("role", "Role")}
            {actions.length > 0 && <th scope="col" className="actions">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 ? (
            <tr>
              <td className="note no-match" colSpan={columns}>
                <div className="no-match-text">
                <span className="note" role="status">No member matches these filters. </span>
                <button type="button" className="btn btn-sm" onClick={() => setFilter(NO_MEMBER_FILTER)}>Clear the Filters</button>
                </div>
              </td>
            </tr>
          ) : (
            shown.map((m) => {
              const name = shownName(m);
              const symbol = AVATARS.find((a) => a.id === m.avatar)?.symbol ?? "👤";
              const you = m.memberId === me;
              return (
                <tr key={m.memberId}>
                  <td>
                    <span aria-hidden="true">{symbol}</span> {name}
                    {you && <span className="note"> (you)</span>}
                  </td>
                  {showEmails && <td>{m.email || <span className="note">No email on file</span>}</td>}
                  {showEmails && <td>{m.signIn || <span className="note">Unknown</span>}</td>}
                  <td className="note">{m.joinedLabel}</td>
                  <td>{roleName(m.role)}</td>
                  {actions.length > 0 && (
                    <td className="member-actions">
                      {actions.includes("change-role") && (
                        <RolePicker memberId={m.memberId} initial={m.role} who={you ? "you" : name} />
                      )}
                      {actions.includes("message") && <MessageButton memberId={m.memberId} who={you ? "yourself" : name} />}
                      {actions.includes("chat") && !you && <ChatButton memberId={m.memberId} who={name} />}
                    </td>
                  )}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      </div>
    </>
  );
}
