import Link from "next/link";
import { Fragment } from "react";
import RichText from "../../../tasks/RichText";
import { DATE } from "../../projectClient";
import { loadTag, relatedOf, TagShell } from "../loadTag";
import TitleRow from "../../../TitleRow";

/**
 * One Projects tag on its own page (WC-186): its name, slug, related tags,
 * description and details (rich text, drawn safely by RichText), who added it
 * and when, and when it last changed, and the projects that carry it (WC-249),
 * each a link to the project. Its adder or an admin sees an Edit
 * link. Anything missing says so rather than leaving a blank (rule 7).
 */
export default async function TagPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadTag(id);
  if (!load.ok) {
    return (
      <TagShell header={load.header}>
        <TitleRow title="Tag" trail={[{ label: "Projects", href: "/projects" }]} />
        <p className="error" role="alert">{load.problem}</p>
      </TagShell>
    );
  }

  const { tag, tags, projects, mayChange, namer } = load;
  const related = relatedOf(tag, tags);
  const changed = tag.updatedAt && tag.updatedAt !== tag.createdAt;

  return (
    <TagShell header={load.header}>
      <TitleRow title={tag.name} trail={[{ label: "Projects", href: "/projects" }]}>
        {mayChange ? <Link className="button" href={`/projects/tags/${tag.id}/edit`}>Edit Tag</Link> : null}
      </TitleRow>
      <dl className="project-facts">
        <dt>Slug</dt>
        <dd><code>{tag.slug}</code></dd>
        <dt>Related tags</dt>
        <dd>
          {related.length ? (
            related.map((r, i) => (
              <Fragment key={r.id}>
                {i > 0 && ", "}
                <Link href={`/projects/tags/${r.id}`}>{r.name}</Link>
              </Fragment>
            ))
          ) : (
            <span className="note">None yet.</span>
          )}
        </dd>
        <dt>Description</dt>
        <dd>{tag.description || <span className="note">No description yet.</span>}</dd>
        <dt>Added</dt>
        <dd>
          by {namer(tag.createdBy)} on <time dateTime={tag.createdAt}>{DATE.format(new Date(tag.createdAt))}</time>
          {changed && (
            <span className="note"> · last changed <time dateTime={tag.updatedAt}>{DATE.format(new Date(tag.updatedAt))}</time></span>
          )}
        </dd>
      </dl>
      <h2>Projects with This Tag</h2>
      {!projects.ok ? (
        <p className="error" role="alert">{projects.problem}</p>
      ) : projects.projects.length ? (
        <ul className="project-subprojects">
          {projects.projects.map((t) => (
            <li key={t.id}><Link href={`/projects/items/${t.id}`}>{t.name}</Link></li>
          ))}
        </ul>
      ) : (
        <p className="note">No projects carry this tag yet.</p>
      )}
      <h2>Details</h2>
      {tag.details.trim() ? (
        <RichText body={tag.details} className="project-details" />
      ) : (
        <p className="note">No details yet.{mayChange ? " Choose Edit Tag to add some." : ""}</p>
      )}
      {!mayChange ? (
        <p className="note">Only the member who added this tag, or an admin, can change it.</p>
      ) : null}
    </TagShell>
  );
}
