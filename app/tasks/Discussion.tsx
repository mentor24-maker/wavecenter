"use client";

/**
 * A task's Discussion: its comments, oldest first, in a plain discussion-board layout,
 * with a filter bar (words, and Both / Human / AI) above and a box to post a
 * new comment below. Whether a comment is from a person or AI, and what the
 * filter lets through, is decided in core/comments.ts.
 *
 * A comment is written in a small rich-text format (bold, italic, lists and
 * links; core/richText.ts) and drawn by RichText as React elements, never as
 * HTML, so nothing typed into one can run in the browser. Files may be picked
 * before posting; they are sent once the comment is saved, and show under it,
 * a picture as a thumbnail and any other file as a download link. A post or edit that fails keeps what was typed and
 * the row says why (engineering rule 6); a thread the filter empties says so
 * (rule 7).
 */
import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  commentAuthorKind,
  filterComments,
  NO_COMMENT_FILTER,
  type CommentFilter,
  type TaskComment,
} from "../../core/comments.ts";
import PhoneFilters from "../PhoneFilters";
import ConfirmDialog, { removalReason } from "../ConfirmDialog";
import { changeComment, deleteComment, postComment } from "./actions";
import AttachedFiles from "./AttachedFiles";
import CommentEditor from "./CommentEditor";
import { quoted, type RunSave } from "./saveNote";
import { fullDate } from "./listView.ts";
import RichText from "./RichText";
import type { ListFile } from "./TaskList";
import { picked, screenFiles, uploadFiles } from "./upload";
import { Field } from "../Field";
import { useMessages } from "../MessageStrip";

const FILES_SCOPE = (taskId: string) => `task:${taskId}:discussion:comment-files`;
const KIND_LABEL = { human: "Human", ai: "AI" } as const;

export default function Discussion({
  taskId,
  taskTitle,
  comments,
  files,
  userId,
  canAttach = true,
  pending,
  run,
}: {
  taskId: string;
  taskTitle: string;
  comments: TaskComment[];
  /** Every comment's files, by comment id. */
  files: Map<string, ListFile[]>;
  userId: string;
  /** Files go only on comments on the member's own tasks; elsewhere the attach link is replaced by a note saying so. */
  canAttach?: boolean;
  pending: boolean;
  run: RunSave;
}) {
  const messages = useMessages();
  const [draft, setDraft] = useState("");
  const [draftFiles, setDraftFiles] = useState<File[]>([]);
  const [filter, setFilter] = useState<CommentFilter>(NO_COMMENT_FILTER);
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [edited, setEdited] = useState("");
  const shown = filterComments(comments, filter);
  const filtering = filter.text.trim() !== "" || filter.kind !== "both";

  async function post(e: FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    const on = quoted(taskTitle);
    // Cleared only on a confirmed save; a failed one keeps the words as typed.
    let stored = false;
    const posted = await run(async () => {
      const result = await postComment(taskId, draft);
      // The comment is stored: a refused file's old error is no longer about anything pending.
      if (result.ok) messages.retry(FILES_SCOPE(taskId));
      if (!result.ok || !result.id || !draftFiles.length) return result;
      // The comment exists now, so clear the box even if a file fails: posting again would make it twice.
      stored = true;
      setDraft("");
      const attached = await uploadFiles(taskId, draftFiles, result.id);
      setDraftFiles([]);
      return attached;
    }, {
      key: "comment-post",
      // Read after the save ends: a comment that is stored with a file missing is a part-success, not "not posted".
      get failed() { return stored ? `Your comment on ${on} posted, but not every file was attached.` : `Your comment on ${on} was not posted.`; },
      done: `Your comment on ${on} posted.`,
    });
    if (posted) {
      setDraft("");
      setDraftFiles([]);
    }
  }

  /** Pick files for the comment being written. A file over 10 MB is refused straight away. */
  function pickFiles(e: ChangeEvent<HTMLInputElement>) {
    const { ok, refused } = screenFiles(picked(e));
    setDraftFiles((now) => [...now, ...ok]);
    // Under "discussion", so a task page draws it once, with the thread, and a list row draws it with the row.
    const scope = FILES_SCOPE(taskId);
    messages.retry(scope);
    if (refused.length) messages.error(scope, `Files for the new comment on ${quoted(taskTitle)} were not attached. ${refused.join(" ")}`);
  }

  async function saveEdit(e: FormEvent, comment: TaskComment) {
    e.preventDefault();
    if (edited.trim() === comment.body) return setEditing(null);
    const on = quoted(taskTitle);
    if (await run(() => changeComment(comment.id, edited), { key: `comment-edit:${comment.id}`, failed: `Your comment on ${on} was not saved.`, done: `Your comment on ${on}: changes saved.` })) setEditing(null);
  }

  /** Who wrote it: you or another member through WaveCenter, or the AI tool by name. */
  const author = (c: TaskComment) =>
    commentAuthorKind(c) === "ai" ? c.tool : c.ownerId === userId ? "You" : `Member ${c.ownerId.slice(0, 8)}`;

  return (
    <section className="discussion" aria-label={`Discussion on "${taskTitle}"`}>
      <h3>Discussion</h3>
      {comments.length > 0 && (
        <form className="filters" aria-label={`Filter the discussion on "${taskTitle}"`} onSubmit={(e) => e.preventDefault()}>
          <Field label="Search">
            <input
              type="search"
              placeholder="Search comments"
              value={filter.text}
              onChange={(e) => setFilter({ ...filter, text: e.target.value })}
            />
          </Field>
          <PhoneFilters count={filter.kind !== "both" ? 1 : 0}>
            <Field label="Show">
              <select
                value={filter.kind}
                onChange={(e) => setFilter({ ...filter, kind: e.target.value as CommentFilter["kind"] })}
              >
                <option value="both">Human and AI</option>
                <option value="human">Human only</option>
                <option value="ai">AI only</option>
              </select>
            </Field>
          </PhoneFilters>
          {filtering && (
            <button type="button" className="btn btn-sm" onClick={() => setFilter(NO_COMMENT_FILTER)}>Clear</button>
          )}
        </form>
      )}

      {comments.length === 0 ? (
        <p className="note">No comments yet. Start the discussion below.</p>
      ) : shown.length === 0 ? (
        <p className="note" role="status">
          {noMatch(filter)}{" "}
          <button type="button" className="btn btn-sm" onClick={() => setFilter(NO_COMMENT_FILTER)}>Show Every Comment</button>
        </p>
      ) : (
        <ol className="comments">
          {shown.map((c) => {
            const kind = commentAuthorKind(c);
            return (
              <li key={c.id} className={`comment ${kind}`}>
                <p className="meta">
                  <strong>{author(c)}</strong> <span className={`kind ${kind}`}>{KIND_LABEL[kind]}</span>{" "}
                  <span className="note">
                    <time dateTime={c.createdAt}>{fullDate(c.createdAt)}</time>
                    {wasEdited(c) && <span title={`Edited ${fullDate(c.updatedAt)}`}> · edited</span>}
                  </span>
                </p>
                {editing === c.id ? (
                  <form onSubmit={(e) => saveEdit(e, c)} className="edit">
                    <CommentEditor label="Edit the Comment" visibleLabel="Comment" value={edited} autoFocus onChange={setEdited} />
                    <span>
                      <button className="btn btn-save btn-sm" type="submit" disabled={pending || !edited.trim()}>Save</button>{" "}
                      <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                    </span>
                  </form>
                ) : (
                  <>
                    {/* Drawn as React elements from text nodes: markup shows as typed and never runs. */}
                    <RichText body={c.body} className="body" />
                    {files.has(c.id) && <AttachedFiles files={files.get(c.id)!} removable={c.ownerId === userId} pending={pending} run={run} of={`a comment on ${quoted(taskTitle)}`} />}
                    {c.ownerId === userId && (
                      <p className="comment-actions">
                        {/* Only a person's comment is edited here: editing an AI one would relabel it Human (core/comments.ts). */}
                        {kind === "human" && (
                          <>
                            <button type="button" className="btn btn-sm" disabled={pending} onClick={() => { setEditing(c.id); setEdited(c.body); }}>
                              Edit
                            </button>{" "}
                          </>
                        )}
                        <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => setAsking(c.id)}>
                          Delete
                        </button>
                      </p>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <form onSubmit={post} className="add-comment" aria-label={`Comment on "${taskTitle}"`}>
        <CommentEditor
          label={`New Comment on "${taskTitle}"`}
          visibleLabel="New Comment"
          placeholder="Write a comment. Select words, then use the buttons above for bold, italic, lists or a link."
          value={draft}
          onChange={setDraft}
        />
        <span>
          <button className="btn" type="submit" disabled={pending || !draft.trim()}>Post</button>{" "}
          {canAttach ? (
            <label className="btn btn-sm attach">
              Attach
              <input type="file" multiple className="sr-only" aria-label={`Attach files to the new comment on "${taskTitle}"`} disabled={pending} onChange={pickFiles} />
            </label>
          ) : (
            <span className="note">Files can be attached only on your own tasks.</span>
          )}
        </span>
        {draftFiles.length > 0 && (
          <p className="note">
            To attach when you post:{" "}
            {draftFiles.map((f, i) => (
              <span key={i} className="chip">
                {f.name}{" "}
                <button type="button" className="btn btn-sm" aria-label={`Do not attach "${f.name}"`} onClick={() => setDraftFiles((now) => now.filter((_, j) => j !== i))}>×</button>
              </span>
            ))}
          </p>
        )}
      </form>
      {asking && (
        <ConfirmDialog
          title="Delete Comment"
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            // A refusal keeps this question open and says why; the comment stays.
            const on = quoted(taskTitle);
            return removalReason(
              (action) => run(action, { key: `comment-delete:${asking}`, failed: `Your comment on ${on} was not deleted.`, done: `Your comment on ${on} deleted.`, asked: true }),
              () => deleteComment(asking),
            );
          }}
        >
          <p>Delete the comment &ldquo;{excerpt(comments.find((x) => x.id === asking)?.body ?? "")}&rdquo;? Any files attached to it are deleted with it, and it cannot be brought back.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

/** The first words of a comment, to name it in the removal question. */
function excerpt(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 60)}…` : flat;
}

/** What the thread says when the filter hides every comment. */
function noMatch(filter: CommentFilter): string {
  const words = filter.text.trim();
  if (filter.kind === "both") return `No comments match “${words}”.`;
  const kind = `${KIND_LABEL[filter.kind]} comments`;
  return words ? `No comments match “${words}” among ${kind}.` : `No comments match: there are no ${kind} on this task yet.`;
}

/** Saved again more than a few seconds after it was posted. */
function wasEdited(c: TaskComment): boolean {
  return new Date(c.updatedAt).getTime() - new Date(c.createdAt).getTime() > 5000;
}
