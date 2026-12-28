import { redirect } from "next/navigation";
import {
  STARTING_ROLE_PERMISSIONS, mayDo, mayOpenAdmin, maySeeMemberEmails, memberActions, ROLES, signInMethodLabel,
} from "../../core/members.ts";
import { messageEnvelopeNote } from "../../core/messages.ts";
import { brevoMailer } from "../lib/mailer";
import { serviceAddressBook } from "../lib/messageAddressBook";
import { headerPoints } from "../lib/engagementStore";
import { headerName } from "../lib/memberProfileStore";
import {
  listMemberEmails, listMembers, myRole, readRolesAndPermissions, type MemberEmail, type MemberRow, type RolesAndPermissions,
} from "../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../lib/supabase";
import { MessageProvider } from "../MessageStrip";
import SiteHeader from "../SiteHeader";
import MemberTable from "./MemberTable";
import TitleRow from "../TitleRow";

/** Join dates are shown in Mountain time, Dane's own. */
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", month: "short", day: "numeric", year: "numeric" });

type Read<T> = { value: T; error: null } | { value: null; error: string };

async function read<T>(load: () => Promise<T>): Promise<Read<T>> {
  try {
    return { value: await load(), error: null };
  } catch (err) {
    return { value: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Members: every member with their role, a filter row and sortable headings,
 * and below it which role may do what (core/members.ts). Any role with
 * "View members" sees the table; the buttons in its Actions column are the
 * ones the viewer's role may use (memberActions), which today means an admin
 * changing roles and every member messaging and chatting with members. An
 * admin alone also sees each member's email address and how they sign in
 * (maySeeMemberEmails); nobody else's page is sent them, and the database
 * refuses them to anyone else too. Each member is shown only as their profile allows other
 * members to see them: their avatar, and their name if their profile is
 * public. A role that may not view members gets a plain message instead of an
 * empty table. Signed-out visitors are sent to sign in.
 */
export default async function Members() {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };

  if (!supabase || !user) {
    if (supabase && !checkFailed) redirect("/sign-in");
    return (
      <>
        <SiteHeader />
        <main>
          <TitleRow title="Members" />
          <p className="error" role="alert">
            {!supabase ? "This copy of WaveCenter has no database settings, so there are no members to show." : SIGN_IN_CHECK_FAILED}
          </p>
        </main>
      </>
    );
  }

  const [role, lists, name, points] = await Promise.all([
    read(() => myRole(supabase, user.id)),
    read(() => readRolesAndPermissions(supabase)),
    headerName(supabase, user),
    headerPoints(supabase, user.id),
  ]);
  // The database's grants when they could be read; the starting ones
  // otherwise, which the database's own check repeats, so nobody sees more.
  const grants = lists.value?.grants ?? STARTING_ROLE_PERMISSIONS;
  const mayView = role.error === null && mayDo(role.value, "member.read", grants);

  if (!mayView) {
    return (
      <>
        <SiteHeader name={name} isAdmin={role.error === null && mayOpenAdmin(role.value)} points={points} />
        <main>
          <TitleRow title="Members" />
          {role.error !== null ? (
            <p className="error" role="alert">Your role could not be loaded: {role.error}. Try reloading the page.</p>
          ) : (
            <p className="note" role="status">
              Your role, <b>{ROLES.find((r) => r.key === role.value)?.name ?? role.value}</b>, may not see the list of members.
            </p>
          )}
        </main>
      </>
    );
  }

  // No buttons unless the grants were read: a button must never show to a role that may not use it.
  const actions = lists.value ? memberActions(role.value, lists.value.grants) : [];
  // Emails are read only for an admin: another role's page never asks, so never holds one.
  const showEmails = maySeeMemberEmails(role.value);
  const [members, emails] = await Promise.all([
    read(() => listMembers(supabase)),
    showEmails ? read(() => listMemberEmails(supabase)) : Promise.resolve(null),
  ]);

  return (
    <>
      <SiteHeader name={name} isAdmin={role.error === null && mayOpenAdmin(role.value)} points={points} />
      <MessageProvider>
      <main>
        <TitleRow
          title="Members"
          description={actions.includes("change-role") ? "Everyone in WaveCenter and their role. A role change saves when you pick it." : "Everyone in WaveCenter and their role. Only an admin can change a role."}
        />

        <div className="panel">
          <h2>Members</h2>
          {actions.includes("message") && (
            <p className="note">{messageEnvelopeNote(brevoMailer() !== null && serviceAddressBook() !== null)}</p>
          )}
          <MemberList members={members} emails={emails} me={user.id} actions={actions} />

          <h2>Roles and Permissions</h2>
          <p className="note">
            Task permissions decide what each role may do on tasks: Read task to see them, Create task to add one, Edit
            task and Delete task for your own, and Edit anyone&apos;s task and Delete anyone&apos;s task for every
            member&apos;s. Only a task&apos;s owner changes its points.
          </p>
          <PermissionTable lists={lists} />
        </div>
      </main>
      </MessageProvider>
    </>
  );
}

function MemberList({
  members, emails, me, actions,
}: {
  members: Read<MemberRow[]>;
  /** Null when the viewer may not see emails; an error when an admin's could not be read. */
  emails: Read<Map<string, MemberEmail>> | null;
  me: string;
  actions: ReturnType<typeof memberActions>;
}) {
  if (members.error !== null) {
    return <p className="error" role="alert">The members could not be loaded: {members.error}. Try reloading the page.</p>;
  }
  if (!members.value.length) {
    return (
      <p className="error" role="alert">
        No members came back, not even you. The members list could not be read; try reloading the page.
      </p>
    );
  }
  const byId = emails?.value ?? null;
  const rows = members.value.map((m) => {
    const row = { ...m, joinedLabel: DAY.format(new Date(m.joinedAt)) };
    if (!byId) return row;
    const found = byId.get(m.memberId);
    return { ...row, email: found?.email ?? null, signIn: found ? signInMethodLabel(found.providers) : null };
  });
  return (
    <>
      <p className="note">
        Members show only what their profile lets others see: their avatar, and their name if their profile is public.
        {emails !== null && " As an admin you also see each member’s email address and how they sign in; no other role is shown them."}
      </p>
      {emails?.error != null && (
        <p className="error" role="alert">
          The members’ email addresses could not be loaded: {emails.error}. The table below shows everything else; try reloading the page.
        </p>
      )}
      <MemberTable members={rows} me={me} actions={actions} showEmails={byId !== null} />
    </>
  );
}

function PermissionTable({ lists }: { lists: Read<RolesAndPermissions> }) {
  if (lists.error !== null) {
    return <p className="error" role="alert">The roles and permissions could not be loaded: {lists.error}. Try reloading the page.</p>;
  }
  const { roles, permissions, grants } = lists.value;
  if (!roles.length || !permissions.length) {
    return (
      <p className="error" role="alert">
        No roles or permissions are set up in the database yet. The roles migration has not been applied.
      </p>
    );
  }
  return (
    <div className="table-wrap">
    <table className="game members grants">
      <thead>
        <tr>
          <th scope="col">Role</th>
          {permissions.map((p) => (
            <th key={p.key} scope="col" className="num">{p.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {roles.map((r) => (
          <tr key={r.key}>
            <td>
              <b>{r.name}</b>
              <span className="note block">{r.description}</span>
            </td>
            {permissions.map((p) => {
              const has = grants[r.key]?.includes(p.key) ?? false;
              return (
                <td key={p.key} className="num">
                  <span aria-hidden="true">{has ? "✓" : "—"}</span>
                  <span className="sr-only">{has ? "Yes" : "No"}</span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}
