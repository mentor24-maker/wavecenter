"use server";

/**
 * Adding a topic or a tag to the Projects, and changing or deleting a topic
 * (WC-183) or a tag (WC-186), and attaching or removing a topic's tags
 * (WC-249), and starting a thread, replying and changing or removing a
 * post on a topic's discussion board (WC-317, core/projectThreads.ts), run on
 * the server through core as the tool `wavecenter`, acting as the signed-in
 * member.
 *
 * Returns `{ ok: true }` only after the database confirmed the write.
 * Anything else comes back as `{ ok: false, error }` in plain words, and the
 * screen shows it and keeps what was typed (engineering rule 6).
 */
import { revalidatePath } from "next/cache";
import {
  addProjectEntry,
  attachTopicTag as attachTopicTagRule,
  deleteTag as deleteTagRule,
  deleteTopic as deleteTopicRule,
  detachTopicTag as detachTopicTagRule,
  editTag as editTagRule,
  editTopic as editTopicRule,
  setTopicParent as setTopicParentRule,
  type ProjectKind,
} from "../../core/projects.ts";
import {
  deletePost as deletePostRule,
  deleteThread as deleteThreadRule,
  editPost as editPostRule,
  replyToThread as replyToThreadRule,
  startThread as startThreadRule,
} from "../../core/projectThreads.ts";
import { mayOpenAdmin } from "../../core/members.ts";
import { CoreError, WAVECENTER_TOOL } from "../../core/tool.ts";
import { supabaseProjectStore, supabaseTagStore, supabaseTopicStore, supabaseTopicTagStore } from "../lib/projectStore";
import { supabaseProjectThreadStore } from "../lib/projectThreadStore";
import { myRole } from "../lib/memberRoleStore";
import { currentUser, supabaseForRequest } from "../lib/supabase";

export type ProjectSaveResult = { ok: true; id?: string } | { ok: false; error: string };

/** What the edit page sends: the four fields and the parent ("" for none). */
export interface TopicForm {
  name: string;
  slug: string;
  description: string;
  details: string;
  parentId: string;
}

/** What a tag's edit page sends: the four fields and the ids of its related tags. */
export interface TagForm {
  name: string;
  slug: string;
  description: string;
  details: string;
  relatedIds: string[];
}

type Signed = { ok: false; error: string } | { ok: true; supabase: NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>; memberId: string };

async function signedIn(): Promise<Signed> {
  const supabase = await supabaseForRequest();
  if (!supabase) return { ok: false, error: "This copy of WaveCenter has no database settings, so nothing can be saved." };
  const { user, checkFailed } = await currentUser(supabase);
  if (!user) {
    return {
      ok: false,
      error: checkFailed
        ? "WaveCenter could not check that you are signed in, so this was not saved. Try again in a minute."
        : "You are signed out, so this was not saved. Reload the page and log in again.",
    };
  }
  return { ok: true, supabase, memberId: user.id };
}

/** Run one write; a rule's refusal is shown as written, anything else in plain words. */
async function run(what: string, nothing: string, write: (s: Extract<Signed, { ok: true }>) => Promise<void | string>): Promise<ProjectSaveResult> {
  let id: string | void;
  try {
    const signed = await signedIn();
    if (!signed.ok) return signed;
    id = await write(signed);
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error(`projects: could not ${what}:`, err);
    return { ok: false, error: `Could not ${what}. ${nothing}; try again.` };
  }
  revalidatePath("/projects", "layout");
  return id ? { ok: true, id } : { ok: true };
}

export async function addProject(kind: ProjectKind, name: string): Promise<ProjectSaveResult> {
  return run(`add the ${kind === "tag" ? "tag" : "topic"}`, "Nothing was saved", async ({ supabase }) => {
    await addProjectEntry(supabaseProjectStore(supabase), kind, name, WAVECENTER_TOOL);
  });
}

export async function editTopic(id: string, form: TopicForm): Promise<ProjectSaveResult> {
  return run("save the topic", "Nothing was saved", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await editTopicRule(supabaseTopicStore(supabase), id, form, actor, WAVECENTER_TOOL);
  });
}

/**
 * Set or clear one topic's parent and nothing else (WC-185): the details
 * page's "Parent topic" dropdown, and its "Adopt a sub-topic" dropdown with
 * the chosen topic as `topicId` and the page's topic as `parentId`.
 */
export async function setTopicParent(topicId: string, parentId: string | null): Promise<ProjectSaveResult> {
  return run("save the parent topic", "Nothing was changed", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await setTopicParentRule(supabaseTopicStore(supabase), topicId, parentId, actor, WAVECENTER_TOOL);
  });
}

export async function deleteTopic(id: string): Promise<ProjectSaveResult> {
  return run("delete the topic", "Nothing was deleted", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await deleteTopicRule(supabaseTopicStore(supabase), id, actor, WAVECENTER_TOOL);
  });
}

export async function editTag(id: string, form: TagForm): Promise<ProjectSaveResult> {
  return run("save the tag", "Nothing was saved", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await editTagRule(supabaseTagStore(supabase), id, form, actor, WAVECENTER_TOOL);
  });
}

export async function deleteTag(id: string): Promise<ProjectSaveResult> {
  return run("delete the tag", "Nothing was deleted", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await deleteTagRule(supabaseTagStore(supabase), id, actor, WAVECENTER_TOOL);
  });
}

/** Attach an existing tag to a topic (WC-249). Only the topic's adder or an admin may. */
export async function attachTopicTag(topicId: string, tagId: string): Promise<ProjectSaveResult> {
  return run("attach the tag", "Nothing was saved", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await attachTopicTagRule(supabaseTopicTagStore(supabase), topicId, tagId, actor, WAVECENTER_TOOL);
  });
}

/** Remove a tag from a topic (WC-249). Only the topic's adder or an admin may. */
export async function detachTopicTag(topicId: string, tagId: string): Promise<ProjectSaveResult> {
  return run("remove the tag", "Nothing was changed", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await detachTopicTagRule(supabaseTopicTagStore(supabase), topicId, tagId, actor, WAVECENTER_TOOL);
  });
}

// ---------------------------------------------------------------------------
// A topic's discussion board (WC-317): starting a thread, replying, and
// changing or removing a post, through core/projectThreads.ts.
// ---------------------------------------------------------------------------

/** Start a thread under a topic, with its opening message. The new thread's id comes back. */
export async function startThread(topicId: string, title: string, body: string): Promise<ProjectSaveResult> {
  return run("start the thread", "Nothing was saved", async ({ supabase }) => {
    const { thread } = await startThreadRule(supabaseProjectThreadStore(supabase), topicId, title, body, WAVECENTER_TOOL);
    return thread.id;
  });
}

/** Reply to a thread, in the member's own name. */
export async function replyToThread(threadId: string, body: string): Promise<ProjectSaveResult> {
  return run("post the reply", "Nothing was saved", async ({ supabase }) => {
    await replyToThreadRule(supabaseProjectThreadStore(supabase), threadId, body, WAVECENTER_TOOL);
  });
}

/** Change the words of one of the member's own posts. */
export async function editProjectPost(postId: string, body: string): Promise<ProjectSaveResult> {
  return run("save the post", "Nothing was changed", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await editPostRule(supabaseProjectThreadStore(supabase), postId, body, actor, WAVECENTER_TOOL);
  });
}

/** Delete one reply: its writer or an admin. */
export async function deleteProjectPost(postId: string): Promise<ProjectSaveResult> {
  return run("delete the reply", "Nothing was deleted", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await deletePostRule(supabaseProjectThreadStore(supabase), postId, actor, WAVECENTER_TOOL);
  });
}

/** Delete a thread and its posts: an admin, or its starter while every post is theirs. */
export async function deleteProjectThread(threadId: string): Promise<ProjectSaveResult> {
  return run("delete the thread", "Nothing was deleted", async ({ supabase, memberId }) => {
    const actor = { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
    await deleteThreadRule(supabaseProjectThreadStore(supabase), threadId, actor, WAVECENTER_TOOL);
  });
}
