"use client";

/**
 * The Project box on a task's own page (WC-332): choosing saves at once. A
 * save that fails says so, in the message strip, and the box goes back to
 * what is stored (rule 6). Each result names the task.
 */
import { useState, useTransition } from "react";
import { changeProject } from "../actions";
import { KeptErrors, useMessages, WorkingLine } from "../../MessageStrip";
import { quoted } from "../saveNote";
import { UNREACHABLE } from "../upload";

export default function ProjectPicker({
  taskId,
  projectId,
  projects,
  taskTitle,
}: {
  taskTitle: string;
  taskId: string;
  projectId: string | null;
  projects: { id: string; name: string }[];
}) {
  const [chosen, setChosen] = useState(projectId ?? "");
  const messages = useMessages();
  const scope = `task:${taskId}:project`;
  const [pending, startTransition] = useTransition();

  function choose(next: string) {
    setChosen(next);
    messages.retry(scope);
    const name = quoted(taskTitle);
    const saving = messages.track(scope, "Saving…", () => changeProject(taskId, next || null).catch(() => ({ ok: false as const, error: UNREACHABLE })));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        const project = projects.find((p) => p.id === next);
        messages.success(scope, project ? `Task ${name} put in project ${quoted(project.name)}.` : `Task ${name} taken out of its project.`);
      } else {
        setChosen(projectId ?? "");
        messages.error(scope, `The project of task ${name} was not changed. ${result.error}`);
      }
    });
  }

  return (
    <>
      <br />
      <div data-message-scope={scope}>
        <select aria-label="Project of this task" value={chosen} disabled={pending} onChange={(e) => choose(e.target.value)}>
          <option value="">No project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <WorkingLine scope={scope} />
        <KeptErrors scope={scope} />
      </div>
    </>
  );
}
