import { redirect } from "next/navigation";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../lib/supabase";
import { DEFAULT_MEMBER_SETTINGS } from "../../core/agents.ts";
import { headerPoints } from "../lib/engagementStore";
import { headerName } from "../lib/memberProfileStore";
import { headerIsAdmin, myRoleAndPermissions } from "../lib/memberRoleStore";
import { listProjectEntries } from "../lib/projectStore";
import { ROLES } from "../../core/members.ts";
import { loadComments, loadFiles } from "../lib/taskReads";
import { MessageProvider } from "../MessageStrip";
import SiteHeader from "../SiteHeader";
import { viewFrom } from "./evolutionView";
import { listIntro, type ListAccess } from "./listView";
import TaskList, { type ListVote } from "./TaskList";

/**
 * Tasks: the to-do list with every member's tasks, open and done, and every
 * member's votes on them (Dane, 2026-10-27), read through the member's own
 * session. A member sees the add, edit and delete controls their role allows
 * (WC-254: the database and core refuse the rest) and votes on any. A visitor
 * who is not signed in is sent to sign in. Every empty or failed state says
 * why (engineering rule 7).
 *
 * The Evolution scroller that was this page's second view moved to Home
 * (Dane, 2026-11-01); an old `/tasks?view=evolution` link goes to it there.
 */
export default async function Tasks({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (viewFrom((await searchParams).view) === "evolution") redirect("/#evolution");
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };

  // Signed out, with nothing gone wrong: go and sign in. A missing database
  // or a failed sign-in check is said on this page instead, not hidden by a bounce.
  if (supabase && !user && !checkFailed) redirect("/sign-in");
  if (supabase && user) {
    return <YourTasks supabase={supabase} user={user} />;
  }

  return (
    <>
      <SiteHeader />
      <main>
        <h1>Tasks</h1>
        <p className="error" role="alert">
          {!supabase ? "This copy of WaveCenter has no database settings, so there are no tasks to show." : SIGN_IN_CHECK_FAILED}
        </p>
      </main>
    </>
  );
}

type Supabase = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

async function YourTasks({ supabase, user }: { supabase: Supabase; user: { id: string; email?: string | null } }) {
  const userId = user.id;
  const [{ data: tasks, error }, settings, files, comments, votes, name, role, isAdmin, points, projects] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, title, notes, status, points, owner_points, parent_task_id, priority, agent_selected, agent_ticket_url, owner_id, created_at")
      .order("position")
      .order("created_at"),
    supabase.from("member_settings").select("agents_on").eq("owner_id", userId).maybeSingle(),
    loadFiles(supabase),
    loadComments(supabase),
    supabase.from("task_votes").select("task_id, member_id, points, priority"),
    headerName(supabase, user),
    // A failed read is said on the page; until then no Approve, add, edit or delete control shows.
    myRoleAndPermissions(supabase, userId).then(
      (mine) => ({ role: mine.role, permissions: mine.permissions, error: null }),
      (err: unknown) => ({ role: null, permissions: null, error: err instanceof Error ? err.message : String(err) }),
    ),
    headerIsAdmin(supabase, user.id),
    headerPoints(supabase, user.id),
    listProjectEntries(supabase, "project").then(
      (list) => ({ projects: list.map((p) => ({ id: p.id, name: p.name })), error: null }),
      (err: unknown) => ({ projects: [], error: err instanceof Error ? err.message : String(err) }),
    ),
  ]);
  // A member who has never touched the switch has no row yet: that is "off",
  // not an error. A failed read is an error, and the switch says so.
  const agents = settings.error
    ? { on: null, error: settings.error.message }
    : { on: settings.data?.agents_on ?? DEFAULT_MEMBER_SETTINGS.agentsOn, error: null };

  const access: ListAccess = role.role && role.permissions
    ? { roleName: ROLES.find((r) => r.key === role.role)?.name ?? role.role, permissions: role.permissions }
    : null;

  // The list puts the "Launch AI Agents" switch on the heading's line, so it
  // draws the heading itself; without a list, the page does.
  const heading = (
    <div className="tasks-heading">
      <h1>Tasks</h1>
    </div>
  );
  const intro = <p className="note">{listIntro(access)}</p>;

  return (
    <>
      <SiteHeader name={name} isAdmin={isAdmin} points={points} />
      <MessageProvider>
      <main>
        {error ? (
          <>
            {heading}
            {intro}
            <p className="error" role="alert">
              The tasks could not be loaded: {error.message}. Nothing has been lost; try reloading the page.
            </p>
          </>
        ) : (
          <>
          {role.error && (
            <p className="error" role="alert">
              Your role could not be read: {role.error}. The add, edit, delete and Approve controls are hidden until you reload the page.
            </p>
          )}
          <TaskList
            heading={heading}
            intro={intro}
            tasks={(tasks ?? []).map((t) => ({
              id: t.id,
              title: t.title,
              notes: t.notes,
              status: t.status,
              points: t.points ?? 0,
              ownerPoints: t.owner_points ?? null,
              parentTaskId: t.parent_task_id,
              priority: t.priority,
              agentSelected: t.agent_selected,
              agentTicketUrl: t.agent_ticket_url,
              ownerId: t.owner_id,
              createdAt: t.created_at,
            }))}
            agents={agents}
            projects={projects}
            files={files}
            comments={comments}
            votes={
              votes.error
                ? { votes: [], error: votes.error.message }
                : {
                    votes: (votes.data ?? []).map(
                      (v): ListVote => ({ taskId: v.task_id, memberId: v.member_id, points: v.points, priority: v.priority }),
                    ),
                    error: null,
                  }
            }
            userId={userId}
            admin={role.role === "admin"}
            access={access}
          />
          </>
        )}
      </main>
      </MessageProvider>
    </>
  );
}
