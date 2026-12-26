"use client";

/**
 * The Projects section's first section (WC-178): Projects on the left, Tags on the right,
 * each a fold-out Add box over a table, lined up in columns and rows (Dane,
 * 2026-11-15). On a narrow screen the two stack, Projects first.
 *
 * The Projects table (WC-183) has headings that sort when clicked, a Parent
 * column, a filter bar (text and parent project) and View / Edit / Delete on
 * each row (ProjectsTable.tsx). The Tags table (WC-186) is its twin, with a
 * Related Tags column in place of Parent (TagsTable.tsx).
 *
 * A save shows its error and keeps what was typed (engineering rule 6); an
 * empty table says it is empty and how to fill it (rule 7).
 */
import { useId, useState, useTransition, type FormEvent } from "react";
import { Field } from "../Field";
import type { ProjectKind } from "../../core/projects.ts";
import { addProject } from "./actions";
import { attempt } from "./projectClient";
import TagsTable from "./TagsTable";
import ProjectsTable from "./ProjectsTable";
import type { ViewTag } from "./tagView";
import type { ViewProject } from "./projectView";

const WORDS: Record<ProjectKind, { title: string; one: string; add: string; nameLabel: string }> = {
  project: { title: "Projects", one: "project", add: "Add Project", nameLabel: "New Project's Name" },
  tag: { title: "Tags", one: "tag", add: "Add Tag", nameLabel: "New Tag's Name" },
};

export default function ProjectLists({ projects, tags }: { projects: ViewProject[] | string; tags: ViewTag[] | string }) {
  return (
    <section className="project-lists" aria-label="Projects and tags">
      <Column kind="project" entries={projects} />
      <Column kind="tag" entries={tags} />
    </section>
  );
}

/** One side. `entries` is the list, or the reason it could not be read. */
function Column({ kind, entries }: { kind: ProjectKind; entries: ViewProject[] | ViewTag[] | string }) {
  const words = WORDS[kind];
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const id = useId();

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const typed = name;
    startTransition(async () => {
      const result = await attempt(() => addProject(kind, typed));
      if (result.ok) {
        setName("");
        setNotice(`Added "${typed.trim()}".`);
      } else setError(`Not saved. ${result.error}`);
    });
  }

  return (
    <>
      <h2 className={`projects-${kind}-title`}>{words.title}</h2>
      <details className={`project-add projects-${kind}-add`}>
        <summary>{words.add}</summary>
        <form className="project-add-form" onSubmit={submit} aria-label={words.add} noValidate>
          <Field label={words.nameLabel}>
          <input id={`${id}-name`} className="w-long" type="text" maxLength={80} value={name} placeholder={`New ${words.one}`}
            onChange={(e) => setName(e.target.value)} disabled={pending} />
          </Field>
          <button className="btn" type="submit" disabled={pending}>{pending ? "Adding…" : "Add"}</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="note" role="status">{notice}</p>}
      </details>
      <div className={`projects-${kind}-table`}>
        {typeof entries === "string" ? (
          <p className="error" role="alert">
            The {words.title.toLowerCase()} could not be loaded: {entries}. Nothing has been lost; try reloading the page.
          </p>
        ) : kind === "project" ? (
          <ProjectsTable projects={entries as ViewProject[]} />
        ) : (
          <TagsTable tags={entries as ViewTag[]} />
        )}
      </div>
    </>
  );
}
