"use server";

/**
 * Submitting a Quiz on a page of the website (WC-337), as the signed-in
 * member. The database marks the choices against the answer key and records
 * the attempt (`take_site_quiz`); nothing the browser sends but the choices
 * counts. `ok` only after the attempt was read back (rule 6).
 */
import type { SiteQuizAttempt, SiteQuizKey } from "../../core/siteQuizzes.ts";
import { WAVECENTER_TOOL } from "../../core/tool.ts";
import { readOwnQuizAttempts } from "../lib/siteQuizStore";
import { currentUser, supabaseForRequest } from "../lib/supabase";

export type SiteQuizSubmitResult = { ok: true; attempt: SiteQuizAttempt } | { ok: false; error: string };

const REFUSALS: Record<string, string> = {
  "42501": "You are signed out, so your answers were not saved. Log in again, then take the quiz.",
  P0002: "This quiz is no longer on the page, or its answers could not be read, so it was not marked and nothing was saved. Reload the page.",
  "22023": "This quiz has changed since you opened it, so your answers were not saved. Reload the page and answer again.",
  "23505": "You have already taken this quiz, and it can be taken only once. Reload the page to see your result.",
};

export async function submitSiteQuiz(pageId: string, moduleId: string, choices: SiteQuizKey): Promise<SiteQuizSubmitResult> {
  try {
    const supabase = await supabaseForRequest();
    if (!supabase) return { ok: false, error: "This copy of WaveCenter has no database settings, so your answers were not saved." };
    const { user, checkFailed } = await currentUser(supabase);
    if (!user) {
      return { ok: false, error: checkFailed ? "WaveCenter could not check that you are signed in, so your answers were not saved. Try again in a minute." : REFUSALS["42501"] };
    }
    const { error } = await supabase.rpc("take_site_quiz", { page: pageId, module: moduleId, choices, tool: WAVECENTER_TOOL });
    if (error) {
      if (!REFUSALS[error.code]) console.error("quiz: the database refused the attempt:", error.message);
      return { ok: false, error: REFUSALS[error.code] ?? "Your answers were not saved. Try again." };
    }
    const attempt = (await readOwnQuizAttempts(supabase, pageId, user.id))[moduleId];
    if (!attempt) return { ok: false, error: "Your answers were sent, but the result could not be read back. Reload the page to see whether it saved." };
    return { ok: true, attempt };
  } catch (err) {
    console.error("quiz: could not submit:", err);
    return { ok: false, error: "Could not confirm your answers were saved. Reload the page to check." };
  }
}
