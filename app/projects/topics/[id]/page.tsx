import Link from "next/link";
import { Fragment } from "react";
import { mayChangeTopic, possibleParents, possibleSubTopics, subTopicsOf } from "../../../../core/projects.ts";
import RichText from "../../../tasks/RichText";
import { DATE } from "../../projectClient";
import { loadTopic, TopicShell } from "../loadTopic";
import { discussionBoardHref, discussionPodLine, TOPIC_PODS } from "../../topicPods";
import TopicFamily from "./TopicFamily";

/**
 * One Projects topic on its own page (WC-183): its name, slug, parent,
 * description, tags (WC-249, each a link to its tag's page), details (rich
 * text, drawn safely by RichText), who added it
 * and when, and when it last changed. Its adder or an admin sees an Edit
 * link. Its sub-topics are listed, and a "Parent topic" and an "Adopt a
 * sub-topic" dropdown set where it sits among the others (WC-185). Below
 * them, six dashboard pods in Dane's order (WC-205). The Discussion pod opens
 * the topic's discussion board and says how many threads it has (WC-317);
 * the others say why they are empty until tasks and proposals link to
 * topics. Anything missing
 * says so rather than leaving a blank (rule 7).
 */
export default async function TopicPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadTopic(id);
  if (!load.ok) {
    return (
      <TopicShell header={load.header}>
        <h1>{load.notFound ? "No such topic" : "Topic"}</h1>
        <p className="error" role="alert">{load.problem}</p>
      </TopicShell>
    );
  }

  const { topic, topics, tags, threads, mayChange, namer, actor } = load;
  const subTopics = subTopicsOf(topics, topic.id);
  const choice = (t: { id: string; name: string }) => ({ id: t.id, name: t.name });
  const parents = possibleParents(topics, topic.id).map(choice);
  // Adopting moves the other topic, so it is offered only where this member may move it.
  const adoptable = possibleSubTopics(topics, topic.id).filter((t) => mayChangeTopic(t, actor)).map(choice);
  const parent = topic.parentId ? topics.find((t) => t.id === topic.parentId) : undefined;
  const changed = topic.updatedAt && topic.updatedAt !== topic.createdAt;

  return (
    <TopicShell header={load.header}>
      <h1>{topic.name}</h1>
      <dl className="topic-facts">
        <dt>Slug</dt>
        <dd><code>{topic.slug}</code></dd>
        <dt>Parent</dt>
        <dd>{parent ? <Link href={`/projects/topics/${parent.id}`}>{parent.name}</Link> : <span className="note">None: this is a top-level topic.</span>}</dd>
        <dt>Description</dt>
        <dd>{topic.description || <span className="note">No description yet.</span>}</dd>
        <dt>Tags</dt>
        <dd className="topic-tags">
          {!tags.ok ? (
            <span className="error" role="alert">{tags.problem}</span>
          ) : tags.carried.length ? (
            tags.carried.map((t, i) => (
              <Fragment key={t.id}>
                {i > 0 && ", "}
                <Link href={`/projects/tags/${t.id}`}>{t.name}</Link>
              </Fragment>
            ))
          ) : (
            <span className="note">No tags yet.{mayChange ? " Choose Edit topic to add some." : ""}</span>
          )}
        </dd>
        <dt>Added</dt>
        <dd>
          by {namer(topic.createdBy)} on <time dateTime={topic.createdAt}>{DATE.format(new Date(topic.createdAt))}</time>
          {changed && (
            <span className="note"> · last changed <time dateTime={topic.updatedAt}>{DATE.format(new Date(topic.updatedAt))}</time></span>
          )}
        </dd>
      </dl>
      <h2>Sub-topics</h2>
      {subTopics.length ? (
        <ul className="topic-subtopics">
          {subTopics.map((t) => (
            <li key={t.id}><Link href={`/projects/topics/${t.id}`}>{t.name}</Link></li>
          ))}
        </ul>
      ) : (
        <p className="note">No sub-topics yet.</p>
      )}
      <h2>Place among the topics</h2>
      <TopicFamily topicId={topic.id} parentId={topic.parentId ?? ""} mayMoveThis={mayChange} parents={parents} adoptable={adoptable} />
      <h2>Details</h2>
      {topic.details.trim() ? (
        <RichText body={topic.details} className="topic-details" />
      ) : (
        <p className="note">No details yet.{mayChange ? " Choose Edit topic to add some." : ""}</p>
      )}
      {mayChange ? (
        <p>
          <Link className="button" href={`/projects/topics/${topic.id}/edit`}>Edit topic</Link>
        </p>
      ) : (
        <p className="note">Only the member who added this topic, or an admin, can change it.</p>
      )}
      <section className="pods topic-pods" aria-label="About this topic">
        {TOPIC_PODS.map((pod) =>
          pod.key === "discussion" ? (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod pod-link" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>
                <Link href={discussionBoardHref(topic.id)}>{pod.title} →</Link>
              </h2>
              <p className="note">{pod.purpose}</p>
              {threads.ok ? (
                <p>
                  {discussionPodLine(threads.count)}{" "}
                  <Link href={discussionBoardHref(topic.id)}>{threads.count === 0 ? "Start one" : "Open the board"}</Link>
                </p>
              ) : (
                <p className="error" role="alert">
                  {threads.problem} <Link href={discussionBoardHref(topic.id)}>Open the board</Link>
                </p>
              )}
            </section>
          ) : (
            <section key={pod.key} id={`pod-${pod.key}`} className="pod" aria-labelledby={`pod-${pod.key}-title`}>
              <h2 id={`pod-${pod.key}-title`}>{pod.title}</h2>
              <p className="note">{pod.purpose}</p>
              <p>{pod.emptyBecause}</p>
            </section>
          ),
        )}
      </section>
    </TopicShell>
  );
}
