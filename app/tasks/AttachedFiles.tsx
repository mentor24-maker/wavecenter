"use client";

/**
 * A row of attached files, on a task or on a Discussion comment: a picture
 * shows as a small thumbnail that opens it, any other file as a download
 * link. Each link is short-lived and signed, as the bucket is private.
 */
import { useState } from "react";
import ConfirmDialog, { removalReason } from "../ConfirmDialog";
import { removeAttachment } from "./actions";
import { quoted, type RunSave } from "./saveNote";
import type { ListFile } from "./TaskList";

export default function AttachedFiles({
  files,
  removable,
  pending,
  run,
  of,
}: {
  files: ListFile[];
  /** The signed-in member's own files, so they may remove them. */
  removable: boolean;
  pending: boolean;
  run: RunSave;
  /** What the files are on, for the message strip: `task “Write the plan”`. */
  of: string;
}) {
  const [asking, setAsking] = useState<ListFile | null>(null);
  return (
    <>
    <ul className="files">
      {files.map((f) => (
        <li key={f.id}>
          {!f.url ? (
            <span className="note">{f.name} (no link could be made; try reloading)</span>
          ) : f.image ? (
            <a href={f.url} target="_blank" rel="noopener noreferrer" title={f.name}>
              {/* A signed link to a private file: plain <img>, not next/image, which would fetch it through the web server. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.url} alt={f.name} className="thumb" />
            </a>
          ) : (
            <a href={f.url}>{f.name}</a>
          )}
          {removable && (
            <button type="button" className="btn btn-danger btn-sm" aria-label={`Remove "${f.name}"`} disabled={pending} onClick={() => setAsking(f)}>
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
    {asking && (
      <ConfirmDialog
        title="Remove File"
        onClose={() => setAsking(null)}
        onConfirm={async () => {
          // A refusal keeps this question open and says why; the file stays.
          return removalReason(
            (action) => run(action, { key: `file:${asking.id}`, failed: `File ${quoted(asking.name)} was not removed from ${of}.`, done: `File ${quoted(asking.name)} removed from ${of}.`, asked: true }),
            () => removeAttachment(asking.id),
          );
        }}
      >
        <p>Remove &ldquo;{asking.name}&rdquo;? The file is deleted from storage and cannot be brought back.</p>
      </ConfirmDialog>
    )}
    </>
  );
}
