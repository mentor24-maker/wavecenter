"use server";

/**
 * A team's discussion board (WC-327): starting a thread, replying, and
 * changing or removing a post, run on the server through core/teamThreads.ts
 * as the tool `wavecenter`. It follows app/projects/actions.ts: `{ ok: true }`
 * only after the database confirmed the change; anything else comes back as
 * `{ ok: false, error }` in plain words, and the screen shows it without
 * calling anything saved (engineering rule 6).
 */
import { revalidatePath } from "next/cache";
import { mayOpenAdmin } from "../../core/members.ts";
import { deleteTeamPost, deleteTeamThread, editTeamPost, replyToTeamThread, startTeamThread } from "../../core/teamThreads.ts";
import { CoreError, WAVECENTER_TOOL } from "../../core/tool.ts";
import { myRole } from "../lib/memberRoleStore";
import { currentUser, supabaseForRequest } from "../lib/supabase";
import { supabaseTeamThreadStore } from "../lib/teamThreadStore";
import type { ProjectSaveResult } from "../projects/actions";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

/** Sign-in check, then one write; a rule's refusal is shown as written, anything else in plain words. */
async function run(what: string, nothing: string, write: (supabase: Client, memberId: string) => Promise<void | string>): Promise<ProjectSaveResult> {
  let id: string | void;
  try {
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
    id = await write(supabase, user.id);
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error(`teams: could not ${what}:`, err);
    return { ok: false, error: `Could not ${what}. ${nothing}; try again.` };
  }
  revalidatePath("/teams", "layout");
  return id ? { ok: true, id } : { ok: true };
}

async function actorOf(supabase: Client, memberId: string) {
  return { memberId, isAdmin: mayOpenAdmin(await myRole(supabase, memberId)) };
}

/** Start a thread under a team, with its opening message. The new thread's id comes back. */
export async function startTeamThreadAction(teamId: string, title: string, body: string): Promise<ProjectSaveResult> {
  return run("start the thread", "Nothing was saved", async (supabase) => {
    const { thread } = await startTeamThread(supabaseTeamThreadStore(supabase), teamId, title, body, WAVECENTER_TOOL);
    return thread.id;
  });
}

/** Reply to a thread, in the member's own name. */
export async function replyToTeamThreadAction(threadId: string, body: string): Promise<ProjectSaveResult> {
  return run("post the reply", "Nothing was saved", async (supabase) => {
    await replyToTeamThread(supabaseTeamThreadStore(supabase), threadId, body, WAVECENTER_TOOL);
  });
}

/** Change the words of one of the member's own posts. */
export async function editTeamPostAction(postId: string, body: string): Promise<ProjectSaveResult> {
  return run("save the post", "Nothing was changed", async (supabase, memberId) => {
    await editTeamPost(supabaseTeamThreadStore(supabase), postId, body, await actorOf(supabase, memberId), WAVECENTER_TOOL);
  });
}

/** Delete one reply: its writer or an admin. */
export async function deleteTeamPostAction(postId: string): Promise<ProjectSaveResult> {
  return run("delete the reply", "Nothing was deleted", async (supabase, memberId) => {
    await deleteTeamPost(supabaseTeamThreadStore(supabase), postId, await actorOf(supabase, memberId), WAVECENTER_TOOL);
  });
}

/** Delete a thread and its posts: an admin, or its starter while every post is theirs. */
export async function deleteTeamThreadAction(threadId: string): Promise<ProjectSaveResult> {
  return run("delete the thread", "Nothing was deleted", async (supabase, memberId) => {
    await deleteTeamThread(supabaseTeamThreadStore(supabase), threadId, await actorOf(supabase, memberId), WAVECENTER_TOOL);
  });
}
