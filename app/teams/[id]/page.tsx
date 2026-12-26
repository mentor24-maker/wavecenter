import Link from "next/link";
import { AVATARS } from "../../../core/profiles.ts";
import { DATE } from "../../projects/projectClient";
import { discussionPodLine, TEAM_PODS, teamDiscussionBoardHref } from "../../projects/projectPods";
import { loadTeam, TeamProblem, TeamShell } from "../loadTeam";
import TitleRow from "../../TitleRow";

const symbolOf = (avatar: string | null) => AVATARS.find((a) => a.id === avatar)?.symbol ?? "👤";

/**
 * One team on its own page (WC-327, Dane: "allow users to click on any given
 * Team to go to a team details page similar to the Projects"): its name,
 * slug, description, members (each shown only as their profile lets other
 * members see them), and who made it and when. A member with "Manage teams"
 * gets a link to edit it in the Team Manager. Below, the same six dashboard
 * pods a project page has, in the same order: the Discussion pod opens the
 * team's board and says how many threads it has; the other five say why they
 * are empty. Anything missing says so rather than leaving a blank (rule 7).
 */
export default async function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadTeam(id, "Team");
  if (!load.ok) return <TeamProblem load={load} />;

  const { team, members, threads, mayManage, namer } = load;
  const board = teamDiscussionBoardHref(team.id);

  return (
    <TeamShell header={load.header}>
      <TitleRow title={team.name} trail={[{ label: "Teams", href: "/teams" }]} />
      <dl className="project-facts">
        <dt>Slug</dt>
        <dd><code>{team.slug}</code></dd>
        <dt>Description</dt>
        <dd>{team.description || <span className="note">No description yet.</span>}</dd>
        <dt>Added</dt>
        <dd>
          by {namer(team.createdBy)} on <time dateTime={team.createdAt}>{DATE.format(new Date(team.createdAt))}</time>
        </dd>
      </dl>
      <h2>Members</h2>
      {"problem" in members ? (
        <p className="error" role="alert">{members.problem}</p>
      ) : members.length === 0 ? (
        <p className="note" role="status">Nobody is on this team yet.{mayManage ? " Add a member in the Team Manager." : ""}</p>
      ) : (
        <>
          <p className="note">Members show only what their profile lets others see: their avatar, and their name if their profile is public.</p>
          <ul className="team-member-list">
            {members.map((m) => (
              <li key={m.memberId}>
                <span aria-hidden="true">{symbolOf(m.avatar)}</span> {m.name}
                {m.you && <span className="note"> (you)</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {mayManage ? (
        <p>
          <Link className="button" href="/teams">Edit This Team in the Team Manager</Link>
        </p>
      ) : (
        <p className="note">Only an admin or an editor can change a team.</p>
      )}
      <section className="pods project-pods" aria-label="About this team">
        {TEAM_PODS.map((pod) =>
          pod.key === "discussion" ? (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod pod-link" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>
                <Link href={board}>{pod.title} →</Link>
              </h2>
              <p className="note">{pod.purpose}</p>
              {threads.ok ? (
                <p>
                  {discussionPodLine(threads.count)}{" "}
                  <Link href={board}>{threads.count === 0 ? "Start one" : "Open the board"}</Link>
                </p>
              ) : (
                <p className="error" role="alert">
                  {threads.problem} <Link href={board}>Open the board</Link>
                </p>
              )}
            </section>
          ) : (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>{pod.title}</h2>
              <p className="note">{pod.purpose}</p>
              <p>{pod.emptyBecause}</p>
            </section>
          ),
        )}
      </section>
    </TeamShell>
  );
}
