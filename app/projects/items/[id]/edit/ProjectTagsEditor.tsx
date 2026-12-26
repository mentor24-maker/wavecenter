"use client";

/**
 * The Tags control on a project's edit page (WC-249): the tags the project
 * carries now, each with a Remove button, and a dropdown of the other
 * existing tags with an Add tag button. Each change is saved straight away
 * through core on the server, apart from the form's own Save. A change that
 * fails says why and keeps the choice (engineering rule 6). New tags are made
 * on the Projects' Tags list, not here.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { KeptErrors, useMessages, WorkingLine } from "../../../../MessageStrip";
import { attachProjectTag, detachProjectTag } from "../../../actions";
import { attempt } from "../../../projectClient";
import type { TagChoice } from "../../loadProject";

export default function ProjectTagsEditor({ projectId, projectName, carried, all }: { projectId: string; projectName: string; carried: TagChoice[]; all: TagChoice[] }) {
  const [chosen, setChosen] = useState("");
  const messages = useMessages();
  const scope = "project-tags";
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const id = useId();
  const carriedIds = new Set(carried.map((t) => t.id));
  const addable = all.filter((t) => !carriedIds.has(t.id));

  function change(save: () => Promise<{ ok: true } | { ok: false; error: string }>, said: string, failed: string, after?: () => void) {
    messages.retry(scope);
    // Started outside the transition: React holds a transition's own updates back, which hid "Saving…".
    const saving = messages.track(scope, "Saving…", () => attempt(save));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        messages.success(scope, said);
        after?.();
        router.refresh();
      } else messages.error(scope, `${failed} ${result.error}`);
    });
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const tag = addable.find((t) => t.id === chosen);
    if (!tag) return;
    change(() => attachProjectTag(projectId, tag.id), `Tag “${tag.name}” added to “${projectName}”.`, `Tag “${tag.name}” was not added to “${projectName}”.`, () => setChosen(""));
  }

  return (
    <section className="project-tags-editor" aria-labelledby={`${id}-title`} data-message-scope={scope}>
      <h2 id={`${id}-title`}>Tags</h2>
      {carried.length ? (
        <ul className="project-tag-list">
          {carried.map((t) => (
            <li key={t.id}>
              <Link href={`/projects/tags/${t.id}`}>{t.name}</Link>{" "}
              <button className="btn btn-danger" type="button" disabled={pending} aria-label={`Remove the tag ${t.name}`}
                onClick={() => change(() => detachProjectTag(projectId, t.id), `Tag “${t.name}” removed from “${projectName}”.`, `Tag “${t.name}” was not removed from “${projectName}”.`)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">No tags yet.</p>
      )}
      {all.length === 0 ? (
        <p className="note">There are no tags to attach yet. Add one on the <Link href="/projects">Projects&apos;s Tags list</Link> first.</p>
      ) : addable.length === 0 ? (
        <p className="note">This project carries every tag there is.</p>
      ) : (
        <form className="project-picker" onSubmit={add} aria-label="Add a tag">
          <label htmlFor={id}><strong>Add a Tag</strong></label>
          <div className="project-picker-row">
            <select id={id} value={chosen} disabled={pending} onChange={(e) => setChosen(e.target.value)}>
              <option value="">Choose a tag…</option>
              {addable.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <button className="btn" type="submit" disabled={pending || chosen === ""}>{pending ? "Saving…" : "Add Tag"}</button>
          </div>
        </form>
      )}
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </section>
  );
}
