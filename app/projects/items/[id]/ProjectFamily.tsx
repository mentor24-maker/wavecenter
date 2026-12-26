"use client";

/**
 * A project's place among the others, on its details page (WC-185): a
 * "Parent project" dropdown to set or clear this project's parent, and an
 * "Adopt a sub-project" dropdown to move another project under this one. The
 * server only offers choices that make no loop and that this member may
 * move; core and the database refuse the rest anyway. A save that fails says
 * why and keeps the choice (engineering rule 6).
 */
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { KeptErrors, useMessages, WorkingLine } from "../../../MessageStrip";
import { setProjectParent } from "../../actions";
import { attempt } from "../../projectClient";

type Choice = { id: string; name: string };

function Picker({ scope, label, none, choices, initial, empty, save, saved, failed }: {
  /** What the strip files this picker's messages under. */
  scope: string;
  label: string;
  none?: string;
  choices: Choice[];
  initial: string;
  empty: string;
  save: (chosen: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** What the strip says once the pick is saved / when it is not; each names the project concerned. */
  saved: (chosen: string) => string;
  failed: (chosen: string) => string;
}) {
  const messages = useMessages();
  const [chosen, setChosen] = useState(initial);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const id = useId();

  function submit(e: FormEvent) {
    e.preventDefault();
    messages.retry(scope);
    const pick = chosen;
    // Started outside the transition: React holds a transition's own updates back, which hid "Saving…".
    const saving = messages.track(scope, "Saving…", () => attempt(() => save(pick)));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        messages.success(scope, saved(pick));
        if (none === undefined) setChosen("");
        router.refresh();
      } else messages.error(scope, `${failed(pick)} ${result.error}`);
    });
  }

  if (none === undefined && choices.length === 0) {
    return (
      <div className="project-picker">
        <p className="label"><strong>{label}</strong></p>
        <p className="note">{empty}</p>
      </div>
    );
  }
  const unchanged = none !== undefined ? chosen === initial : chosen === "";
  return (
    <form className="project-picker" onSubmit={submit} aria-label={label} data-message-scope={scope}>
      <label htmlFor={id}><strong>{label}</strong></label>
      <div className="project-picker-row">
        <select id={id} value={chosen} disabled={pending} onChange={(e) => setChosen(e.target.value)}>
          {none !== undefined ? <option value="">{none}</option> : <option value="">Choose a project…</option>}
          {choices.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <button className="btn btn-save" type="submit" disabled={pending || unchanged}>{pending ? "Saving…" : "Save"}</button>
      </div>
      {none !== undefined && choices.length === 0 && <p className="note">{empty}</p>}
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </form>
  );
}

export default function ProjectFamily({ projectId, projectName, parentId, mayMoveThis, parents, adoptable }: {
  projectId: string;
  projectName: string;
  parentId: string;
  /** May this member move this project itself (its adder, or an admin)? */
  mayMoveThis: boolean;
  parents: Choice[];
  adoptable: Choice[];
}) {
  return (
    <div className="project-family">
      {mayMoveThis ? (
        <Picker
        scope="parent-project"
        label="Parent Project"
        none="None (a top-level project)"
        choices={parents}
        initial={parentId}
        empty="Every other project already sits under this one, so only None can be chosen."
        save={(chosen) => setProjectParent(projectId, chosen || null)}
        saved={(chosen) => chosen ? `Project “${projectName}” now sits under “${parents.find((p) => p.id === chosen)?.name ?? "another project"}”.` : `Project “${projectName}” is now a top-level project.`}
        failed={() => `The parent of project “${projectName}” was not saved.`}
        />
      ) : (
        <p className="note">Only the member who added this project, or an admin, can set its parent.</p>
      )}
      <Picker
        scope="adopt-subproject"
        label="Adopt a Sub-project"
        choices={adoptable}
        initial=""
        empty="No project can be adopted here: each one is already under this project, sits above it, or was added by another member (only they or an admin can move it)."
        save={(chosen) => setProjectParent(chosen, projectId)}
        saved={(chosen) => `Project “${adoptable.find((p) => p.id === chosen)?.name ?? "the chosen project"}” adopted under “${projectName}”.`}
        failed={(chosen) => `Project “${adoptable.find((p) => p.id === chosen)?.name ?? "the chosen project"}” was not adopted under “${projectName}”.`}
      />
    </div>
  );
}
