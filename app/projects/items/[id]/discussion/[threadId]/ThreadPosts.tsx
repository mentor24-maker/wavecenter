"use client";

/**
 * A thread's posts, oldest first, and the reply box (WC-317). A post is drawn
 * by RichText as React elements, never as HTML, so nothing typed into one can
 * run in the browser. Edit and Delete show only where the server worked out,
 * through core/projectThreads.ts, that this member may; the database refuses
 * the rest anyway. A save that fails says why and keeps what was typed
 * (engineering rule 6).
 */
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import ConfirmDialog from "../../../../../ConfirmDialog";
import { KeptErrors, useMessages, WorkingLine } from "../../../../../MessageStrip";
import CommentEditor from "../../../../../tasks/CommentEditor";
import RichText from "../../../../../tasks/RichText";
import type { ProjectSaveResult } from "../../../../actions";
import { attempt } from "../../../../projectClient";

/** A post as the page shows it: names, times and what this member may do, all decided on the server. */
export interface ShownPost {
  id: string;
  body: string;
  opening: boolean;
  author: string;
  createdAt: string;
  when: string;
  /** When it was last changed, if it was changed after it was posted. */
  edited: string | null;
  mayEdit: boolean;
  mayDelete: boolean;
}

/**
 * What the buttons do. A project's board and a team's board (WC-327) share
 * this component; each page hands it its own server actions, already bound to
 * the thread where they need it.
 */
export interface ThreadActions {
  reply: (body: string) => Promise<ProjectSaveResult>;
  edit: (postId: string, body: string) => Promise<ProjectSaveResult>;
  deletePost: (postId: string) => Promise<ProjectSaveResult>;
  deleteThread: () => Promise<ProjectSaveResult>;
}

export default function ThreadPosts({
  actions,
  threadTitle,
  board,
  posts,
  mayDeleteThread,
  isAdmin,
}: {
  actions: ThreadActions;
  threadTitle: string;
  board: string;
  posts: ShownPost[];
  mayDeleteThread: boolean;
  isAdmin: boolean;
}) {
  const [reply, setReply] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [edited, setEdited] = useState("");
  const messages = useMessages();
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  /**
   * Run one save; on success do `then` and redraw, on failure say why where it
   * happened. Deleting the thread leaves the page instead (`redraw` false): a
   * redraw there would draw the deleted thread's page and flash "No such thread".
   */
  function save(scope: string, what: string, done: string, action: () => Promise<ProjectSaveResult>, then: () => void, verb = "was") {
    messages.retry(scope);
    // Started outside the transition: React holds a transition's own updates back, which hid "Saving…".
    const saving = messages.track(scope, "Saving…", () => attempt(action));
    startTransition(async () => {
      const result = await saving;
      if (!result.ok) return messages.error(scope, `${what} ${verb} not saved. ${result.error}`);
      then();
      messages.success(scope, done);
      router.refresh();
    });
  }

  function postReply(e: FormEvent) {
    e.preventDefault();
    if (!reply.trim()) return;
    save("reply", `Your reply in “${threadTitle}”`, `Reply posted in “${threadTitle}”.`, () => actions.reply(reply), () => setReply(""));
  }

  function saveEdit(e: FormEvent, post: ShownPost) {
    e.preventDefault();
    if (edited.trim() === post.body) return setEditing(null);
    save(`post:${post.id}`, `Your changes to ${post.author === "you" ? "your" : `${post.author}’s`} post in “${threadTitle}”`, `Post by ${post.author} in “${threadTitle}”: changes saved.`, () => actions.edit(post.id, edited), () => setEditing(null), "were");
  }

  // What is being asked about: one reply, or the whole thread. A refusal shows
  // under the reply, or at the thread, where the screen shows its other failures.
  const [asking, setAsking] = useState<ShownPost | "thread" | null>(null);

  /** The question waits for the server; a refusal stays in it and says why, and the post stays. */
  async function removal(action: () => Promise<ProjectSaveResult>, then: () => void): Promise<string | null> {
    const result = await attempt(action);
    if (!result.ok) return `Not deleted. ${result.error}`;
    then();
    return null;
  }

  function remove(post: ShownPost) {
    return removal(() => actions.deletePost(post.id), () => { messages.success(`post:${post.id}`, `Post by ${post.author} in “${threadTitle}” deleted.`); router.refresh(); });
  }

  // Leaving the page instead of a redraw: a redraw would draw the deleted thread's page and flash "No such thread".
  function removeThread() {
    return removal(() => actions.deleteThread(), () => router.replace(board));
  }

  return (
    <section className="discussion project-thread" aria-label={`Posts in "${threadTitle}"`}>
      {posts.length === 0 ? (
        <p className="note">
          This thread has no posts: its opening message may have been removed. Reload the page;{" "}
          {mayDeleteThread ? (
            <>
              if it is still empty, you can{" "}
              <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => setAsking("thread")}>Delete the Thread</button>.
            </>
          ) : (
            "if it is still empty, ask an admin to delete it."
          )}
        </p>
      ) : (
        <ol className="comments">
          {posts.map((p) => (
            <li key={p.id} id={`post-${p.id}`} className="comment" data-message-scope={`post:${p.id}`}>
              <p className="meta">
                <strong>{p.author}</strong>
                {p.opening && <span className="note"> · opening message</span>}{" "}
                <span className="note">
                  <time dateTime={p.createdAt}>{p.when}</time>
                  {p.edited && <span title={`Edited ${p.edited}`}> · edited</span>}
                </span>
              </p>
              {editing === p.id ? (
                <form onSubmit={(e) => saveEdit(e, p)} className="edit">
                  <CommentEditor label="Edit the Post" visibleLabel="Post" value={edited} autoFocus onChange={setEdited} disabled={pending} />
                  <span>
                    <button className="btn btn-save btn-sm" type="submit" disabled={pending || !edited.trim()}>Save</button>{" "}
                    <button type="button" className="btn btn-sm" disabled={pending} onClick={() => setEditing(null)}>Cancel</button>
                  </span>
                </form>
              ) : (
                <>
                  <RichText body={p.body} className="body" />
                  {(p.mayEdit || p.mayDelete || (p.opening && mayDeleteThread)) && (
                    <p className="comment-actions">
                      {p.mayEdit && (
                        <>
                          <button type="button" className="btn btn-sm" disabled={pending} onClick={() => { setEditing(p.id); setEdited(p.body); messages.retry(`post:${p.id}`); }}>
                            Edit
                          </button>{" "}
                        </>
                      )}
                      {p.mayDelete && (
                        <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => setAsking(p)}>Delete</button>
                      )}
                      {p.opening && mayDeleteThread && (
                        <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => setAsking("thread")}>Delete the Thread</button>
                      )}
                    </p>
                  )}
                  {p.opening && p.mayEdit && !mayDeleteThread && !isAdmin && (
                    <p className="note">Others have replied, so only an admin can delete this thread now. You can still edit your opening message.</p>
                  )}
                </>
              )}
              <WorkingLine scope={`post:${p.id}`} />
              <KeptErrors scope={`post:${p.id}`} />
            </li>
          ))}
        </ol>
      )}
      <KeptErrors scope="thread" />

      <form onSubmit={postReply} className="add-comment" data-message-scope="reply" aria-label={`Reply to "${threadTitle}"`}>
        <CommentEditor
          label={`Reply to "${threadTitle}"`}
          visibleLabel="Reply"
          placeholder="Write a reply. Select words, then use the buttons above for bold, italic, lists or a link."
          value={reply}
          onChange={setReply}
          disabled={pending}
        />
        <span>
          <button className="btn" type="submit" disabled={pending || !reply.trim()}>{pending ? "Saving…" : "Post the Reply"}</button>
        </span>
        <WorkingLine scope="reply" />
        <KeptErrors scope="reply" />
      </form>
      {asking === "thread" && (
        <ConfirmDialog
          title="Delete Thread"
          onClose={() => setAsking(null)}
          onConfirm={removeThread}
        >
          <p>Delete the thread &ldquo;{threadTitle}&rdquo;{posts.length > 1 ? ` and all ${posts.length} of its posts` : ""}? It cannot be brought back.</p>
        </ConfirmDialog>
      )}
      {asking && asking !== "thread" && (
        <ConfirmDialog
          title="Delete Reply"
          onClose={() => setAsking(null)}
          onConfirm={() => remove(asking)}
        >
          <p>Delete this reply? It cannot be brought back.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
