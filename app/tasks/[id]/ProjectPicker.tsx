"use client";

/**
 * The Project box on a task's own page (WC-332): choosing saves at once. A
 * save that fails says so and the box goes back to what is stored (rule 6).
 */
import { useState, useTransition } from "react";
import { changeProject } from "../actions";
import { UNREACHABLE } from "../upload";

export default function ProjectPicker({
  taskId,
  projectId,
  projects,
}: {
  taskId: string;
  projectId: string | null;
  projects: { id: string; name: string }[];
}) {
  const [chosen, setChosen] = useState(projectId ?? "");
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function choose(next: string) {
    setChosen(next);
    setFailure(null);
    startTransition(async () => {
      const result = await changeProject(taskId, next || null).catch(() => ({ ok: false as const, error: UNREACHABLE }));
      if (!result.ok) {
        setChosen(projectId ?? "");
        setFailure(result.error);
      }
    });
  }

  return (
    <>
      <br />
      <select aria-label="Project of this task" value={chosen} disabled={pending} onChange={(e) => choose(e.target.value)}>
        <option value="">No project</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
      {failure && <span className="error" role="alert"> {failure}</span>}
    </>
  );
}
