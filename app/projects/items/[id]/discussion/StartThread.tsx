"use client";

/**
 * The "Start a thread" box on a discussion board (WC-317, shared with teams by WC-327): a title
 * and the opening message, in the same rich-text box task comments use. On a
 * confirmed save it opens the new thread; a save that fails says why and
 * keeps everything typed (engineering rule 6).
 */
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { THREAD_TITLE_MAX } from "../../../../../core/projectThreads.ts";
import CommentEditor from "../../../../tasks/CommentEditor";
import { KeptErrors, useMessages, WorkingLine } from "../../../../MessageStrip";
import type { ProjectSaveResult } from "../../../actions";
import { attempt } from "../../../projectClient";

/**
 * `start` saves the thread (a project's or, since WC-327, a team's: both
 * boards share this box) and `boardHref` is the board the new thread is
 * opened under.
 */
export default function StartThread({
  start,
  boardHref,
  subjectName,
}: {
  start: (title: string, body: string) => Promise<ProjectSaveResult>;
  boardHref: string;
  subjectName: string;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const messages = useMessages();
  const scope = "start-thread";
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    messages.retry(scope);
    const called = `Thread “${title.trim()}”`;
    // Started outside the transition: React holds a transition's own updates back, which hid "Saving…".
    const saving = messages.track(scope, "Saving…", () => attempt(() => start(title, body)));
    startTransition(async () => {
      const result = await saving;
      if (!result.ok) return messages.error(scope, `${called} on “${subjectName}” was not started. ${result.error}`);
      setTitle("");
      setBody("");
      router.push(result.id ? `${boardHref}/${result.id}` : boardHref);
      router.refresh();
    });
  }

  return (
    <form className="start-thread" onSubmit={submit} aria-label={`Start a thread on "${subjectName}"`} data-message-scope={scope}>
      <h2>Start a Thread</h2>
      <label>
        Title
        <input
          className="w-long"
          type="text"
          value={title}
          maxLength={THREAD_TITLE_MAX}
          placeholder="What do you want to discuss?"
          disabled={pending}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <CommentEditor
        label="Opening Message"
        visibleLabel="Opening Message"
        placeholder="Write the opening message. Select words, then use the buttons above for bold, italic, lists or a link."
        value={body}
        onChange={setBody}
        disabled={pending}
      />
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
      <p>
        <button className="btn" type="submit" disabled={pending || !title.trim() || !body.trim()}>{pending ? "Starting…" : "Start the Thread"}</button>
      </p>
    </form>
  );
}
