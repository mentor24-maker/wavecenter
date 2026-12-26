import Link from "next/link";
import { replyCountWords } from "../../../../core/projectThreads.ts";
import { listTeamThreadSummaries } from "../../../lib/teamThreadStore";
import { supabaseForRequest } from "../../../lib/supabase";
import { startTeamThreadAction } from "../../threadActions";
import StartThread from "../../../projects/items/[id]/discussion/StartThread";
import { fullDate } from "../../../tasks/listView";
import { loadTeam, TeamProblem, TeamShell } from "../../loadTeam";
import TitleRow from "../../../TitleRow";

/**
 * A team's discussion board (WC-327): the team's name (a link back to it), a
 * "Start a thread" box, and the team's threads, newest activity first, each
 * with its title, who started it, its replies and when it last changed. An
 * empty board says why, and a board that could not be read says so rather
 * than looking empty (engineering rule 7).
 */
export default async function TeamDiscussionBoard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadTeam(id, "Discussion");
  if (!load.ok) return <TeamProblem load={load} />;
  const { team, namer } = load;
  const board = `/teams/${team.id}/discussion`;
  const supabase = await supabaseForRequest();
  const read = supabase
    ? await listTeamThreadSummaries(supabase, team.id).then(
        (threads) => ({ ok: true as const, threads }),
        (err: unknown) => ({ ok: false as const, problem: err instanceof Error ? err.message : String(err) }),
      )
    : { ok: false as const, problem: "This copy of WaveCenter has no database settings." };

  return (
    <TeamShell header={load.header}>
      <TitleRow title="Discussion" trail={[{ label: "Teams", href: "/teams" }, { label: team.name, href: `/teams/${team.id}` }, { label: "Discussion" }]} />
      <StartThread start={startTeamThreadAction.bind(null, team.id)} boardHref={board} subjectName={team.name} />
      <h2>Threads</h2>
      {!read.ok ? (
        <p className="error" role="alert">The threads could not be loaded: {read.problem}. Nothing has been lost; try reloading the page.</p>
      ) : read.threads.length === 0 ? (
        <p className="note">No threads yet: start the first one with the box above.</p>
      ) : (
        <ol className="project-threads">
          {read.threads.map((t) => (
            <li key={t.id} className="project-thread-row">
              <Link className="project-thread-title" href={`${board}/${t.id}`}>{t.title}</Link>
              <p className="note">
                Started by {namer(t.createdBy)} · {replyCountWords(t.replies)} · last activity{" "}
                <time dateTime={t.lastActivityAt}>{fullDate(t.lastActivityAt)}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </TeamShell>
  );
}
