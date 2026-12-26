import Link from "next/link";
import { Fragment } from "react";
import { mayChangeProject, possibleParents, possibleSubProjects, subProjectsOf } from "../../../../core/projects.ts";
import { PRIORITY_LABEL } from "../../../tasks/listView";
import RichText from "../../../tasks/RichText";
import { DATE } from "../../projectClient";
import { loadProject, ProjectShell } from "../loadProject";
import { discussionBoardHref, developmentTasks, discussionPodLine, PROJECT_PODS, reportingPodLine } from "../../projectPods";
import { readProjectReport } from "../../../lib/projectThreadStore";
import { supabaseForRequest } from "../../../lib/supabase";
import ProjectFamily from "./ProjectFamily";
import type { TaskStatus } from "../../../../core/tasks.ts";
import TitleRow from "../../../TitleRow";

const STATUS_LABEL: Record<TaskStatus, string> = { proposed: "Proposed", todo: "To do", doing: "Doing", done: "Done" };

/**
 * One project on its own page (WC-183): its name, slug, parent,
 * description, tags (WC-249, each a link to its tag's page), details (rich
 * text, drawn safely by RichText), who added it
 * and when, and when it last changed. Its adder or an admin sees an Edit
 * link. Its sub-projects are listed, and a "Parent project" and an "Adopt a
 * sub-project" dropdown set where it sits among the others (WC-185). Below
 * them, six dashboard pods in Dane's order (WC-205). The Discussion pod opens
 * the project's discussion board and says how many threads it has (WC-317);
 * the Reporting pod counts its threads, replies and posting members (WC-334);
 * the Development pod lists the project's tasks (WC-332) and the Proposals pod
 * its proposals (WC-333); the others say why they are empty. Anything missing
 * says so rather than leaving a blank (rule 7).
 */
export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadProject(id);
  if (!load.ok) {
    return (
      <ProjectShell header={load.header}>
        <TitleRow title={load.notFound ? "No Such Project" : "Project"} trail={[{ label: "Projects", href: "/projects" }]} />
        <p className="error" role="alert">{load.problem}</p>
      </ProjectShell>
    );
  }

  const { project, projects, tags, threads, tasks, proposals, mayChange, namer, actor } = load;
  // loadProject succeeded, so there is a database client.
  const report = await readProjectReport((await supabaseForRequest())!, project.id).then(
    (counts) => ({ ok: true as const, counts }),
    (err: unknown) => ({
      ok: false as const,
      problem: `This project's numbers could not be loaded: ${err instanceof Error ? err.message : String(err)}.`,
    }),
  );
  const subProjects = subProjectsOf(projects, project.id);
  const choice = (t: { id: string; name: string }) => ({ id: t.id, name: t.name });
  const parents = possibleParents(projects, project.id).map(choice);
  // Adopting moves the other project, so it is offered only where this member may move it.
  const adoptable = possibleSubProjects(projects, project.id).filter((t) => mayChangeProject(t, actor)).map(choice);
  const parent = project.parentId ? projects.find((t) => t.id === project.parentId) : undefined;
  const changed = project.updatedAt && project.updatedAt !== project.createdAt;

  return (
    <ProjectShell header={load.header}>
      <TitleRow title={project.name} trail={[{ label: "Projects", href: "/projects" }]}>
        {mayChange ? <Link className="button" href={`/projects/items/${project.id}/edit`}>Edit Project</Link> : null}
      </TitleRow>
      <dl className="project-facts">
        <dt>Slug</dt>
        <dd><code>{project.slug}</code></dd>
        <dt>Parent</dt>
        <dd>{parent ? <Link href={`/projects/items/${parent.id}`}>{parent.name}</Link> : <span className="note">None: this is a top-level project.</span>}</dd>
        <dt>Description</dt>
        <dd>{project.description || <span className="note">No description yet.</span>}</dd>
        <dt>Tags</dt>
        <dd className="project-tags">
          {!tags.ok ? (
            <span className="error" role="alert">{tags.problem}</span>
          ) : tags.carried.length ? (
            tags.carried.map((t, i) => (
              <Fragment key={t.id}>
                {i > 0 && ", "}
                <Link href={`/projects/tags/${t.id}`}>{t.name}</Link>
              </Fragment>
            ))
          ) : (
            <span className="note">No tags yet.{mayChange ? " Choose Edit Project to add some." : ""}</span>
          )}
        </dd>
        <dt>Added</dt>
        <dd>
          by {namer(project.createdBy)} on <time dateTime={project.createdAt}>{DATE.format(new Date(project.createdAt))}</time>
          {changed && (
            <span className="note"> · last changed <time dateTime={project.updatedAt}>{DATE.format(new Date(project.updatedAt))}</time></span>
          )}
        </dd>
      </dl>
      <h2>Sub-projects</h2>
      {subProjects.length ? (
        <ul className="project-subprojects">
          {subProjects.map((t) => (
            <li key={t.id}><Link href={`/projects/items/${t.id}`}>{t.name}</Link></li>
          ))}
        </ul>
      ) : (
        <p className="note">No sub-projects yet.</p>
      )}
      <h2>Place Among the Projects</h2>
      <ProjectFamily projectId={project.id} projectName={project.name} parentId={project.parentId ?? ""} mayMoveThis={mayChange} parents={parents} adoptable={adoptable} />
      <h2>Details</h2>
      {project.details.trim() ? (
        <RichText body={project.details} className="project-details" />
      ) : (
        <p className="note">No details yet.{mayChange ? " Choose Edit Project to add some." : ""}</p>
      )}
      {!mayChange ? (
        <p className="note">Only the member who added this project, or an admin, can change it.</p>
      ) : null}
      <section className="pods project-pods" aria-label="About this project">
        {PROJECT_PODS.map((pod) =>
          pod.key === "discussion" ? (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod pod-link" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>
                <Link href={discussionBoardHref(project.id)}>{pod.title} →</Link>
              </h2>
              <p className="note">{pod.purpose}</p>
              {threads.ok ? (
                <p>
                  {discussionPodLine(threads.count)}{" "}
                  <Link href={discussionBoardHref(project.id)}>{threads.count === 0 ? "Start one" : "Open the board"}</Link>
                </p>
              ) : (
                <p className="error" role="alert">
                  {threads.problem} <Link href={discussionBoardHref(project.id)}>Open the board</Link>
                </p>
              )}
            </section>
          ) : pod.key === "development" ? (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>{pod.title}</h2>
              <p className="note">{pod.purpose}</p>
              {!tasks.ok ? (
                <p className="error" role="alert">{tasks.problem}</p>
              ) : !tasks.tasks.length ? (
                <p>{pod.emptyBecause}</p>
              ) : (
                <ul className="task-links">
                  {developmentTasks(tasks.tasks).map((t) => (
                    <li key={t.id}>
                      <Link href={`/tasks/${t.id}`}>{t.title}</Link>{" "}
                      <span className="note">· {STATUS_LABEL[t.status]} · {PRIORITY_LABEL[t.priority]} priority</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : pod.key === "proposals" ? (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>{pod.title}</h2>
              <p className="note">{pod.purpose}</p>
              {!proposals.ok ? (
                <p className="error" role="alert">{proposals.problem}</p>
              ) : proposals.list.length ? (
                <ul>
                  {proposals.list.map((p) => (
                    <li key={p.id}><Link href="/proposals">{p.title}</Link></li>
                  ))}
                </ul>
              ) : (
                <p>{pod.emptyBecause}</p>
              )}
            </section>
          ) : (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>{pod.title}</h2>
              <p className="note">{pod.purpose}</p>
              {pod.key !== "reporting" ? (
                <p>{pod.emptyBecause}</p>
              ) : report.ok ? (
                <p>{reportingPodLine(report.counts)}</p>
              ) : (
                <p className="error" role="alert">{report.problem}</p>
              )}
            </section>
          ),
        )}
      </section>
    </ProjectShell>
  );
}
