import Link from "next/link";
import { replyCountWords } from "../../../../../core/projectThreads.ts";
import { listThreadSummaries } from "../../../../lib/projectThreadStore";
import { supabaseForRequest } from "../../../../lib/supabase";
import { fullDate } from "../../../../tasks/listView";
import { loadProject, ProjectShell } from "../../loadProject";
import { startThread } from "../../../actions";
import StartThread from "./StartThread";
import TitleRow from "../../../../TitleRow";

/**
 * A project's discussion board (WC-317): the project's name (a link back to
 * it), a "Start a thread" box, and the project's threads, newest activity
 * first, each with its title, who started it, its replies and when it last
 * changed. An empty board says why, and a board that could not be read says
 * so rather than looking empty (engineering rule 7).
 */
export default async function DiscussionBoard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadProject(id);
  if (!load.ok) {
    return (
      <ProjectShell header={load.header}>
        <TitleRow title={load.notFound ? "No Such Project" : "Discussion"} trail={[{ label: "Projects", href: "/projects" }]} />
        <p className="error" role="alert">{load.problem}</p>
      </ProjectShell>
    );
  }
  const { project, namer } = load;
  const supabase = await supabaseForRequest();
  const read = supabase
    ? await listThreadSummaries(supabase, project.id).then(
        (threads) => ({ ok: true as const, threads }),
        (err: unknown) => ({ ok: false as const, problem: err instanceof Error ? err.message : String(err) }),
      )
    : { ok: false as const, problem: "This copy of WaveCenter has no database settings." };

  return (
    <ProjectShell header={load.header}>
      <TitleRow title="Discussion" trail={[{ label: "Projects", href: "/projects" }, { label: project.name, href: `/projects/items/${project.id}` }, { label: "Discussion" }]} />
      <StartThread start={startThread.bind(null, project.id)} boardHref={`/projects/items/${project.id}/discussion`} subjectName={project.name} />
      <h2>Threads</h2>
      {!read.ok ? (
        <p className="error" role="alert">The threads could not be loaded: {read.problem}. Nothing has been lost; try reloading the page.</p>
      ) : read.threads.length === 0 ? (
        <p className="note">No threads yet: start the first one with the box above.</p>
      ) : (
        <ol className="project-threads">
          {read.threads.map((t) => (
            <li key={t.id} className="project-thread-row">
              <Link className="project-thread-title" href={`/projects/items/${project.id}/discussion/${t.id}`}>{t.title}</Link>
              <p className="note">
                Started by {namer(t.createdBy)} · {replyCountWords(t.replies)} · last activity{" "}
                <time dateTime={t.lastActivityAt}>{fullDate(t.lastActivityAt)}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </ProjectShell>
  );
}
