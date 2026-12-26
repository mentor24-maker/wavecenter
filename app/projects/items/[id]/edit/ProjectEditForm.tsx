"use client";

/**
 * The edit form for one project: Name, slug, description, details and Parent.
 * Details uses the comment box's rich text editor (bold, italic, lists,
 * links, Preview), which only types the plain marks of core/richText.ts.
 * A blank slug is made from the name when saved. Save goes through core on
 * the server; a refusal shows in plain words and every typed value stays
 * (engineering rule 6). Cancel goes back to the project's page unchanged.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { PROJECT_NAME_MAX, PROJECT_DESCRIPTION_MAX, PROJECT_DETAILS_MAX, PROJECT_SLUG_MAX, projectSlug } from "../../../../../core/projects.ts";
import CommentEditor from "../../../../tasks/CommentEditor";
import { KeptErrors, useMessages, WorkingLine } from "../../../../MessageStrip";
import { editProject, type ProjectForm } from "../../../actions";
import { attempt } from "../../../projectClient";

export default function ProjectEditForm({ id, initial, parents }: { id: string; initial: ProjectForm; parents: { id: string; name: string }[] }) {
  const [form, setForm] = useState<ProjectForm>(initial);
  const messages = useMessages();
  const scope = "edit-project";
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const f = useId();
  const set = (field: keyof ProjectForm) => (value: string) => setForm((now) => ({ ...now, [field]: value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    messages.retry(scope);
    const typed = form;
    // Started outside the transition: React holds a transition's own updates back, which hid "Saving…".
    const saving = messages.track(scope, "Saving…", () => attempt(() => editProject(id, typed)));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        router.push(`/projects/items/${id}`);
        router.refresh();
      } else messages.error(scope, `Project “${initial.name}” was not saved. ${result.error}`);
    });
  }

  return (
    <form className="project-form" onSubmit={submit} aria-label="Edit project" noValidate data-message-scope={scope}>
      <label htmlFor={`${f}-name`}>
        Name
        <input id={`${f}-name`} className="w-long" type="text" maxLength={PROJECT_NAME_MAX} value={form.name} disabled={pending} onChange={(e) => set("name")(e.target.value)} />
      </label>
      <label htmlFor={`${f}-slug`}>
        <span>
          Slug <span className="note hint">Lower-case letters, digits and hyphens; leave blank to make one from the name</span>
        </span>
        <input id={`${f}-slug`} className="w-long" type="text" maxLength={PROJECT_SLUG_MAX} value={form.slug} placeholder={projectSlug(form.name)} disabled={pending}
          onChange={(e) => set("slug")(e.target.value)} />
      </label>
      <label htmlFor={`${f}-description`}>
        <span>
          Description <span className="note hint">One line, at most {PROJECT_DESCRIPTION_MAX} characters</span>
        </span>
        <input id={`${f}-description`} className="w-long" type="text" maxLength={PROJECT_DESCRIPTION_MAX} value={form.description} disabled={pending}
          onChange={(e) => set("description")(e.target.value)} />
      </label>
      <div className="project-form-details">
        <p className="label"><strong>Details</strong></p>
        <CommentEditor label="Details" value={form.details} onChange={set("details")} maxLength={PROJECT_DETAILS_MAX} placeholder="What this project is about, in as much depth as it needs" />
      </div>
      <label htmlFor={`${f}-parent`}>
        Parent
        <select id={`${f}-parent`} value={form.parentId} disabled={pending} onChange={(e) => set("parentId")(e.target.value)}>
          <option value="">None (a top-level project)</option>
          {parents.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
      <div className="buttons">
        <button className="btn btn-save" type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        <Link href={`/projects/items/${id}`}>Cancel</Link>
      </div>
    </form>
  );
}
