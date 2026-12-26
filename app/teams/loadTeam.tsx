/**
 * What a team's own page and its discussion board need (WC-327): the signed-in
 * member, the header, the team asked for, who is on it (each shown only as
 * their profile lets other members see them), how many discussion threads it
 * has, and whether this member may manage teams. Read through the member's own
 * session, so row-level security decides what comes back. A role without
 * "View teams" gets the same plain message as the Team Manager. Every way it
 * can fail comes back as a plain-words reason for the page to show, never an
 * empty screen (rule 7).
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { mayOpenAdmin, ROLES, STARTING_ROLE_PERMISSIONS } from "../../core/members.ts";
import { mayManageTeams, mayViewTeams, type Team } from "../../core/teams.ts";
import { headerPoints, type HeaderPoints } from "../lib/engagementStore";
import { headerName } from "../lib/memberProfileStore";
import { myRole, readRolesAndPermissions } from "../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../lib/supabase";
import { listTeamMembers, supabaseTeamStore } from "../lib/teamStore";
import { countTeamThreads } from "../lib/teamThreadStore";
import { shownName } from "../members/memberView";
import { projectNamer } from "../projects/projectNames";
import { MessageProvider } from "../MessageStrip";
import SiteHeader from "../SiteHeader";
import TitleRow from "../TitleRow";

/** A team id is a UUID; anything else cannot be a team, so it is not asked for. */
const TEAM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Header {
  name?: string | null;
  isAdmin?: boolean;
  points?: HeaderPoints;
}

export interface TeamMemberShown {
  memberId: string;
  avatar: string | null;
  name: string;
  you: boolean;
}

/** How many discussion threads the team has, or why that could not be read (rule 7). */
export type TeamThreadCount = { ok: true; count: number } | { ok: false; problem: string };

export type TeamLoad =
  | { ok: false; header: Header; title: string; problem: string; notFound?: true; blocked?: true }
  | {
      ok: true;
      header: Header;
      team: Team;
      members: TeamMemberShown[] | { problem: string };
      threads: TeamThreadCount;
      mayManage: boolean;
      actor: { memberId: string; isAdmin: boolean };
      namer: (id: string | null) => string;
    };

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function loadTeam(id: string, title: string): Promise<TeamLoad> {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (supabase && !user && !checkFailed) redirect("/sign-in");
  if (!supabase || !user) {
    return {
      ok: false,
      header: {},
      title,
      problem: !supabase ? "This copy of WaveCenter has no database settings, so there is no team to show." : SIGN_IN_CHECK_FAILED,
    };
  }

  const [name, points, role, lists] = await Promise.all([
    headerName(supabase, user),
    headerPoints(supabase, user.id),
    myRole(supabase, user.id).then((value) => ({ value, error: null }), (err: unknown) => ({ value: null, error: reason(err) })),
    readRolesAndPermissions(supabase).then((value) => value, () => null),
  ]);
  const header = { name, points, isAdmin: mayOpenAdmin(role.value) };
  if (role.error !== null) {
    return { ok: false, header, title, problem: `Your role could not be loaded: ${role.error}. Try reloading the page.` };
  }
  // The database's grants when they could be read; the starting ones otherwise, which the database's own rules repeat.
  const grants = lists?.grants ?? STARTING_ROLE_PERMISSIONS;
  if (!mayViewTeams(role.value, grants)) {
    const roleName = ROLES.find((r) => r.key === role.value)?.name ?? role.value;
    return { ok: false, header, title, blocked: true, problem: `Your role, ${roleName}, may not see the teams.` };
  }

  const isTeamId = TEAM_ID.test(id);
  const [team, shown, threads, namer] = await Promise.all([
    isTeamId
      ? supabaseTeamStore(supabase).get(id).then((value) => ({ value, error: null }), (err: unknown) => ({ value: null, error: reason(err) }))
      : Promise.resolve({ value: null, error: null }),
    isTeamId
      ? listTeamMembers(supabase).then(
          (rows): TeamMemberShown[] | { problem: string } =>
            rows.filter((r) => r.teamId === id).map((r) => ({ memberId: r.memberId, avatar: r.avatar, name: shownName(r), you: r.memberId === user.id })),
          (err: unknown) => ({ problem: `This team's members could not be loaded: ${reason(err)}. Nothing has been lost; try reloading the page.` }),
        )
      : Promise.resolve<TeamMemberShown[]>([]),
    isTeamId
      ? countTeamThreads(supabase, id).then(
          (count): TeamThreadCount => ({ ok: true, count }),
          (err: unknown): TeamThreadCount => ({ ok: false, problem: `This team's threads could not be counted: ${reason(err)}.` }),
        )
      : Promise.resolve<TeamThreadCount>({ ok: true, count: 0 }),
    projectNamer(supabase, user.id),
  ]);
  if (team.error !== null) return { ok: false, header, title, problem: `This team could not be loaded: ${team.error}. Nothing has been lost; try reloading the page.` };
  if (!team.value) return { ok: false, header, title: "No Such Team", notFound: true, problem: "This team was not found. It may have been deleted, or the link may be wrong." };
  return {
    ok: true,
    header,
    team: team.value,
    members: shown,
    threads,
    mayManage: lists !== null && mayManageTeams(role.value, lists.grants),
    actor: { memberId: user.id, isAdmin: mayOpenAdmin(role.value) },
    namer,
  };
}

/** The page around a team: the header, a way back to the Teams, and the content. */
export function TeamShell({ header, children }: { header: Header; children: ReactNode }) {
  return (
    <>
      <SiteHeader name={header.name} isAdmin={header.isAdmin} points={header.points} />
      <MessageProvider>
        <main>
          {children}
        </main>
      </MessageProvider>
    </>
  );
}

/** What a page shows when its team did not load: the plain reason, never a blank screen. */
export function TeamProblem({ load }: { load: Extract<TeamLoad, { ok: false }> }) {
  return (
    <TeamShell header={load.header}>
      <TitleRow title={load.title} trail={[{ label: "Teams", href: "/teams" }]} />
      {load.blocked ? <p className="note" role="status">{load.problem}</p> : <p className="error" role="alert">{load.problem}</p>}
    </TeamShell>
  );
}
