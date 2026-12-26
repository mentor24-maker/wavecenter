import { possibleParents } from "../../../../../core/projects.ts";
import { loadProject, ProjectShell } from "../../loadProject";
import ProjectEditForm from "./ProjectEditForm";
import ProjectTagsEditor from "./ProjectTagsEditor";
import TitleRow from "../../../../TitleRow";

/**
 * Editing one project (WC-183): Name, slug, description, details (the
 * comment box's rich text editor) and Parent. Only its adder or an admin may;
 * anyone else is told so here, and the database refuses them anyway. The
 * Parent dropdown leaves out the project itself and every project under it, so
 * it never offers a loop. Below the form, its Tags (WC-249): the tags it
 * carries, each removable, and a dropdown to add an existing one; each change
 * saves straight away.
 */
export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadProject(id);
  if (!load.ok) {
    return (
      <ProjectShell header={load.header}>
        <TitleRow title="Edit Project" trail={[{ label: "Projects", href: "/projects" }]} />
        <p className="error" role="alert">{load.problem}</p>
      </ProjectShell>
    );
  }
  const { project, projects, tags, mayChange } = load;
  if (!mayChange) {
    return (
      <ProjectShell header={load.header}>
        <TitleRow title="Edit" trail={[{ label: "Projects", href: "/projects" }, { label: project.name, href: `/projects/items/${project.id}` }, { label: "Edit" }]} />
        <p className="error" role="alert">Only the member who added this project, or an admin, can change it.</p>
      </ProjectShell>
    );
  }
  const parents = possibleParents(projects, project.id).map((t) => ({ id: t.id, name: t.name }));
  return (
    <ProjectShell header={load.header}>
      <TitleRow title="Edit" trail={[{ label: "Projects", href: "/projects" }, { label: project.name, href: `/projects/items/${project.id}` }, { label: "Edit" }]} />
      <ProjectEditForm
        id={project.id}
        initial={{ name: project.name, slug: project.slug, description: project.description, details: project.details, parentId: project.parentId ?? "" }}
        parents={parents}
      />
      {tags.ok ? (
        <ProjectTagsEditor projectId={project.id} projectName={project.name} carried={tags.carried} all={tags.all} />
      ) : (
        <section className="project-tags-editor" aria-label="Tags">
          <h2>Tags</h2>
          <p className="error" role="alert">{tags.problem}</p>
        </section>
      )}
    </ProjectShell>
  );
}
